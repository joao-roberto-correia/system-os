import crypto from 'node:crypto';

export function newSessionToken() {
  return crypto.randomBytes(32).toString('base64url');
}

export function newCsrfToken() {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashSessionToken(token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  return crypto.createHash('sha256').update(token, 'ascii').digest();
}

export function tokensEqual(stored, received) {
  if (typeof stored !== 'string' || typeof received !== 'string') return false;
  const a = Buffer.from(stored, 'utf8');
  const b = Buffer.from(received, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
