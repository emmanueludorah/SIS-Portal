'use strict';
/*
 * Off-site backups to Google Drive.
 *  - The Super Admin connects a Google account once (Google's "drive.file" permission: SIS can only see
 *    and change the files it made itself, nothing else in that Drive).
 *  - Every week SIS uploads a full backup (whole database + every photo, one ZIP) to a
 *    "SIS Portal backups" folder in that Drive and keeps the newest 8 there (about 2 months).
 *  - A failed upload is tried again the next day, and the Super Admins get one email about it.
 *  - The Google key SIS keeps is encrypted with GOOGLE_CLIENT_SECRET, so a copy of the database alone
 *    cannot be used to reach the Drive.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const { Readable } = require('node:stream');

const KEEP = 8;
const DAY = 864e5, WEEK = 7 * DAY;
const FILE_RE = /^sis-full-backup-[\d-]+\.zip$/;
const FOLDER_NAME = 'SIS Portal backups';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';

module.exports = function createDrive(ctx) {
  const { route, one, all, run, fail, audit, sendMessage, buildFullBackup, PUBLIC_URL, SUPER, enabled, DEMO_SITE, clientId, clientSecret } = ctx;
  const AUTH_URL = process.env.GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth';
  const TOKEN_URL = process.env.GOOGLE_OAUTH_TOKEN_URL || 'https://oauth2.googleapis.com/token';
  const REVOKE_URL = process.env.GOOGLE_REVOKE_URL || 'https://oauth2.googleapis.com/revoke';
  const API = (process.env.GOOGLE_DRIVE_API || 'https://www.googleapis.com/drive/v3').replace(/\/$/, '');
  const UPLOAD = (process.env.GOOGLE_DRIVE_UPLOAD || 'https://www.googleapis.com/upload/drive/v3').replace(/\/$/, '');
  const REDIRECT = PUBLIC_URL + '/api/drive/callback';
  const configured = () => !!(clientId && clientSecret);

  /* ---------- saved state (platform_settings 'drive') ---------- */
  function getState() {
    const r = one("SELECT value FROM platform_settings WHERE key='drive'");
    try { return JSON.parse(r ? r.value : '{}') || {}; } catch { return {}; }
  }
  function saveState(patch) {
    const v = Object.assign(getState(), patch);
    Object.keys(v).forEach(k => v[k] === undefined && delete v[k]);
    run("INSERT INTO platform_settings(key,value) VALUES('drive',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(v));
    return v;
  }

  /* ---------- the Google key, encrypted at rest ---------- */
  const key = () => crypto.createHash('sha256').update('sis-drive-token:' + clientSecret).digest();
  function seal(text) {
    const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key(), iv);
    const enc = Buffer.concat([c.update(text, 'utf8'), c.final()]);
    return [iv, c.getAuthTag(), enc].map(b => b.toString('base64')).join('.');
  }
  function unseal(s) {
    try {
      const [iv, tag, enc] = String(s).split('.').map(p => Buffer.from(p, 'base64'));
      const d = crypto.createDecipheriv('aes-256-gcm', key(), iv); d.setAuthTag(tag);
      return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
    } catch { return null; }
  }

  /* ---------- talking to Google ---------- */
  const form = o => new URLSearchParams(o).toString();
  async function postForm(url, data) {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form(data), signal: AbortSignal.timeout(20000) });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, json: j };
  }
  class NeedsReconnect extends Error {}
  async function accessToken() {
    const st = getState();
    const refresh = st.token && unseal(st.token);
    if (!refresh) throw new NeedsReconnect('SIS no longer has access to Google Drive. Connect it again.');
    const r = await postForm(TOKEN_URL, { grant_type: 'refresh_token', refresh_token: refresh, client_id: clientId, client_secret: clientSecret });
    if (r.json.error === 'invalid_grant') throw new NeedsReconnect('Google access was removed or has expired. Connect Google Drive again.');
    if (!r.ok || !r.json.access_token) throw new Error(`Google sign-in answered HTTP ${r.status}${r.json.error ? ': ' + r.json.error : ''}`);
    return r.json.access_token;
  }
  async function gfetch(token, url, opts = {}) {
    const r = await fetch(url, Object.assign({ signal: AbortSignal.timeout(60000) }, opts, { headers: Object.assign({ authorization: 'Bearer ' + token }, opts.headers) }));
    if (r.status === 401 || r.status === 403) {
      const j = await r.json().catch(() => ({}));
      const reason = j.error && (j.error.errors?.[0]?.reason || j.error.status || j.error.message);
      if (r.status === 401) throw new NeedsReconnect('Google access was removed or has expired. Connect Google Drive again.');
      throw new Error(`Google Drive refused the request${reason ? ' (' + reason + ')' : ''}. If your Drive is full, free up space.`);
    }
    return r;
  }
  async function ensureFolder(token) {
    const st = getState();
    if (st.folderId) {
      const r = await gfetch(token, `${API}/files/${encodeURIComponent(st.folderId)}?fields=id,trashed`);
      if (r.ok) { const f = await r.json(); if (!f.trashed) return f.id; }
    }
    const r = await gfetch(token, `${API}/files?fields=id`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder', description: 'Weekly backups made by SIS Portal. They contain private information about children and families.' })
    });
    if (!r.ok) throw new Error(`Could not create the backups folder in Google Drive (HTTP ${r.status}).`);
    const id = (await r.json()).id;
    saveState({ folderId: id });
    return id;
  }
  async function uploadFile(token, folderId, file, name) {
    const size = (await fsp.stat(file)).size;
    const start = await gfetch(token, `${UPLOAD}/files?uploadType=resumable&fields=id,name,size`, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-type': 'application/zip', 'x-upload-content-length': String(size) },
      body: JSON.stringify({ name, parents: [folderId], mimeType: 'application/zip' })
    });
    const where = start.headers.get('location');
    if (!start.ok || !where) throw new Error(`Google Drive did not accept the upload (HTTP ${start.status}).`);
    const r = await gfetch(token, where, {
      method: 'PUT', headers: { 'content-type': 'application/zip', 'content-length': String(size) },
      body: Readable.toWeb(fs.createReadStream(file)), duplex: 'half', signal: AbortSignal.timeout(60 * 60000)
    });
    if (!r.ok) throw new Error(`The upload to Google Drive failed (HTTP ${r.status}).`);
    const j = await r.json().catch(() => ({}));
    return { id: j.id, size };
  }
  // keep the newest KEEP backups in the folder; older ones made by SIS are deleted
  async function prune(token, folderId) {
    const q = `'${folderId}' in parents and trashed=false`;
    const r = await gfetch(token, `${API}/files?${new URLSearchParams({ q, orderBy: 'createdTime desc', fields: 'files(id,name,createdTime)', pageSize: '100' })}`);
    if (!r.ok) return 0;
    const old = ((await r.json()).files || []).filter(f => FILE_RE.test(f.name)).slice(KEEP);
    for (const f of old) await gfetch(token, `${API}/files/${encodeURIComponent(f.id)}`, { method: 'DELETE' }).catch(() => null);
    return old.length;
  }

  /* ---------- making a backup ---------- */
  let running = false;
  const superEmails = () => all("SELECT email FROM users WHERE role='super' AND status='Active' ORDER BY id").map(r => r.email);
  async function runBackup(user) {
    if (running) return { ok: false, error: 'A backup is already uploading.' };
    if (!configured() || !getState().token) return { ok: false, error: 'Google Drive is not connected.' };
    running = true;
    const started = new Date().toISOString();
    saveState({ lastTryAt: started });
    let zip = null;
    try {
      const token = await accessToken();
      const folderId = await ensureFolder(token);
      zip = await buildFullBackup();
      const name = zip.name;
      const up = await uploadFile(token, folderId, zip.path, name);
      const removed = await prune(token, folderId).catch(() => 0);
      saveState({ lastAt: new Date().toISOString(), lastName: name, lastSize: up.size, lastError: undefined, failNotified: undefined });
      audit(user || null, `Backup uploaded to Google Drive (${name})${removed ? `, ${removed} old backup${removed === 1 ? '' : 's'} removed` : ''}`, null);
      console.log(`Google Drive backup uploaded: ${name}`);
      return { ok: true, name, size: up.size };
    } catch (e) {
      const msg = String(e.message || e);
      const st = saveState(Object.assign({ lastError: msg }, e instanceof NeedsReconnect ? { token: undefined, needsReconnect: true } : {}));
      console.error('Google Drive backup failed:', msg);
      audit(user || null, `Google Drive backup failed: ${msg}`, null);
      if (!st.failNotified) {
        saveState({ failNotified: true });
        const body = `Hello,\n\nThe weekly SIS backup could not be uploaded to Google Drive.\n\nReason: ${msg}\n\n`
          + (e instanceof NeedsReconnect ? 'Open SIS → Service health → Google Drive backups and tap "Connect Google Drive".'
            : 'SIS will try again tomorrow. You can also open SIS → Service health → Google Drive backups and tap "Back up to Drive now".')
          + `\n\n${PUBLIC_URL}/#health`;
        superEmails().forEach(to => sendMessage('email', to, 'SIS backup to Google Drive failed', body).catch(() => null));
      }
      return { ok: false, error: msg };
    } finally {
      running = false;
      if (zip) await fsp.rm(zip.path, { force: true }).catch(() => null);
    }
  }

  // Every 10 minutes: a backup is due a week after the last good one (after 2:00 AM); a failure is retried a day later
  function due(now = new Date()) {
    const st = getState();
    if (!configured() || !st.token || running) return false;
    if (now.getHours() < 2) return false;
    const t = now.getTime();
    if (st.lastAt && t - Date.parse(st.lastAt) < WEEK - 3600000) return false;
    if (st.lastTryAt && t - Date.parse(st.lastTryAt) < DAY - 3600000) return false;
    return true;
  }
  function tick(now) { if (due(now)) runBackup(null).catch(e => console.error('drive backup', e)); }
  if (enabled) { setTimeout(() => tick(), 60000).unref(); setInterval(() => tick(), 10 * 60000).unref(); }

  /* ---------- status for the Super Admin ---------- */
  function status() {
    const st = getState(), connected = configured() && !!st.token;
    const nextAt = connected ? new Date(Math.max(Date.now(), st.lastAt ? Date.parse(st.lastAt) + WEEK : Date.now())).toISOString() : null;
    return {
      configured: configured(), connected, scheduled: !!enabled, running, keep: KEEP, redirectUri: REDIRECT,
      email: st.email || null, connectedAt: st.connectedAt || null, needsReconnect: !connected && !!st.needsReconnect,
      folderUrl: connected && st.folderId ? `https://drive.google.com/drive/folders/${st.folderId}` : null,
      lastAt: st.lastAt || null, lastName: st.lastName || null, lastSize: st.lastSize || null, lastError: st.lastError || null,
      lastTryAt: st.lastTryAt || null, nextAt
    };
  }

  /* ---------- connecting (Google's consent screen) ---------- */
  const pending = new Map(); // state -> { uid, exp }
  route('GET', '/api/super/drive', SUPER, () => status());
  route('POST', '/api/super/drive/connect', SUPER, ({ user }) => {
    if (DEMO_SITE) fail(403, 'Google Drive backups are turned off on the demo site.');
    if (!configured()) fail(400, 'Add GOOGLE_CLIENT_SECRET in Railway first (see README → Google Drive backups).');
    const now = Date.now();
    for (const [k, v] of pending) if (v.exp < now) pending.delete(k);
    const state = crypto.randomBytes(24).toString('base64url');
    pending.set(state, { uid: user.id, exp: now + 10 * 60000 });
    const url = `${AUTH_URL}?${new URLSearchParams({
      client_id: clientId, redirect_uri: REDIRECT, response_type: 'code', scope: `${SCOPE} openid email`,
      access_type: 'offline', prompt: 'consent', state, login_hint: user.email
    })}`;
    return { url };
  });
  const back = code => ({ __redirect: `/?drive=${code}#health` });
  route('GET', '/api/drive/callback', null, async ({ session, query }) => {
    const p = pending.get(String(query.state || ''));
    pending.delete(String(query.state || ''));
    const u = session.user;
    if (!p || p.exp < Date.now() || !u || u.role !== 'super' || u.id !== p.uid) return back('expired');
    if (query.error) return back(query.error === 'access_denied' ? 'denied' : 'failed');
    if (!query.code) return back('failed');
    const r = await postForm(TOKEN_URL, { grant_type: 'authorization_code', code: String(query.code), client_id: clientId, client_secret: clientSecret, redirect_uri: REDIRECT });
    if (!r.ok || !r.json.access_token) { console.error('Google Drive connect failed:', r.status, r.json.error || ''); return back('failed'); }
    if (!String(r.json.scope || '').split(/\s+/).includes(SCOPE)) return back('noscope');
    if (!r.json.refresh_token) return back('failed');
    let email = null;
    try { email = JSON.parse(Buffer.from(String(r.json.id_token).split('.')[1], 'base64url').toString('utf8')).email || null; } catch { email = null; }
    const old = getState();
    saveState({
      token: seal(r.json.refresh_token), email, connectedAt: new Date().toISOString(), connectedBy: u.id,
      needsReconnect: undefined, lastError: undefined, failNotified: undefined,
      // a different Google account gets its own folder
      folderId: old.email && old.email !== email ? undefined : old.folderId
    });
    audit(u, `Connected Google Drive backups${email ? ` (${email})` : ''}`, null);
    setImmediate(() => runBackup(u).catch(e => console.error('drive backup', e))); // first backup right away
    return back('ok');
  });
  route('POST', '/api/super/drive/backup', SUPER, ({ user }) => {
    if (!configured() || !getState().token) fail(400, 'Connect Google Drive first.');
    if (running) fail(409, 'A backup is already uploading. Please wait a few minutes.');
    setImmediate(() => runBackup(user).catch(e => console.error('drive backup', e)));
    return Object.assign(status(), { running: true });
  });
  route('POST', '/api/super/drive/disconnect', SUPER, async ({ user }) => {
    const st = getState(), refresh = st.token && unseal(st.token);
    if (refresh) await postForm(REVOKE_URL, { token: refresh }).catch(() => null);
    saveState({ token: undefined, needsReconnect: undefined, lastError: undefined, failNotified: undefined });
    audit(user, `Disconnected Google Drive backups${st.email ? ` (${st.email})` : ''}`, null);
    return status();
  });

  return { runBackup, tick, due, status, isRunning: () => running };
};
