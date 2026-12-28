// Knitting machines and knit fabrics (structure, dia, gauge, stitch length, GSM and yarn mix).

import { WeavingError as DomainError, withTransaction } from '../weaving/weavingCommon.js';
import { id, number, oneOf, optionalId, requiredText, text, unique } from '../mill/inputs.js';
import { knitKgPerHour, yarnNe, round } from '../mill/textileMath.js';

const TYPES = ['single_jersey', 'rib', 'interlock', 'jacquard', 'fleece', 'flat'];

export const listMachines = (db, orgId) => db.query('SELECT * FROM knitting_machines WHERE organization_id = ? ORDER BY machine_code', [orgId]);

export async function saveMachine(db, orgId, body, machineId = null) {
    const row = {
        machine_code: requiredText(body.machine_code, 'Machine number', 40).toUpperCase(),
        machine_type: oneOf(body.machine_type, TYPES, 'Machine type', 'single_jersey'),
        dia_inches: number(body.dia_inches, 'Diameter', { above: true, max: 100 }),
        gauge: number(body.gauge, 'Gauge', { min: 1, max: 60, whole: true }),
        feeders: number(body.feeders, 'Feeders', { min: 1, max: 500, whole: true }),
        rpm: number(body.rpm, 'RPM', { above: true, max: 200 }),
        target_efficiency_pct: number(body.target_efficiency_pct, 'Target efficiency %', { min: 1, max: 100, fallback: 85 }),
        service_every_days: number(body.service_every_days, 'Service interval', { min: 1, whole: true, fallback: null }),
        location: text(body.location, 80),
    };
    const dup = `Machine ${row.machine_code} already exists`;
    const cols = Object.keys(row);
    if (machineId) {
        const r = await unique(db.query(`UPDATE knitting_machines SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE machine_id = ? AND organization_id = ?`, [...Object.values(row), machineId, orgId]), dup);
        if (!r.affectedRows) throw new DomainError('Machine not found', 404);
        return { machine_id: machineId };
    }
    const r = await unique(db.query(`INSERT INTO knitting_machines (${cols.join(', ')}, organization_id) VALUES (${cols.map(() => '?').join(', ')}, ?)`, [...Object.values(row), orgId]), dup);
    return { machine_id: Number(r.insertId) };
}

export async function listFabrics(db, orgId) {
    const [fabrics, yarns] = await Promise.all([
        db.query('SELECT * FROM knitting_fabrics WHERE organization_id = ? ORDER BY is_active DESC, fabric_code', [orgId]),
        db.query(
            `SELECT y.fabric_id, y.yarn_spec_id, y.share_pct, s.spec_code, s.yarn_name, s.yarn_count, s.ply, s.composition
             FROM knitting_fabric_yarns y JOIN yarn_specs s ON s.yarn_spec_id = y.yarn_spec_id AND s.organization_id = y.organization_id
             WHERE y.organization_id = ? ORDER BY y.share_pct DESC`, [orgId]),
    ]);
    return fabrics.map((f) => ({ ...f, yarns: yarns.filter((y) => y.fabric_id === f.fabric_id) }));
}

export async function createFabric(pool, orgId, body) {
    const mix = (Array.isArray(body.yarns) ? body.yarns : []).filter((y) => y && y.yarn_spec_id)
        .map((y) => ({ spec: id(y.yarn_spec_id, 'yarn'), share: number(y.share_pct, 'Yarn share %', { above: true, max: 100 }) }));
    if (!mix.length) throw new DomainError('Add at least one yarn', 400);
    if (new Set(mix.map((m) => m.spec)).size !== mix.length) throw new DomainError('Each yarn can be listed once', 400);
    const total = round(mix.reduce((s, m) => s + m.share, 0), 2);
    if (Math.abs(total - 100) > 0.01) throw new DomainError(`Yarn shares add up to ${total}%, not 100%`, 400);
    const row = {
        fabric_code: requiredText(body.fabric_code, 'Fabric code', 50).toUpperCase(),
        fabric_name: requiredText(body.fabric_name, 'Fabric name', 160),
        structure: oneOf(body.structure, TYPES, 'Structure', 'single_jersey'),
        dia_inches: number(body.dia_inches, 'Machine diameter', { above: true, max: 100 }),
        gauge: number(body.gauge, 'Machine gauge', { min: 1, max: 60, whole: true }),
        stitch_length_mm: number(body.stitch_length_mm, 'Stitch length', { above: true, max: 20 }),
        gsm: number(body.gsm, 'GSM', { min: 20, max: 1000 }),
        open_width_inches: number(body.open_width_inches, 'Open width', { above: true, max: 300 }),
        fabric_form: oneOf(body.fabric_form, ['tubular', 'open'], 'Form', 'tubular'),
        loss_pct: number(body.loss_pct, 'Loss %', { max: 50, fallback: 2 }),
        wage_rate: number(body.wage_rate, 'Wage rate', { fallback: null }),
        product_id: optionalId(body.product_id, 'product'),
    };
    return withTransaction(pool, async (conn) => {
        const specs = await conn.query('SELECT yarn_spec_id, spec_code, unit FROM yarn_specs WHERE organization_id = ? AND yarn_spec_id IN (?)', [orgId, mix.map((m) => m.spec)]);
        if (specs.length !== mix.length) throw new DomainError('Yarn not found', 404);
        const notKg = specs.find((s) => s.unit !== 'kg');
        if (notKg) throw new DomainError(`Yarn ${notKg.spec_code} is counted in ${notKg.unit}. Knitting needs yarn in kg`, 409, 'YARN_NOT_KG');
        if (row.product_id) {
            const [p] = await conn.query('SELECT product_id FROM products WHERE product_id = ? AND organization_id = ?', [row.product_id, orgId]);
            if (!p) throw new DomainError('Product not found', 404);
        }
        const cols = Object.keys(row);
        const r = await unique(conn.query(`INSERT INTO knitting_fabrics (${cols.join(', ')}, organization_id) VALUES (${cols.map(() => '?').join(', ')}, ?)`, [...Object.values(row), orgId]), `Fabric ${row.fabric_code} already exists`);
        const fabricId = Number(r.insertId);
        await conn.batch('INSERT INTO knitting_fabric_yarns (fabric_id, yarn_spec_id, organization_id, share_pct) VALUES (?, ?, ?, ?)', mix.map((m) => [fabricId, m.spec, orgId, m.share]));
        return { fabric_id: fabricId };
    });
}

export async function setFabricRate(db, orgId, fabricId, body) {
    const r = await db.query('UPDATE knitting_fabrics SET wage_rate = ? WHERE fabric_id = ? AND organization_id = ?', [number(body.wage_rate, 'Wage rate', { fallback: null }), fabricId, orgId]);
    if (!r.affectedRows) throw new DomainError('Fabric not found', 404);
    return { fabric_id: fabricId };
}

const isElastic = (y) => /lycra|spandex|elast/i.test(`${y.yarn_name} ${y.composition}`);

/** Kg an hour at 100% efficiency, or null when the yarn count cannot be read. Lycra rides along with the main yarn. */
export function fabricKgPerHour(machine, fabric) {
    const main = fabric.yarns.filter((y) => !isElastic(y));
    const share = main.reduce((s, y) => s + Number(y.share_pct), 0);
    const counts = main.map((y) => yarnNe(y.yarn_count, y.ply));
    if (!share || counts.some((c) => !c)) return null;
    const ne = main.reduce((s, y, i) => s + (Number(y.share_pct) / share) * counts[i], 0);
    return knitKgPerHour({ ...machine, structure: fabric.structure, stitch_length_mm: Number(fabric.stitch_length_mm), dia_inches: Number(machine.dia_inches), rpm: Number(machine.rpm), ne }) / (share / 100);
}
