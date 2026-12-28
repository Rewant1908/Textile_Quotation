// The loom shed: what each loom is doing, mounting beams, order progress by stage, and efficiency reports.

import { WeavingError as DomainError, withTransaction } from './weavingCommon.js';
import { assertLoomAssignable } from './weavingProductionService.js';
import { recordAudit } from '../auditService.js';
import { id, number, oneOf, text, period } from '../mill/inputs.js';
import { loomMetersPerMinute, round } from '../mill/textileMath.js';
import { METERS_PER_YARD, sqlMeters } from '../units.js';

const OPEN = "('planned','released','in_progress','partially_produced')";

export async function getLoomBoard(db, orgId) {
    const [looms, beams, recent, jobs] = await Promise.all([
        db.query('SELECT loom_id, loom_code, loom_name, loom_type, rpm, reed_space_inches, location, status, target_efficiency_pct, service_every_days FROM weaving_looms WHERE organization_id = ? ORDER BY loom_code', [orgId]),
        db.query(
            `SELECT l.loom_id, o.production_order_id, o.order_number, o.status AS order_status, o.unit, o.planned_qty, o.produced_qty, DATE_FORMAT(o.due_date, '%Y-%m-%d') AS due_date,
                    c.construction_code, c.construction_name, c.ppi, c.warp_crimp_pct, b.beam_id, b.beam_code, b.planned_length, b.actual_length
             FROM weaving_looms l
             LEFT JOIN weaving_beams b ON b.loom_id = l.loom_id AND b.organization_id = l.organization_id AND b.status = 'in_use'
             JOIN weaving_production_orders o ON o.organization_id = l.organization_id AND o.status IN ${OPEN}
                AND o.production_order_id = COALESCE(b.production_order_id, (SELECT x.production_order_id FROM weaving_production_orders x
                    WHERE x.organization_id = l.organization_id AND x.loom_id = l.loom_id AND x.status IN ${OPEN} LIMIT 1))
             JOIN fabric_constructions c ON c.construction_id = o.construction_id AND c.organization_id = o.organization_id
             WHERE l.organization_id = ? ORDER BY b.beam_id`, [orgId]),
        db.query(
            `SELECT loom_id, SUM(${sqlMeters('produced_qty', 'unit')}) AS meters, COUNT(DISTINCT report_date) AS days, AVG(efficiency_pct) AS efficiency,
                    DATE_FORMAT(MAX(report_date), '%Y-%m-%d') AS last_day
             FROM weaving_shift_entries WHERE organization_id = ? AND report_date >= CURDATE() - INTERVAL 7 DAY AND entry_type = 'production' GROUP BY loom_id`, [orgId]),
        db.query('SELECT job_id, loom_id, kind, started_at FROM machine_jobs WHERE organization_id = ? AND loom_id IS NOT NULL AND finished_at IS NULL', [orgId]),
    ]);
    const at = (rows, loomId) => rows.find((r) => r.loom_id === loomId) || null;
    return looms.map((l) => {
        const job = at(jobs, l.loom_id);
        const run = at(beams, l.loom_id);
        const week = at(recent, l.loom_id);
        const toM = run?.unit === 'yard' ? METERS_PER_YARD : 1;
        // Warp is longer than the cloth it makes, by the warp crimp.
        const beamCloth = run?.beam_id ? (Number(run.planned_length) * toM) / (1 + Number(run.warp_crimp_pct) / 100) : null;
        const left = beamCloth === null ? null : Math.max(0, round(beamCloth - Number(run.actual_length) * toM, 1));
        const perDay = week && Number(week.meters) > 0
            ? Number(week.meters) / Number(week.days)
            : l.rpm && run?.ppi ? loomMetersPerMinute(l.rpm, run.ppi) * 1440 * (Number(l.target_efficiency_pct) / 100) : null;
        const daysLeft = left !== null && perDay ? left / perDay : null;
        return {
            ...l, run, job,
            state: l.status === 'inactive' ? 'off' : l.status === 'maintenance' ? 'stopped' : run?.beam_id ? 'running' : run ? 'needs_beam' : 'free',
            efficiency_7d: week?.efficiency == null ? null : round(Number(week.efficiency), 1),
            meters_per_day: perDay ? round(perDay, 1) : null, last_entry: week?.last_day || null,
            beam_cloth_meters: beamCloth === null ? null : round(beamCloth, 1), meters_left: left,
            beam_out_on: daysLeft === null ? null : new Date(Date.now() + daysLeft * 864e5).toISOString().slice(0, 10),
        };
    });
}

/** Puts a ready beam on a loom. The finished beam comes off, and the changeover is logged. */
export async function mountBeam(pool, orgId, loomId, body, actor) {
    const beamId = id(body.beam_id, 'beam');
    const kind = oneOf(body.kind, ['knotting', 'gaiting'], 'Changeover', 'knotting');
    const minutes = number(body.minutes, 'Minutes taken', { max: 10000, whole: true, fallback: 0 });
    return withTransaction(pool, async (conn) => {
        const [beam] = await conn.query('SELECT * FROM weaving_beams WHERE beam_id = ? AND organization_id = ? FOR UPDATE', [beamId, orgId]);
        if (!beam) throw new DomainError('Beam not found', 404);
        if (!['prepared', 'assigned'].includes(beam.status)) throw new DomainError(`Beam ${beam.beam_code} is ${beam.status.replace('_', ' ')}`, 409, 'BEAM_NOT_READY');
        if (beam.loom_id && beam.loom_id !== loomId) throw new DomainError(`Beam ${beam.beam_code} is reserved for another loom`, 409, 'BEAM_LOOM_MISMATCH');
        if (!beam.production_order_id) throw new DomainError(`Beam ${beam.beam_code} is not linked to an order`, 409);
        const [order] = await conn.query('SELECT production_order_id, order_number, status, loom_id FROM weaving_production_orders WHERE production_order_id = ? AND organization_id = ? FOR UPDATE', [beam.production_order_id, orgId]);
        if (['draft', 'completed', 'cancelled'].includes(order.status)) throw new DomainError(`Order ${order.order_number} is ${order.status}`, 409, 'ORDER_NOT_OPEN');
        await assertLoomAssignable(conn, orgId, loomId, order.production_order_id);
        await conn.query("UPDATE weaving_beams SET status = 'completed' WHERE organization_id = ? AND loom_id = ? AND status = 'in_use'", [orgId, loomId]);
        await conn.query("UPDATE weaving_beams SET status = 'in_use', loom_id = ? WHERE beam_id = ?", [loomId, beamId]);
        await conn.query(
            `UPDATE weaving_production_orders SET loom_id = COALESCE(loom_id, ?), released_at = COALESCE(released_at, NOW()),
                    status = IF(status = 'planned', 'released', status) WHERE production_order_id = ?`, [loomId, order.production_order_id]);
        await conn.query(
            'INSERT INTO machine_jobs (organization_id, loom_id, kind, beam_id, started_at, finished_at, done_by) VALUES (?, ?, ?, ?, NOW() - INTERVAL ? MINUTE, NOW(), ?)',
            [orgId, loomId, kind, beamId, minutes, text(body.done_by, 100) || actor.username]);
        await recordAudit(conn, { orgId, userId: actor.user_id, username: actor.username, ipAddress: actor.ipAddress, action: 'weaving.beam.mount', resourceType: 'weaving_beam', resourceId: beamId, details: { loom_id: loomId, kind } });
        return { beam_id: beamId, loom_id: loomId };
    });
}

/** Where each order stands: warped, sized, woven, received, passed, sold. All in the order's own unit. */
export async function listOrderProgress(db, orgId) {
    const sub = (sql) => `COALESCE((${sql}), 0)`;
    return db.query(
        `SELECT o.production_order_id, o.order_number, o.status, o.priority, o.unit, o.planned_qty, o.produced_qty, o.made_by,
                DATE_FORMAT(o.due_date, '%Y-%m-%d') AS due_date, (o.due_date < CURDATE() AND o.status IN ${OPEN}) AS is_late,
                c.construction_code, c.construction_name, s.supplier_name, cu.customer_name,
                (SELECT GROUP_CONCAT(DISTINCT l.loom_code ORDER BY l.loom_code SEPARATOR ', ') FROM weaving_looms l WHERE l.organization_id = o.organization_id
                    AND (l.loom_id = o.loom_id OR l.loom_id IN (SELECT b.loom_id FROM weaving_beams b WHERE b.organization_id = o.organization_id AND b.production_order_id = o.production_order_id AND b.status = 'in_use'))) AS looms,
                ${sub(`SELECT SUM(w.beams_planned * w.meters_per_beam) FROM weaving_warp_sets w WHERE w.organization_id = o.organization_id AND w.production_order_id = o.production_order_id AND w.status IN ('warped','ready')`)}
                    / IF(o.unit = 'yard', ${METERS_PER_YARD}, 1) AS warped,
                ${sub(`SELECT SUM(b.planned_length) FROM weaving_beams b WHERE b.organization_id = o.organization_id AND b.production_order_id = o.production_order_id AND b.status NOT IN ('scrapped','returned')`)} AS beamed,
                ${sub(`SELECT SUM(g.measured_length) FROM weaving_grey_rolls g WHERE g.organization_id = o.organization_id AND g.production_order_id = o.production_order_id`)} AS received,
                ${sub(`SELECT SUM(g.measured_length) FROM weaving_grey_rolls g WHERE g.organization_id = o.organization_id AND g.production_order_id = o.production_order_id AND g.inspection_status = 'accepted'`)} AS passed,
                ${sub(`SELECT SUM(t.meter_length - t.remaining_stock) FROM thans t JOIN weaving_grey_rolls g ON g.roll_id = t.weaving_roll_id AND g.organization_id = t.organization_id
                        WHERE g.organization_id = o.organization_id AND g.production_order_id = o.production_order_id`)} / IF(o.unit = 'yard', ${METERS_PER_YARD}, 1) AS sold
         FROM weaving_production_orders o
         JOIN fabric_constructions c ON c.construction_id = o.construction_id AND c.organization_id = o.organization_id
         LEFT JOIN suppliers s ON s.supplier_id = o.supplier_id AND s.organization_id = o.organization_id
         LEFT JOIN customers cu ON cu.customer_id = o.customer_id AND cu.organization_id = o.organization_id
         WHERE o.organization_id = ?
         ORDER BY FIELD(o.status, 'in_progress','partially_produced','released','planned','draft','completed','cancelled'), o.due_date IS NULL, o.due_date, o.production_order_id DESC
         LIMIT 1000`, [orgId]);
}

const GROUPS = {
    loom: 'l.loom_code',
    worker: 'COALESCE(w.worker_name, e.operator_name)',
    fabric: 'c.construction_code',
    shift: 'e.shift_name',
    day: "DATE_FORMAT(e.report_date, '%Y-%m-%d')",
};

export async function getEfficiencyReport(db, orgId, query) {
    const range = period(query, 30);
    const by = oneOf(query.by, Object.keys(GROUPS), 'Group', 'loom');
    const [rows, stops] = await Promise.all([
        db.query(
            `SELECT ${GROUPS[by]} AS label, SUM(${sqlMeters('e.produced_qty', 'e.unit')}) AS produced, SUM(e.picks) AS picks, SUM(e.waste_qty) AS waste, COUNT(*) AS shifts,
                    SUM(e.downtime_minutes) AS stopped_minutes, SUM(e.shift_minutes) AS shift_minutes,
                    SUM(e.efficiency_pct * e.shift_minutes) / NULLIF(SUM(IF(e.efficiency_pct IS NULL, 0, e.shift_minutes)), 0) AS efficiency
             FROM weaving_shift_entries e
             JOIN weaving_looms l ON l.loom_id = e.loom_id AND l.organization_id = e.organization_id
             JOIN weaving_production_orders o ON o.production_order_id = e.production_order_id AND o.organization_id = e.organization_id
             JOIN fabric_constructions c ON c.construction_id = o.construction_id AND c.organization_id = o.organization_id
             LEFT JOIN mill_workers w ON w.worker_id = e.worker_id AND w.organization_id = e.organization_id
             WHERE e.organization_id = ? AND e.report_date BETWEEN ? AND ? GROUP BY label ORDER BY ${by === 'day' ? 'label' : 'efficiency'}`,
            [orgId, range.from, range.to]),
        db.query(
            `SELECT s.reason, SUM(s.stop_count) AS stops, SUM(s.minutes) AS minutes FROM machine_stops s
             JOIN weaving_shift_entries e ON e.shift_entry_id = s.shift_entry_id AND e.organization_id = s.organization_id
             WHERE s.organization_id = ? AND e.report_date BETWEEN ? AND ? GROUP BY s.reason ORDER BY minutes DESC, stops DESC`, [orgId, range.from, range.to]),
    ]);
    return { ...range, by, unit: 'm', rows, stops };
}
