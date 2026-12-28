// Small input readers shared by the mill services. Every failure is a 400 with a readable message.

import { WeavingError as DomainError } from '../weaving/weavingCommon.js';

const blank = (v) => v === undefined || v === null || String(v).trim() === '';

export const text = (v, max = 200) => (blank(v) ? null : String(v).trim().slice(0, max));

export function requiredText(v, label, max = 200) {
    const s = text(v, max);
    if (!s) throw new DomainError(`${label} is required`, 400);
    return s;
}

export function id(v, label) {
    const n = Number(v);
    if (blank(v) || !Number.isInteger(n) || n <= 0) throw new DomainError(`Choose a ${label}`, 400);
    return n;
}
export const optionalId = (v, label) => (blank(v) ? null : id(v, label));

/** Reads a number in [min, max]. Pass `fallback` to make the field optional. */
export function number(v, label, { min = 0, max = 1e9, above = false, whole = false, fallback } = {}) {
    if (blank(v)) {
        if (fallback !== undefined) return fallback;
        throw new DomainError(`${label} is required`, 400);
    }
    const n = Number(v);
    if (!Number.isFinite(n) || n < min || n > max || (above && n === min) || (whole && !Number.isInteger(n))) {
        const kind = whole ? 'a whole number' : 'a number';
        throw new DomainError(`${label} must be ${kind} ${above ? 'above' : 'of at least'} ${min}${max < 1e9 ? ` and at most ${max}` : ''}`, 400);
    }
    return n;
}

export function oneOf(v, allowed, label, fallback) {
    const s = blank(v) ? fallback : String(v).trim();
    if (!allowed.includes(s)) throw new DomainError(`${label} must be one of: ${allowed.join(', ')}`, 400);
    return s;
}

export const today = () => new Date().toISOString().slice(0, 10);

export function day(v, label, fallback = today()) {
    if (blank(v)) return fallback;
    const s = String(v).slice(0, 10);
    const d = new Date(`${s}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) {
        throw new DomainError(`${label} is not a valid date`, 400);
    }
    return s;
}

export function period(query = {}, days = 30) {
    const to = day(query.to, 'End date');
    const from = day(query.from, 'Start date', new Date(Date.parse(to) - (days - 1) * 864e5).toISOString().slice(0, 10));
    if (from > to) throw new DomainError('Start date must be before the end date', 400);
    return { from, to };
}

/** Turns a duplicate-key error into a readable 409. */
export async function unique(promise, message) {
    try {
        return await promise;
    } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') throw new DomainError(message, 409, 'DUPLICATE');
        throw err;
    }
}
