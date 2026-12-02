'use strict';
// "Sign in with Google" when a real GOOGLE_CLIENT_ID is set. Google's token check is replaced by a local stand-in.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const CLIENT = 'test-client.apps.googleusercontent.com';
const future = String(Math.floor(Date.now() / 1000) + 3600), past = String(Math.floor(Date.now() / 1000) - 60);
const TOKENS = {
  admin: { aud: CLIENT, iss: 'https://accounts.google.com', email: 'admin@greenfield.sch', email_verified: 'true', name: 'Tunde Bello', exp: future },
  newSchool: { aud: CLIENT, iss: 'accounts.google.com', email: 'NewOwner@gmail.com', email_verified: 'true', name: 'Ngozi Owner', exp: future },
  stranger: { aud: CLIENT, iss: 'https://accounts.google.com', email: 'nobody@gmail.com', email_verified: 'true', name: 'No Body', exp: future },
  otherApp: { aud: 'someone-else.apps.googleusercontent.com', iss: 'https://accounts.google.com', email: 'admin@greenfield.sch', email_verified: 'true', exp: future },
  unverified: { aud: CLIENT, iss: 'https://accounts.google.com', email: 'admin@greenfield.sch', email_verified: 'false', exp: future },
  expired: { aud: CLIENT, iss: 'https://accounts.google.com', email: 'admin@greenfield.sch', email_verified: 'true', exp: past },
  badIssuer: { aud: CLIENT, iss: 'https://evil.example', email: 'admin@greenfield.sch', email_verified: 'true', exp: future }
};
const fakeGoogle = http.createServer((req, res) => {
  const t = new URL(req.url, 'http://x').searchParams.get('id_token');
  const info = TOKENS[t];
  res.writeHead(info ? 200 : 400, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(info || { error: 'invalid_token' }));
});

let server, baseUrl = '';
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sis-google-'));
async function post(p, body) {
  const r = await fetch(baseUrl + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, json: await r.json().catch(() => null), headers: r.headers };
}

describe('Sign in with Google (live client ID)', () => {
  before(async () => {
    await new Promise(r => fakeGoogle.listen(0, '127.0.0.1', r));
    process.env.SIS_RATE_LIMIT = 'off'; // the security test turns limits on for itself
process.env.SIS_DB = path.join(tmpDir, 'test.db');
    process.env.PORT = '0';
    process.env.DEV_MODE = '1';
    process.env.GOOGLE_CLIENT_ID = CLIENT;
    process.env.GOOGLE_TOKENINFO_URL = `http://127.0.0.1:${fakeGoogle.address().port}/tokeninfo`;
    server = require('./server');
    await new Promise(r => (server.listening ? r() : server.once('listening', r)));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => { server.close(); fakeGoogle.close(); try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { } });

  it('tells the app to show the real Google button and allows Google in the security headers', async () => {
    const r = await fetch(baseUrl + '/api/auth/config');
    const cfg = await r.json();
    assert.equal(cfg.googleClientId, CLIENT);
    assert.equal(cfg.devGoogle, false);
    const csp = r.headers.get('content-security-policy');
    assert.ok(csp.includes('https://accounts.google.com/gsi/client') && csp.includes('frame-src https://accounts.google.com/gsi/'));
  });

  it('signs in an existing user with a valid Google token', async () => {
    const r = await post('/api/auth/google', { intent: 'signin', credential: 'admin' });
    assert.equal(r.status, 200);
    assert.equal(r.json.user.email, 'admin@greenfield.sch');
    assert.ok(r.headers.get('set-cookie'));
  });

  it('rejects tokens for another app, unverified emails, expired tokens, wrong issuers and junk', async () => {
    for (const t of ['otherApp', 'unverified', 'expired', 'badIssuer', 'not-a-token']) {
      const r = await post('/api/auth/google', { intent: 'signin', credential: t });
      assert.equal(r.status, 401, t);
    }
    // typing an email is not enough once real Google is on
    assert.equal((await post('/api/auth/google', { intent: 'signin', email: 'admin@greenfield.sch' })).status, 400);
  });

  it('asks unknown Google users to sign up, and lets a new school sign up with Google', async () => {
    assert.equal((await post('/api/auth/google', { intent: 'signin', credential: 'stranger' })).status, 404);
    const r = await post('/api/auth/google', {
      intent: 'signup', credential: 'newSchool', name: 'Mrs. Ngozi Owner', schoolName: 'Owner Academy', city: 'Abuja', plan: 'Basic', term: 'Term 2', terms: true,
      email: 'someone-else@gmail.com' // ignored: the email always comes from Google
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.user.email, 'newowner@gmail.com');
    assert.equal(r.json.user.school.name, 'Owner Academy');
    // the same Google account can't create a second school
    assert.equal((await post('/api/auth/google', { intent: 'signup', credential: 'newSchool', schoolName: 'Again', name: 'X Y', terms: true })).status, 409);
    // and can now sign in
    assert.equal((await post('/api/auth/google', { intent: 'signin', credential: 'newSchool' })).status, 200);
  });
});
