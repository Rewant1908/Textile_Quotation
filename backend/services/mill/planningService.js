// Questions that cut across weaving and knitting: will the yarn last, and what do outside workers still hold?

import { oneOf } from './inputs.js';
import { round } from './textileMath.js';

/** Yarn still needed by open orders against approved stock. */
export async function getYarnNeed(db, orgId) {
    const [weaving, knitting, specs] = await Promise.all([
        db.query(
            `SELECT o.order_number, o.planned_warp_qty, o.planned_weft_qty, c.warp_yarn_spec_id, c.weft_yarn_spec_id,
                    COALESCE(SUM(IF(l.yarn_spec_id = c.warp_yarn_spec_id, IF(m.movement_type = 'issue', m.quantity, IF(m.movement_type = 'return', -m.quantity, 0)), 0)), 0) AS warp_out,
                    COALESCE(SUM(IF(l.yarn_spec_id = c.weft_yarn_spec_id, IF(m.movement_type = 'issue', m.quantity, IF(m.movement_type = 'return', -m.quantity, 0)), 0)), 0) AS weft_out
             FROM weaving_production_orders o
             JOIN fabric_constructions c ON c.construction_id = o.construction_id AND c.organization_id = o.organization_id
             LEFT JOIN yarn_movements m ON m.production_order_id = o.production_order_id AND m.organization_id = o.organization_id
             LEFT JOIN yarn_lots l ON l.yarn_lot_id = m.yarn_lot_id AND l.organization_id = m.organization_id
             WHERE o.organization_id = ? AND o.status IN ('planned','released','in_progress','partially_produced') GROUP BY o.production_order_id`, [orgId]),
        db.query(
            `SELECT o.order_number, y.yarn_spec_id, o.planned_kg * (1 + f.loss_pct / 100) * y.share_pct / 100 AS need,
                    COALESCE((SELECT SUM(IF(m.movement_type = 'issue', m.quantity, IF(m.movement_type = 'return', -m.quantity, 0)))
                        FROM yarn_movements m JOIN yarn_lots l ON l.yarn_lot_id = m.yarn_lot_id AND l.organization_id = m.organization_id
                        WHERE m.organization_id = o.organization_id AND m.knitting_order_id = o.knitting_order_id AND l.yarn_spec_id = y.yarn_spec_id), 0) AS out_qty
             FROM knitting_orders o
             JOIN knitting_fabrics f ON f.fabric_id = o.fabric_id AND f.organization_id = o.organization_id
             JOIN knitting_fabric_yarns y ON y.fabric_id = f.fabric_id AND y.organization_id = f.organization_id
             WHERE o.organization_id = ? AND o.status IN ('planned','running')`, [orgId]),
        db.query(
            `SELECT s.yarn_spec_id, s.spec_code, s.yarn_name, s.yarn_count, s.unit,
                    COALESCE(SUM(IF(l.quality_status = 'approved', l.available_qty, 0)), 0) AS in_stock,
                    COALESCE(SUM(IF(l.quality_status = 'quarantine', l.available_qty, 0)), 0) AS on_hold
             FROM yarn_specs s LEFT JOIN yarn_lots l ON l.yarn_spec_id = s.yarn_spec_id AND l.organization_id = s.organization_id
             WHERE s.organization_id = ? GROUP BY s.yarn_spec_id`, [orgId]),
    ]);
    const need = new Map();
    const add = (specId, order, qty) => {
        if (qty <= 0) return;
        const n = need.get(specId) || { qty: 0, orders: new Map() };
        n.qty += qty;
        n.orders.set(order, (n.orders.get(order) || 0) + qty);
        need.set(specId, n);
    };
    for (const o of weaving) {
        if (o.warp_yarn_spec_id === o.weft_yarn_spec_id) {
            add(o.warp_yarn_spec_id, o.order_number, Number(o.planned_warp_qty) + Number(o.planned_weft_qty) - Number(o.warp_out));
        } else {
            add(o.warp_yarn_spec_id, o.order_number, Number(o.planned_warp_qty) - Number(o.warp_out));
            add(o.weft_yarn_spec_id, o.order_number, Number(o.planned_weft_qty) - Number(o.weft_out));
        }
    }
    for (const o of knitting) add(o.yarn_spec_id, o.order_number, Number(o.need) - Number(o.out_qty));
    return specs.filter((s) => need.has(s.yarn_spec_id)).map((s) => {
        const n = need.get(s.yarn_spec_id);
        return {
            ...s, needed: round(n.qty, 3), short: round(Math.max(0, n.qty - Number(s.in_stock)), 3),
            orders: [...n.orders].map(([order_number, qty]) => ({ order_number, qty: round(qty, 3) })),
        };
    }).sort((a, b) => b.short - a.short);
}

/** Yarn held by outside weavers or knitters: sent, used in fabric received, allowed loss, and what is unaccounted for. */
export async function getOutsideWork(db, orgId, department) {
    const weaving = oneOf(department, ['weaving', 'knitting'], 'Department') === 'weaving';
    const rows = await db.query(weaving
        ? `SELECT o.production_order_id AS order_id, o.order_number, o.status, o.unit, o.planned_qty AS planned, o.produced_qty AS received, o.job_rate, o.allowed_loss_pct,
                  c.construction_name AS fabric, s.supplier_name,
                  o.produced_qty * (c.warp_qty_per_output + c.weft_qty_per_output) AS used,
                  COALESCE((SELECT SUM(IF(m.movement_type = 'issue', m.quantity, IF(m.movement_type = 'return', -m.quantity, 0))) FROM yarn_movements m
                            WHERE m.organization_id = o.organization_id AND m.production_order_id = o.production_order_id), 0) AS sent
           FROM weaving_production_orders o
           JOIN fabric_constructions c ON c.construction_id = o.construction_id AND c.organization_id = o.organization_id
           LEFT JOIN suppliers s ON s.supplier_id = o.supplier_id AND s.organization_id = o.organization_id
           WHERE o.organization_id = ? AND o.made_by = 'outside' AND o.status NOT IN ('draft','cancelled') ORDER BY o.status = 'completed', o.production_order_id DESC LIMIT 500`
        : `SELECT o.knitting_order_id AS order_id, o.order_number, o.status, 'kg' AS unit, o.planned_kg AS planned, o.produced_kg AS received, o.job_rate, o.allowed_loss_pct,
                  f.fabric_name AS fabric, s.supplier_name, o.produced_kg AS used,
                  COALESCE((SELECT SUM(IF(m.movement_type = 'issue', m.quantity, IF(m.movement_type = 'return', -m.quantity, 0))) FROM yarn_movements m
                            WHERE m.organization_id = o.organization_id AND m.knitting_order_id = o.knitting_order_id), 0) AS sent
           FROM knitting_orders o
           JOIN knitting_fabrics f ON f.fabric_id = o.fabric_id AND f.organization_id = o.organization_id
           LEFT JOIN suppliers s ON s.supplier_id = o.supplier_id AND s.organization_id = o.organization_id
           WHERE o.organization_id = ? AND o.made_by = 'outside' AND o.status <> 'cancelled' ORDER BY o.status = 'completed', o.knitting_order_id DESC LIMIT 500`, [orgId]);
    return rows.map((r) => {
        const balance = round(Number(r.sent) - Number(r.used), 3);
        const allowed = round((Number(r.used) * Number(r.allowed_loss_pct)) / 100, 3);
        const done = r.status === 'completed';
        return {
            ...r, used: round(Number(r.used), 3), balance, allowed_loss: allowed,
            // While the job is open the balance is simply yarn still with them; it becomes a shortage once it is closed.
            shortage: done ? round(Math.max(0, balance - allowed), 3) : null,
            charge: r.job_rate === null ? null : round(Number(r.received) * Number(r.job_rate), 2),
        };
    });
}
