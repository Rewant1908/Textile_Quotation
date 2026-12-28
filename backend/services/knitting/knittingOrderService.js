// Knitting orders in kg: plan on a matching machine, issue yarn lot by lot, log shifts, receive rolls,
// inspect them into stock (in metres), and work out cost and yield.

import { WeavingError as DomainError, withTransaction } from '../weaving/weavingCommon.js';
import { assertModuleOn } from '../moduleService.js';
import { recordAudit } from '../auditService.js';
import { invalidatePortalCaches } from '../cacheInvalidation.js';
import { day, id, number, oneOf, optionalId, period, text, today, unique } from '../mill/inputs.js';
import { netYarnByLot, postYarn } from '../mill/yarnLedger.js';
import { readStops, saveStops } from '../mill/machineService.js';
import { readOperator } from '../mill/workerService.js';
import { knitMeters, pointsPer100SqYd, round } from '../mill/textileMath.js';
import { fabricKgPerHour, listFabrics, listMachines } from './knittingMasterService.js';

const audit = (conn, orgId, actor, action, order, details = {}) => recordAudit(conn, {
    orgId, userId: actor.user_id, username: actor.username, ipAddress: actor.ipAddress,
    action: `knitting.${action}`, resourceType: 'knitting_order', resourceId: order.knitting_order_id, details: { order_number: order.order_number, ...details },
});

async function lockOrder(conn, orgId, orderId) {
    const [order] = await conn.query(
        `SELECT o.*, f.fabric_code, f.fabric_name, f.gsm, f.open_width_inches, f.loss_pct, f.product_id, f.dia_inches, f.gauge
         FROM knitting_orders o JOIN knitting_fabrics f ON f.fabric_id = o.fabric_id AND f.organization_id = o.organization_id
         WHERE o.knitting_order_id = ? AND o.organization_id = ? FOR UPDATE`, [orderId, orgId]);
    if (!order) throw new DomainError('Knitting order not found', 404);
    return order;
}
function mustBeOpen(order) {
    if (!['planned', 'running'].includes(order.status)) throw new DomainError(`Order ${order.order_number} is ${order.status}`, 409, 'ORDER_CLOSED');
}
const markRunning = (conn, order) => conn.query("UPDATE knitting_orders SET status = 'running' WHERE knitting_order_id = ? AND status = 'planned'", [order.knitting_order_id]);

async function matchingMachine(conn, orgId, machineId, fabric) {
    const [m] = await conn.query('SELECT * FROM knitting_machines WHERE machine_id = ? AND organization_id = ?', [machineId, orgId]);
    if (!m) throw new DomainError('Machine not found', 404);
    if (Number(m.dia_inches) !== Number(fabric.dia_inches) || m.gauge !== fabric.gauge) {
        throw new DomainError(`${m.machine_code} is ${Number(m.dia_inches)}" ${m.gauge}G, but this fabric needs ${Number(fabric.dia_inches)}" ${fabric.gauge}G`, 409, 'MACHINE_MISMATCH');
    }
    if (m.status === 'inactive') throw new DomainError(`${m.machine_code} is not in use`, 409);
    return m;
}

export async function createOrder(pool, orgId, body, actor) {
    const madeBy = oneOf(body.made_by, ['own', 'outside'], 'Made by', 'own');
    const outside = madeBy === 'outside';
    const row = {
        fabric_id: id(body.fabric_id, 'fabric'),
        planned_kg: number(body.planned_kg, 'Quantity', { above: true }),
        due_date: day(body.due_date, 'Due date', null),
        priority: oneOf(body.priority, ['low', 'normal', 'high', 'urgent'], 'Priority', 'normal'),
        machine_id: outside ? null : optionalId(body.machine_id, 'machine'),
        customer_id: optionalId(body.customer_id, 'customer'),
        sales_order_id: optionalId(body.sales_order_id, 'sales order'),
        made_by: madeBy,
        supplier_id: outside ? id(body.supplier_id, 'outside knitter') : null,
        job_rate: outside ? number(body.job_rate, 'Job charge', { fallback: null }) : null,
        allowed_loss_pct: number(body.allowed_loss_pct, 'Allowed loss %', { max: 50, fallback: 2 }),
        selling_price_per_meter: number(body.selling_price_per_meter, 'Selling price', { fallback: null }),
        notes: text(body.notes, 500),
        created_by: actor.user_id || null,
    };
    return withTransaction(pool, async (conn) => {
        await assertModuleOn(conn, orgId, 'knitting');
        const [fabric] = await conn.query('SELECT * FROM knitting_fabrics WHERE fabric_id = ? AND organization_id = ?', [row.fabric_id, orgId]);
        if (!fabric) throw new DomainError('Fabric not found', 404);
        if (row.machine_id) await matchingMachine(conn, orgId, row.machine_id, fabric);
        for (const [table, key, label] of [['customers', 'customer_id', 'Customer'], ['suppliers', 'supplier_id', 'Outside knitter'], ['orders', 'sales_order_id', 'Sales order']]) {
            if (!row[key]) continue;
            const [hit] = await conn.query(`SELECT 1 AS ok FROM ${table} WHERE ${table === 'orders' ? 'order_id' : key} = ? AND organization_id = ?`, [row[key], orgId]);
            if (!hit) throw new DomainError(`${label} not found`, 404);
        }
        const cols = Object.keys(row);
        const r = await conn.query(`INSERT INTO knitting_orders (${cols.join(', ')}, organization_id, order_number) VALUES (${cols.map(() => '?').join(', ')}, ?, UUID())`, [...Object.values(row), orgId]);
        const orderId = Number(r.insertId);
        const order_number = `KNO-${new Date().getFullYear()}-${String(orderId).padStart(6, '0')}`;
        await conn.query('UPDATE knitting_orders SET order_number = ? WHERE knitting_order_id = ?', [order_number, orderId]);
        await audit(conn, orgId, actor, 'order.create', { knitting_order_id: orderId, order_number }, { planned_kg: row.planned_kg, made_by: madeBy });
        return { knitting_order_id: orderId, order_number };
    });
}

export async function setMachine(pool, orgId, orderId, body, actor) {
    return withTransaction(pool, async (conn) => {
        const order = await lockOrder(conn, orgId, orderId);
        mustBeOpen(order);
        if (order.made_by === 'outside') throw new DomainError('This order is knitted outside', 409);
        const m = await matchingMachine(conn, orgId, id(body.machine_id, 'machine'), order);
        await conn.query('UPDATE knitting_orders SET machine_id = ? WHERE knitting_order_id = ?', [m.machine_id, orderId]);
        await audit(conn, orgId, actor, 'order.machine', order, { machine: m.machine_code });
        return { knitting_order_id: orderId };
    });
}

/** Issue or return yarn. A second lot of the same yarn needs an explicit yes, because mixed lots show as bars in the fabric. */
export async function moveYarn(pool, orgId, orderId, body, actor) {
    const type = oneOf(body.type, ['issue', 'return'], 'Movement');
    const lotId = id(body.yarn_lot_id, 'yarn lot');
    const qty = number(body.quantity, 'Quantity', { above: true });
    return withTransaction(pool, async (conn) => {
        const order = await lockOrder(conn, orgId, orderId);
        mustBeOpen(order);
        const [lot] = await conn.query('SELECT yarn_lot_id, yarn_spec_id, lot_code, unit FROM yarn_lots WHERE yarn_lot_id = ? AND organization_id = ?', [lotId, orgId]);
        if (!lot) throw new DomainError('Yarn lot not found', 404);
        if (lot.unit !== 'kg') throw new DomainError('Knitting needs yarn in kg', 409, 'YARN_NOT_KG');
        const [fit] = await conn.query('SELECT 1 AS ok FROM knitting_fabric_yarns WHERE fabric_id = ? AND yarn_spec_id = ? AND organization_id = ?', [order.fabric_id, lot.yarn_spec_id, orgId]);
        if (!fit) throw new DomainError(`Lot ${lot.lot_code} is not a yarn of this fabric`, 409, 'WRONG_YARN');
        if (type === 'issue' && body.allow_mixed_lot !== true) {
            const other = (await netYarnByLot(conn, orgId, 'knitting_order_id', orderId)).find((r) => r.yarn_spec_id === lot.yarn_spec_id && r.yarn_lot_id !== lotId && Number(r.net) > 0);
            if (other) throw new DomainError(`Lot ${other.lot_code} of this yarn is already on the order. Mixing lots can show as bars in the fabric`, 409, 'LOT_MIXED');
        }
        const r = await postYarn(conn, orgId, {
            type, lotId, qty, key: text(body.idempotency_key, 100), links: { knitting_order_id: orderId },
            job: { column: 'knitting_order_id', id: orderId, label: order.order_number },
        }, actor);
        if (r.idempotentReplay) return { idempotentReplay: true };
        if (type === 'issue') await markRunning(conn, order);
        return {};
    });
}

export async function logShift(pool, orgId, orderId, body, actor) {
    const minutes = number(body.shift_minutes, 'Shift length', { min: 1, max: 1440, whole: true, fallback: 480 });
    const { stops, minutes: stopped } = readStops(body.stops, 'knitting', minutes);
    const kg = number(body.produced_kg, 'Kg made');
    const waste = number(body.waste_kg, 'Waste', { fallback: 0 });
    const date = day(body.report_date, 'Date');
    if (date > today()) throw new DomainError('The date is in the future', 400);
    const shift = oneOf(body.shift_name, ['A', 'B', 'C', 'DAY', 'NIGHT'], 'Shift', 'A');
    const { fabrics, machines } = { fabrics: await listFabrics(pool, orgId), machines: await listMachines(pool, orgId) };
    return withTransaction(pool, async (conn) => {
        const order = await lockOrder(conn, orgId, orderId);
        mustBeOpen(order);
        if (order.made_by === 'outside') throw new DomainError('This order is knitted outside. Receive its rolls instead', 409, 'ORDER_IS_OUTSIDE');
        const machineId = optionalId(body.machine_id, 'machine') || order.machine_id;
        if (!machineId) throw new DomainError('Choose a machine', 400);
        await matchingMachine(conn, orgId, machineId, order);
        const who = await readOperator(conn, orgId, body, actor);
        const perHour = fabricKgPerHour(machines.find((m) => m.machine_id === machineId), fabrics.find((f) => f.fabric_id === order.fabric_id));
        const efficiency = perHour ? Math.min(999, round((kg / (perHour * (minutes / 60))) * 100, 1)) : null;
        const r = await unique(conn.query(
            `INSERT INTO knitting_shift_entries (organization_id, knitting_order_id, machine_id, report_date, shift_name, worker_id, operator_name, produced_kg, waste_kg, shift_minutes, downtime_minutes, efficiency_pct, notes)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [orgId, orderId, machineId, date, shift, who.worker_id, who.operator_name, kg, waste, minutes, stopped, efficiency, text(body.notes, 500)]),
        `Shift ${shift} on ${date} is already logged for this order and machine`);
        const shiftId = Number(r.insertId);
        await saveStops(conn, orgId, 'knit_shift_id', shiftId, stops);
        await conn.query('UPDATE knitting_orders SET machine_id = COALESCE(machine_id, ?) WHERE knitting_order_id = ?', [machineId, orderId]);
        await markRunning(conn, order);
        await audit(conn, orgId, actor, 'shift.log', order, { shift, date, kg });
        return { knit_shift_id: shiftId, efficiency_pct: efficiency };
    });
}

/** Removes a wrong shift line. Paid lines are locked. */
export async function deleteShift(pool, orgId, shiftId, actor) {
    return withTransaction(pool, async (conn) => {
        const [s] = await conn.query(
            `SELECT e.*, o.order_number FROM knitting_shift_entries e JOIN knitting_orders o ON o.knitting_order_id = e.knitting_order_id AND o.organization_id = e.organization_id
             WHERE e.knit_shift_id = ? AND e.organization_id = ? FOR UPDATE`, [shiftId, orgId]);
        if (!s) throw new DomainError('Shift not found', 404);
        if (s.wage_run_id) throw new DomainError('Wages are already posted for this shift', 409, 'SHIFT_PAID');
        await conn.query('DELETE FROM knitting_shift_entries WHERE knit_shift_id = ?', [shiftId]);
        await audit(conn, orgId, actor, 'shift.delete', s, { report_date: s.report_date, shift: s.shift_name, kg: Number(s.produced_kg) });
        return { deleted: true };
    });
}

export async function receiveRoll(pool, orgId, orderId, body, actor) {
    const kg = number(body.weight_kg, 'Roll weight', { above: true, max: 2000 });
    const measured = number(body.length_m, 'Length', { above: true, fallback: null });
    const gsm = number(body.actual_gsm, 'GSM', { min: 20, max: 1000, fallback: null });
    const key = text(body.idempotency_key, 100);
    return withTransaction(pool, async (conn) => {
        const order = await lockOrder(conn, orgId, orderId);
        if (key) {
            const [dup] = await conn.query('SELECT knit_roll_id, roll_code FROM knitting_rolls WHERE organization_id = ? AND idempotency_key = ?', [orgId, key]);
            if (dup) return { ...dup, idempotentReplay: true };
        }
        mustBeOpen(order);
        const net = (await netYarnByLot(conn, orgId, 'knitting_order_id', orderId)).reduce((s, r) => s + Number(r.net), 0);
        const made = round(Number(order.produced_kg) + kg, 3);
        if (made > net + 1e-6) throw new DomainError(`Rolls would total ${made} kg but only ${round(net, 3)} kg of yarn is on this order`, 409, 'MORE_THAN_YARN');
        const machineId = order.made_by === 'outside' ? null : optionalId(body.machine_id, 'machine') || order.machine_id;
        if (machineId) await matchingMachine(conn, orgId, machineId, order);
        const length = measured ?? knitMeters(kg, gsm || Number(order.gsm), Number(order.open_width_inches));
        const r = await conn.query(
            `INSERT INTO knitting_rolls (organization_id, roll_code, knitting_order_id, machine_id, operator_name, weight_kg, length_m, length_source, actual_gsm, warehouse_location, idempotency_key)
             VALUES (?, UUID(), ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [orgId, orderId, machineId, text(body.operator_name, 100) || actor.username, kg, length, measured === null ? 'from_weight' : 'measured', gsm, text(body.warehouse_location, 80) || 'GREY_STORE', key]);
        const rollId = Number(r.insertId);
        const roll_code = `KR-${new Date().getFullYear()}-${String(rollId).padStart(6, '0')}`;
        await conn.query('UPDATE knitting_rolls SET roll_code = ? WHERE knit_roll_id = ?', [roll_code, rollId]);
        await conn.query("UPDATE knitting_orders SET produced_kg = ?, status = 'running' WHERE knitting_order_id = ?", [made, orderId]);
        if (order.made_by === 'outside' && Number(order.job_rate) > 0) {
            await conn.query("INSERT INTO knitting_costs (organization_id, knitting_order_id, cost_type, amount, description, incurred_date) VALUES (?, ?, 'job_charge', ?, ?, ?)",
                [orgId, orderId, round(kg * Number(order.job_rate), 2), `Outside knitting, ${roll_code}`, today()]);
        }
        await audit(conn, orgId, actor, 'roll.receive', order, { roll_code, kg, length });
        return { knit_roll_id: rollId, roll_code, length_m: length };
    });
}

/** Cost of one kg. While the order runs, yarn is charged at its planned loss; once closed, at what was really used. */
async function costPerKg(conn, orgId, order) {
    const lots = await netYarnByLot(conn, orgId, 'knitting_order_id', order.knitting_order_id);
    const [{ other }] = await conn.query('SELECT COALESCE(SUM(amount), 0) AS other FROM knitting_costs WHERE organization_id = ? AND knitting_order_id = ?', [orgId, order.knitting_order_id]);
    const net = lots.reduce((s, l) => s + Number(l.net), 0);
    const yarnCost = lots.reduce((s, l) => s + Number(l.cost), 0);
    const made = Number(order.produced_kg);
    const closed = order.status === 'completed';
    const yarnPerKg = net <= 0 ? 0 : closed && made > 0 ? yarnCost / made : (yarnCost / net) * (1 + Number(order.loss_pct) / 100);
    const otherPerKg = made > 0 ? Number(other) / made : 0;
    return {
        yarn_kg: round(net, 3), yarn_cost: round(yarnCost, 2), other_cost: round(Number(other), 2),
        yarn_per_kg: round(yarnPerKg, 2), other_per_kg: round(otherPerKg, 2), cost_per_kg: round(yarnPerKg + otherPerKg, 2),
        cost_missing: lots.some((l) => Number(l.cost_missing)), is_final: closed,
        yield_pct: net > 0 && made > 0 ? round((made / net) * 100, 1) : null,
    };
}

const STOCK_STATUS = { accepted: 'available', hold: 'reserved', rejected: 'damaged' };

export async function inspectRoll(pool, orgId, rollId, body, actor) {
    const status = oneOf(body.disposition, ['accepted', 'hold', 'rejected'], 'Result');
    const defects = (Array.isArray(body.defects) ? body.defects : []).filter((d) => d && d.name).slice(0, 50).map((d) => ({
        name: String(d.name).slice(0, 60),
        count: number(d.count, 'Defect count', { min: 1, max: 9999, whole: true, fallback: 1 }),
        points: number(d.points, 'Defect points', { min: 1, max: 4, whole: true, fallback: 1 }),
    }));
    const result = await withTransaction(pool, async (conn) => {
        const [head] = await conn.query('SELECT knitting_order_id FROM knitting_rolls WHERE knit_roll_id = ? AND organization_id = ?', [rollId, orgId]);
        if (!head) throw new DomainError('Roll not found', 404);
        const order = await lockOrder(conn, orgId, head.knitting_order_id);
        const [roll] = await conn.query('SELECT * FROM knitting_rolls WHERE knit_roll_id = ? FOR UPDATE', [rollId]);
        const length = number(body.length_m, 'Length', { above: true, fallback: Number(roll.length_m) });
        const points = defects.reduce((s, d) => s + d.count * d.points, 0);
        const score = pointsPer100SqYd(points, length, Number(order.open_width_inches));
        const auto = status === 'rejected' ? 'Reject' : score <= 20 ? 'A' : score <= 40 ? 'B' : 'C';
        const grade = oneOf(body.grade, ['A', 'B', 'C', 'Reject'], 'Grade', auto);
        const perMeter = round(((await costPerKg(conn, orgId, order)).cost_per_kg * Number(roll.weight_kg)) / length, 2);

        let thanId = roll.than_id;
        if (thanId) {
            const [than] = await conn.query('SELECT meter_length, remaining_stock FROM thans WHERE than_id = ? AND organization_id = ? FOR UPDATE', [thanId, orgId]);
            const sold = round(Number(than.meter_length) - Number(than.remaining_stock), 2);
            if (sold > 0 && status !== 'accepted') throw new DomainError(`${sold} m of ${roll.roll_code} is already sold`, 409, 'ROLL_ALREADY_PARTIALLY_SOLD');
            if (length < sold) throw new DomainError(`${sold} m of ${roll.roll_code} is already sold`, 409, 'ROLL_ALREADY_PARTIALLY_SOLD');
            await conn.query('UPDATE thans SET meter_length = ?, remaining_stock = ?, status = ?, cost_per_meter = ? WHERE than_id = ?',
                [length, round(length - sold, 2), length - sold > 0 ? STOCK_STATUS[status] : 'sold_out', perMeter, thanId]);
        } else if (status === 'accepted') {
            const lots = await netYarnByLot(conn, orgId, 'knitting_order_id', order.knitting_order_id);
            const t = await conn.query(
                `INSERT INTO thans (organization_id, than_code, product_id, fabric_type, color, design, gsm, shade_lot, width_inches, finish_type, is_remnant,
                    meter_length, cost_per_meter, selling_price, remaining_stock, warehouse_location, movement_speed, status, stock_source, knit_roll_id)
                 VALUES (?, ?, ?, ?, 'Grey / Unfinished', ?, ?, ?, ?, 'Knit grey', ?, ?, ?, ?, ?, ?, 'new', 'available', 'knitting', ?)`,
                [orgId, roll.roll_code, order.product_id, order.fabric_name.slice(0, 100), order.fabric_code, Math.round(Number(roll.actual_gsm || order.gsm)),
                    lots.filter((l) => Number(l.net) > 0).map((l) => l.lot_code).join('+').slice(0, 40) || null, order.open_width_inches, length < 3 ? 1 : 0,
                    length, perMeter, order.selling_price_per_meter ?? perMeter, length, roll.warehouse_location, rollId]);
            thanId = Number(t.insertId);
            await conn.query(
                `INSERT INTO inventory_movements (organization_id, than_id, movement_type, quantity, from_location, to_location, reference_type, reference_id, notes)
                 VALUES (?, ?, 'stock_in', ?, 'KNITTING_FLOOR', ?, 'knitting_roll', ?, ?)`,
                [orgId, thanId, length, roll.warehouse_location, rollId, `Knit roll ${roll.roll_code} from ${order.order_number}`]);
        }
        await conn.query(
            `UPDATE knitting_rolls SET inspection_status = ?, grade = ?, defects_json = ?, length_m = ?, length_source = ?, inspected_by = ?, inspected_at = NOW(), qc_notes = ?, than_id = ? WHERE knit_roll_id = ?`,
            [status, grade, JSON.stringify(defects), length, length === Number(roll.length_m) ? roll.length_source : 'measured', text(body.inspected_by, 100) || actor.username, text(body.notes, 500), thanId, rollId]);
        await audit(conn, orgId, actor, 'roll.inspect', order, { roll_code: roll.roll_code, status, grade, points_per_100: score });
        return { roll_code: roll.roll_code, grade, points_per_100: score, than_id: thanId };
    });
    invalidatePortalCaches(orgId);
    return result;
}

export async function addCost(pool, orgId, orderId, body, actor) {
    const type = oneOf(body.cost_type, ['labor', 'overhead', 'power', 'other'], 'Cost type');
    const amount = number(body.amount, 'Amount', { above: true });
    return withTransaction(pool, async (conn) => {
        const order = await lockOrder(conn, orgId, orderId);
        if (order.status === 'cancelled') throw new DomainError('This order is cancelled', 409);
        await conn.query('INSERT INTO knitting_costs (organization_id, knitting_order_id, cost_type, amount, description, incurred_date) VALUES (?, ?, ?, ?, ?, ?)',
            [orgId, orderId, type, amount, text(body.description, 255), day(body.incurred_date, 'Date')]);
        await audit(conn, orgId, actor, 'cost.add', order, { type, amount });
        return {};
    });
}

export async function closeOrder(pool, orgId, orderId, body, actor) {
    const target = oneOf(body.status, ['completed', 'cancelled'], 'Status');
    const result = await withTransaction(pool, async (conn) => {
        const order = await lockOrder(conn, orgId, orderId);
        mustBeOpen(order);
        if (target === 'cancelled') {
            const net = (await netYarnByLot(conn, orgId, 'knitting_order_id', orderId)).reduce((s, l) => s + Number(l.net), 0);
            if (net > 0 || Number(order.produced_kg) > 0) throw new DomainError('Return the yarn first. An order with rolls can only be completed', 409, 'ORDER_HAS_WORK');
        } else {
            if (Number(order.produced_kg) <= 0) throw new DomainError('No rolls have been received yet', 409, 'NO_PRODUCTION_RECORDED');
            const [{ n }] = await conn.query("SELECT COUNT(*) AS n FROM knitting_rolls WHERE organization_id = ? AND knitting_order_id = ? AND inspection_status IN ('uninspected','hold')", [orgId, orderId]);
            if (Number(n) > 0) throw new DomainError(`${n} roll(s) still need a quality decision`, 409, 'ROLLS_OPEN');
        }
        await conn.query('UPDATE knitting_orders SET status = ?, completed_at = NOW() WHERE knitting_order_id = ?', [target, orderId]);
        if (target === 'completed') {
            // Restate stock at the real yarn use and all costs booked on the order.
            const { cost_per_kg: perKg } = await costPerKg(conn, orgId, { ...order, status: target });
            await conn.query(
                `UPDATE thans t JOIN knitting_rolls r ON r.than_id = t.than_id AND r.organization_id = t.organization_id
                 SET t.cost_per_meter = ROUND(? * r.weight_kg / r.length_m, 2) WHERE t.organization_id = ? AND r.knitting_order_id = ? AND t.remaining_stock > 0`, [perKg, orgId, orderId]);
        }
        await audit(conn, orgId, actor, `order.${target}`, order);
        return { status: target };
    });
    invalidatePortalCaches(orgId);
    return result;
}

const LIST_SQL = `
    SELECT o.knitting_order_id, o.order_number, o.status, o.priority, o.planned_kg, o.produced_kg, o.made_by, o.job_rate, o.allowed_loss_pct, o.selling_price_per_meter, o.notes,
           DATE_FORMAT(o.due_date, '%Y-%m-%d') AS due_date, (o.due_date < CURDATE() AND o.status IN ('planned','running')) AS is_late, o.created_at,
           o.fabric_id, f.fabric_code, f.fabric_name, f.structure, f.gsm, f.dia_inches, f.gauge, f.loss_pct, f.open_width_inches, o.machine_id, m.machine_code, s.supplier_name, c.customer_name,
           COALESCE((SELECT SUM(IF(y.movement_type = 'issue', y.quantity, IF(y.movement_type = 'return', -y.quantity, 0))) FROM yarn_movements y WHERE y.organization_id = o.organization_id AND y.knitting_order_id = o.knitting_order_id), 0) AS yarn_kg,
           COALESCE((SELECT SUM(r.weight_kg) FROM knitting_rolls r WHERE r.organization_id = o.organization_id AND r.knitting_order_id = o.knitting_order_id AND r.inspection_status = 'accepted'), 0) AS passed_kg
    FROM knitting_orders o
    JOIN knitting_fabrics f ON f.fabric_id = o.fabric_id AND f.organization_id = o.organization_id
    LEFT JOIN knitting_machines m ON m.machine_id = o.machine_id AND m.organization_id = o.organization_id
    LEFT JOIN suppliers s ON s.supplier_id = o.supplier_id AND s.organization_id = o.organization_id
    LEFT JOIN customers c ON c.customer_id = o.customer_id AND c.organization_id = o.organization_id
    WHERE o.organization_id = ?`;

export const listOrders = (db, orgId) => db.query(
    `${LIST_SQL} ORDER BY FIELD(o.status, 'running','planned','completed','cancelled'), o.due_date IS NULL, o.due_date, o.knitting_order_id DESC LIMIT 1000`, [orgId]);

const readRoll = (r) => ({ ...r, defects: typeof r.defects_json === 'string' ? JSON.parse(r.defects_json) : r.defects_json || [], defects_json: undefined });

export async function getOrder(pool, orgId, orderId) {
    const [order] = await pool.query(`${LIST_SQL} AND o.knitting_order_id = ?`, [orgId, orderId]);
    if (!order) throw new DomainError('Knitting order not found', 404);
    const [yarns, lots, shifts, rolls, costs, cost] = await Promise.all([
        pool.query(
            `SELECT y.yarn_spec_id, y.share_pct, s.spec_code, s.yarn_name, s.yarn_count FROM knitting_fabric_yarns y
             JOIN yarn_specs s ON s.yarn_spec_id = y.yarn_spec_id AND s.organization_id = y.organization_id WHERE y.fabric_id = ? AND y.organization_id = ? ORDER BY y.share_pct DESC`, [order.fabric_id, orgId]),
        netYarnByLot(pool, orgId, 'knitting_order_id', orderId),
        pool.query(
            `SELECT e.knit_shift_id, e.shift_name, e.operator_name, e.produced_kg, e.waste_kg, e.shift_minutes, e.downtime_minutes, e.efficiency_pct, e.wage_run_id, e.notes,
                    DATE_FORMAT(e.report_date, '%Y-%m-%d') AS report_date, m.machine_code FROM knitting_shift_entries e
             JOIN knitting_machines m ON m.machine_id = e.machine_id AND m.organization_id = e.organization_id
             WHERE e.organization_id = ? AND e.knitting_order_id = ? ORDER BY e.report_date DESC, e.knit_shift_id DESC`, [orgId, orderId]),
        listRolls(pool, orgId, { order_id: orderId }),
        pool.query("SELECT cost_id, cost_type, amount, description, DATE_FORMAT(incurred_date, '%Y-%m-%d') AS incurred_date FROM knitting_costs WHERE organization_id = ? AND knitting_order_id = ? ORDER BY cost_id DESC", [orgId, orderId]),
        costPerKg(pool, orgId, order),
    ]);
    const factor = 1 + Number(order.loss_pct) / 100;
    return {
        order, lots, shifts, rolls, costs, cost,
        yarns: yarns.map((y) => ({
            ...y, needed_kg: round((Number(order.planned_kg) * factor * Number(y.share_pct)) / 100, 3),
            on_order_kg: round(lots.filter((l) => l.yarn_spec_id === y.yarn_spec_id).reduce((s, l) => s + Number(l.net), 0), 3),
        })),
    };
}

export async function listRolls(db, orgId, query = {}) {
    const orderId = optionalId(query.order_id, 'order');
    const rows = await db.query(
        `SELECT r.*, o.order_number, f.fabric_code, f.fabric_name, f.open_width_inches, m.machine_code, t.remaining_stock
         FROM knitting_rolls r
         JOIN knitting_orders o ON o.knitting_order_id = r.knitting_order_id AND o.organization_id = r.organization_id
         JOIN knitting_fabrics f ON f.fabric_id = o.fabric_id AND f.organization_id = o.organization_id
         LEFT JOIN knitting_machines m ON m.machine_id = r.machine_id AND m.organization_id = r.organization_id
         LEFT JOIN thans t ON t.than_id = r.than_id AND t.organization_id = r.organization_id
         WHERE r.organization_id = ? ${orderId ? 'AND r.knitting_order_id = ?' : ''} ORDER BY r.knit_roll_id DESC LIMIT 1000`, orderId ? [orgId, orderId] : [orgId]);
    return rows.map(readRoll);
}

/** Each machine with its queue, and when it should be free. */
export async function getMachineBoard(db, orgId) {
    const [machines, orders, fabrics, recent, jobs] = await Promise.all([
        listMachines(db, orgId), listOrders(db, orgId), listFabrics(db, orgId),
        db.query('SELECT machine_id, AVG(efficiency_pct) AS efficiency, SUM(produced_kg) / COUNT(DISTINCT report_date) AS kg_per_day FROM knitting_shift_entries WHERE organization_id = ? AND report_date >= CURDATE() - INTERVAL 7 DAY GROUP BY machine_id', [orgId]),
        db.query('SELECT job_id, machine_id, kind, started_at FROM machine_jobs WHERE organization_id = ? AND machine_id IS NOT NULL AND finished_at IS NULL', [orgId]),
    ]);
    const open = orders.filter((o) => ['planned', 'running'].includes(o.status) && o.made_by === 'own');
    const board = machines.map((m) => {
        let days = 0;
        const week = recent.find((r) => r.machine_id === m.machine_id);
        const queue = open.filter((o) => o.machine_id === m.machine_id).map((o) => {
            const perHour = fabricKgPerHour(m, fabrics.find((f) => f.fabric_id === o.fabric_id));
            // What the machine really made last week beats its rated speed.
            const perDay = Number(week?.kg_per_day) || (perHour ? perHour * 24 * (Number(m.target_efficiency_pct) / 100) : null);
            const left = Math.max(0, round(Number(o.planned_kg) - Number(o.produced_kg), 3));
            if (days !== null) days = perDay ? days + left / perDay : null;
            return { ...o, left_kg: left, kg_per_day: perDay ? round(perDay, 1) : null, done_on: days === null ? null : new Date(Date.now() + days * 864e5).toISOString().slice(0, 10) };
        });
        const job = jobs.find((j) => j.machine_id === m.machine_id) || null;
        return {
            ...m, queue, job, state: m.status === 'inactive' ? 'off' : m.status === 'maintenance' ? 'stopped' : queue.some((o) => o.status === 'running') ? 'running' : queue.length ? 'planned' : 'free',
            efficiency_7d: week?.efficiency == null ? null : round(Number(week.efficiency), 1), kg_per_day_7d: week ? round(Number(week.kg_per_day), 1) : null,
            free_on: queue.length ? queue.at(-1).done_on : null,
        };
    });
    return { machines: board, unassigned: open.filter((o) => !o.machine_id) };
}

const GROUPS = {
    machine: 'm.machine_code', worker: 'COALESCE(w.worker_name, e.operator_name)', fabric: 'f.fabric_code', shift: 'e.shift_name', day: "DATE_FORMAT(e.report_date, '%Y-%m-%d')",
};

export async function getReport(db, orgId, query) {
    const range = period(query, 30);
    const by = oneOf(query.by, Object.keys(GROUPS), 'Group', 'machine');
    const [rows, stops, defects] = await Promise.all([
        db.query(
            `SELECT ${GROUPS[by]} AS label, SUM(e.produced_kg) AS produced, SUM(e.waste_kg) AS waste, COUNT(*) AS shifts, SUM(e.downtime_minutes) AS stopped_minutes, SUM(e.shift_minutes) AS shift_minutes,
                    SUM(e.efficiency_pct * e.shift_minutes) / NULLIF(SUM(IF(e.efficiency_pct IS NULL, 0, e.shift_minutes)), 0) AS efficiency
             FROM knitting_shift_entries e
             JOIN knitting_machines m ON m.machine_id = e.machine_id AND m.organization_id = e.organization_id
             JOIN knitting_orders o ON o.knitting_order_id = e.knitting_order_id AND o.organization_id = e.organization_id
             JOIN knitting_fabrics f ON f.fabric_id = o.fabric_id AND f.organization_id = o.organization_id
             LEFT JOIN mill_workers w ON w.worker_id = e.worker_id AND w.organization_id = e.organization_id
             WHERE e.organization_id = ? AND e.report_date BETWEEN ? AND ? GROUP BY label ORDER BY ${by === 'day' ? 'label' : 'efficiency'}`, [orgId, range.from, range.to]),
        db.query(
            `SELECT s.reason, SUM(s.stop_count) AS stops, SUM(s.minutes) AS minutes FROM machine_stops s
             JOIN knitting_shift_entries e ON e.knit_shift_id = s.knit_shift_id AND e.organization_id = s.organization_id
             WHERE s.organization_id = ? AND e.report_date BETWEEN ? AND ? GROUP BY s.reason ORDER BY minutes DESC, stops DESC`, [orgId, range.from, range.to]),
        db.query("SELECT defects_json FROM knitting_rolls WHERE organization_id = ? AND DATE(inspected_at) BETWEEN ? AND ?", [orgId, range.from, range.to]),
    ]);
    const tally = new Map();
    for (const d of defects.map(readRoll).flatMap((r) => r.defects)) tally.set(d.name, (tally.get(d.name) || 0) + d.count);
    return { ...range, by, unit: 'kg', rows, stops, defects: [...tally].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count) };
}
