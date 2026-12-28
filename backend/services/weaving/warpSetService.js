// Warping and sizing. One warp set turns warp yarn into one or more weaver's beams for an order:
//   planned (yarn issued) -> warped -> ready (sized, beams created)

import { WeavingError as DomainError, withTransaction } from './weavingCommon.js';
import { recordAudit } from '../auditService.js';
import { id, number, oneOf, text, day } from '../mill/inputs.js';
import { postYarn, netYarnByLot } from '../mill/yarnLedger.js';
import { yarnNe, warpKg, round } from '../mill/textileMath.js';
import { lengthFromMeters } from '../units.js';

async function lockSet(conn, orgId, setId) {
    const [set] = await conn.query('SELECT * FROM weaving_warp_sets WHERE warp_set_id = ? AND organization_id = ? FOR UPDATE', [setId, orgId]);
    if (!set) throw new DomainError('Warp set not found', 404);
    return set;
}
function expect(set, status, action) {
    if (set.status !== status) throw new DomainError(`${set.set_number} is ${set.status}; it must be ${status} to ${action}`, 409, 'WRONG_STEP');
}
const audit = (conn, orgId, actor, action, set, details) => recordAudit(conn, {
    orgId, userId: actor.user_id, username: actor.username, ipAddress: actor.ipAddress,
    action: `weaving.warp_set.${action}`, resourceType: 'warp_set', resourceId: set.warp_set_id, details: { set_number: set.set_number, ...details },
});

export async function createWarpSet(pool, orgId, body, actor) {
    const orderId = id(body.production_order_id, 'weaving order');
    const beams = number(body.beams_planned, 'Number of beams', { min: 1, max: 100, whole: true });
    const meters = number(body.meters_per_beam, 'Metres per beam', { above: true });
    const sizing = oneOf(body.sizing, ['own', 'outside', 'none'], 'Sizing', 'own');
    const supplierId = sizing === 'outside' ? id(body.supplier_id, 'sizing unit') : null;
    return withTransaction(pool, async (conn) => {
        const [order] = await conn.query(
            `SELECT o.order_number, o.status, o.made_by, c.total_ends FROM weaving_production_orders o
             JOIN fabric_constructions c ON c.construction_id = o.construction_id AND c.organization_id = o.organization_id
             WHERE o.production_order_id = ? AND o.organization_id = ?`, [orderId, orgId]);
        if (!order) throw new DomainError('Weaving order not found', 404);
        if (order.made_by === 'outside') throw new DomainError('This order is woven outside', 409);
        if (['draft', 'completed', 'cancelled'].includes(order.status)) throw new DomainError(`Order ${order.order_number} is ${order.status}`, 409, 'ORDER_NOT_OPEN');
        const ends = number(body.total_ends, 'Total ends', { min: 1, whole: true, fallback: order.total_ends });
        if (!ends) throw new DomainError('Total ends is required, because the fabric does not give it', 400);
        if (supplierId) {
            const [s] = await conn.query('SELECT supplier_id FROM suppliers WHERE supplier_id = ? AND organization_id = ? AND is_deleted = 0', [supplierId, orgId]);
            if (!s) throw new DomainError('Sizing unit not found', 404);
        }
        const r = await conn.query(
            `INSERT INTO weaving_warp_sets (organization_id, set_number, production_order_id, total_ends, beams_planned, meters_per_beam, sizing, supplier_id, notes)
             VALUES (?, UUID(), ?, ?, ?, ?, ?, ?, ?)`, [orgId, orderId, ends, beams, meters, sizing, supplierId, text(body.notes, 500)]);
        const setId = Number(r.insertId);
        const number_ = `WS-${new Date().getFullYear()}-${String(setId).padStart(5, '0')}`;
        await conn.query('UPDATE weaving_warp_sets SET set_number = ? WHERE warp_set_id = ?', [number_, setId]);
        await audit(conn, orgId, actor, 'create', { warp_set_id: setId, set_number: number_ }, { order: order.order_number, beams, meters });
        return { warp_set_id: setId, set_number: number_ };
    });
}

export async function moveWarpYarn(pool, orgId, setId, body, actor) {
    const type = oneOf(body.type, ['issue', 'return'], 'Movement');
    const lotId = id(body.yarn_lot_id, 'yarn lot');
    const qty = number(body.quantity, 'Quantity', { above: true });
    return withTransaction(pool, async (conn) => {
        const set = await lockSet(conn, orgId, setId);
        if (['ready', 'cancelled'].includes(set.status)) throw new DomainError(`${set.set_number} is ${set.status}, so its yarn is closed`, 409, 'WRONG_STEP');
        const [fit] = await conn.query(
            `SELECT l.yarn_spec_id = c.warp_yarn_spec_id AS ok FROM weaving_production_orders o
             JOIN fabric_constructions c ON c.construction_id = o.construction_id AND c.organization_id = o.organization_id
             JOIN yarn_lots l ON l.yarn_lot_id = ? AND l.organization_id = o.organization_id
             WHERE o.production_order_id = ? AND o.organization_id = ?`, [lotId, set.production_order_id, orgId]);
        if (!fit) throw new DomainError('Yarn lot not found', 404);
        if (!fit.ok) throw new DomainError("This lot is not the fabric's warp yarn", 409, 'WRONG_YARN');
        const r = await postYarn(conn, orgId, {
            type, lotId, qty, key: text(body.idempotency_key, 100),
            links: { production_order_id: set.production_order_id, warp_set_id: setId },
            job: { column: 'warp_set_id', id: setId, label: set.set_number },
        }, actor);
        return r.idempotentReplay ? { idempotentReplay: true } : {};
    });
}

export async function finishWarping(pool, orgId, setId, body, actor) {
    const waste = number(body.warping_waste_kg, 'Warping waste', { fallback: 0 });
    const on = day(body.warped_on, 'Warping date');
    return withTransaction(pool, async (conn) => {
        const set = await lockSet(conn, orgId, setId);
        expect(set, 'planned', 'record warping');
        const net = (await netYarnByLot(conn, orgId, 'warp_set_id', setId)).reduce((s, r) => s + Number(r.net), 0);
        if (net <= 0) throw new DomainError('Issue the warp yarn first', 409, 'NO_YARN');
        await conn.query("UPDATE weaving_warp_sets SET status = 'warped', warped_on = ?, warped_by = ?, warping_waste_kg = ? WHERE warp_set_id = ?",
            [on, text(body.warped_by, 100) || actor.username, waste, setId]);
        await audit(conn, orgId, actor, 'warped', set, { waste });
        return { warp_set_id: setId };
    });
}

/** Records sizing (or skips it) and creates the beams, sharing yarn between them by length. */
export async function finishSizing(pool, orgId, setId, body, actor) {
    const lengths = (Array.isArray(body.beam_meters) ? body.beam_meters : []).filter((v) => String(v ?? '').trim() !== '')
        .map((v) => number(v, 'Beam length', { above: true }));
    if (!lengths.length || lengths.length > 100) throw new DomainError('Enter the length of each beam', 400);
    const on = day(body.sized_on, 'Date');
    return withTransaction(pool, async (conn) => {
        const set = await lockSet(conn, orgId, setId);
        expect(set, 'warped', 'make beams');
        const sized = set.sizing !== 'none';
        const pickup = sized ? number(body.size_pickup_pct, 'Size pick-up %', { max: 50, fallback: null }) : null;
        const waste = sized ? number(body.sizing_waste_kg, 'Sizing waste', { fallback: 0 }) : 0;
        const chemical = sized ? number(body.chemical_cost, 'Size chemical cost', { fallback: 0 }) : 0;
        const charge = sized ? number(body.sizing_charge, 'Sizing charge', { fallback: 0 }) : 0;
        const [order] = await conn.query('SELECT unit, construction_id, status FROM weaving_production_orders WHERE production_order_id = ? AND organization_id = ?', [set.production_order_id, orgId]);
        const lots = await netYarnByLot(conn, orgId, 'warp_set_id', setId);
        const yarn = lots.reduce((s, r) => s + Number(r.net), 0);
        const total = lengths.reduce((a, b) => a + b, 0);
        const beams = [];
        for (const [i, meters] of lengths.entries()) {
            const code = `${set.set_number}-B${i + 1}`;
            const r = await conn.query(
                `INSERT INTO weaving_beams (organization_id, beam_code, production_order_id, construction_id, prep_date, planned_length, warp_yarn_lot_id, warp_qty_consumed, status, location, warp_set_id)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'prepared', ?, ?)`,
                [orgId, code, set.production_order_id, order.construction_id, on, lengthFromMeters(meters, order.unit),
                    lots.filter((l) => Number(l.net) > 0).length === 1 ? lots.find((l) => Number(l.net) > 0).yarn_lot_id : null,
                    round((yarn * meters) / total, 3), text(body.location, 80), setId]);
            beams.push({ beam_id: Number(r.insertId), beam_code: code });
        }
        await conn.query("UPDATE weaving_warp_sets SET status = 'ready', sized_on = ?, size_pickup_pct = ?, sizing_waste_kg = ?, chemical_cost = ?, sizing_charge = ? WHERE warp_set_id = ?",
            [on, pickup, waste, chemical, charge, setId]);
        for (const [amount, label] of [[chemical, 'Size chemicals'], [charge, set.sizing === 'outside' ? 'Outside sizing charge' : 'Sizing cost']]) {
            if (amount > 0) {
                await conn.query(
                    "INSERT INTO weaving_cost_entries (organization_id, production_order_id, cost_type, amount, description, incurred_date, recorded_by) VALUES (?, ?, 'sizing', ?, ?, ?, ?)",
                    [orgId, set.production_order_id, amount, `${label}, ${set.set_number}`, on, actor.user_id || null]);
            }
        }
        await audit(conn, orgId, actor, 'ready', set, { beams: beams.length, meters: total });
        return { beams };
    });
}

export async function cancelWarpSet(pool, orgId, setId, actor) {
    return withTransaction(pool, async (conn) => {
        const set = await lockSet(conn, orgId, setId);
        if (['ready', 'cancelled'].includes(set.status)) throw new DomainError(`${set.set_number} is ${set.status}`, 409, 'WRONG_STEP');
        const net = (await netYarnByLot(conn, orgId, 'warp_set_id', setId)).reduce((s, r) => s + Number(r.net), 0);
        if (net > 0) throw new DomainError(`Return the ${round(net, 3)} of yarn on ${set.set_number} before cancelling`, 409, 'YARN_ON_SET');
        await conn.query("UPDATE weaving_warp_sets SET status = 'cancelled' WHERE warp_set_id = ?", [setId]);
        await audit(conn, orgId, actor, 'cancel', set, {});
        return { warp_set_id: setId };
    });
}

const SET_SQL = `
    SELECT s.warp_set_id, s.set_number, s.production_order_id, s.total_ends, s.beams_planned, s.meters_per_beam, s.sizing, s.supplier_id, s.status,
           s.warped_by, s.warping_waste_kg, s.size_pickup_pct, s.sizing_waste_kg, s.chemical_cost, s.sizing_charge, s.notes, s.created_at,
           DATE_FORMAT(s.warped_on, '%Y-%m-%d') AS warped_on, DATE_FORMAT(s.sized_on, '%Y-%m-%d') AS sized_on,
           o.order_number, o.unit AS order_unit, c.construction_code, c.construction_name, c.warp_yarn_spec_id,
           y.spec_code AS warp_yarn, y.yarn_count, y.ply, y.unit AS yarn_unit, sp.supplier_name,
           (SELECT COALESCE(SUM(IF(m.movement_type = 'issue', m.quantity, IF(m.movement_type = 'return', -m.quantity, 0))), 0)
            FROM yarn_movements m WHERE m.organization_id = s.organization_id AND m.warp_set_id = s.warp_set_id) AS yarn_net
    FROM weaving_warp_sets s
    JOIN weaving_production_orders o ON o.production_order_id = s.production_order_id AND o.organization_id = s.organization_id
    JOIN fabric_constructions c ON c.construction_id = o.construction_id AND c.organization_id = o.organization_id
    JOIN yarn_specs y ON y.yarn_spec_id = c.warp_yarn_spec_id AND y.organization_id = c.organization_id
    LEFT JOIN suppliers sp ON sp.supplier_id = s.supplier_id AND sp.organization_id = s.organization_id
    WHERE s.organization_id = ?`;

function shape(s) {
    const ne = yarnNe(s.yarn_count, s.ply);
    const meters = Number(s.beams_planned) * Number(s.meters_per_beam);
    return { ...s, total_meters: meters, expected_kg: ne ? round(warpKg(s.total_ends, meters, ne), 3) : null };
}

export const listWarpSets = async (db, orgId) => (await db.query(`${SET_SQL} ORDER BY s.warp_set_id DESC LIMIT 500`, [orgId])).map(shape);

export async function getWarpSet(db, orgId, setId) {
    const [set] = await db.query(`${SET_SQL} AND s.warp_set_id = ?`, [orgId, setId]);
    if (!set) throw new DomainError('Warp set not found', 404);
    const [yarn, beams] = await Promise.all([
        netYarnByLot(db, orgId, 'warp_set_id', setId),
        db.query('SELECT beam_id, beam_code, planned_length, actual_length, warp_qty_consumed, status FROM weaving_beams WHERE organization_id = ? AND warp_set_id = ? ORDER BY beam_id', [orgId, setId]),
    ]);
    return { set: shape(set), yarn, beams };
}
