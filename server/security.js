'use strict';
/*
 * Security helpers: client IP, rate limits and two-step verification (TOTP, as used by
 * Google Authenticator, Microsoft Authenticator, Authy, 1Password…).
 * No outside packages: only Node's crypto.
 */
const crypto = require('node:crypto');

/* ---------- client IP ----------
 * On Railway (or with TRUST_PROXY=1) the app sits behind a proxy, so the visitor's address
 * comes from X-Real-IP / the last X-Forwarded-For entry (the one the proxy added).
 */
const trustProxy = () => process.env.TRUST_PROXY === '1' || !!process.env.RAILWAY_ENVIRONMENT;
function clientIp(req) {
  if (trustProxy()) {
    const real = String(req.headers['x-real-ip'] || '').trim();
    if (real) return real;
    const fwd = String(req.headers['x-forwarded-for'] || '').split(',').map(s => s.trim()).filter(Boolean);
    if (fwd.length) return fwd[fwd.length - 1];
  }
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

/* ---------- rate limits (in memory, per server) ----------
 * hit(name, key, max, windowMs) counts one event; returns seconds to wait when over the limit, else 0.
 * SIS_RATE_LIMIT=off turns limits off (used by the test suite).
 */
const buckets = new Map();
const limitsOn = () => process.env.SIS_RATE_LIMIT !== 'off';
function hit(name, key, max, windowMs) {
  if (!limitsOn()) return 0;
  const k = name + '|' + key, now = Date.now();
  let b = buckets.get(k);
  if (!b || b.reset <= now) { b = { count: 0, reset: now + windowMs }; buckets.set(k, b); }
  b.count += 1;
  return b.count > max ? Math.max(1, Math.ceil((b.reset - now) / 1000)) : 0;
}
// Is a key already over its limit (without counting a new event)?
function over(name, key, max) {
  if (!limitsOn()) return 0;
  const b = buckets.get(name + '|' + key), now = Date.now();
  return b && b.reset > now && b.count >= max ? Math.max(1, Math.ceil((b.reset - now) / 1000)) : 0;
}
function resetLimits() { buckets.clear(); }
// Forget every counter of one kind whose key ends with this value (e.g. all networks' wrong tries for one email)
function forget(name, suffix) { for (const k of buckets.keys()) if (k.startsWith(name + '|') && k.endsWith('|' + suffix)) buckets.delete(k); }
// Forget expired entries every 10 minutes so memory stays small
setInterval(() => { const now = Date.now(); for (const [k, b] of buckets) if (b.reset <= now) buckets.delete(k); }, 600000).unref();

/* ---------- two-step verification (TOTP, RFC 6238) ---------- */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32Encode(buf) {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
function base32Decode(str) {
  const clean = String(str || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, value = 0; const out = [];
  for (const ch of clean) {
    value = (value << 5) | B32.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
const newTotpSecret = () => base32Encode(crypto.randomBytes(20));
function totpAt(secret, counter) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', base32Decode(secret)).update(msg).digest();
  const off = h[h.length - 1] & 15;
  const n = ((h[off] & 127) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return String(n % 1000000).padStart(6, '0');
}
const stepNow = (t = Date.now()) => Math.floor(t / 30000);
/* Check a 6-digit code (allowing 30 seconds of clock drift either way).
   Returns the time step it matched (so it can't be used twice), or 0 if wrong. */
function checkTotp(secret, code, lastStep = 0, t = Date.now()) {
  const c = String(code || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(c) || !secret) return 0;
  const now = stepNow(t);
  for (const s of [now, now - 1, now + 1]) {
    if (s <= lastStep) continue;
    const want = Buffer.from(totpAt(secret, s)), got = Buffer.from(c);
    if (crypto.timingSafeEqual(want, got)) return s;
  }
  return 0;
}
const otpauthUrl = (secret, account, issuer = 'SIS') =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

/* Recovery codes: 8 one-time codes like "k7m2-9qpx-w4"; only their SHA-256 hashes are stored */
const hashCode = c => crypto.createHash('sha256').update(String(c).toLowerCase().replace(/[^a-z0-9]/g, '')).digest('hex');
function newRecoveryCodes(n = 8) {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: n }, () => {
    const b = crypto.randomBytes(10);
    const s = Array.from(b, x => abc[x % abc.length]).join('');
    return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 10)}`;
  });
}

module.exports = { clientIp, hit, over, resetLimits, forget, newTotpSecret, totpAt, checkTotp, stepNow, otpauthUrl, newRecoveryCodes, hashCode, base32Decode };
