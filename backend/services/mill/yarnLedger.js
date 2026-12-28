// Posts yarn issues and returns for warp sets, outside weavers and knitting orders.
// Runs inside the caller's transaction so stock and the job always move together.

import { WeavingError as DomainError } from '../weaving/weavingCommon.js';
import { recordAudit } from '../auditService.js';
import { round } from './textileMath.js';

/** Net yarn sitting on a job, by lot. `column` is a fixed column name chosen by our own code. */
export function netYarnByLot(db, orgId, column, jobId) {
    return db.query(
        `SELECT m.yarn_lot_id, l.lot_code, l.yarn_spec_id, s.spec_code, s.yarn_name, l.unit,
                COALESCE(l.unit_cost, s.standard_cost_per_unit) AS unit_cost,
                SUM(IF(m.movement_type = 'issue', m.quantity, 0)) AS issued,
                SUM(IF(m.movement_type = 'return', m.quantity, 0)) AS returned,
                SUM(IF(m.movement_type = 'issue', m.quantity, IF(m.movement_type = 'return', -m.quantity, 0))) AS net,
                SUM(IF(m.movement_type = 'issue', m.quantity, IF(m.movement_type = 'return', -m.quantity, 0)) * COALESCE(m.unit_cost, l.unit_cost, 0)) AS cost,
                MAX(m.unit_cost IS NULL AND l.unit_cost IS NULL) AS cost_missing
         FROM yarn_movements m
         JOIN yarn_lots l ON l.yarn_lot_id = m.yarn_lot_id AND l.organization_id = m.organization_id
         JOIN yarn_specs s ON s.yarn_spec_id = l.yarn_spec_id AND s.organization_id = l.organization_id
         WHERE m.organization_id = ? AND m.${column} = ? AND m.movement_type IN ('issue','return')
         GROUP BY m.yarn_lot_id ORDER BY l.lot_code`,
        [orgId, jobId]
    );
}

/**
 * links: { production_order_id, warp_set_id, knitting_order_id }; job: { column, id, label } is what the yarn is counted against.
 */
export async function postYarn(conn, orgId, { type, lotId, qty, links, job, key }, actor = {}) {
    if (key) {
        const [dup] = await conn.query('SELECT movement_id FROM yarn_movements WHERE organization_id = ? AND idempotency_key = ?', [orgId, key]);
        if (dup) return { idempotentReplay: true };
    }
    const [lot] = await conn.query('SELECT * FROM yarn_lots WHERE yarn_lot_id = ? AND organization_id = ? FOR UPDATE', [lotId, orgId]);
    if (!lot) throw new DomainError('Yarn lot not found', 404);

    if (type === 'issue') {
        if (lot.quality_status !== 'approved') throw new DomainError(`Lot ${lot.lot_code} is ${lot.quality_status} and cannot be issued`, 409, 'LOT_NOT_APPROVED');
        if (Number(lot.available_qty) + 1e-6 < qty) {
            throw new DomainError(`Lot ${lot.lot_code} has only ${Number(lot.available_qty)} ${lot.unit}`, 409, 'INSUFFICIENT_YARN_STOCK');
        }
    } else {
        const held = (await netYarnByLot(conn, orgId, job.column, job.id)).find((r) => r.yarn_lot_id === lot.yarn_lot_id);
        if (Number(held?.net || 0) + 1e-6 < qty) {
            throw new DomainError(`Only ${Number(held?.net || 0)} ${lot.unit} of lot ${lot.lot_code} is on ${job.label}`, 409, 'RETURN_TOO_LARGE');
        }
    }
    await conn.query('UPDATE yarn_lots SET available_qty = ? WHERE yarn_lot_id = ?',
        [round(Number(lot.available_qty) + (type === 'issue' ? -qty : qty), 3), lot.yarn_lot_id]);
    const store = lot.warehouse_location || 'YARN_STORE';
    await conn.query(
        `INSERT INTO yarn_movements (organization_id, yarn_lot_id, production_order_id, warp_set_id, knitting_order_id, movement_type, quantity, unit,
            unit_cost, source_location, destination_location, reference_doc, idempotency_key, actor_user_id, actor_username)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [orgId, lot.yarn_lot_id, links.production_order_id || null, links.warp_set_id || null, links.knitting_order_id || null, type, qty, lot.unit,
            lot.unit_cost, type === 'issue' ? store : job.label, type === 'issue' ? job.label : store, job.label, key || null, actor.user_id || null, actor.username || 'system']
    );
    await recordAudit(conn, {
        orgId, userId: actor.user_id, username: actor.username, ipAddress: actor.ipAddress,
        action: `yarn.${type}`, resourceType: 'yarn_lot', resourceId: lot.yarn_lot_id, details: { job: job.label, quantity: qty, unit: lot.unit },
    });
    return { lot };
}
