// backend/routes/mill.js — /api/mill: warping and sizing, the loom shed, and what weaving and knitting share.

import express from 'express';
import pool from '../db.js';
import { handle, actorFromReq } from './handler.js';
import { WeavingError as DomainError } from '../services/weaving/weavingCommon.js';
import * as warp from '../services/weaving/warpSetService.js';
import * as looms from '../services/weaving/loomService.js';
import * as machines from '../services/mill/machineService.js';
import * as workers from '../services/mill/workerService.js';
import * as planning from '../services/mill/planningService.js';
import { wovenSpec, yarnNe } from '../services/mill/textileMath.js';
import { number, id } from '../services/mill/inputs.js';

const router = express.Router();
const rid = (req) => Number(req.params.id);

// Drop-down lists used by the order forms.
router.get('/lookups', ...handle('MILL_VIEW', async (req) => {
    const [customers, suppliers, salesOrders, crew] = await Promise.all([
        pool.query('SELECT customer_id, customer_name FROM customers WHERE organization_id = ? ORDER BY customer_name LIMIT 2000', [req.orgId]),
        pool.query('SELECT supplier_id, supplier_name FROM suppliers WHERE organization_id = ? AND is_deleted = 0 ORDER BY supplier_name', [req.orgId]),
        pool.query("SELECT order_id, order_number FROM orders WHERE organization_id = ? AND status NOT IN ('delivered','cancelled') ORDER BY order_id DESC LIMIT 500", [req.orgId]),
        workers.listWorkers(pool, req.orgId),
    ]);
    return { customers, suppliers, sales_orders: salesOrders, workers: crew.filter((w) => w.is_active), stop_reasons: machines.STOP_REASONS };
}));

router.post('/calculate/woven', ...handle('MILL_VIEW', async (req) => {
    const b = req.body || {};
    const specs = await pool.query('SELECT yarn_spec_id, spec_code, yarn_count, ply FROM yarn_specs WHERE organization_id = ? AND yarn_spec_id IN (?, ?)',
        [req.orgId, id(b.warp_yarn_spec_id, 'warp yarn'), id(b.weft_yarn_spec_id, 'weft yarn')]);
    const ne = (specId) => {
        const s = specs.find((x) => x.yarn_spec_id === Number(specId));
        if (!s) throw new DomainError('Yarn not found', 404);
        const count = yarnNe(s.yarn_count, s.ply);
        if (!count) throw new DomainError(`Cannot read the count "${s.yarn_count}" of ${s.spec_code}`, 422, 'COUNT_UNREADABLE');
        return count;
    };
    return {
        spec: wovenSpec({
            epi: number(b.epi, 'Ends per inch', { above: true, max: 1000 }), ppi: number(b.ppi, 'Picks per inch', { above: true, max: 1000 }),
            width_inches: number(b.target_width_inches, 'Width', { above: true, max: 300 }), warp_ne: ne(b.warp_yarn_spec_id), weft_ne: ne(b.weft_yarn_spec_id),
            warp_crimp_pct: number(b.warp_crimp_pct, 'Warp crimp %', { max: 50, fallback: 0 }), weft_crimp_pct: number(b.weft_crimp_pct, 'Weft crimp %', { max: 50, fallback: 0 }),
            total_ends: number(b.total_ends, 'Total ends', { min: 1, whole: true, fallback: null }), rpm: number(b.rpm, 'RPM', { above: true, max: 3000, fallback: null }),
        }),
    };
}));

router.get('/warp-sets', ...handle('MILL_VIEW', async (req) => ({ rows: await warp.listWarpSets(pool, req.orgId) })));
router.post('/warp-sets', ...handle('MILL_OPERATE', (req) => warp.createWarpSet(pool, req.orgId, req.body || {}, actorFromReq(req)), 201));
router.get('/warp-sets/:id', ...handle('MILL_VIEW', (req) => warp.getWarpSet(pool, req.orgId, rid(req))));
router.post('/warp-sets/:id/yarn', ...handle('MILL_OPERATE', (req) => warp.moveWarpYarn(pool, req.orgId, rid(req), req.body || {}, actorFromReq(req)), 201));
router.post('/warp-sets/:id/warped', ...handle('MILL_OPERATE', (req) => warp.finishWarping(pool, req.orgId, rid(req), req.body || {}, actorFromReq(req))));
router.post('/warp-sets/:id/beams', ...handle('MILL_OPERATE', (req) => warp.finishSizing(pool, req.orgId, rid(req), req.body || {}, actorFromReq(req)), 201));
router.post('/warp-sets/:id/cancel', ...handle('MILL_OPERATE', (req) => warp.cancelWarpSet(pool, req.orgId, rid(req), actorFromReq(req))));

router.get('/looms', ...handle('MILL_VIEW', async (req) => ({ rows: await looms.getLoomBoard(pool, req.orgId) })));
router.post('/looms/:id/mount', ...handle('MILL_OPERATE', (req) => looms.mountBeam(pool, req.orgId, rid(req), req.body || {}, actorFromReq(req))));
router.get('/weaving-orders', ...handle('MILL_VIEW', async (req) => ({ rows: await looms.listOrderProgress(pool, req.orgId) })));
router.get('/weaving-report', ...handle('MILL_VIEW', (req) => looms.getEfficiencyReport(pool, req.orgId, req.query)));

router.get('/yarn-need', ...handle('MILL_VIEW', async (req) => ({ rows: await planning.getYarnNeed(pool, req.orgId) })));
router.get('/outside-work', ...handle('MILL_VIEW', async (req) => ({ rows: await planning.getOutsideWork(pool, req.orgId, req.query.department) })));

router.get('/shifts', ...handle('MILL_VIEW', (req) => machines.listShifts(pool, req.orgId, req.query.department, req.query)));
router.get('/upkeep', ...handle('MILL_VIEW', (req) => machines.getUpkeep(pool, req.orgId, req.query.type, req.query)));
router.post('/upkeep', ...handle('MILL_OPERATE', (req) => machines.startJob(pool, req.orgId, req.body || {}), 201));
router.post('/upkeep/:id/finish', ...handle('MILL_OPERATE', (req) => machines.finishJob(pool, req.orgId, rid(req), req.body || {})));

router.get('/workers', ...handle('MILL_VIEW', async (req) => ({ rows: await workers.listWorkers(pool, req.orgId, req.query.department) })));
router.post('/workers', ...handle('MILL_MANAGE', (req) => workers.saveWorker(pool, req.orgId, req.body || {}), 201));
router.put('/workers/:id', ...handle('MILL_MANAGE', (req) => workers.saveWorker(pool, req.orgId, req.body || {}, rid(req))));
router.get('/wages', ...handle('MILL_MANAGE', (req) => workers.previewWages(pool, req.orgId, req.query)));
router.post('/wages', ...handle('MILL_MANAGE', (req) => workers.postWages(pool, req.orgId, req.body || {}, actorFromReq(req)), 201));
router.put('/weaving-rate/:id', ...handle('MILL_MANAGE', async (req) => {
    const r = await pool.query('UPDATE fabric_constructions SET wage_rate = ?, wage_basis = ? WHERE construction_id = ? AND organization_id = ?',
        [number(req.body?.wage_rate, 'Wage rate', { fallback: null }), req.body?.wage_basis === 'thousand_picks' ? 'thousand_picks' : 'meter', rid(req), req.orgId]);
    if (!r.affectedRows) throw new DomainError('Fabric not found', 404);
    return {};
}));

export default router;
