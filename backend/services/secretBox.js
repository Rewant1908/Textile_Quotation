// Encrypts secrets kept in the database (AES-256-GCM). Values saved before this existed are plain text and still readable.

import crypto from 'crypto';
import config from '../config.js';

const PREFIX = 'enc:v1:';
const key = crypto.scryptSync(process.env.SECRETS_KEY || config.auth.jwtSecret, 'erp-secret-box', 32);

export function seal(plain) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const body = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
    return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

/** Returns null when the value cannot be opened, e.g. after the key was changed. */
export function open(stored) {
    if (!stored || !String(stored).startsWith(PREFIX)) return stored || null;
    try {
        const raw = Buffer.from(stored.slice(PREFIX.length), 'base64');
        const decipher = crypto.createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
        decipher.setAuthTag(raw.subarray(12, 28));
        return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
    } catch {
        return null;
    }
}
