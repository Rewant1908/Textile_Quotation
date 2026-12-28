// Breakdowns, servicing and changeovers for looms and knitting machines, plus the stop reasons used on shift logs.

import { WeavingError as DomainError, withTransaction } from '../weaving/weavingCommon.js';
import { number, oneOf, text, optionalId, period } from './inputs.js';

export const STOP_REASONS = Object.freeze({
    weaving: ['warp_break', 'weft_break', 'beam_change', 'mechanical', 'electrical', 'no_yarn', 'no_power', 'no_worker', 'other'],
    knitting: ['yarn_break', 'needle_break', 'lycra_slip', 'fabric_fault', 'adjustment', 'mechanical', 'electrical', 'no_yarn', 'no_power', 'no_worker', 'other'],
});

const KINDS = { loom: ['breakdown', 'service'], knitting: ['breakdown', 'service', 'needle_change', 'sinker_change'] };
const TARGET = {
    loom: { table: 'weaving_looms', key: 'loom_id', code: 'loom_code' },
    knitting: { table: 'knitting_machines', key: 'machine_id', code: 'machine_code' },
};

/** Validates stop rows and returns them with the total minutes lost. */
export function readStops(raw, department, shiftMinutes) {
    const stops = (Array.isArray(raw) ? raw : []).filter((s) => s && s.reason).map((s) => ({
        reason: oneOf(s.reason, STOP_REASONS[department], 'Stop reason'),
        count: number(s.count, 'Number of stops', { min: 1, max: 9999, whole: true, fallback: 1 }),
        minutes: number(s.minutes, 'Minutes stopped', { max: 1440, whole: true, fallback: 0 }),
    }));
    const minutes = stops.reduce((sum, s) => sum + s.minutes, 0);
    if (minutes > shiftMinutes) throw new DomainError(`Stops add up to ${minutes} minutes but the shift is ${shiftMinutes}`, 400);
    return { stops, minutes };
}

export async function saveStops(conn, orgId, column, shiftId, stops) {
    if (!stops.length) return;
    await conn.batch(`INSERT INTO machine_stops (organization_id, ${column}, reason, stop_count, minutes) VALUES (?, ?, ?, ?, ?)`,
        stops.map((s) => [orgId, shiftId, s.reason, s.count, s.minutes]));
}

export async function startJob(pool, orgId, body) {
    const type = oneOf(body.machine_type, ['loom', 'knitting'], 'Machine type');
    const t = TARGET[type];
    const kind = oneOf(body.kind, KINDS[type], 'Work');
    const machineId = optionalId(body.machine_id, 'machine');
    return withTransaction(pool, async (conn) => {
        const [m] = await conn.query(`SELECT * FROM ${t.table} WHERE ${t.key} = ? AND organization_id = ? FOR UPDATE`, [machineId, orgId]);
        if (!m) throw new DomainError('Machine not found', 404);
        const [open] = await conn.query(`SELECT kind FROM machine_jobs WHERE organization_id = ? AND ${t.key} = ? AND finished_at IS NULL`, [orgId, machineId]);
        if (open) throw new DomainError(`${m[t.code]} already has an open ${open.kind.replace('_', ' ')}`, 409, 'JOB_OPEN');
        const r = await conn.query(
            `INSERT INTO machine_jobs (organization_id, ${t.key}, kind, started_at, done_by, notes) VALUES (?, ?, ?, NOW(), ?, ?)`,
            [orgId, machineId, kind, text(body.done_by, 100), text(body.notes, 500)]);
        await conn.query(`UPDATE ${t.table} SET status = 'maintenance' WHERE ${t.key} = ?`, [machineId]);
        return { job_id: Number(r.insertId) };
    });
}

export async function finishJob(pool, orgId, jobId, body) {
    const cost = number(body.cost, 'Cost', { fallback: 0 });
    const parts = number(body.parts_qty, 'Parts changed', { whole: true, fallback: null });
    return withTransaction(pool, async (conn) => {
        const [job] = await conn.query('SELECT * FROM machine_jobs WHERE job_id = ? AND organization_id = ? FOR UPDATE', [jobId, orgId]);
        if (!job) throw new DomainError('Job not found', 404);
        if (job.finished_at) throw new DomainError('This job is already finished', 409);
        await conn.query('UPDATE machine_jobs SET finished_at = NOW(), cost = ?, parts_qty = ?, done_by = COALESCE(?, done_by), notes = COALESCE(?, notes) WHERE job_id = ?',
            [cost, parts, text(body.done_by, 100), text(body.notes, 500), jobId]);
        const t = job.loom_id ? TARGET.loom : TARGET.knitting;
        await conn.query(`UPDATE ${t.table} SET status = 'active' WHERE ${t.key} = ? AND organization_id = ? AND status = 'maintenance'`, [job[t.key], orgId]);
        return { job_id: jobId };
    });
}

/** Open and recent jobs, and which machines are due for service. */
export async function getUpkeep(db, orgId, type, query) {
    const kindOf = oneOf(type, ['loom', 'knitting'], 'Machine type');
    const t = TARGET[kindOf];
    const { from, to } = period(query, 90);
    const [jobs, machines] = await Promise.all([
        db.query(
            `SELECT j.job_id, j.kind, j.started_at, j.finished_at, j.done_by, j.parts_qty, j.cost, j.notes, m.${t.code} AS machine_code,
                    TIMESTAMPDIFF(MINUTE, j.started_at, COALESCE(j.finished_at, NOW())) AS minutes
             FROM machine_jobs j JOIN ${t.table} m ON m.${t.key} = j.${t.key} AND m.organization_id = j.organization_id
             WHERE j.organization_id = ? AND (j.finished_at IS NULL OR DATE(j.started_at) BETWEEN ? AND ?) ORDER BY j.finished_at IS NULL DESC, j.job_id DESC LIMIT 500`,
            [orgId, from, to]),
        db.query(
            `SELECT m.${t.key} AS machine_id, m.${t.code} AS machine_code, m.status, m.service_every_days,
                    DATE_FORMAT(MAX(j.finished_at), '%Y-%m-%d') AS last_service,
                    DATE_FORMAT(DATE_ADD(COALESCE(MAX(j.finished_at), m.created_at), INTERVAL m.service_every_days DAY), '%Y-%m-%d') AS next_service,
                    DATEDIFF(DATE_ADD(COALESCE(MAX(j.finished_at), m.created_at), INTERVAL m.service_every_days DAY), CURDATE()) AS days_left,
                    (SELECT COUNT(*) FROM machine_jobs b WHERE b.organization_id = m.organization_id AND b.${t.key} = m.${t.key} AND b.kind = 'breakdown'
                        AND DATE(b.started_at) BETWEEN ? AND ?) AS breakdowns
             FROM ${t.table} m LEFT JOIN machine_jobs j ON j.${t.key} = m.${t.key} AND j.organization_id = m.organization_id AND j.kind = 'service' AND j.finished_at IS NOT NULL
             WHERE m.organization_id = ? AND m.status <> 'inactive' GROUP BY m.${t.key} ORDER BY m.${t.code}`,
            [from, to, orgId]),
    ]);
    machines.sort((a, b) => (a.days_left ?? 1e9) - (b.days_left ?? 1e9));
    return { jobs, machines, kinds: KINDS[kindOf] };
}

/** The shift log of one department, with the stops written on each line. */
export async function listShifts(db, orgId, department, query) {
    const weaving = oneOf(department, ['weaving', 'knitting'], 'Department') === 'weaving';
    const { from, to } = period(query, 14);
    const key = weaving ? 'shift_entry_id' : 'knit_shift_id';
    const [rows, stops] = await Promise.all([
        db.query(weaving
            ? `SELECT e.shift_entry_id AS id, DATE_FORMAT(e.report_date, '%Y-%m-%d') AS report_date, e.shift_name, e.operator_name, e.produced_qty, e.unit, e.picks, e.waste_qty,
                      e.shift_minutes, e.downtime_minutes, e.downtime_reason, e.efficiency_pct, e.wage_run_id, e.entry_type, e.corrects_entry_id, e.notes,
                      e.production_order_id AS order_id, e.loom_id AS machine_id, l.loom_code AS machine_code, o.order_number, c.construction_name AS fabric
               FROM weaving_shift_entries e
               JOIN weaving_looms l ON l.loom_id = e.loom_id AND l.organization_id = e.organization_id
               JOIN weaving_production_orders o ON o.production_order_id = e.production_order_id AND o.organization_id = e.organization_id
               JOIN fabric_constructions c ON c.construction_id = o.construction_id AND c.organization_id = o.organization_id
               WHERE e.organization_id = ? AND e.report_date BETWEEN ? AND ? ORDER BY e.report_date DESC, e.shift_entry_id DESC LIMIT 2000`
            : `SELECT e.knit_shift_id AS id, DATE_FORMAT(e.report_date, '%Y-%m-%d') AS report_date, e.shift_name, e.operator_name, e.produced_kg AS produced_qty, 'kg' AS unit, e.waste_kg AS waste_qty,
                      e.shift_minutes, e.downtime_minutes, e.efficiency_pct, e.wage_run_id, 'production' AS entry_type, e.notes,
                      e.knitting_order_id AS order_id, e.machine_id, m.machine_code, o.order_number, f.fabric_name AS fabric
               FROM knitting_shift_entries e
               JOIN knitting_machines m ON m.machine_id = e.machine_id AND m.organization_id = e.organization_id
               JOIN knitting_orders o ON o.knitting_order_id = e.knitting_order_id AND o.organization_id = e.organization_id
               JOIN knitting_fabrics f ON f.fabric_id = o.fabric_id AND f.organization_id = o.organization_id
               WHERE e.organization_id = ? AND e.report_date BETWEEN ? AND ? ORDER BY e.report_date DESC, e.knit_shift_id DESC LIMIT 2000`, [orgId, from, to]),
        db.query(
            `SELECT s.${key} AS shift_id, s.reason, s.stop_count, s.minutes FROM machine_stops s
             JOIN ${weaving ? 'weaving_shift_entries' : 'knitting_shift_entries'} e ON e.${key} = s.${key} AND e.organization_id = s.organization_id
             WHERE s.organization_id = ? AND e.report_date BETWEEN ? AND ?`, [orgId, from, to]),
    ]);
    const byShift = Map.groupBy(stops, (s) => s.shift_id);
    return { from, to, rows: rows.map((r) => ({ ...r, stops: byShift.get(r.id) || [] })) };
}
