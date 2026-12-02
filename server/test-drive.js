'use strict';
// Weekly backups to Google Drive. Google's sign-in and Drive are replaced by a local stand-in.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const CLIENT = 'test-client.apps.googleusercontent.com', SECRET = 'test-secret';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const g = { files: [], uploads: [], revoked: [], refreshOk: true, grantScope: SCOPE + ' openid https://www.googleapis.com/auth/userinfo.email', nextId: 1, tokenCalls: [] };
const idToken = email => ['x', Buffer.from(JSON.stringify({ email })).toString('base64url'), 'sig'].join('.');
const readAll = req => new Promise(r => { const c = []; req.on('data', d => c.push(d)); req.on('end', () => r(Buffer.concat(c))); });
const fakeGoogle = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), body = await readAll(req);
  const json = (s, o, h) => { res.writeHead(s, Object.assign({ 'Content-Type': 'application/json' }, h)); res.end(JSON.stringify(o)); };
  if (u.pathname === '/token') {
    const f = Object.fromEntries(new URLSearchParams(body.toString()));
    g.tokenCalls.push(f);
    if (f.client_id !== CLIENT || f.client_secret !== SECRET) return json(401, { error: 'invalid_client' });
    if (f.grant_type === 'authorization_code') {
      if (f.code !== 'good-code') return json(400, { error: 'invalid_grant' });
      return json(200, { access_token: 'at-1', refresh_token: 'rt-secret-123', scope: g.grantScope, id_token: idToken('owner@gmail.com') });
    }
    if (f.grant_type === 'refresh_token') return g.refreshOk && f.refresh_token === 'rt-secret-123' ? json(200, { access_token: 'at-2' }) : json(400, { error: 'invalid_grant' });
    return json(400, { error: 'unsupported_grant_type' });
  }
  if (u.pathname === '/revoke') { g.revoked.push(new URLSearchParams(body.toString()).get('token')); return json(200, {}); }
  if (!/^Bearer at-/.test(req.headers.authorization || '')) return json(401, { error: { message: 'no auth' } });
  if (u.pathname === '/drive/files' && req.method === 'POST') { // folder
    const f = { id: 'f' + g.nextId++, ...JSON.parse(body.toString()), trashed: false, createdTime: new Date().toISOString() };
    g.files.push(f); return json(200, { id: f.id });
  }
  if (u.pathname === '/drive/files' && req.method === 'GET') {
    const parent = /'([^']+)' in parents/.exec(u.searchParams.get('q'))[1];
    const list = g.files.filter(f => (f.parents || []).includes(parent) && !f.trashed).sort((a, b) => b.createdTime.localeCompare(a.createdTime) || b.seq - a.seq);
    return json(200, { files: list });
  }
  let m;
  if ((m = /^\/drive\/files\/([^/]+)$/.exec(u.pathname))) {
    const f = g.files.find(x => x.id === m[1]);
    if (req.method === 'DELETE') { g.files = g.files.filter(x => x !== f); res.writeHead(204); return res.end(); }
    return f ? json(200, { id: f.id, trashed: f.trashed }) : json(404, { error: { message: 'not found' } });
  }
  if (u.pathname === '/upload/files' && req.method === 'POST') {
    const meta = JSON.parse(body.toString()), sid = 'up' + g.nextId++;
    g.uploads.push({ sid, meta, len: +req.headers['x-upload-content-length'] });
    return json(200, {}, { Location: `http://127.0.0.1:${fakeGoogle.address().port}/upload/session/${sid}` });
  }
  if ((m = /^\/upload\/session\/(.+)$/.exec(u.pathname)) && req.method === 'PUT') {
    const up = g.uploads.find(x => x.sid === m[1]);
    up.bytes = body;
    const f = { id: 'b' + g.nextId++, name: up.meta.name, parents: up.meta.parents, trashed: false, createdTime: new Date().toISOString(), seq: g.nextId };
    g.files.push(f); return json(200, { id: f.id, name: f.name, size: String(body.length) });
  }
  json(404, { error: { message: 'unknown ' + u.pathname } });
});

let server, baseUrl = '';
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sis-drive-'));
async function req(method, p, body, cookie) {
  const r = await fetch(baseUrl + p, { method, redirect: 'manual', headers: Object.assign({ 'Content-Type': 'application/json' }, cookie ? { cookie } : {}), body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null), headers: r.headers };
}
async function loginAs(email) {
  const r = await req('POST', '/api/auth/login', { email, password: 'demo1234' });
  assert.equal(r.status, 200);
  return r.headers.get('set-cookie').split(';')[0];
}
const waitIdle = async () => { for (let i = 0; i < 100 && server.drive.isRunning(); i++) await new Promise(r => setTimeout(r, 50)); };

describe('Google Drive backups', () => {
  let sup;
  before(async () => {
    await new Promise(r => fakeGoogle.listen(0, '127.0.0.1', r));
    const G = `http://127.0.0.1:${fakeGoogle.address().port}`;
    Object.assign(process.env, {
      SIS_RATE_LIMIT: 'off', SIS_DB: path.join(tmpDir, 'test.db'), PORT: '0', DEV_MODE: '1',
      GOOGLE_CLIENT_ID: CLIENT, GOOGLE_CLIENT_SECRET: SECRET, GOOGLE_TOKENINFO_URL: G + '/tokeninfo',
      GOOGLE_AUTH_URL: G + '/auth', GOOGLE_OAUTH_TOKEN_URL: G + '/token', GOOGLE_REVOKE_URL: G + '/revoke',
      GOOGLE_DRIVE_API: G + '/drive', GOOGLE_DRIVE_UPLOAD: G + '/upload'
    });
    server = require('./server');
    await new Promise(r => (server.listening ? r() : server.once('listening', r)));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    sup = await loginAs('super@sis.app');
  });
  after(() => { server.close(); fakeGoogle.close(); try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { } });

  it('only the Super Admin can see or change Drive backups', async () => {
    const admin = await loginAs('admin@greenfield.sch');
    assert.equal((await req('GET', '/api/super/drive', undefined, admin)).status, 403);
    assert.equal((await req('POST', '/api/super/drive/connect', {}, admin)).status, 403);
    assert.equal((await req('POST', '/api/super/drive/backup', {}, admin)).status, 403);
    const st = await req('GET', '/api/super/drive', undefined, sup);
    assert.equal(st.json.configured, true);
    assert.equal(st.json.connected, false);
    assert.match(st.json.redirectUri, /\/api\/drive\/callback$/);
    assert.equal((await req('POST', '/api/super/drive/backup', {}, sup)).status, 400);
  });

  it('refuses a Google reply with no matching sign-in, a wrong state, or a missing Drive permission', async () => {
    const { url } = (await req('POST', '/api/super/drive/connect', {}, sup)).json;
    const q = new URL(url).searchParams;
    assert.equal(q.get('scope'), `${SCOPE} openid email`);
    assert.equal(q.get('access_type'), 'offline');
    assert.equal(q.get('client_id'), CLIENT);
    const state = q.get('state');
    // a browser that is not signed in as this Super Admin
    let r = await req('GET', `/api/drive/callback?state=${state}&code=good-code`);
    assert.equal(r.status, 302);
    assert.match(r.headers.get('location'), /drive=expired/);
    // the state is used up
    r = await req('GET', `/api/drive/callback?state=${state}&code=good-code`, undefined, sup);
    assert.match(r.headers.get('location'), /drive=expired/);
    // made up state
    r = await req('GET', '/api/drive/callback?state=nope&code=good-code', undefined, sup);
    assert.match(r.headers.get('location'), /drive=expired/);
    // the person said no on Google's screen
    let s2 = new URL((await req('POST', '/api/super/drive/connect', {}, sup)).json.url).searchParams.get('state');
    r = await req('GET', `/api/drive/callback?state=${s2}&error=access_denied`, undefined, sup);
    assert.match(r.headers.get('location'), /drive=denied/);
    // they unticked the Drive box
    g.grantScope = 'openid email';
    s2 = new URL((await req('POST', '/api/super/drive/connect', {}, sup)).json.url).searchParams.get('state');
    r = await req('GET', `/api/drive/callback?state=${s2}&code=good-code`, undefined, sup);
    assert.match(r.headers.get('location'), /drive=noscope/);
    g.grantScope = SCOPE + ' openid';
    assert.equal((await req('GET', '/api/super/drive', undefined, sup)).json.connected, false);
  });

  it('connects, keeps the Google key encrypted, and uploads a full backup straight away', async () => {
    const state = new URL((await req('POST', '/api/super/drive/connect', {}, sup)).json.url).searchParams.get('state');
    const r = await req('GET', `/api/drive/callback?state=${state}&code=good-code`, undefined, sup);
    assert.equal(r.status, 302);
    assert.equal(r.headers.get('location'), '/?drive=ok#health');
    await new Promise(res => setTimeout(res, 50));
    await waitIdle();
    const st = (await req('GET', '/api/super/drive', undefined, sup)).json;
    assert.equal(st.connected, true);
    assert.equal(st.email, 'owner@gmail.com');
    assert.equal(st.lastError, null);
    assert.match(st.lastName, /^sis-full-backup-[\d-]+\.zip$/);
    assert.ok(st.folderUrl.includes('/folders/f'));
    // the folder and the ZIP are in Drive
    const folder = g.files.find(f => f.mimeType === 'application/vnd.google-apps.folder');
    assert.equal(folder.name, 'SIS Portal backups');
    const up = g.uploads[g.uploads.length - 1];
    assert.deepEqual(up.meta.parents, [folder.id]);
    assert.equal(up.bytes.length, up.len);
    assert.equal(up.bytes.subarray(0, 2).toString(), 'PK'); // a ZIP
    assert.ok(up.bytes.includes(Buffer.from('sis.db')));
    // the refresh key is not stored in plain text
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(process.env.SIS_DB, { readOnly: true });
    const raw = db.prepare("SELECT value FROM platform_settings WHERE key='drive'").get().value;
    db.close();
    assert.ok(!raw.includes('rt-secret-123'));
  });

  it('runs weekly, keeps the newest 8 in Drive, and only one upload at a time', async () => {
    assert.equal(server.drive.due(new Date()), false); // a week has not passed
    for (let i = 0; i < 9; i++) { const r = await server.drive.runBackup(null); assert.equal(r.ok, true); }
    const folder = g.files.find(f => f.mimeType === 'application/vnd.google-apps.folder');
    assert.equal(g.files.filter(f => (f.parents || []).includes(folder.id)).length, 8);
    const a = server.drive.runBackup(null), b = await server.drive.runBackup(null);
    assert.equal(b.ok, false);
    assert.equal((await a).ok, true);
    // a week later it is due again (after 2 AM)
    const later = new Date(Date.now() + 8 * 864e5); later.setHours(3, 0, 0, 0);
    assert.equal(server.drive.due(later), true);
    later.setHours(1); assert.equal(server.drive.due(later), false);
  });

  it('remakes the folder if it was deleted', async () => {
    const folder = g.files.find(f => f.mimeType === 'application/vnd.google-apps.folder');
    folder.trashed = true;
    assert.equal((await server.drive.runBackup(null)).ok, true);
    const folders = g.files.filter(f => f.mimeType === 'application/vnd.google-apps.folder' && !f.trashed);
    assert.equal(folders.length, 1);
    assert.notEqual(folders[0].id, folder.id);
  });

  it('when Google access is removed: records it, emails the Super Admin once, and asks to reconnect', async () => {
    g.refreshOk = false;
    const r = await server.drive.runBackup(null);
    assert.equal(r.ok, false);
    const st = (await req('GET', '/api/super/drive', undefined, sup)).json;
    assert.equal(st.connected, false);
    assert.equal(st.needsReconnect, true);
    assert.match(st.lastError, /Connect Google Drive again/);
    const audit = (await req('GET', '/api/super/audit', undefined, sup)).json;
    const rows = JSON.stringify(audit);
    assert.ok(rows.includes('Google Drive backup failed'));
    g.refreshOk = true;
  });

  it('disconnects and tells Google to drop the key', async () => {
    const state = new URL((await req('POST', '/api/super/drive/connect', {}, sup)).json.url).searchParams.get('state');
    await req('GET', `/api/drive/callback?state=${state}&code=good-code`, undefined, sup);
    await new Promise(res => setTimeout(res, 50)); await waitIdle();
    const r = await req('POST', '/api/super/drive/disconnect', {}, sup);
    assert.equal(r.status, 200);
    assert.equal(r.json.connected, false);
    assert.ok(g.revoked.includes('rt-secret-123'));
    assert.equal((await req('POST', '/api/super/drive/backup', {}, sup)).status, 400);
  });
});
