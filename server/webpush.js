'use strict';
/*
 * Web Push (free phone notifications) with no extra packages.
 * - VAPID (RFC 8292): the server signs each request so Google/Apple/Mozilla know it is us.
 * - Payload encryption (RFC 8291, aes128gcm): only the parent's phone can read the message.
 * Google, Apple and Mozilla deliver the message for free.
 */
const crypto = require('node:crypto');

const b64u = buf => Buffer.from(buf).toString('base64url');
const fromB64u = s => Buffer.from(String(s || ''), 'base64url');

// New signing keys. The public key goes to the browser; the private key stays on the server.
function createVapidKeys() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = privateKey.export({ format: 'jwk' });
  const pub = publicKey.export({ format: 'jwk' });
  return { publicKey: b64u(Buffer.concat([Buffer.from([4]), fromB64u(pub.x), fromB64u(pub.y)])), privateJwk: jwk };
}

// Signed token for one push service (aud = its origin), valid 12 hours
function vapidHeader(endpoint, keys, subject) {
  const aud = new URL(endpoint).origin;
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = b64u(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject }));
  const key = crypto.createPrivateKey({ key: keys.privateJwk, format: 'jwk' });
  const sig = crypto.sign('sha256', Buffer.from(`${head}.${body}`), { key, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${keys.publicKey}`;
}

// Encrypts the message for one browser subscription (keys.p256dh + keys.auth from the browser)
function encrypt(sub, plaintext) {
  const uaPublic = fromB64u(sub.keys.p256dh), authSecret = fromB64u(sub.keys.auth);
  if (uaPublic.length !== 65 || authSecret.length < 16) throw new Error('Bad subscription keys');
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey(), shared = ecdh.computeSecret(uaPublic);
  const salt = crypto.randomBytes(16);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, authSecret, Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]), 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const data = Buffer.concat([c.update(Buffer.concat([Buffer.from(plaintext), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, data]);
}

// Sends one message. Returns { ok, gone } — gone means the phone unsubscribed (delete it).
async function sendPush(sub, message, keys, subject) {
  try {
    const r = await fetch(sub.endpoint, {
      method: 'POST',
      headers: {
        TTL: '86400', Urgency: 'high', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream',
        Authorization: vapidHeader(sub.endpoint, keys, subject)
      },
      body: encrypt(sub, JSON.stringify(message)),
      signal: AbortSignal.timeout(10000)
    });
    return { ok: r.status >= 200 && r.status < 300, gone: r.status === 404 || r.status === 410, status: r.status };
  } catch (e) {
    return { ok: false, gone: false, error: String(e.message || e) };
  }
}

// Only real push services: stops the server being used to call arbitrary addresses
const PUSH_HOSTS = /(^|\.)(googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;
function validSubscription(s) {
  try {
    const u = new URL(s.endpoint);
    const testing = process.env.SIS_PUSH_TEST === '1' && u.hostname === '127.0.0.1'; // tests only: a local fake push service
    return (testing || (u.protocol === 'https:' && PUSH_HOSTS.test(u.hostname))) && fromB64u(s.keys.p256dh).length === 65 && fromB64u(s.keys.auth).length >= 16;
  } catch { return false; }
}

module.exports = { createVapidKeys, vapidHeader, encrypt, sendPush, validSubscription, PUSH_HOSTS };
