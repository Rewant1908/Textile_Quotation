// Weavers and knitters, and piece wages worked out from the shift log.
// A shift line can only ever be paid once: posting a wage run stamps it.

import { WeavingError as DomainError, withTransaction } from '../weaving/weavingCommon.js';
import { recordAudit } from '../auditService.js';
import { requiredText, text, oneOf, optionalId, period, unique } from './inputs.js';
import { picksInMeters, round } from './textileMath.js';
import { METERS_PER_YARD } from '../units.js';

const DEPARTMENTS = ['weaving', 'knitting'];

export const listWorkers = (db, orgId, department) => db.query(
    `SELECT worker_id, worker_name, phone, department, is_active FROM mill_workers
     WHERE organization_id = ? ${department ? "AND department IN (?, 'both')" : ''} ORDER BY is_active DESC, worker_name`,
    department ? [orgId, department] : [orgId]);

export async function saveWorker(db, orgId, body, workerId = null) {
    const row = [requiredText(body.worker_name, 'Name', 100), text(body.phone, 30),
        oneOf(body.department, [...DEPARTMENTS, 'both'], 'Department', 'weaving'), body.is_active === false ? 0 : 1];
    const dup = `A worker named "${row[0]}" already exists`;
    if (workerId) {
        const r = await unique(db.query('UPDATE mill_workers SET worker_name = ?, phone = ?, department = ?, is_active = ? WHERE worker_id = ? AND organization_id = ?', [...row, workerId, orgId]), dup);
        if (!r.affectedRows) throw new DomainError('Worker not found', 404);
        return { worker_id: workerId };
    }
    const r = await unique(db.query('INSERT INTO mill_workers (worker_name, phone, department, is_active, organization_id) VALUES (?, ?, ?, ?, ?)', [...row, orgId]), dup);
    return { worker_id: Number(r.insertId) };
}

/** Resolves who worked the shift: a chosen worker, or a typed name (phone screens use the login name). */
export async function readOperator(db, orgId, body, actor) {
    const workerId = optionalId(body.worker_id, 'worker');
    if (!workerId) return { worker_id: null, operator_name: requiredText(body.operator_name || actor.username, 'Worker', 100) };
    const [w] = await db.query('SELECT worker_name FROM mill_workers WHERE worker_id = ? AND organization_id = ?', [workerId, orgId]);
    if (!w) throw new DomainError('Worker not found', 404);
    return { worker_id: workerId, operator_name: w.worker_name };
}

function shiftLines(db, orgId, department, { from, to }, lock = '') {
    return department === 'weaving'
        ? db.query(
            `SELECT e.shift_entry_id AS id, e.production_order_id AS order_id, o.order_number, e.worker_id, COALESCE(w.worker_name, e.operator_name) AS worker,
                    e.produced_qty, e.unit, e.picks, c.construction_code AS fabric, c.ppi, c.wage_basis, c.wage_rate
             FROM weaving_shift_entries e
             JOIN weaving_production_orders o ON o.production_order_id = e.production_order_id AND o.organization_id = e.organization_id
             JOIN fabric_constructions c ON c.construction_id = o.construction_id AND c.organization_id = o.organization_id
             LEFT JOIN mill_workers w ON w.worker_id = e.worker_id AND w.organization_id = e.organization_id
             WHERE e.organization_id = ? AND e.report_date BETWEEN ? AND ? AND e.wage_run_id IS NULL ORDER BY worker ${lock}`, [orgId, from, to])
        : db.query(
            `SELECT e.knit_shift_id AS id, e.knitting_order_id AS order_id, o.order_number, e.worker_id, COALESCE(w.worker_name, e.operator_name) AS worker,
                    e.produced_kg AS produced_qty, 'kg' AS unit, f.fabric_code AS fabric, 'kg' AS wage_basis, f.wage_rate
             FROM knitting_shift_entries e
             JOIN knitting_orders o ON o.knitting_order_id = e.knitting_order_id AND o.organization_id = e.organization_id
             JOIN knitting_fabrics f ON f.fabric_id = o.fabric_id AND f.organization_id = o.organization_id
             LEFT JOIN mill_workers w ON w.worker_id = e.worker_id AND w.organization_id = e.organization_id
             WHERE e.organization_id = ? AND e.report_date BETWEEN ? AND ? AND e.wage_run_id IS NULL ORDER BY worker ${lock}`, [orgId, from, to]);
}

function pay(line) {
    const made = Number(line.produced_qty);
    const meters = line.unit === 'yard' ? made * METERS_PER_YARD : made;
    let qty = line.unit === 'kg' ? made : meters;
    if (line.wage_basis === 'thousand_picks') {
        qty = (line.picks != null ? Number(line.picks) : line.ppi ? picksInMeters(meters, line.ppi) : 0) / 1000;
    }
    return { qty, amount: line.wage_rate === null ? null : round(qty * Number(line.wage_rate), 2) };
}

function summarise(rows) {
    const workers = new Map();
    for (const row of rows) {
        const { qty, amount } = pay(row);
        const w = workers.get(row.worker) || { worker: row.worker, shifts: 0, amount: 0, items: new Map(), missing_rate: [] };
        w.shifts += 1;
        w.amount = round(w.amount + (amount || 0), 2);
        const item = w.items.get(row.fabric) || { fabric: row.fabric, basis: row.wage_basis, rate: row.wage_rate === null ? null : Number(row.wage_rate), qty: 0, amount: 0 };
        item.qty = round(item.qty + qty, 3);
        item.amount = round(item.amount + (amount || 0), 2);
        w.items.set(row.fabric, item);
        if (amount === null && !w.missing_rate.includes(row.fabric)) w.missing_rate.push(row.fabric);
        workers.set(row.worker, w);
    }
    const lines = [...workers.values()].map((w) => ({ ...w, items: [...w.items.values()] }));
    return { lines, total: round(lines.reduce((s, l) => s + l.amount, 0), 2), missing_rate: [...new Set(lines.flatMap((l) => l.missing_rate))] };
}

export async function previewWages(db, orgId, query) {
    const department = oneOf(query.department, DEPARTMENTS, 'Department');
    const range = period(query, 7);
    const runs = await db.query(
        `SELECT wage_run_id, DATE_FORMAT(date_from, '%Y-%m-%d') AS date_from, DATE_FORMAT(date_to, '%Y-%m-%d') AS date_to, total_amount, lines_json, created_by, created_at
         FROM mill_wage_runs WHERE organization_id = ? AND department = ? ORDER BY wage_run_id DESC LIMIT 50`, [orgId, department]);
    return {
        ...range, ...summarise(await shiftLines(db, orgId, department, range)),
        runs: runs.map(({ lines_json: l, ...r }) => ({ ...r, lines: typeof l === 'string' ? JSON.parse(l) : l })),
    };
}

/** Closes the period: stamps the shifts and charges the wages to each order as labour. */
export async function postWages(pool, orgId, body, actor) {
    const department = oneOf(body.department, DEPARTMENTS, 'Department');
    const range = period(body, 7);
    return withTransaction(pool, async (conn) => {
        const rows = await shiftLines(conn, orgId, department, range, 'FOR UPDATE');
        const sum = summarise(rows);
        if (!rows.length) throw new DomainError('No unpaid shifts in this period', 409);
        if (sum.missing_rate.length) throw new DomainError(`Set a wage rate first for: ${sum.missing_rate.join(', ')}`, 409, 'RATE_MISSING');
        const run = await conn.query(
            'INSERT INTO mill_wage_runs (organization_id, department, date_from, date_to, total_amount, lines_json, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [orgId, department, range.from, range.to, sum.total, JSON.stringify(sum.lines), actor.username]);
        const runId = Number(run.insertId);
        const weaving = department === 'weaving';
        await conn.query(`UPDATE ${weaving ? 'weaving_shift_entries' : 'knitting_shift_entries'} SET wage_run_id = ? WHERE organization_id = ? AND ${weaving ? 'shift_entry_id' : 'knit_shift_id'} IN (?)`,
            [runId, orgId, rows.map((r) => r.id)]);
        const byOrder = new Map();
        for (const r of rows) byOrder.set(r.order_id, round((byOrder.get(r.order_id) || 0) + pay(r).amount, 2));
        for (const [orderId, amount] of byOrder) {
            if (!amount) continue;
            await conn.query(weaving
                ? "INSERT INTO weaving_cost_entries (organization_id, production_order_id, cost_type, amount, description, incurred_date, recorded_by) VALUES (?, ?, 'labor', ?, ?, ?, ?)"
                : "INSERT INTO knitting_costs (organization_id, knitting_order_id, cost_type, amount, description, incurred_date) VALUES (?, ?, 'labor', ?, ?, ?)",
            [orgId, orderId, amount, `Piece wages, run #${runId}`, range.to, ...(weaving ? [actor.user_id || null] : [])]);
        }
        await recordAudit(conn, { orgId, userId: actor.user_id, username: actor.username, ipAddress: actor.ipAddress, action: 'wages.post', resourceType: 'wage_run', resourceId: runId, details: { department, ...range, total: sum.total } });
        return { wage_run_id: runId, total: sum.total };
    });
}
