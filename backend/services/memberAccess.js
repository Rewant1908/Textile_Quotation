// Is this login still allowed in this organization, and with which role?
// A session token lives for hours, so removing someone, changing their role or suspending an
// organization has to be checked against the database, not the token.

import pool from '../db.js';

const TTL_MS = 10_000;
const MAX_ENTRIES = 5000;
const cache = new Map();

export function forgetAccess(orgId) {
    for (const key of cache.keys()) if (key.startsWith(`${orgId}:`)) cache.delete(key);
}

/** Resolves { role, denied }. `role` is null when the user has no membership row. */
export async function getAccess(orgId, userId) {
    const key = `${orgId}:${userId}`;
    const hit = cache.get(key);
    if (hit && hit.until > Date.now()) return hit.value;
    const [row] = await pool.query(
        `SELECT o.is_active AS org_active, m.role, m.is_active AS member_active
         FROM organizations o LEFT JOIN organization_members m ON m.organization_id = o.organization_id AND m.user_id = ?
         WHERE o.organization_id = ?`, [Number(userId) || 0, orgId]);
    const value = {
        role: row?.role || null,
        denied: !row ? null : !row.org_active ? 'This workspace is suspended' : row.role && !row.member_active ? 'Your access to this workspace was removed' : null,
    };
    if (cache.size >= MAX_ENTRIES) cache.clear();
    cache.set(key, { value, until: Date.now() + TTL_MS });
    return value;
}
