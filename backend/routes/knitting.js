// backend/routes/knitting.js — /api/knitting. Rules live in services/knitting/*.

import express from 'express';
import pool from '../db.js';
import { handle, actorFromReq } from './handler.js';
import * as masters from '../services/knitting/knittingMasterService.js';
import * as orders from '../services/knitting/knittingOrderService.js';

const router = express.Router();
const rid = (req) => Number(req.params.id);
/** Shorthand for a write that takes (pool, orgId, id, body, actor). */
const act = (permission, fn, status = 200) => handle(permission, (req) => fn(pool, req.orgId, rid(req), req.body || {}, actorFromReq(req)), status);

router.get('/machines', ...handle('MILL_VIEW', async (req) => ({ rows: await masters.listMachines(pool, req.orgId) })));
router.post('/machines', ...handle('MILL_MANAGE', (req) => masters.saveMachine(pool, req.orgId, req.body || {}), 201));
router.put('/machines/:id', ...handle('MILL_MANAGE', (req) => masters.saveMachine(pool, req.orgId, req.body || {}, rid(req))));
router.get('/fabrics', ...handle('MILL_VIEW', async (req) => ({ rows: await masters.listFabrics(pool, req.orgId) })));
router.post('/fabrics', ...handle('MILL_MANAGE', (req) => masters.createFabric(pool, req.orgId, req.body || {}), 201));
router.patch('/fabrics/:id/rate', ...handle('MILL_MANAGE', (req) => masters.setFabricRate(pool, req.orgId, rid(req), req.body || {})));

router.get('/board', ...handle('MILL_VIEW', (req) => orders.getMachineBoard(pool, req.orgId)));
router.get('/orders', ...handle('MILL_VIEW', async (req) => ({ rows: await orders.listOrders(pool, req.orgId) })));
router.post('/orders', ...handle('MILL_OPERATE', (req) => orders.createOrder(pool, req.orgId, req.body || {}, actorFromReq(req)), 201));
router.get('/orders/:id', ...handle('MILL_VIEW', (req) => orders.getOrder(pool, req.orgId, rid(req))));
router.post('/orders/:id/machine', ...act('MILL_OPERATE', orders.setMachine));
router.post('/orders/:id/yarn', ...act('MILL_OPERATE', orders.moveYarn, 201));
router.post('/orders/:id/shifts', ...act('MILL_OPERATE', orders.logShift, 201));
router.post('/orders/:id/rolls', ...act('MILL_OPERATE', orders.receiveRoll, 201));
router.post('/orders/:id/costs', ...act('MILL_OPERATE', orders.addCost, 201));
router.post('/orders/:id/close', ...act('MILL_OPERATE', orders.closeOrder));
router.delete('/shifts/:id', ...handle('MILL_MANAGE', (req) => orders.deleteShift(pool, req.orgId, rid(req), actorFromReq(req))));
router.get('/rolls', ...handle('MILL_VIEW', async (req) => ({ rows: await orders.listRolls(pool, req.orgId, req.query) })));
router.post('/rolls/:id/inspect', ...act('MILL_OPERATE', orders.inspectRoll));
router.get('/report', ...handle('MILL_VIEW', (req) => orders.getReport(pool, req.orgId, req.query)));

export default router;
