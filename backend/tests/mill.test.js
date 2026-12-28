// Weaving depth (warping, sizing, loom shed, wages, outside weavers), knitting, and workspace access rules.

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import app from '../server.js';
import pool from '../db.js';
import config from '../config.js';
import { yarnNe, wovenSpec, knitKgPerHour, knitMeters, pointsPer100SqYd } from '../services/mill/textileMath.js';
import { effectiveLimits } from '../services/usageMeterService.js';
import { seal, open } from '../services/secretBox.js';

const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);

describe('Textile maths', () => {
    it('reads yarn counts in the ways mills write them', () => {
        for (const [text, ply, ne] of [['40s', 1, 40], ['40', 2, 20], ['2/40s', 1, 20], ['40s/2', 1, 20], ['Ne 30', 1, 30], ['150D', 1, 35.43], ['75/36D', 1, 70.87], ['20 tex', 1, 29.53], ['Nm 60', 1, 35.43]]) near(yarnNe(text, ply), ne, 0.02);
        assert.equal(yarnNe('fancy'), null);
    });
    it('matches published woven and knitting examples', () => {
        const s = wovenSpec({ epi: 60, ppi: 60, width_inches: 63, warp_ne: 20, weft_ne: 20, rpm: 200, efficiency_pct: 100 });
        near(s.gsm, (60 / 20 + 60 / 20) * 23.25, 0.3);
        assert.equal(s.total_ends, 3780);
        near(s.loom_meters_per_day, (200 * 1440) / (60 * 39.37), 0.2);
        near(knitKgPerHour({ dia_inches: 30, gauge: 24, feeders: 54, rpm: 30, stitch_length_mm: 2.6, ne: 30, structure: 'single_jersey' }) * 0.85, 9.6, 0.1);
        near(knitMeters(20, 160, 72), 20000 / (160 * 1.8288), 0.01);
        near(pointsPer100SqYd(20, 91.44, 36), 20, 0.1);
    });
});

describe('Mill', () => {
    const nonce = `${Date.now()}`.slice(-8);
    let server, base, org, other, owner, admin, staff, dealer, outsider;
    const ids = {};
    const api = async (method, path, token, body) => {
        const res = await fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
        return { status: res.status, data: await res.json().catch(() => null) };
    };
    const ok = async (...a) => { const r = await api(...a); assert.ok(r.status < 300, `${a[0]} ${a[1]} → ${r.status} ${JSON.stringify(r.data)}`); return r.data; };
    const fails = async (code, ...a) => { const r = await api(...a); assert.equal(r.data?.code ?? r.status, code, `${a[1]}: ${r.status} ${JSON.stringify(r.data)}`); return r; };
    const one = async (sql, p) => (await pool.query(sql, p))[0];
    const today = new Date().toISOString().slice(0, 10);

    const member = async (role, orgId) => {
        const name = `ml_${role}_${orgId}_${nonce}`;
        const uid = Number((await pool.query('INSERT INTO users (username, password, email, role, organization_id) VALUES (?, "x", ?, "user", ?)', [name, `${name}@t.local`, orgId])).insertId);
        const mid = Number((await pool.query('INSERT INTO organization_members (organization_id, user_id, role) VALUES (?, ?, ?)', [orgId, uid, role])).insertId);
        return { uid, mid, token: jwt.sign({ user_id: uid, username: name, role, org_id: orgId }, config.auth.jwtSecret, { expiresIn: '1h' }) };
    };

    before(async () => {
        await new Promise((r) => { server = app.listen(0, r); });
        base = `http://127.0.0.1:${server.address().port}`;
        for (const t of ['a', 'b']) ids[t] = Number((await pool.query('INSERT INTO organizations (name, slug, currency, tax_rate, max_users) VALUES (?, ?, "INR", 5, 5)', [`ML ${t}`, `ml-${t}-${nonce}`])).insertId);
        org = ids.a; other = ids.b;
        [owner, admin, staff, dealer] = await Promise.all(['owner', 'admin', 'staff', 'dealer'].map((r) => member(r, org)));
        outsider = await member('owner', other);
        ids.supplier = Number((await pool.query('INSERT INTO suppliers (organization_id, supplier_name) VALUES (?, "Outside Works")', [org])).insertId);

        const spec = async (code, count, unit) => (await ok('POST', '/weaving/yarn-specs', owner.token, { spec_code: `${code}${nonce}`, yarn_name: code, yarn_count: count, unit })).spec.yarn_spec_id;
        const lot = async (specId, code, qty, cost) => (await ok('POST', '/weaving/yarn-lots', owner.token, { yarn_spec_id: specId, lot_code: `${code}${nonce}`, received_qty: qty, unit_cost: cost })).lot.yarn_lot_id;
        ids.warp = await spec('WARP', '40s'); ids.weft = await spec('WEFT', '30s'); ids.bag = await spec('BAG', '30s', 'bag'); ids.lycra = await spec('LYCRA', '20D');
        ids.warpLot = await lot(ids.warp, 'WL', 500, 300); ids.weftLot = await lot(ids.weft, 'FL', 500, 250); ids.weftLot2 = await lot(ids.weft, 'FM', 500, 250); ids.lycraLot = await lot(ids.lycra, 'LY', 100, 600);
        ids.sort = (await ok('POST', '/weaving/constructions', owner.token, {
            construction_code: `SORT${nonce}`, construction_name: 'Poplin', warp_yarn_spec_id: ids.warp, weft_yarn_spec_id: ids.weft, epi: 100, ppi: 60, target_width_inches: 60,
            warp_qty_per_output: 0.1, weft_qty_per_output: 0.08, shrinkage_allowance_pct: 0, warp_crimp_pct: 5, wage_rate: 2,
        })).construction.construction_id;
        const loom = async (c) => (await ok('POST', '/weaving/looms', owner.token, { loom_code: `${c}${nonce}`, loom_name: c, rpm: 200, service_every_days: 30 })).loom.loom_id;
        ids.l1 = await loom('L1'); ids.l2 = await loom('L2');
        ids.order = (await ok('POST', '/weaving/orders', staff.token, { construction_id: ids.sort, planned_qty: 1000, status: 'planned', target_selling_price: 90 })).order.production_order_id;
    });

    after(async () => {
        const conn = await pool.getConnection();
        try {
            await conn.query('SET FOREIGN_KEY_CHECKS = 0');
            const tables = await conn.query("SELECT TABLE_NAME t FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND COLUMN_NAME = 'organization_id' AND TABLE_NAME IN (SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE')");
            for (const { t } of tables) await conn.query(`DELETE FROM \`${t}\` WHERE organization_id IN (?, ?)`, [org, other]);
            await conn.query('SET FOREIGN_KEY_CHECKS = 1');
        } finally {
            conn.release();
            await new Promise((r) => server.close(r));
        }
    });

    it('takes warp yarn through warping and sizing into costed beams', async () => {
        const { warp_set_id: ws } = await ok('POST', '/mill/warp-sets', staff.token, { production_order_id: ids.order, beams_planned: 2, meters_per_beam: 500, sizing: 'outside', supplier_id: ids.supplier });
        const at = (p) => `/mill/warp-sets/${ws}${p}`;
        const { set } = await ok('GET', at(''), staff.token);
        assert.equal(set.total_ends, 6000, 'ends come from the fabric');
        near(set.expected_kg, (6000 * 1000 * 1.09361) / (840 * 40) * 0.453592, 0.1);
        await fails('NO_YARN', 'POST', at('/warped'), staff.token, {});
        await fails('WRONG_YARN', 'POST', at('/yarn'), staff.token, { type: 'issue', yarn_lot_id: ids.weftLot, quantity: 10 });
        await fails('INSUFFICIENT_YARN_STOCK', 'POST', at('/yarn'), staff.token, { type: 'issue', yarn_lot_id: ids.warpLot, quantity: 9999 });
        const issue = { type: 'issue', yarn_lot_id: ids.warpLot, quantity: 100, idempotency_key: `k${nonce}` };
        await ok('POST', at('/yarn'), staff.token, issue);
        assert.equal((await ok('POST', at('/yarn'), staff.token, issue)).idempotentReplay, true);
        await fails('RETURN_TOO_LARGE', 'POST', at('/yarn'), staff.token, { type: 'return', yarn_lot_id: ids.warpLot, quantity: 101 });
        await ok('POST', at('/yarn'), staff.token, { type: 'return', yarn_lot_id: ids.warpLot, quantity: 10 });
        assert.equal(Number((await one('SELECT available_qty q FROM yarn_lots WHERE yarn_lot_id = ?', [ids.warpLot])).q), 410);
        await fails('WRONG_STEP', 'POST', at('/beams'), staff.token, { beam_meters: [500] });
        await ok('POST', at('/warped'), staff.token, { warping_waste_kg: 1 });
        const { beams } = await ok('POST', at('/beams'), staff.token, { beam_meters: [525, 262.5], size_pickup_pct: 10, chemical_cost: 300, sizing_charge: 700 });
        ids.beams = beams.map((b) => b.beam_id);
        const rows = await pool.query('SELECT planned_length, warp_qty_consumed FROM weaving_beams WHERE warp_set_id = ? ORDER BY beam_id', [ws]);
        assert.deepEqual(rows.map((r) => [Number(r.planned_length), Number(r.warp_qty_consumed)]), [[525, 60], [262.5, 30]]);
        const { costing } = await ok('GET', `/weaving/orders/${ids.order}/costing`, owner.token).then((d) => ({ costing: d.costing || d }));
        assert.equal(costing.conversion_costs.by_type.sizing, 1000);
        await fails('WRONG_STEP', 'POST', at('/cancel'), staff.token);
    });

    it('runs one order on two looms, tracks beam metres left and works out efficiency', async () => {
        await ok('POST', `/mill/looms/${ids.l1}/mount`, staff.token, { beam_id: ids.beams[0], kind: 'gaiting', minutes: 240 });
        await ok('POST', `/mill/looms/${ids.l2}/mount`, staff.token, { beam_id: ids.beams[1] });
        await fails('BEAM_NOT_READY', 'POST', `/mill/looms/${ids.l1}/mount`, staff.token, { beam_id: ids.beams[0] });
        const { order: rival } = await ok('POST', '/weaving/orders', staff.token, { construction_id: ids.sort, planned_qty: 10 });
        await fails('LOOM_CONFLICT', 'POST', `/weaving/orders/${rival.production_order_id}/assign-loom`, staff.token, { loom_id: ids.l2 });

        const { worker_id } = await ok('POST', '/mill/workers', owner.token, { worker_name: `Ravi ${nonce}` });
        const shift = (loom, extra) => ({ production_order_id: ids.order, loom_id: loom, report_date: today, shift_name: 'A', worker_id, produced_qty: 30, ...extra });
        assert.equal((await api('POST', '/weaving/shifts', staff.token, shift(ids.l1, { stops: [{ reason: 'warp_break', minutes: 600 }] }))).status, 400, 'stops cannot exceed the shift');
        const { entry } = await ok('POST', '/weaving/shifts', staff.token, shift(ids.l1, { stops: [{ reason: 'warp_break', count: 6, minutes: 30 }, { reason: 'no_power', minutes: 60 }] }));
        const picks = Math.round(30 * 60 * 39.3701);
        assert.equal(Number(entry.picks), picks);
        near(Number(entry.efficiency_pct), (picks / (200 * 480)) * 100, 0.1);
        assert.equal(entry.downtime_minutes, 90);
        assert.equal(entry.beam_id, ids.beams[0], 'the mounted beam is used without asking');
        await ok('POST', '/weaving/shifts', staff.token, shift(ids.l2));

        const board = (await ok('GET', '/mill/looms', staff.token)).rows;
        const l1 = board.find((l) => l.loom_id === ids.l1);
        assert.deepEqual([l1.state, l1.beam_cloth_meters, l1.meters_left, l1.meters_per_day], ['running', 500, 470, 30]);
        assert.equal(l1.beam_out_on, new Date(Date.now() + (470 / 30) * 864e5).toISOString().slice(0, 10));
        const log = (await ok('GET', '/mill/shifts?department=weaving', staff.token)).rows;
        assert.deepEqual([log.length, log.find((e) => e.id === entry.shift_entry_id).stops.length], [2, 2]);
        const rep = await ok('GET', '/mill/weaving-report?by=loom', staff.token);
        assert.equal(Number(rep.stops.find((s) => s.reason === 'no_power').minutes), 60);
        const mine = (await ok('GET', '/mill/weaving-orders', staff.token)).rows.find((o) => o.production_order_id === ids.order);
        assert.deepEqual([Number(mine.warped), Number(mine.beamed), Number(mine.produced_qty), mine.looms.split(', ').length], [1000, 787.5, 60, 2]);
    });

    it('pays piece wages once and charges them to the order', async () => {
        const q = `department=weaving&from=${today}&to=${today}`;
        const { lines, total } = await ok('GET', `/mill/wages?${q}`, owner.token);
        assert.deepEqual([lines.length, total], [1, 120]);
        assert.equal((await api('GET', `/mill/wages?${q}`, staff.token)).status, 403);
        const body = { department: 'weaving', from: today, to: today };
        const runs = await Promise.all([1, 2].map(() => api('POST', '/mill/wages', owner.token, body)));
        assert.deepEqual(runs.map((r) => r.status).sort(), [201, 409], 'two clicks pay once');
        const c = await one("SELECT SUM(amount) a FROM weaving_cost_entries WHERE production_order_id = ? AND cost_type = 'labor'", [ids.order]);
        assert.equal(Number(c.a), 120);
    });

    it('does not load a whole warp onto the first metres while an order is open', async () => {
        const { costing } = await ok('GET', `/weaving/orders/${ids.order}/costing`, owner.token);
        const yarnRate = costing.yarn.total_yarn_cost / costing.yarn.actual_warp_net; // only warp yarn is issued so far
        const expected = (yarnRate * costing.yarn.planned_warp_estimate) / costing.planned_qty + 1000 / 787.5 + 120 / 60;
        near(costing.totals.stock_cost_per_unit, expected, 0.02);
        assert.ok(costing.totals.cost_per_output_unit > expected * 3);
    });

    it('logs breakdowns and service, and stops the loom meanwhile', async () => {
        const { job_id } = await ok('POST', '/mill/upkeep', staff.token, { machine_type: 'loom', machine_id: ids.l2, kind: 'breakdown' });
        await fails('JOB_OPEN', 'POST', '/mill/upkeep', staff.token, { machine_type: 'loom', machine_id: ids.l2, kind: 'service' });
        assert.equal((await ok('GET', '/mill/looms', staff.token)).rows.find((l) => l.loom_id === ids.l2).state, 'stopped');
        await ok('POST', `/mill/upkeep/${job_id}/finish`, staff.token, { cost: 500 });
        const up = await ok('GET', '/mill/upkeep?type=loom', staff.token);
        assert.equal(Number(up.machines.find((m) => m.machine_id === ids.l2).breakdowns), 1);
        assert.equal((await api('POST', `/mill/upkeep/${job_id}/finish`, outsider.token, {})).status, 404);
    });

    it('tracks yarn and charges with an outside weaver, and shows yarn short', async () => {
        const { order } = await ok('POST', '/weaving/orders', staff.token, { construction_id: ids.sort, planned_qty: 100, status: 'planned', made_by: 'outside', supplier_id: ids.supplier, job_rate: 12, allowed_loss_pct: 5 });
        const id = order.production_order_id;
        await ok('POST', `/weaving/orders/${id}/transition`, staff.token, { target_status: 'released' });
        await ok('POST', '/weaving/yarn/issue', staff.token, { yarn_lot_id: ids.warpLot, production_order_id: id, quantity: 11 });
        await ok('POST', '/weaving/yarn/issue', staff.token, { yarn_lot_id: ids.weftLot, production_order_id: id, quantity: 9 });
        await fails('ORDER_IS_OUTSIDE', 'POST', '/weaving/shifts', staff.token, { production_order_id: id, loom_id: ids.l1, produced_qty: 5, operator_name: 'X' });
        const { roll } = await ok('POST', '/weaving/rolls', staff.token, { production_order_id: id, measured_length: 100 });
        await ok('POST', `/weaving/rolls/${roll.roll_id}/inspect`, staff.token, { disposition: 'accepted' });
        const line = async () => (await ok('GET', '/mill/outside-work?department=weaving', staff.token)).rows.find((r) => r.order_id === id);
        let l = await line();
        assert.deepEqual([l.balance, l.shortage, l.charge], [2, null, 1200]);
        await ok('POST', `/weaving/orders/${id}/transition`, staff.token, { target_status: 'completed' });
        l = await line();
        assert.deepEqual([l.allowed_loss, l.shortage], [0.9, 1.1]);
        const t = await one('SELECT t.cost_per_meter c FROM thans t JOIN weaving_grey_rolls g ON g.than_id = t.than_id WHERE g.roll_id = ?', [roll.roll_id]);
        near(Number(t.c), (11 * 300 + 9 * 250 + 1200) / 100, 0.01);

        await ok('POST', '/weaving/orders', staff.token, { construction_id: ids.sort, planned_qty: 50000, status: 'planned' });
        const need = (await ok('GET', '/mill/yarn-need', staff.token)).rows.find((r) => r.yarn_spec_id === ids.warp);
        near(need.needed, 5000 + (100 - 90), 0.01);
        near(need.short, need.needed - Number(need.in_stock), 0.01);
    });

    it('knits: matches machines, guards lots, turns kg into metres of stock, and costs the order', async () => {
        const fabric = (extra) => api('POST', '/knitting/fabrics', owner.token, {
            fabric_code: `KF${nonce}`, fabric_name: 'Lycra jersey', dia_inches: 30, gauge: 24, stitch_length_mm: 2.6, gsm: 200, open_width_inches: 70, loss_pct: 2, wage_rate: 5,
            yarns: [{ yarn_spec_id: ids.weft, share_pct: 95 }, { yarn_spec_id: ids.lycra, share_pct: 5 }], ...extra });
        assert.equal((await fabric({ yarns: [{ yarn_spec_id: ids.weft, share_pct: 90 }] })).status, 400, 'mix must be 100%');
        assert.equal((await fabric({ yarns: [{ yarn_spec_id: ids.bag, share_pct: 100 }] })).data.code, 'YARN_NOT_KG');
        const { fabric_id } = (await fabric()).data;
        const machine = async (c, dia) => (await ok('POST', '/knitting/machines', owner.token, { machine_code: `${c}${nonce}`, dia_inches: dia, gauge: 24, feeders: 90, rpm: 28 })).machine_id;
        const m30 = await machine('K30', 30); const m34 = await machine('K34', 34);
        await fails('MACHINE_MISMATCH', 'POST', '/knitting/orders', staff.token, { fabric_id, planned_kg: 100, machine_id: m34 });
        const { knitting_order_id: id } = await ok('POST', '/knitting/orders', staff.token, { fabric_id, planned_kg: 100, machine_id: m30, selling_price_per_meter: 120 });
        const at = (p) => `/knitting/orders/${id}${p}`;
        await fails('MORE_THAN_YARN', 'POST', at('/rolls'), staff.token, { weight_kg: 20 });
        const give = (lot, qty, extra) => api('POST', at('/yarn'), staff.token, { type: 'issue', yarn_lot_id: lot, quantity: qty, ...extra });
        assert.equal((await give(ids.warpLot, 5)).data.code, 'WRONG_YARN');
        assert.equal((await give(ids.weftLot, 97)).status, 201);
        assert.equal((await give(ids.weftLot2, 1)).data.code, 'LOT_MIXED');
        assert.equal((await give(ids.weftLot2, 1, { allow_mixed_lot: true })).status, 201);
        await ok('POST', at('/yarn'), staff.token, { type: 'return', yarn_lot_id: ids.weftLot2, quantity: 1 });
        assert.equal((await give(ids.lycraLot, 5)).status, 201);

        const s = await ok('POST', at('/shifts'), staff.token, { produced_kg: 60, waste_kg: 1, shift_name: 'A', operator_name: 'Meena', stops: [{ reason: 'needle_break', minutes: 20 }] });
        assert.ok(s.efficiency_pct > 30 && s.efficiency_pct < 120, `efficiency ${s.efficiency_pct}`);
        assert.equal((await api('POST', at('/shifts'), staff.token, { produced_kg: 1, shift_name: 'A', operator_name: 'Meena' })).status, 409);
        const key = `r${nonce}`;
        const taps = await Promise.all([1, 2].map(() => api('POST', at('/rolls'), staff.token, { weight_kg: 25, idempotency_key: key })));
        assert.deepEqual(taps.map((r) => r.status).sort(), [200, 201], 'a double tap makes one roll');
        const first = taps.find((r) => r.status === 201).data;
        near(first.length_m, 25000 / (200 * 70 / 39.3701), 0.01);
        const second = await ok('POST', at('/rolls'), staff.token, { weight_kg: 75, length_m: 210 });
        const check = await ok('POST', `/knitting/rolls/${first.knit_roll_id}/inspect`, staff.token, { disposition: 'accepted', defects: [{ name: 'Hole', count: 5, points: 4 }] });
        near(check.points_per_100, 2000 / (first.length_m * 1.09361 * 70 / 36), 0.1);
        await fails('ROLLS_OPEN', 'POST', at('/close'), staff.token, { status: 'completed' });
        await ok('POST', `/knitting/rolls/${second.knit_roll_id}/inspect`, staff.token, { disposition: 'accepted' });
        await ok('POST', at('/costs'), staff.token, { cost_type: 'power', amount: 1000 });
        await ok('POST', at('/close'), staff.token, { status: 'completed' });
        const perKg = (97 * 250 + 5 * 600 + 1000) / 100;
        const than = await one('SELECT * FROM thans WHERE knit_roll_id = ?', [second.knit_roll_id]);
        assert.deepEqual([than.stock_source, Number(than.remaining_stock), Number(than.selling_price), than.status], ['knitting', 210, 120, 'available']);
        near(Number(than.cost_per_meter), (perKg * 75) / 210, 0.01);
        const d = await ok('GET', at(''), owner.token);
        assert.deepEqual([d.cost.cost_per_kg, d.cost.yield_pct, d.cost.is_final], [perKg, 98, true]);
        assert.equal((await ok('GET', '/floor/scan?code=' + first.roll_code, staff.token)).found.inspect.kind, 'knit');
        assert.equal((await ok('GET', '/mill/wages?department=knitting', owner.token)).total, 300);
    });

    it('keeps every mill record inside its own organization and away from dealers', async () => {
        for (const p of ['/mill/looms', '/mill/warp-sets', '/mill/weaving-orders', '/mill/yarn-need', '/mill/workers', '/mill/outside-work?department=knitting', '/knitting/orders', '/knitting/rolls', '/knitting/machines', '/knitting/fabrics']) {
            assert.deepEqual((await ok('GET', p, outsider.token)).rows, [], p);
            assert.equal((await api('GET', p, dealer.token)).status, 403, p);
        }
        assert.equal((await api('GET', `/knitting/orders/1`, outsider.token)).status, 404);
        assert.equal((await api('POST', '/mill/looms/' + ids.l1 + '/mount', outsider.token, { beam_id: ids.beams[1] })).status, 404);
    });

    it('protects owners, keeps one owner, respects seats and applies changes at once', async () => {
        const patch = (who, m, body) => api('PATCH', `/saas/members/${m.mid}`, who.token, body);
        assert.equal((await patch(admin, admin, { role: 'owner' })).data.code, 'OWN_ACCESS');
        assert.equal((await patch(admin, staff, { role: 'owner' })).data.code, 'OWNER_ONLY');
        assert.equal((await patch(admin, owner, { is_active: false })).data.code, 'OWNER_ONLY');
        assert.equal((await patch(outsider, staff, { role: 'admin' })).status, 404);
        assert.equal((await patch(owner, admin, { role: 'owner' })).status, 200);
        assert.equal((await patch(admin, owner, { role: 'admin' })).status, 200, 'an owner may step another owner down');
        assert.equal((await api('GET', '/saas/members', owner.token)).status, 200);
        assert.equal((await patch(owner, admin, { is_active: false })).data.code, 'OWNER_ONLY', 'the old token no longer acts as owner');
        assert.equal((await patch(admin, owner, { role: 'owner' })).status, 200);

        assert.equal((await api('GET', '/mill/looms', staff.token)).status, 200);
        assert.equal((await patch(owner, staff, { is_active: false })).status, 200);
        assert.equal((await api('GET', '/mill/looms', staff.token)).data.code, 'ACCESS_REMOVED');
        await pool.query('UPDATE organizations SET max_users = 3 WHERE organization_id = ?', [org]);
        assert.equal((await patch(owner, staff, { is_active: true })).data.code, 'SEAT_LIMIT_REACHED');
        await pool.query('UPDATE organizations SET max_users = 5 WHERE organization_id = ?', [org]);
        assert.equal((await patch(owner, staff, { is_active: true })).status, 200);
        assert.equal((await api('GET', '/mill/looms', staff.token)).status, 200);
    });

    it('never upgrades a plan on the browser\'s word', async () => {
        assert.equal((await api('POST', '/saas/billing/checkout', owner.token, { plan: 'growth', payment_gateway: 'manual' })).data.code, 'GATEWAY_UNAVAILABLE');
        const bill = async (gateway) => Number((await pool.query(
            `INSERT INTO saas_billing_invoices (organization_id, billing_number, plan, billing_cycle, amount, currency, payment_gateway, gateway_pidx, status, period_start, period_end)
             VALUES (?, ?, 'growth', 'monthly', 3500, 'NPR', ?, 'x', 'pending', CURDATE(), CURDATE() + INTERVAL 30 DAY)`, [org, `B-${gateway}-${nonce}`, gateway])).insertId);
        for (const g of ['manual', 'esewa', 'bank_transfer']) {
            assert.equal((await api('POST', '/saas/billing/verify', owner.token, { billing_id: await bill(g), transaction_id: 'TRUST-ME' })).status, 400, g);
        }
        const env = process.env.NODE_ENV;
        const khalti = await bill('khalti');
        process.env.NODE_ENV = 'production';
        try { assert.equal((await api('POST', '/saas/billing/verify', owner.token, { billing_id: khalti })).status, 402); } finally { process.env.NODE_ENV = env; }
        assert.equal((await one('SELECT plan FROM organizations WHERE organization_id = ?', [org])).plan, 'starter');
        assert.deepEqual(effectiveLimits({ plan: 'growth', plan_expires_at: '2020-01-01', max_users: 35, max_ai_messages_mo: 2500 }), { expired: true, max_users: 10, max_ai_messages_mo: 500 });
    });

    it('stores the WhatsApp token encrypted and exports the mill records', async () => {
        await ok('PUT', '/saas/organization', owner.token, { name: 'ML a', whatsapp_token: 'secret-token' });
        const { whatsapp_token_enc: saved } = await one('SELECT whatsapp_token_enc FROM organizations WHERE organization_id = ?', [org]);
        assert.ok(saved.startsWith('enc:v1:') && !saved.includes('secret-token'));
        assert.equal(open(saved), 'secret-token');
        assert.equal(open('older-plain-token'), 'older-plain-token');
        assert.equal(open(seal('x').slice(0, -6) + 'AAAA=='), null);
        const { data } = await ok('GET', '/saas/export', owner.token);
        assert.ok(data.knitting_orders.length && data.weaving_warp_sets.length && data.yarn_lots.length);
    });
});
