'use strict';
// School times (gate windows, late cut-off, absence alerts, "today") are Nigerian time, whatever clock the
// hosting platform runs on (Railway and most clouds use UTC). Set TZ to override.
process.env.TZ = process.env.TZ || 'Africa/Lagos';
/* SIS web server: static files + JSON API. Zero npm dependencies (Node 22.13+ / 24). */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { FEATURES, PLAN_RANK, featuresOf, DB_FILE, db, one, all, run, tx, hashPw, checkPw, seed, ymd, hhmm, pad, EARLY_CHILDHOOD, PRIMARY, JUNIOR, SENIOR, SS_COMMON, SS_SCIENCE, SS_ARTS, SS_COMMERCIAL, subjectsOf, PLANS, DEFAULT_SETTINGS, DEFAULT_ASSESSMENT } = require('./db');

const PORT = process.env.PORT !== undefined ? +process.env.PORT : 5173;
// On a hosting platform (NODE_ENV=production) listen on every network interface so the platform can reach the app
const HOST = process.env.HOST || (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');
const PUBLIC_URL = (process.env.PUBLIC_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const WEBHOOK = process.env.NOTIFY_WEBHOOK_URL || '';           // optional: POST {channel,to,subject,body} to an SMS/email relay
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || ''; // not needed for "Sign in with Google"; needed for Google Drive backups
const GOOGLE_TOKENINFO_URL = process.env.GOOGLE_TOKENINFO_URL || 'https://oauth2.googleapis.com/tokeninfo';
// Dev mode is OFF unless you ask for it (npm run dev:server / npm run demo, or DEV_MODE=1) and never runs with NODE_ENV=production.
// In dev mode, reset/invite links are shown in the UI and Google sign-in can be simulated without real Google keys.
const DEV_MODE = (process.env.DEV_MODE === '1' || process.argv.includes('--dev')) && process.env.NODE_ENV !== 'production';
const DEV_LINKS = DEV_MODE && !WEBHOOK; // show reset/invite links in the UI while no real delivery is set up
const COOKIE_SECURE = /^https:/.test(PUBLIC_URL);
const IDLE_MS = 30 * 60000, MAX_SESSION_MS = 12 * 3600000;
const STATIC = path.join(__dirname, '..', 'dist');
const STARTED = Date.now();

/*
 * First run. Locally the database fills with the demo schools (password demo1234).
 * On a live server (NODE_ENV=production) there is NO demo data, because demo1234 is public:
 * set SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD and that Super Admin is created instead.
 * SEED_DEMO=1 forces the demo data (only for a public demo site with nothing real on it).
 */
const LIVE = process.env.NODE_ENV === 'production';
// DEMO_SITE=1: a public demo with sample data only. The sign-in page offers one-tap demo accounts,
// and the sample data resets every night (03:00 Lagos time) so visitors always see a clean demo.
const DEMO_SITE = process.env.DEMO_SITE === '1';
if (!LIVE || process.env.SEED_DEMO === '1' || DEMO_SITE) {
  if (seed()) console.log('Database created and seeded with sample data.');
  // the demo school shows every feature, including Premium ones
  if (DEMO_SITE) run("UPDATE schools SET plan='Premium' WHERE id=1");
  // Demo Super Admin: only the owner signs in, with DEMO_SUPER_PASSWORD (set in Railway, never in the code).
  // Without it, Super Admin can't sign in on the demo at all (the public demo1234 never works for it).
  if (DEMO_SITE) {
    const dsp = String(process.env.DEMO_SUPER_PASSWORD || '');
    run("UPDATE users SET pw_hash=? WHERE role='super'", dsp.length >= 10 ? hashPw(dsp) : 'disabled');
    console.log(dsp.length >= 10 ? 'Demo Super Admin: signs in with DEMO_SUPER_PASSWORD.' : 'Demo Super Admin: sign-in turned off (set DEMO_SUPER_PASSWORD, 10+ characters, to use it).');
  }
} else if (!one("SELECT id FROM users WHERE role='super' LIMIT 1")) {
  const email = String(process.env.SUPER_ADMIN_EMAIL || '').trim().toLowerCase(), pw = String(process.env.SUPER_ADMIN_PASSWORD || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || pw.length < 10 || !/\d/.test(pw) || !/[a-z]/i.test(pw)) {
    console.error('No Super Admin yet. Set SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD (10+ characters, with letters and a number), then restart.');
  } else {
    run("INSERT INTO users(school_id,name,email,role,status,pw_hash,created) VALUES(NULL,'Super Admin',?,'super','Active',?,?)", email, hashPw(pw), new Date().toISOString());
    console.log(`Super Admin created for ${email}. You can remove SUPER_ADMIN_PASSWORD from the settings now.`);
  }
}

// Score sheets marked before schools could set their own score setup keep the original one
run(`UPDATE sheets SET scheme=? WHERE scheme IS NULL AND EXISTS(SELECT 1 FROM scores sc WHERE sc.sheet_id=sheets.id AND sc.parts IS NULL
  AND (sc.ca1 IS NOT NULL OR sc.ca2 IS NOT NULL OR sc.test IS NOT NULL OR sc.assign IS NOT NULL OR sc.exam IS NOT NULL))`, JSON.stringify(DEFAULT_ASSESSMENT));

/* ======================= helpers ======================= */
class HttpError extends Error { constructor(status, msg, extra) { super(msg); this.status = status; this.extra = extra; } }
const fail = (status, msg, extra) => { throw new HttpError(status, msg, extra); };
// photos and logos are stored as files (see server/storage.js); back up this folder together with the database
const sec = require('./security');
const storage = require('./storage')({ dir: process.env.UPLOAD_DIR || path.join(path.dirname(DB_FILE), 'uploads'), fail });
const nowIso = () => new Date().toISOString();
const today = () => ymd(new Date());
const minsOf = s => { const m = /^(\d{1,2}):(\d{2})$/.exec(s || ''); return m ? +m[1] * 60 + +m[2] : NaN; };
const nowMins = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const fmt12 = s => { const m = minsOf(s); if (isNaN(m)) return s || ''; let h = Math.floor(m / 60); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return pad(h) + ':' + pad(m % 60) + ' ' + ap; };
const isEmail = s => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(s || ''));
const isPhone = s => /^(\+?234|0)[789][01]\d{8}$/.test(String(s || '').replace(/\s/g, ''));
const str = (v, max = 200) => String(v == null ? '' : v).trim().slice(0, max);
const J = (s, d) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
const token = () => crypto.randomBytes(32).toString('base64url');
const school = id => one('SELECT * FROM schools WHERE id=?', id);
const settingsOf = s => { const x = J(s && s.settings, {}); return Object.assign({}, DEFAULT_SETTINGS, x, { notify: Object.assign({}, DEFAULT_SETTINGS.notify, x.notify), templates: Object.assign({}, DEFAULT_SETTINGS.templates, x.templates) }); };
const saveSettings = (sid, patch) => { const s = school(sid), cur = settingsOf(s); run('UPDATE schools SET settings=? WHERE id=?', JSON.stringify(Object.assign(cur, patch)), sid); };
const activeTerm = sid => one("SELECT * FROM terms WHERE school_id=? AND status='Active' ORDER BY id LIMIT 1", sid);
const termLabel = t => t ? t.name + ', ' + t.session : '';
const cardCode = (id, ver) => ver > 1 ? id + '-V' + ver : id;
const isSchoolDay = d => d.getDay() > 0 && d.getDay() < 6;
const gradeOf = (n, grades) => { for (const g of grades) if (n >= g[1]) return g[0]; return 'F'; };

function audit(user, msg, schoolId) {
  const sid = schoolId !== undefined ? schoolId : (user ? user.school_id : null);
  const s = sid ? school(sid) : null;
  run('INSERT INTO audit(at,who,school_id,school,msg) VALUES(?,?,?,?,?)', nowIso(), user ? user.email : 'System', sid || null, s ? (s.short || s.name) : 'Platform', msg);
}

/* ======================= notifications ======================= */
// Email through Brevo (https://www.brevo.com) when BREVO_API_KEY and EMAIL_FROM are set (read at send time)
const brevoOn = () => !!(process.env.BREVO_API_KEY && process.env.EMAIL_FROM);
const escHtml = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function emailHtml(subject, body) {
  const text = escHtml(body).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#1F6FB2">$1</a>').replace(/\n/g, '<br>');
  return `<!doctype html><html><body style="margin:0;background:#F4F7FA;font-family:Arial,Helvetica,sans-serif;color:#0B2545">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:12px;border:1px solid #DCE3EA">
<tr><td style="padding:18px 24px;border-bottom:1px solid #DCE3EA;font-weight:bold;font-size:18px;color:#0B2545">SIS</td></tr>
<tr><td style="padding:24px;font-size:15px;line-height:1.55">${text}</td></tr>
<tr><td style="padding:14px 24px;border-top:1px solid #DCE3EA;font-size:12px;color:#4A5C73">Sent by SIS · School Information System</td></tr>
</table></td></tr></table></body></html>`;
}
async function sendBrevo(to, subject, body) {
  const r = await fetch(process.env.BREVO_API_URL || 'https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', 'api-key': process.env.BREVO_API_KEY },
    body: JSON.stringify(Object.assign({
      sender: { name: process.env.EMAIL_FROM_NAME || 'SIS', email: process.env.EMAIL_FROM },
      to: [{ email: to }], subject: subject || 'Message from SIS', textContent: body, htmlContent: emailHtml(subject, body)
    }, process.env.EMAIL_REPLY_TO ? { replyTo: { email: process.env.EMAIL_REPLY_TO } } : {})),
    signal: AbortSignal.timeout(15000)
  });
  if (!r.ok) { let m = ''; try { m = (await r.json()).message || ''; } catch { /* no body */ } throw new Error(`Brevo answered HTTP ${r.status}${m ? ': ' + m : ''}`); }
}
let parentApp = null; // set up further down (server/parentapp.js); sends free phone alerts to the parent app
const deliveryDriver = () => [brevoOn() ? 'Email: Brevo' : WEBHOOK ? 'Email: webhook relay' : 'Email: console log', WEBHOOK ? 'SMS: webhook relay' : 'SMS: console log'].join(' · ');

async function sendMessage(channel, to, subject, body, notificationId) {
  const id = Number(run("INSERT INTO outbox(created,channel,to_addr,subject,body,status,notification_id) VALUES(?,?,?,?,?,'Queued',?)", nowIso(), channel, to, subject || null, body, notificationId || null).lastInsertRowid);
  try {
    if (channel === 'email' && brevoOn()) await sendBrevo(to, subject, body);
    else if (WEBHOOK) {
      const r = await fetch(WEBHOOK, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ channel, to, subject, body }), signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error('Relay answered HTTP ' + r.status);
    } else console.log(`\n[${channel.toUpperCase()} to ${to}]${subject ? ' ' + subject + ':' : ''}\n  ${body.replace(/\n/g, '\n  ')}`);
    run("UPDATE outbox SET status='Sent' WHERE id=?", id); return true;
  } catch (e) { run("UPDATE outbox SET status='Failed', error=? WHERE id=?", String(e.message || e), id); return false; }
}
const KIND_KEY = { Arrival: 'arrival', 'Late arrival': 'late', Departure: 'departure', Absent: 'absent', Collected: 'collected' };
const ALERTS = ['arrival', 'late', 'absent', 'departure', 'collected'];
// SMS / email for each alert. Schools saved before this setting existed keep their old on/off choices.
function channelsOf(s) {
  const saved = J(s.settings, {}), def = DEFAULT_SETTINGS.channels, out = {};
  ALERTS.forEach(k => {
    const c = saved.channels && saved.channels[k];
    if (c) { out[k] = { sms: !!c.sms, email: !!c.email }; return; }
    const n = Object.assign({}, DEFAULT_SETTINGS.notify, saved.notify), on = n[k === 'collected' ? 'departure' : k] !== false;
    out[k] = { sms: on && n.sms !== false && def[k].sms, email: on && n.email !== false && def[k].email };
  });
  return out;
}
const alertOn = (s, kind) => { const c = channelsOf(s)[KIND_KEY[kind]]; return !!(c && (c.sms || c.email)); };
function queueNotification(schoolId, student, kind, time) {
  const s = school(schoolId), cfg = settingsOf(s); if (!hasFeature(s, 'alerts') || !alertOn(s, kind)) return null;
  const body = cfg.templates[KIND_KEY[kind]].replace(/\{student\}/g, student.name).replace(/\{school\}/g, s.name).replace(/\{time\}/g, fmt12(time));
  const id = Number(run("INSERT INTO notifications(school_id,student_id,kind,created,status,body) VALUES(?,?,?,?,'Pending',?)", schoolId, student.id, kind, nowIso(), body).lastInsertRowid);
  setImmediate(() => deliverNotification(id).catch(e => console.error('notify', e)));
  return id;
}
// Same as queueNotification, with a custom message (e.g. "collected by Mrs. Obi")
function notifyCustom(schoolId, student, kind, body) {
  const s = school(schoolId); if (!hasFeature(s, 'alerts') || !alertOn(s, kind)) return null;
  const id = Number(run("INSERT INTO notifications(school_id,student_id,kind,created,status,body) VALUES(?,?,?,?,'Pending',?)", schoolId, student.id, kind, nowIso(), body).lastInsertRowid);
  setImmediate(() => deliverNotification(id).catch(e => console.error('notify', e)));
  return id;
}
async function deliverNotification(id) {
  const n = one('SELECT * FROM notifications WHERE id=?', id); if (!n) return;
  const g = one('SELECT * FROM guardians WHERE student_id=?', n.student_id) || {}, use = channelsOf(school(n.school_id))[KIND_KEY[n.kind]] || { sms: true, email: true };
  // the parent app first: it is free, and when the parent's phone gets it the SMS is skipped
  let app = 0;
  try { if (parentApp) app = await parentApp.pushToStudent(n.school_id, n.student_id, { kind: n.kind, title: school(n.school_id).name, body: n.body, tag: `${n.kind}-${n.student_id}` }); } catch (e) { console.error('push', e); }
  const ch = []; if (use.sms && g.phone && !app) ch.push(['sms', g.phone]); if (use.email && g.email) ch.push(['email', g.email]);
  let status = 'Failed', err = null;
  if (!ch.length && !app) err = use.sms && !use.email ? 'No guardian phone on file' : !use.sms && use.email ? 'No guardian email on file' : 'No guardian phone or email on file';
  else { const ok = await Promise.all(ch.map(([c, to]) => sendMessage(c, to, c === 'email' ? 'Attendance notice' : null, n.body, id))); status = app || ok.some(Boolean) ? 'Delivered' : 'Failed'; if (status === 'Failed') err = 'Delivery failed on every channel'; }
  const used = (app ? ['App'] : []).concat(ch.map(c => c[0] === 'sms' ? 'SMS' : 'email'));
  run('UPDATE notifications SET status=?, error=?, channels=?, attempts=attempts+1 WHERE id=?', status, err, used.join(' + ') || '—', id);
  if (n.kind !== 'Absent') run('UPDATE attendance SET notice=? WHERE student_id=? AND date=?', status, n.student_id, ymd(new Date(n.created)));
}
async function emailLink(user, kind, byUser) {
  const t = token(), hours = kind === 'reset' ? 0.5 : 24 * 7;
  run('INSERT INTO tokens(token,user_id,kind,expires,by_user) VALUES(?,?,?,?,?)', t, user.id, kind, new Date(Date.now() + hours * 3600000).toISOString(), byUser || null);
  const link = PUBLIC_URL + '/?t=' + t;
  const body = kind === 'reset' ? `Hello ${user.name},\n\nUse this link to choose a new SIS password. It expires in 30 minutes:\n${link}\n\nIf you did not ask for this, ignore this email.`
    : `Hello ${user.name},\n\nYou have been invited to the School Information System. Activate your account here (link valid for 7 days):\n${link}`;
  await sendMessage('email', user.email, kind === 'reset' ? 'Reset your SIS password' : 'Activate your SIS account', body);
  return DEV_LINKS ? link : undefined;
}

/* ======================= sessions ======================= */
function parseCookies(h) { const o = {}; (h || '').split(';').forEach(p => { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); }); return o; }
const setCookie = (res, v, maxAge) => res.setHeader('Set-Cookie', `sis_sid=${v}; Path=/; HttpOnly; SameSite=Lax${COOKIE_SECURE ? '; Secure' : ''}; Max-Age=${maxAge}`);
// A suspended school keeps one door open: its School Admins can sign in, with only Billing and Support available.
// (Unpaid invoice, trial ended, or suspended by the Super Admin.) Teachers, students and gate scanners stay out.
const billingAccessOnly = (u, sc) => !!sc && sc.status === 'Suspended' && ['billing', 'trial', 'manual'].includes(sc.suspended_reason) && u.role === 'admin';
const BILLING_LOCK_ROUTES = /^\/api\/(auth\/|data$|billing\/|invoices\/[^/]+$|support|updates\/seen$|export\/school$)/; // a school can always take its data
function loadSession(req) {
  const t = parseCookies(req.headers.cookie).sis_sid; if (!t) return { none: true };
  const s = one('SELECT s.*, u.id uid FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=?', t); if (!s) return { expired: true };
  const now = Date.now();
  if (now - Date.parse(s.last_seen) > IDLE_MS || now - Date.parse(s.created) > MAX_SESSION_MS) { run('DELETE FROM sessions WHERE token=?', t); return { expired: true }; }
  const u = one('SELECT * FROM users WHERE id=?', s.user_id);
  if (!u || u.status !== 'Active' || u.role === 'gate') { if (u) run('DELETE FROM sessions WHERE user_id=?', u.id); return { expired: true }; }
  let billingLock = false;
  if (u.school_id) {
    const sc = school(u.school_id);
    if (sc.status === 'Suspended') {
      if (billingAccessOnly(u, sc)) billingLock = true;
      else { run('DELETE FROM sessions WHERE user_id=?', u.id); return { expired: true }; }
    }
  }
  if (now - Date.parse(s.last_seen) > 30000) run('UPDATE sessions SET last_seen=? WHERE token=?', nowIso(), t);
  return { user: u, token: t, billingLock };
}
const publicUser = u => { const s = u.school_id ? school(u.school_id) : null; return { id: u.id, name: u.name, email: u.email, role: u.role, studentId: u.student_id, twoStep: !!u.totp_on, hasPassword: !!u.pw_hash, school: s ? { id: s.id, name: s.name, short: s.short, status: s.status, logo: s.logo || '' } : null }; };
const suspendedHint = sid => { const r = school(sid).suspended_reason; return r === 'billing' ? 'Your school has an unpaid SIS invoice. Ask your School Admin to sign in and pay it to restore access.' : r === 'trial' ? "Your school's free trial has ended. Ask your School Admin to sign in and pay to continue." : r === 'manual' ? "Your school's SIS account is suspended. Ask your School Admin to sign in and contact SIS support." : 'Contact SIS support or your school office.'; };
const lockMessage = sid => school(sid).suspended_reason === 'manual'
  ? "Your school's account is suspended. Only Billing and Support are available. Contact SIS support to restore access."
  : "Your school's access is paused because of an unpaid invoice. Pay it on the Billing page to restore access.";
const loginFails = new Map(); // unknown-email attempt counter, so responses do not reveal which emails exist

/* ---------- rate limits and sign-in protection ----------
 * Per visitor IP (a whole school can share one IP, so limits on successful use are generous; limits on
 * failures are strict). Over the limit: HTTP 429 with Retry-After.
 */
function limit(req, name, max, windowMs, msg, key) {
  const wait = sec.hit(name, key || sec.clientIp(req), max, windowMs);
  if (wait) fail(429, msg || 'Too many attempts. Please wait a few minutes and try again.', { retryAfter: wait });
}
/* Wrong passwords / codes. Two counters, so a busy school network isn't punished for ordinary typos:
   - the same email from one network: 10 wrong tries in 15 minutes pauses sign-in for THAT email from that network
   - a whole network: 100 wrong tries in 15 minutes (someone trying many accounts) pauses sign-in from it
   Lots of students each mistyping once stays far below both. */
const FAIL_ACCT = 10, FAIL_NET = 100, FAIL_WINDOW = 15 * 60000;
function guardFailures(req, who) {
  const ip = sec.clientIp(req);
  let wait = sec.over('fail-net', ip, FAIL_NET);
  if (wait) fail(429, 'Too many wrong sign-in attempts from your network. Please wait 15 minutes and try again.', { retryAfter: wait });
  if (who) {
    wait = sec.over('fail-acct', ip + '|' + who, FAIL_ACCT);
    if (wait) fail(429, 'Too many wrong attempts for this account. Please wait 15 minutes, or ask your School Admin to unlock it.', { retryAfter: wait });
  }
}
function noteFailure(req, who) {
  const ip = sec.clientIp(req);
  sec.hit('fail-net', ip, FAIL_NET, FAIL_WINDOW);
  if (who) sec.hit('fail-acct', ip + '|' + who, FAIL_ACCT, FAIL_WINDOW);
}
/* Unlock an account early (Super Admin: anyone; School Admin: their own staff and students) */
function unlockAccount(actor, u) {
  const wasLocked = !!(u.locked_until && Date.parse(u.locked_until) > Date.now());
  run('UPDATE users SET fails=0, locked_until=NULL WHERE id=?', u.id);
  sec.forget('fail-acct', u.email);
  audit(actor, `Unlocked ${u.email}`, u.school_id);
  if (wasLocked) sendMessage('email', u.email, 'Your SIS account was unlocked',
    `Hello ${u.name},\n\n${actor.name} unlocked your SIS account, so you can sign in again now.\n\nIf you can't remember your password, use "Forgot password" on the sign-in page:\n${PUBLIC_URL}`).catch(() => {});
  return { ok: true, wasLocked };
}
const isLocked = u => !!(u.locked_until && Date.parse(u.locked_until) > Date.now());
const device = req => {
  const ua = String(req.headers['user-agent'] || '');
  const os = /Android/i.test(ua) ? 'Android' : /iPhone|iPad/i.test(ua) ? 'iPhone/iPad' : /Windows/i.test(ua) ? 'Windows' : /Mac OS/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : 'Unknown device';
  const br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'browser';
  return `${br} on ${os}`;
};
const lagosTime = () => new Date().toLocaleString('en-GB', { timeZone: 'Africa/Lagos', dateStyle: 'medium', timeStyle: 'short' });
// Super Admin sign-ins are emailed to that Super Admin, so an unexpected one is noticed at once
function signInAlert(req, u, how) {
  if (u.role !== 'super') return;
  sendMessage('email', u.email, 'New Super Admin sign-in to SIS',
    `Hello ${u.name},\n\nYour SIS Super Admin account was just signed in to.\n\nWhen: ${lagosTime()} (Lagos time)\nHow: ${how}\nDevice: ${device(req)}\nNetwork (IP): ${sec.clientIp(req)}\n\nIf this was you, there's nothing to do.\nIf it wasn't, reset your password now and turn on two-step verification:\n${PUBLIC_URL}`).catch(() => {});
}
/* Two-step verification at sign-in: after the password (or Google) is accepted, accounts with it turned on
   get a short-lived ticket instead of a session, and must send a 6-digit code (or a recovery code). */
const twoStepTickets = new Map();
function twoStepTicket(u, how) {
  const t = crypto.randomBytes(24).toString('hex');
  twoStepTickets.set(t, { uid: u.id, how, exp: Date.now() + 5 * 60000, tries: 0 });
  if (twoStepTickets.size > 5000) for (const [k, v] of twoStepTickets) if (v.exp < Date.now()) twoStepTickets.delete(k);
  return { needCode: true, ticket: t };
}
function finishSignIn(req, res, u, how) {
  if (u.totp_on) return twoStepTicket(u, how);
  const out = issueSession(res, u);
  signInAlert(req, u, how);
  return out;
}

/* ======================= router ======================= */
const ROUTES = [];
// Routes that belong to a paid feature (see FEATURES in db.js). Public parent-link routes check it themselves.
const FEATURE_ROUTES = [
  [/^\/api\/(pickup\/|settings\/pickup$)/, 'pickup'],
  [/^\/api\/(gate\/|cards\/)/, 'gate'],
  [/^\/api\/(exams|attempts|questions)(\/|$)/, 'cbt'],
  [/^\/api\/profile-links(\/|$)/, 'parentLinks'],
  [/^\/api\/family-links(\/|$)/, 'parentApp'],
  [/^\/api\/(settings\/notifications$|notifications\/)/, 'alerts']
];
const featureOfRoute = pattern => (FEATURE_ROUTES.find(([re]) => re.test(pattern)) || [])[1] || null;
const route = (method, pattern, roles, fn) => ROUTES.push({ method, pattern, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), roles, fn, feature: featureOfRoute(pattern) });
const hasFeature = (s, k) => !!s && featuresOf(s.plan).includes(k);
function needFeature(s, k) {
  if (hasFeature(s, k)) return;
  const [plan, label] = FEATURES[k];
  fail(403, `${label} ${/s$/.test(label) ? 'are' : 'is'} part of the ${plan} plan. The School Admin can change plan on the Billing page.`, { upgrade: plan, feature: k });
}
const own = (row, u) => { if (!row || row.school_id !== u.school_id) fail(404, 'Not found.'); return row; };

/* ---------- auth ---------- */
route('GET', '/api/auth/config', null, () => ({
  devLinks: DEV_LINKS,
  demo: DEMO_SITE,
  devGoogle: DEV_MODE && !GOOGLE_CLIENT_ID,
  trialDays: billing.getSettings().trialDays,
  googleOAuthEnabled: Boolean(GOOGLE_CLIENT_ID),
  googleClientId: GOOGLE_CLIENT_ID,
  plans: PLANS
}));
route('GET', '/api/auth/me', null, ({ session }) => { if (!session.user) fail(401, 'Not signed in.', { expired: !!session.expired }); return { user: publicUser(session.user), devLinks: DEV_LINKS }; });
function issueSession(res, u) {
  const t = token();
  run('UPDATE users SET fails=0, locked_until=NULL, last_login=? WHERE id=?', nowIso(), u.id);
  run('INSERT INTO sessions(token,user_id,created,last_seen) VALUES(?,?,?,?)', t, u.id, nowIso(), nowIso());
  setCookie(res, t, MAX_SESSION_MS / 1000);
  return { user: publicUser(u) };
}
/* Academic calendar: a Nigerian session runs September to July (Sept 2026 → "2026/2027").
   Term 1 ≈ Sept–Dec, Term 2 ≈ Jan–Apr, Term 3 ≈ May–Aug. */
const TERM_NAMES = ['Term 1', 'Term 2', 'Term 3'];
const sessionNow = (d = new Date()) => { const y = d.getFullYear(); return d.getMonth() >= 8 ? `${y}/${y + 1}` : `${y - 1}/${y}`; };
const termNow = (d = new Date()) => { const m = d.getMonth(); return m >= 8 ? 'Term 1' : m <= 3 ? 'Term 2' : 'Term 3'; };
// Create the three terms of the current session with `current` active (earlier terms Closed, later Scheduled)
function createSessionTerms(sid, current) {
  const cur = TERM_NAMES.includes(current) ? current : termNow(), at = TERM_NAMES.indexOf(cur), session = sessionNow();
  TERM_NAMES.forEach((name, i) => run('INSERT INTO terms(school_id,session,name,status) VALUES(?,?,?,?)', sid, session, name, i < at ? 'Closed' : i === at ? 'Active' : 'Scheduled'));
}
// "#RRGGBB" in upper case, or '' when missing or not a colour
const cleanHex = v => { const h = str(v, 7); return /^#[0-9a-fA-F]{6}$/.test(h) ? h.toUpperCase() : ''; };
function createSchoolAndAdmin({ schoolName, city, plan, logo, name, email, pwHash, authProvider, term, reportColor, reportAccent, res }) {
  const sname = str(schoolName, 120);
  const uname = str(name, 100);
  const cleanEmail = str(email, 160).toLowerCase();
  const cleanCity = str(city, 80) || '—';
  const cleanPlan = PLANS.some(p => p[0] === plan) ? plan : 'Standard';
  const cleanLogo = storage.accept(logo, 'logos', '', { strict: false });
  if (sname.length < 2) fail(400, 'Enter your school name.', { field: 'schoolName' });
  if (uname.length < 2) fail(400, 'Enter your full name.', { field: 'name' });
  if (!isEmail(cleanEmail)) fail(400, 'Enter a valid email address.', { field: 'em' });
  if (one('SELECT id FROM users WHERE email=?', cleanEmail)) fail(409, 'This email already has an account. Please sign in instead.', { field: 'em' });
  const uid = tx(() => {
    const sid = Number(run(
      "INSERT INTO schools(name,short,city,plan,status,email,logo,settings,created) VALUES(?,?,?,?,'Trial',?,?,?,?)",
      sname, sname.split(/\s+/).slice(0, 2).join(' '), cleanCity, cleanPlan, cleanEmail, cleanLogo,
      // report card colours picked from the uploaded logo (only when a logo was kept)
      JSON.stringify(Object.assign({}, DEFAULT_SETTINGS, cleanLogo ? { reportColor: cleanHex(reportColor), reportAccent: cleanHex(reportAccent) } : {})), nowIso()
    ).lastInsertRowid);
    createSessionTerms(sid, term);
    run('UPDATE schools SET trial_ends=? WHERE id=?', billing.trialEndFor(), sid); // free trial starts today
    return Number(run(
      "INSERT INTO users(school_id,name,email,role,status,pw_hash,auth_provider,created) VALUES(?,?,?,'admin','Active',?,?,?)",
      sid, uname, cleanEmail, pwHash || null, authProvider || 'email', nowIso()
    ).lastInsertRowid);
  });
  const created = one('SELECT * FROM users WHERE id=?', uid);
  audit(created, `Signed up ${sname} (${authProvider === 'google' ? 'Google' : 'Email'})`, created.school_id);
  return issueSession(res, created);
}
route('POST', '/api/auth/login', null, ({ req, body, res }) => {
  const email = str(body.email).toLowerCase(), pw = String(body.password || '');
  guardFailures(req, email);
  limit(req, 'login', 300, 10 * 60000); // generous: a whole school (or a CBT lab) can share one IP
  if (!isEmail(email) || !pw) fail(400, 'Enter your email and password.');
  const u = one('SELECT * FROM users WHERE email=?', email), now = Date.now();
  if (!u) { noteFailure(req, email); if (loginFails.size > 10000) loginFails.clear(); const n = (loginFails.get(email) || 0) + 1; loginFails.set(email, n % 5); if (n >= 5) fail(423, 'Account locked.'); fail(401, 'Email or password is incorrect.', { left: 5 - n }); }
  if (u.locked_until && Date.parse(u.locked_until) > now) fail(423, 'Account locked.', { until: u.locked_until });
  if (!u.pw_hash) fail(401, 'This account uses Google Sign-In. Click Continue with Google or reset your password.');
  if (!checkPw(pw, u.pw_hash)) {
    noteFailure(req, email);
    const n = u.fails + 1;
    if (n >= 5) {
      run('UPDATE users SET fails=0, locked_until=? WHERE id=?', new Date(now + 15 * 60000).toISOString(), u.id);
      audit(null, `Locked ${u.email} after 5 failed sign-in attempts (IP ${sec.clientIp(req)})`, u.school_id);
      sendMessage('email', u.email, 'Your SIS account was locked for 15 minutes',
        `Hello ${u.name},\n\nSomeone entered the wrong password for your SIS account 5 times, so it is locked for 15 minutes.\n\nWhen: ${lagosTime()} (Lagos time)\nDevice: ${device(req)}\nNetwork (IP): ${sec.clientIp(req)}\n\nIf this wasn't you, reset your password once the lock ends:\n${PUBLIC_URL}`).catch(() => {});
      fail(423, 'Account locked.');
    }
    run('UPDATE users SET fails=? WHERE id=?', n, u.id); fail(401, 'Email or password is incorrect.', { left: 5 - n });
  }
  if (u.role === 'gate') fail(403, 'Separate gate login is deactivated.', { hint: 'Sign in as School Admin and open Gate scanner from the dashboard.' });
  if (u.status === 'Suspended') fail(403, 'This account is deactivated.', { hint: 'Ask your School Admin to restore access.' });
  if (u.status === 'Invited') fail(403, 'This account is not activated yet.', { hint: 'Use the link in your invitation email to set a password.' });
  if (u.school_id && school(u.school_id).status === 'Suspended' && !billingAccessOnly(u, school(u.school_id))) fail(403, "Your school's access is suspended.", { hint: suspendedHint(u.school_id) });
  return finishSignIn(req, res, u, 'Email and password');
});
// Second step of sign-in: the 6-digit code from the authenticator app, or a one-time recovery code
route('POST', '/api/auth/2fa/verify', null, ({ req, body, res }) => {
  guardFailures(req);
  { const tk = twoStepTickets.get(str(body.ticket, 100)); if (tk) { const tu = one('SELECT email FROM users WHERE id=?', tk.uid); if (tu) guardFailures(req, tu.email); } }
  const t = twoStepTickets.get(str(body.ticket, 100));
  if (!t || t.exp < Date.now()) { twoStepTickets.delete(str(body.ticket, 100)); fail(410, 'This sign-in took too long. Please sign in again.'); }
  const u = one('SELECT * FROM users WHERE id=?', t.uid);
  if (!u || !u.totp_on) { twoStepTickets.delete(body.ticket); fail(410, 'Please sign in again.'); }
  const code = str(body.code, 40);
  let okStep = sec.checkTotp(u.totp_secret, code, u.totp_last), usedRecovery = false;
  if (!okStep && code.replace(/[^a-z0-9]/gi, '').length >= 10) {
    const list = JSON.parse(u.totp_recovery || '[]'), h = sec.hashCode(code), i = list.indexOf(h);
    if (i >= 0) { list.splice(i, 1); run('UPDATE users SET totp_recovery=? WHERE id=?', JSON.stringify(list), u.id); usedRecovery = true; }
  }
  if (!okStep && !usedRecovery) {
    noteFailure(req, u.email);
    t.tries += 1;
    if (t.tries >= 5) { twoStepTickets.delete(body.ticket); audit(null, `5 wrong two-step codes for ${u.email} (IP ${sec.clientIp(req)})`, u.school_id); fail(410, 'Too many wrong codes. Please sign in again.'); }
    fail(401, 'That code is not right. Check the 6-digit code in your authenticator app and try again.', { left: 5 - t.tries });
  }
  twoStepTickets.delete(body.ticket);
  if (okStep) run('UPDATE users SET totp_last=? WHERE id=?', okStep, u.id);
  if (usedRecovery) audit(u, `Signed in with a recovery code (${JSON.parse(one('SELECT totp_recovery FROM users WHERE id=?', u.id).totp_recovery || '[]').length} left)`, u.school_id);
  const out = issueSession(res, u);
  signInAlert(req, u, t.how + ' + two-step code' + (usedRecovery ? ' (recovery code)' : ''));
  return Object.assign(out, usedRecovery ? { recoveryLeft: JSON.parse(one('SELECT totp_recovery FROM users WHERE id=?', u.id).totp_recovery || '[]').length } : {});
});

/* Two-step verification set-up (School Admins and Super Admins) */
const TWO_STEP_ROLES = ['super', 'admin'];
route('POST', '/api/auth/2fa/setup', TWO_STEP_ROLES, async ({ user }) => {
  if (DEMO_SITE) fail(403, 'Two-step verification is turned off on the demo site, so every visitor can sign in.');
  if (user.totp_on) fail(400, 'Two-step verification is already on.');
  const secret = sec.newTotpSecret();
  run('UPDATE users SET totp_secret=?, totp_on=0, totp_last=0 WHERE id=?', secret, user.id);
  const url = sec.otpauthUrl(secret, user.email, 'SIS');
  const qr = await require('qrcode').toDataURL(url, { margin: 1, width: 240 });
  return { secret: secret.replace(/(.{4})/g, '$1 ').trim(), url, qr };
});
route('POST', '/api/auth/2fa/enable', TWO_STEP_ROLES, ({ req, user, body, session }) => {
  limit(req, '2fa-enable', 10, 15 * 60000, 'Too many tries. Please wait a few minutes.', 'u' + user.id);
  const u = one('SELECT * FROM users WHERE id=?', user.id);
  if (u.totp_on) fail(400, 'Two-step verification is already on.');
  if (!u.totp_secret) fail(400, 'Start the set-up again.');
  const step = sec.checkTotp(u.totp_secret, body.code, 0);
  if (!step) fail(400, 'That code is not right. Type the 6-digit code your authenticator app shows now.', { field: 'code' });
  const codes = sec.newRecoveryCodes();
  run('UPDATE users SET totp_on=1, totp_last=?, totp_recovery=? WHERE id=?', step, JSON.stringify(codes.map(sec.hashCode)), u.id);
  run('DELETE FROM sessions WHERE user_id=? AND token<>?', u.id, session.token); // sign out other devices
  audit(user, 'Turned on two-step verification');
  sendMessage('email', u.email, 'Two-step verification is on for your SIS account',
    `Hello ${u.name},\n\nTwo-step verification was turned on for your SIS account (${lagosTime()}, ${device(req)}). From now on you'll need a code from your authenticator app to sign in.\n\nKeep your recovery codes somewhere safe.\n\nIf this wasn't you, contact SIS support at once.`).catch(() => {});
  return { ok: true, recoveryCodes: codes };
});
route('POST', '/api/auth/2fa/disable', TWO_STEP_ROLES, ({ req, user, body }) => {
  limit(req, '2fa-disable', 10, 15 * 60000, 'Too many tries. Please wait a few minutes.', 'u' + user.id);
  const u = one('SELECT * FROM users WHERE id=?', user.id);
  if (!u.totp_on) fail(400, 'Two-step verification is already off.');
  if (u.pw_hash && !checkPw(String(body.password || ''), u.pw_hash)) fail(400, 'Your password is incorrect.', { field: 'password' });
  const step = sec.checkTotp(u.totp_secret, body.code, u.totp_last);
  if (!step) fail(400, 'That code is not right.', { field: 'code' });
  run('UPDATE users SET totp_on=0, totp_secret=NULL, totp_last=0, totp_recovery=NULL WHERE id=?', u.id);
  audit(user, 'Turned off two-step verification');
  sendMessage('email', u.email, 'Two-step verification was turned off',
    `Hello ${u.name},\n\nTwo-step verification was turned off for your SIS account (${lagosTime()}, ${device(req)}).\n\nIf this wasn't you, reset your password and contact SIS support at once.`).catch(() => {});
  return { ok: true };
});
route('POST', '/api/auth/2fa/recovery', TWO_STEP_ROLES, ({ req, user, body }) => {
  limit(req, '2fa-enable', 10, 15 * 60000, 'Too many tries. Please wait a few minutes.', 'u' + user.id);
  const u = one('SELECT * FROM users WHERE id=?', user.id);
  if (!u.totp_on) fail(400, 'Turn on two-step verification first.');
  const step = sec.checkTotp(u.totp_secret, body.code, u.totp_last);
  if (!step) fail(400, 'That code is not right.', { field: 'code' });
  const codes = sec.newRecoveryCodes();
  run('UPDATE users SET totp_last=?, totp_recovery=? WHERE id=?', step, JSON.stringify(codes.map(sec.hashCode)), u.id);
  audit(user, 'Made new two-step recovery codes');
  return { ok: true, recoveryCodes: codes };
});
route('POST', '/api/auth/signup', null, ({ req, body, res }) => {
  limit(req, 'signup', 10, 60 * 60000, 'Too many new school accounts from your network. Please try again in an hour.');
  if (!pwOk(body.password)) fail(400, 'Use at least 8 characters with a letter and a number.', { field: 'pw' });
  if (!body.terms) fail(400, 'You must accept the terms to continue.', { field: 'terms' });
  return createSchoolAndAdmin({
    schoolName: body.schoolName, city: body.city, plan: body.plan, logo: body.logo, term: body.term, reportColor: body.reportColor, reportAccent: body.reportAccent,
    name: body.name, email: body.email, pwHash: hashPw(body.password), authProvider: 'email', res
  });
});
/* Check a Google ID token (from the "Sign in with Google" button) with Google, and return the verified
   email and name. Rejects tokens made for another app, unverified emails and expired tokens. */
async function verifyGoogleCredential(credential) {
  let info;
  try {
    const resp = await fetch(GOOGLE_TOKENINFO_URL + '?id_token=' + encodeURIComponent(String(credential)), { signal: AbortSignal.timeout(8000) });
    if (!resp.ok) fail(401, 'Google could not confirm this sign-in. Please try again.');
    info = await resp.json();
  } catch (e) {
    if (e.status) throw e;
    fail(503, 'Could not reach Google to confirm your sign-in. Check your connection and try again.');
  }
  const verified = info.email_verified === true || info.email_verified === 'true';
  if (info.aud !== GOOGLE_CLIENT_ID) fail(401, 'This Google sign-in was not made for SIS.');
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(info.iss)) fail(401, 'This Google sign-in could not be confirmed.');
  if (info.exp && Number(info.exp) * 1000 < Date.now()) fail(401, 'This Google sign-in has expired. Please try again.');
  if (!verified || !isEmail(info.email)) fail(401, 'Your Google email address is not verified.');
  const email = String(info.email).toLowerCase();
  return { email, name: str(info.name || email.split('@')[0], 100) };
}
route('POST', '/api/auth/google', null, async ({ req, body, res }) => {
  guardFailures(req);
  limit(req, 'google', 60, 10 * 60000);
  const intent = body.intent === 'signup' ? 'signup' : 'signin';
  if (intent === 'signup') limit(req, 'signup', 10, 60 * 60000, 'Too many new school accounts from your network. Please try again in an hour.');
  let email = '';
  let name = '';
  if (GOOGLE_CLIENT_ID) {
    if (!body.credential) fail(400, 'Use the Sign in with Google button to continue.');
    ({ email, name } = await verifyGoogleCredential(body.credential));
    if (intent === 'signup' && str(body.name, 100).length >= 2) name = str(body.name, 100); // the name they typed for the school account
  } else if (DEV_MODE && !GOOGLE_CLIENT_ID) {
    email = str(body.email, 160).toLowerCase();
    name = str(body.name || email.split('@')[0], 100);
    if (!isEmail(email)) fail(400, 'Enter a valid Gmail or Google email address.', { field: 'em' });
  } else {
    fail(503, 'Google sign-in is not configured on this server.');
  }
  const existing = one('SELECT * FROM users WHERE email=?', email);
  if (intent === 'signup') {
    if (existing) fail(409, 'This Google email already has an account. Sign in with Google instead.', { field: 'em' });
    if (!body.terms) fail(400, 'You must accept the terms to continue.', { field: 'terms' });
    return createSchoolAndAdmin({
      schoolName: body.schoolName, city: body.city, plan: body.plan, logo: body.logo, term: body.term, reportColor: body.reportColor, reportAccent: body.reportAccent,
      name, email, pwHash: null, authProvider: 'google', res
    });
  }
  if (!existing) fail(404, 'No SIS account found for that Google email. Sign up to register your school.', { field: 'em' });
  if (!GOOGLE_CLIENT_ID && existing.auth_provider !== 'google') {
    fail(403, 'This account uses password sign-in. Enter your email and password or set up live Google OAuth.');
  }
  if (existing.role === 'gate') fail(403, 'Separate gate login is deactivated. Sign in as School Admin to use Gate scanner.');
  if (existing.status === 'Suspended') fail(403, 'This account is deactivated.', { hint: 'Ask your School Admin to restore access.' });
  if (existing.status === 'Invited') fail(403, 'This account is not activated yet.', { hint: 'Use the link in your invitation email to set a password.' });
  if (existing.school_id && school(existing.school_id).status === 'Suspended' && !billingAccessOnly(existing, school(existing.school_id))) fail(403, "Your school's access is suspended.", { hint: suspendedHint(existing.school_id) });
  return finishSignIn(req, res, existing, 'Google');
});
route('POST', '/api/auth/logout', null, ({ session, res }) => { if (session.token) run('DELETE FROM sessions WHERE token=?', session.token); setCookie(res, '', 0); return { ok: true }; });
route('POST', '/api/auth/forgot', null, async ({ req, body }) => {
  limit(req, 'forgot', 10, 15 * 60000, 'Too many reset requests from your network. Please wait 15 minutes.');
  const email = str(body.email).toLowerCase(); if (!isEmail(email)) fail(400, 'Enter a valid email address.');
  const u = one("SELECT * FROM users WHERE email=? AND status='Active'", email);
  // at most 3 reset emails an hour per address (the answer looks the same either way, so it reveals nothing)
  let devLink; if (u && !sec.hit('forgot-email', email, 3, 60 * 60000)) devLink = await emailLink(u, 'reset');
  return { ok: true, devLink };
});
function useToken(t, kind) {
  const r = one('SELECT t.*, u.name, u.email, u.role, u.school_id, u.status FROM tokens t JOIN users u ON u.id=t.user_id WHERE t.token=?', str(t, 100));
  if (!r || r.used || Date.parse(r.expires) < Date.now() || (kind && r.kind !== kind)) fail(410, 'This link has expired or was already used.');
  return r;
}
route('GET', '/api/auth/token/:t', null, ({ req, params }) => {
  limit(req, 'token', 60, 15 * 60000);
  const r = useToken(params.t), s = r.school_id ? school(r.school_id) : null, by = r.by_user ? one('SELECT name, role FROM users WHERE id=?', r.by_user) : null;
  const ROLE = { super: 'Super Admin', admin: 'School Admin', teacher: 'Teacher', student: 'Student', gate: 'Gate operator' };
  return { kind: r.kind, name: r.name, email: r.email, role: ROLE[r.role], school: s ? s.name : 'SIS Platform', by: by ? by.name + ', ' + ROLE[by.role] : null };
});
const pwOk = p => typeof p === 'string' && p.length >= 8 && /\d/.test(p) && /[a-zA-Z]/.test(p) && p.length <= 200;
route('POST', '/api/auth/reset', null, ({ req, body }) => {
  limit(req, 'token', 60, 15 * 60000);
  const r = useToken(body.token, 'reset'); if (!pwOk(body.password)) fail(400, 'Use at least 8 characters with a letter and a number.');
  tx(() => { run('UPDATE users SET pw_hash=?, fails=0, locked_until=NULL WHERE id=?', hashPw(body.password), r.user_id); run('UPDATE tokens SET used=1 WHERE user_id=?', r.user_id); run('DELETE FROM sessions WHERE user_id=?', r.user_id); });
  audit({ email: r.email, school_id: r.school_id }, 'Reset password'); return { ok: true };
});
route('POST', '/api/auth/invite', null, ({ req, body }) => {
  limit(req, 'token', 60, 15 * 60000);
  const r = useToken(body.token, 'invite'); if (!pwOk(body.password)) fail(400, 'Use at least 8 characters with a letter and a number.'); if (!body.terms) fail(400, 'You must accept the terms to continue.');
  tx(() => { run("UPDATE users SET pw_hash=?, status='Active', fails=0 WHERE id=?", hashPw(body.password), r.user_id); run('UPDATE tokens SET used=1 WHERE user_id=?', r.user_id); });
  audit({ email: r.email, school_id: r.school_id }, 'Activated account'); return { ok: true };
});
route('POST', '/api/auth/password', ['super', 'admin', 'teacher', 'student', 'gate'], ({ req, user, body, session }) => {
  limit(req, 'pw-change', 10, 15 * 60000, 'Too many tries. Please wait a few minutes.', 'u' + user.id);
  if (DEMO_SITE) fail(403, 'Passwords can\'t be changed on the demo site, so every visitor can sign in.');
  if (user.pw_hash && !checkPw(body.current || '', user.pw_hash)) fail(400, 'Current password is incorrect.', { field: 'cp' });
  if (!pwOk(body.password)) fail(400, 'Use at least 8 characters with a letter and a number.', { field: 'pw' });
  run('UPDATE users SET pw_hash=? WHERE id=?', hashPw(body.password), user.id); run('DELETE FROM sessions WHERE user_id=? AND token<>?', user.id, session.token);
  audit(user, 'Changed own password'); return { ok: true };
});

/* ======================= data bundles ======================= */
function todayAttendance(sid) { const m = {}; all('SELECT * FROM attendance WHERE school_id=? AND date=?', sid, today()).forEach(a => m[a.student_id] = a); return m; }
const STUDENT_COLS = `s.*, g.name gname, g.phone gphone, g.email gemail, g.rel grel, g.alt_phone galt, g.occupation gocc, g.address gaddr, g.emerg_name gemn, g.emerg_phone gemp, c.status card, c.ver cardver,
    u.id portal_id, u.email portal_email, u.status portal_status, u.last_login portal_last_login, u.locked_until portal_locked_until`;
const STUDENT_JOINS = `FROM students s LEFT JOIN guardians g ON g.student_id=s.id LEFT JOIN cards c ON c.student_id=s.id
    LEFT JOIN users u ON u.student_id=s.id AND u.school_id=s.school_id AND u.role='student'`;
function studentsOf(sid, where = '', ...args) {
  return all(`SELECT ${STUDENT_COLS} ${STUDENT_JOINS} WHERE s.school_id=? ${where} ORDER BY s.class_name, s.id`, sid, ...args).map(studentRow);
}
function studentRow(s) {
  {
    const parts = String(s.name || '').trim().split(/\s+/);
    return {
      id: s.id, name: s.name,
      firstName: s.first_name || parts[0] || '',
      middleName: s.middle_name || (parts.length > 2 ? parts.slice(1, -1).join(' ') : ''),
      surname: s.surname || (parts.length > 1 ? parts[parts.length - 1] : ''),
      cls: s.class_name, gender: s.gender || '', dob: s.dob || '', enrolled: s.enrolled || '', status: s.status,
      photo: s.photo || '', nationality: s.nationality || 'Nigerian', stateOrigin: s.state_origin || '', lga: s.lga || '', address: s.address || '',
      admissionType: s.admission_type || 'New', session: s.session || '2026/2027', term: s.term || 'Term 1',
      section: s.section || (/^(Creche|KG|Nursery)/i.test(s.class_name) ? 'Early Childhood' : /^SS/i.test(s.class_name) ? 'Senior Secondary' : /^(Primary|Grade)/i.test(s.class_name) ? 'Primary' : 'Junior Secondary'),
      arm: s.arm || (s.class_name.match(/\d\s*([A-Z])$/) || ['', ''])[1],
      boarding: s.boarding || 'Day', prevSchool: s.prev_school || '',
      medical: J(s.medical, {}), documents: J(s.documents, {}), confirmation: J(s.confirmation, null),
      guardian: {
        name: s.gname || '', phone: s.gphone || '', email: s.gemail || '', rel: s.grel || 'Parent',
        altPhone: s.galt || '', occupation: s.gocc || '', address: s.gaddr || '', emergName: s.gemn || '', emergPhone: s.gemp || ''
      },
      card: s.card || 'Not issued', cardVer: s.cardver || 1, code: cardCode(s.id, s.cardver || 1),
      portal: s.portal_id ? { id: s.portal_id, email: s.portal_email, status: s.portal_status, lastLogin: s.portal_last_login, locked: !!(s.portal_locked_until && Date.parse(s.portal_locked_until) > Date.now()) } : null
    };
  }
}

/* ---------- students in pages (big schools) ----------
   Today's label for students with no scan: "Not arrived" until arrivals close, then "Absent". */
const missingLabel = s => nowMins() < minsOf(settingsOf(s).arrClose || '12:00') ? 'Not arrived' : 'Absent';
const attOf = r => r.a_status ? { arr: r.a_arr, dep: r.a_dep, status: r.a_status, notice: r.a_notice, edited: r.a_edited } : null;
function studentPage(sch, f = {}) {
  const miss = missingLabel(sch), w = ['s.school_id=?'], args = [today(), sch.id];
  if (f.status && f.status !== 'All') { w.push('s.status=?'); args.push(f.status); }
  if (f.cls && f.cls !== 'All classes') { w.push('s.class_name=?'); args.push(f.cls); }
  const ids = f.ids ? String(f.ids).split(',').map(x => x.trim()).filter(Boolean).slice(0, 500) : null;
  if (ids) { w.push(`s.id IN (${ids.map(() => '?').join(',') || "''"})`); args.push(...ids); }
  if (f.card && f.card !== 'All') { if (f.card === 'Not issued') w.push("(c.status IS NULL OR c.status='Not issued')"); else { w.push('c.status=?'); args.push(f.card); } }
  if (f.att && f.att !== 'All') {
    if (f.att === miss) w.push(f.att === 'Absent' ? "(a.status IS NULL OR a.status='Absent')" : 'a.status IS NULL');
    else if (f.att === 'Not arrived') w.push('0');
    else { w.push('a.status=?'); args.push(f.att); }
  }
  const q = str(f.q, 80).replace(/[%_\\]/g, '');
  if (q) { w.push('(s.name LIKE ? OR s.id LIKE ? OR g.phone LIKE ? OR g.name LIKE ?)'); const like = `%${q}%`; args.push(like, like, like, like); }
  const from = `${STUDENT_JOINS} LEFT JOIN attendance a ON a.student_id=s.id AND a.date=? WHERE ${w.join(' AND ')}`;
  const total = one(`SELECT COUNT(*) n ${from}`, ...args).n;
  const all_ = f.size === 'all';
  if (all_ && !(f.cls && f.cls !== 'All classes') && !ids) fail(400, 'Choose a class to list all its students.');
  const size = all_ ? 3000 : Math.min(200, Math.max(1, Math.floor(+f.size) || 50));
  const pages = Math.max(1, Math.ceil(total / size)), page = Math.min(pages, Math.max(1, Math.floor(+f.page) || 1));
  const rows = all(`SELECT ${STUDENT_COLS}, a.arr a_arr, a.dep a_dep, a.status a_status, a.notice a_notice, a.edited a_edited ${from}
    ORDER BY s.class_name, s.name, s.id LIMIT ? OFFSET ?`, ...args, size, (page - 1) * size)
    .map(r => Object.assign(studentRow(r), { att: attOf(r), attStatus: r.a_status || miss }));
  return { rows, total, page, pages, size };
}
// Numbers for the dashboard, ID cards and students pages, worked out on the server
function studentStats(sch) {
  const sid = sch.id, d = today();
  const c = one(`SELECT COUNT(*) total, SUM(s.status='Active') active,
      SUM(s.status='Active' AND a.status IN ('Present','Late','Departed','Early release')) arrived,
      SUM(s.status='Active' AND a.status='Late') late,
      SUM(s.status='Active' AND (a.dep IS NOT NULL OR a.status='Departed')) departed,
      SUM(c.status='Active') cardActive, SUM(c.status='Deactivated') cardOff, SUM(c.status IS NULL OR c.status='Not issued') cardNone,
      SUM(s.status='Active' AND (c.status IS NULL OR c.status='Not issued')) missingCards
    FROM students s LEFT JOIN cards c ON c.student_id=s.id LEFT JOIN attendance a ON a.student_id=s.id AND a.date=? WHERE s.school_id=?`, d, sid);
  const byHour = {};
  all(`SELECT CAST(substr(a.arr,1,2) AS INTEGER) h, COUNT(*) n FROM attendance a JOIN students s ON s.id=a.student_id
       WHERE a.school_id=? AND a.date=? AND a.arr IS NOT NULL AND s.status='Active' GROUP BY h`, sid, d).forEach(r => { byHour[r.h] = r.n; });
  const n = k => c[k] || 0;
  return {
    total: n('total'), active: n('active'), arrived: n('arrived'), late: n('late'), departed: n('departed'),
    absent: n('active') - n('arrived'), missingLabel: missingLabel(sch), byHour,
    cards: { Active: n('cardActive'), Deactivated: n('cardOff'), 'Not issued': n('cardNone') }, missingCards: n('missingCards')
  };
}
const recentScans = sid => all("SELECT sc.at, sc.mode, sc.result, s.name FROM scans sc JOIN students s ON s.id=sc.student_id WHERE sc.school_id=? AND sc.at>=? AND sc.result IN ('Present','Late','Departed') ORDER BY sc.at DESC LIMIT 10", sid, new Date(new Date().setHours(0, 0, 0, 0)).toISOString());
// School rows for the Super Admin, with counts fetched for the whole page in three queries
function schoolRows(list) {
  if (!list.length) return [];
  const ids = list.map(x => x.id), qs = ids.map(() => '?').join(',');
  const stu = {}, staff = {}, admin = {};
  all(`SELECT school_id, COUNT(*) n FROM students WHERE status='Active' AND school_id IN (${qs}) GROUP BY school_id`, ...ids).forEach(r => { stu[r.school_id] = r.n; });
  all(`SELECT school_id, COUNT(*) n FROM users WHERE role IN ('admin','teacher','gate') AND status<>'Suspended' AND school_id IN (${qs}) GROUP BY school_id`, ...ids).forEach(r => { staff[r.school_id] = r.n; });
  all(`SELECT school_id, email FROM users WHERE role='admin' AND school_id IN (${qs}) ORDER BY id DESC`, ...ids).forEach(r => { admin[r.school_id] = r.email; });
  return list.map(x => Object.assign(schoolInfo(x), {
    students: stu[x.id] || 0, staff: staff[x.id] || 0, admin: admin[x.id] || '—',
    trialEnds: x.trial_ends || null, suspendedReason: x.suspended_reason || null, billingCycle: x.billing_cycle || 'term'
  }));
}
// Shared paging rules for Super Admin lists: 50 per page (max 200), size=all for CSV export
function pageOf(f, total, maxAll = 20000) {
  const size = f.size === 'all' ? maxAll : Math.min(200, Math.max(1, Math.floor(+f.size) || 50));
  const pages = Math.max(1, Math.ceil(total / size)), page = Math.min(pages, Math.max(1, Math.floor(+f.page) || 1));
  return { size, pages, page, offset: (page - 1) * size };
}
const likeOf = v => { const q = str(v, 80).replace(/[%_\\]/g, ''); return q ? `%${q}%` : ''; };
function schoolInfo(s) { return { id: s.id, name: s.name, short: s.short, city: s.city, plan: s.plan, status: s.status, motto: s.motto, email: s.email, phone: s.phone, address: s.address, logo: s.logo || '', appIconFor: s.app_icon_src || '', settings: settingsOf(s), alertChannels: channelsOf(s) }; }
function eventsFor(sid, role) {
  const audClause = role === 'student'
    ? "AND e.audience IN ('All','Students')"
    : role === 'teacher'
      ? "AND e.audience IN ('All','Teachers')"
      : '';
  return all(`SELECT e.*, u.name creator FROM events e LEFT JOIN users u ON u.id=e.created_by WHERE e.school_id=? ${audClause} ORDER BY e.event_date ASC, e.start_time ASC, e.id DESC`, sid)
    .map(e => ({
      id: e.id, title: e.title, category: e.category, eventDate: e.event_date,
      startTime: e.start_time || '', endTime: e.end_time || '', location: e.location || '',
      description: e.description || '', audience: e.audience || 'All',
      createdBy: e.creator || 'School Admin', created: e.created
    }));
}
function unreadEventsCount(sid, u) {
  const seen = u.events_seen_at || '';
  const audClause = u.role === 'student' ? "AND audience IN ('All','Students')" : "AND audience IN ('All','Teachers')";
  return one(`SELECT COUNT(*) n FROM events WHERE school_id=? ${audClause} AND created>?`, sid, seen).n;
}
function examStatus(x, now = Date.now()) {
  if (x.status !== 'Scheduled') return x.status;
  if (now < Date.parse(x.starts)) return 'Scheduled';
  return now < Date.parse(x.ends) ? 'Live' : 'Closed';
}
function examRow(x) {
  const t = x.teacher_id ? one('SELECT name FROM users WHERE id=?', x.teacher_id) : null, qs = all('SELECT q.type FROM exam_questions eq JOIN questions q ON q.id=eq.question_id WHERE eq.exam_id=?', x.id);
  const sub = one("SELECT COUNT(*) n, SUM(CASE WHEN theory IS NULL AND theory_max>0 THEN 1 ELSE 0 END) unmarked FROM attempts WHERE exam_id=? AND status='Submitted'", x.id);
  return { id: x.id, title: x.title, kind: x.kind || 'Exam', cls: x.class_name, subject: x.subject, teacherId: x.teacher_id, teacher: t ? t.name : '—', starts: x.starts, ends: x.ends, mins: x.mins, status: examStatus(x), released: !!x.released,
    settings: J(x.settings, {}), instructions: x.instructions, q: qs.length, theory: qs.filter(q => q.type === 'Theory').length, submissions: sub.n, unmarked: sub.unmarked || 0 };
}
const questionRow = q => ({ id: q.id, subject: q.subject, topic: q.topic, type: q.type, text: q.text, options: J(q.options, null), answer: q.answer });

/* term results and report cards live in server/academics.js */

function ensureSheets(u) {
  const term = activeTerm(u.school_id); if (!term) return;
  all('SELECT * FROM assignments WHERE school_id=? AND teacher_id=?', u.school_id, u.id).forEach(a => {
    if (earlyOff(u.school_id, a.class_name)) return; // early years report cards are turned off
    let sh = one('SELECT * FROM sheets WHERE term_id=? AND class_name=? AND subject=?', term.id, a.class_name, a.subject);
    if (!sh) { run("INSERT INTO sheets(school_id,term_id,class_name,subject,teacher_id,status) VALUES(?,?,?,?,?,'Draft')", u.school_id, term.id, a.class_name, a.subject, u.id); sh = one('SELECT * FROM sheets WHERE term_id=? AND class_name=? AND subject=?', term.id, a.class_name, a.subject); }
    if (['Draft', 'Returned'].includes(sh.status)) all("SELECT id FROM students WHERE school_id=? AND class_name=? AND status='Active'", u.school_id, a.class_name)
      .forEach(s => run('INSERT OR IGNORE INTO scores(sheet_id,student_id) VALUES(?,?)', sh.id, s.id));
  });
}
// Early years classes (Creche, Nursery, KG) are rated on skills, not scored
const isEarlyCls = c => /^(?:Creche|Nursery|KG)\b/i.test(String(c || '').trim()) || /^(?:Nursery|KG)\s*\d/i.test(String(c || '').trim());
const RATINGS = ['Emerging', 'Developing', 'Achieved'];
/* ---------- score setup (CA parts + exam = 100) ---------- */
const SCHEME_MAX_CA = 6;
// A saved setup is used only if it is still valid; otherwise the original one
function validScheme(list) {
  if (!Array.isArray(list) || list.length < 2 || list.length > SCHEME_MAX_CA + 1) return null;
  const keys = new Set(); let total = 0;
  for (const [i, c] of list.entries()) {
    if (!c || typeof c.key !== 'string' || !/^[a-z0-9]{1,12}$/.test(c.key) || keys.has(c.key)) return null;
    if (!(Number.isInteger(c.max) && c.max >= 1 && c.max <= 100) || !str(c.label, 20)) return null;
    if (!!c.exam !== (i === list.length - 1)) return null;
    keys.add(c.key); total += c.max;
  }
  return total === 100 ? list : null;
}
const assessmentOf = s => validScheme(settingsOf(s).assessment) || DEFAULT_ASSESSMENT;
const schemeOf = sh => validScheme(J(sh.scheme, null)) || assessmentOf(school(sh.school_id));
const partsOf = r => (r.parts ? J(r.parts, {}) : { ca1: r.ca1, ca2: r.ca2, test: r.test, assign: r.assign, exam: r.exam });
// CA and exam marks for one score row under a setup
function splitScore(scheme, parts) {
  const o = { ca: 0, exam: 0, any: false, caMax: 0, examMax: 0 };
  scheme.forEach(c => {
    const v = parts[c.key];
    if (v != null && v !== '') { o.any = true; o[c.exam ? 'exam' : 'ca'] += +v || 0; }
    o[c.exam ? 'examMax' : 'caMax'] += c.max;
  });
  return o;
}
const schemeText = sc => sc.map(c => `${c.label} ${c.max}`).join(' + ');

function sheetRow(sh, withScores) {
  const t = sh.teacher_id ? one('SELECT name FROM users WHERE id=?', sh.teacher_id) : null, term = one('SELECT * FROM terms WHERE id=?', sh.term_id);
  const r = { id: sh.id, cls: sh.class_name, subject: sh.subject, teacher: t ? t.name : '—', teacherId: sh.teacher_id, status: sh.status, submitted: sh.submitted, comment: sh.comment, term: termLabel(term), termOpen: term.status === 'Active' };
  r.early = isEarlyCls(sh.class_name);
  if (!r.early) r.scheme = schemeOf(sh);
  if (withScores) r.scores = all('SELECT sc.*, s.name FROM scores sc JOIN students s ON s.id=sc.student_id WHERE sc.sheet_id=? ORDER BY s.id', sh.id).map(x => {
    if (r.early) return { adm: x.student_id, name: x.name, rating: x.rating || '', remark: x.remark || '' };
    const p = partsOf(x), o = { adm: x.student_id, name: x.name };
    r.scheme.forEach(c => { o[c.key] = p[c.key] == null ? null : p[c.key]; });
    return o;
  });
  return r;
}

const isSecondaryCls = c => /^(?:JSS|SS)\b/i.test(String(c || '').trim()) || /^(?:JSS|SS)\s*\d/i.test(String(c || '').trim());
// CBT: JSS and SS always; Primary 2–6 too when the school turns it on (Results → Grading setup)
const isUpperPrimaryCls = c => /^(?:Primary|Grade)\s*[2-6](?!\d)/i.test(String(c || '').trim());
const cbtAllowed = (sc, c) => isSecondaryCls(c) || (!!settingsOf(sc).cbtPrimary && isUpperPrimaryCls(c));
const cbtRefusal = sc => settingsOf(sc).cbtPrimary ? 'CBT exams are for Primary 2–6, JSS and SS classes.'
  : 'CBT exams are for JSS and SS classes. A School Admin can also turn them on for Primary 2–6 in Results → Grading setup.';
// Early years (Creche, Nursery, KG) report cards can be turned off by the school
const earlyReportsOn = sid => settingsOf(school(sid)).earlyReports !== false;
const earlyOff = (sid, c) => isEarlyCls(c) && !earlyReportsOn(sid);

route('GET', '/api/data', ['super', 'admin', 'teacher', 'student', 'gate'], ({ user: u, session }) => {
  const base = {
    me: publicUser(u),
    now: nowIso(),
    today: today(),
    constants: { EARLY_CHILDHOOD, PRIMARY, JUNIOR, SENIOR, SS_COMMON, SS_SCIENCE, SS_ARTS, SS_COMMERCIAL, PLANS, FEATURES },
    ...support.updatesFor(u), ...support.supportFor(u) // notification bell: app updates and support replies
  };
  if (u.role === 'super') {
    // Totals only: schools, users, invoices and audit logs load in pages from /api/super/*
    const month = new Date(); month.setDate(1); month.setHours(0, 0, 0, 0);
    const sms = one("SELECT COUNT(*) n, SUM(status='Sent') ok FROM outbox WHERE channel='sms' AND created>=?", month.toISOString());
    const byStatus = {}; all('SELECT status, COUNT(*) n FROM schools GROUP BY status').forEach(r => { byStatus[r.status] = r.n; });
    const studentsBy = {}; all("SELECT sc.status, COUNT(*) n FROM students st JOIN schools sc ON sc.id=st.school_id WHERE st.status='Active' GROUP BY sc.status").forEach(r => { studentsBy[r.status] = r.n; });
    return Object.assign(base, {
      overview: {
        schools: Object.values(byStatus).reduce((a, n) => a + n, 0), byStatus, studentsBy,
        students: Object.values(studentsBy).reduce((a, n) => a + n, 0),
        newest: schoolRows(all('SELECT * FROM schools ORDER BY id DESC LIMIT 8'))
      },
      ...billing.superBundle(),
      audit: all('SELECT * FROM audit ORDER BY at DESC LIMIT 6'), sms: { n: sms.n, ok: sms.ok || 0 }, health: health()
    });
  }
  const s = school(u.school_id), term = activeTerm(u.school_id);
  Object.assign(base, { school: schoolInfo(s), features: featuresOf(s.plan), term: term ? { id: term.id, label: termLabel(term) } : null });
  if (session.billingLock) return Object.assign(base, { billingLocked: true }, billing.adminBundle(s.id));
  if (u.role === 'gate') return Object.assign(base, {
    recent: recentScans(s.id), counts: one("SELECT SUM(arr IS NOT NULL) arr, SUM(dep IS NOT NULL) dep FROM attendance WHERE school_id=? AND date=?", s.id, today()),
    students: studentsOf(s.id, "AND s.status='Active'").map(x => ({ id: x.id, name: x.name, cls: x.cls }))
  });
  if (u.role === 'student') {
    const me = studentsOf(s.id, 'AND s.id=?', u.student_id)[0]; if (!me) fail(404, 'Student record not found.');
    const days = all('SELECT * FROM attendance WHERE student_id=? ORDER BY date DESC LIMIT 10', me.id);
    const results = academics.resultsForStudent(s.id, me.id).map(r => Object.assign({ current: !!term && r.term === termLabel(term) }, r));
    const exams = cbtAllowed(s, me.cls)
      ? all("SELECT * FROM exams WHERE school_id=? AND class_name=? AND status<>'Draft' ORDER BY starts", s.id, me.cls).map(x => {
          const e = examRow(x), a = one('SELECT id,status,submitted,objective,objective_max,theory,theory_max,ref,auto FROM attempts WHERE exam_id=? AND student_id=?', x.id, me.id);
          if (a && !e.released) { delete a.objective; delete a.theory; }
          return Object.assign(e, { attempt: a || null });
        })
      : [];
    return Object.assign(base, { student: me, days, results, exams, events: eventsFor(s.id, 'student'), eventsUnread: unreadEventsCount(s.id, u) });
  }
  if (u.role === 'teacher') {
    ensureSheets(u);
    const assignments = all('SELECT class_name cls, subject FROM assignments WHERE school_id=? AND teacher_id=? ORDER BY class_name, subject', s.id, u.id);
    const formClasses = all('SELECT name FROM classes WHERE school_id=? AND form_teacher_id=? ORDER BY name', s.id, u.id).map(c => c.name);
    const myClasses = [...new Set(assignments.map(a => a.cls).concat(formClasses))]; // subject classes + form classes (class register)
    return Object.assign(base, {
      assignments, classes: all('SELECT name FROM classes WHERE school_id=? ORDER BY name', s.id).map(c => c.name),
      students: studentsOf(s.id, `AND s.class_name IN (${myClasses.map(() => '?').join(',') || "''"})`, ...myClasses).map(x => ({ id: x.id, name: x.name, cls: x.cls, status: x.status })),
      att: todayAttendance(s.id), sheets: all('SELECT * FROM sheets WHERE teacher_id=? AND term_id=? ORDER BY class_name, subject', u.id, term ? term.id : -1).filter(sh => !earlyOff(s.id, sh.class_name)).map(sh => sheetRow(sh, true)),
      exams: all('SELECT * FROM exams WHERE teacher_id=? ORDER BY id DESC', u.id).map(examRow), questions: all('SELECT * FROM questions WHERE school_id=? ORDER BY id', s.id).map(questionRow),
      events: eventsFor(s.id, 'teacher'), eventsUnread: unreadEventsCount(s.id, u),
      formClasses, resultTerms: academics.termLabels(s.id)
    });
  }
  // admin
  const staff = all("SELECT id,name,email,role,status,last_login,locked_until FROM users WHERE school_id=? AND role IN ('admin','teacher','gate') ORDER BY CASE role WHEN 'admin' THEN 0 WHEN 'gate' THEN 2 ELSE 1 END, id", s.id)
    .map(x => { const locked = isLocked(x); delete x.locked_until; return Object.assign(x, { locked }); })
    .map(x => Object.assign(x, { subjects: [...new Set(all('SELECT subject FROM assignments WHERE school_id=? AND teacher_id=?', s.id, x.id).map(a => a.subject))] }));
  return Object.assign(base, {
    staff, stats: studentStats(s), // students load in pages from /api/students
    classes: all('SELECT c.*, u.name teacher FROM classes c LEFT JOIN users u ON u.id=c.form_teacher_id WHERE c.school_id=? ORDER BY c.name', s.id).map(c => ({ id: c.id, name: c.name, department: c.department || '', teacherId: c.form_teacher_id, teacher: c.teacher || '—', n: one("SELECT COUNT(*) n FROM students WHERE school_id=? AND class_name=? AND status='Active'", s.id, c.name).n })),
    assignments: all('SELECT a.class_name cls, a.subject, a.teacher_id teacherId, u.name teacher FROM assignments a LEFT JOIN users u ON u.id=a.teacher_id WHERE a.school_id=?', s.id),
    sheets: all("SELECT * FROM sheets WHERE school_id=? AND status<>'Draft' ORDER BY CASE status WHEN 'Pending' THEN 0 WHEN 'Approved' THEN 1 WHEN 'Returned' THEN 2 ELSE 3 END, submitted DESC", s.id).filter(sh => !earlyOff(s.id, sh.class_name)).map(sh => sheetRow(sh, true)),
    notifs: all('SELECT n.*, s.name student FROM notifications n LEFT JOIN students s ON s.id=n.student_id WHERE n.school_id=? ORDER BY n.id DESC LIMIT 300', s.id),
    exceptions: all('SELECT * FROM exceptions WHERE school_id=? ORDER BY at DESC LIMIT 100', s.id),
    exams: all('SELECT * FROM exams WHERE school_id=? ORDER BY id DESC', s.id).map(examRow), questions: all('SELECT * FROM questions WHERE school_id=? ORDER BY id', s.id).map(questionRow),
    terms: all('SELECT * FROM terms WHERE school_id=? ORDER BY id', s.id), resultTerms: academics.termLabels(s.id),
    recent: recentScans(s.id),
    counts: one("SELECT SUM(arr IS NOT NULL) arr, SUM(dep IS NOT NULL) dep FROM attendance WHERE school_id=? AND date=?", s.id, today()),
    events: eventsFor(s.id, 'admin'),
    ...billing.adminBundle(s.id)
  });
});

/* ======================= super admin ======================= */
const SUPER = ['super'];
// Super Admin lists in pages, with search and filters
route('GET', '/api/super/schools', SUPER, ({ query }) => {
  const w = ['1=1'], args = [], like = likeOf(query.q);
  if (query.status && query.status !== 'All') { w.push('status=?'); args.push(query.status); }
  if (like) { w.push('(name LIKE ? OR city LIKE ? OR email LIKE ?)'); args.push(like, like, like); }
  const where = w.join(' AND '), total = one(`SELECT COUNT(*) n FROM schools WHERE ${where}`, ...args).n, pg = pageOf(query, total);
  const counts = {}; all('SELECT status, COUNT(*) n FROM schools GROUP BY status').forEach(r => { counts[r.status] = r.n; });
  return { rows: schoolRows(all(`SELECT * FROM schools WHERE ${where} ORDER BY name LIMIT ? OFFSET ?`, ...args, pg.size, pg.offset)), total, page: pg.page, pages: pg.pages, size: pg.size, counts };
});
route('GET', '/api/super/users', SUPER, ({ query }) => {
  const roles = { 'Super Admin': 'super', 'School Admin': 'admin', Teacher: 'teacher', 'Gate scanner': 'gate' };
  const w = ["u.role<>'student'"], args = [], like = likeOf(query.q);
  if (roles[query.role]) { w.push('u.role=?'); args.push(roles[query.role]); }
  if (like) { w.push('(u.name LIKE ? OR u.email LIKE ? OR s.name LIKE ?)'); args.push(like, like, like); }
  const from = `FROM users u LEFT JOIN schools s ON s.id=u.school_id WHERE ${w.join(' AND ')}`;
  const total = one(`SELECT COUNT(*) n ${from}`, ...args).n, pg = pageOf(query, total);
  return { rows: all(`SELECT u.id,u.name,u.email,u.role,u.status,u.last_login,u.locked_until,u.totp_on,s.short school ${from} ORDER BY u.id LIMIT ? OFFSET ?`, ...args, pg.size, pg.offset)
    .map(r => { const out = Object.assign(r, { locked: isLocked(r), twoStep: !!r.totp_on }); delete out.locked_until; delete out.totp_on; return out; }), total, page: pg.page, pages: pg.pages, size: pg.size };
});
route('GET', '/api/super/audit', SUPER, ({ query }) => {
  const w = ['1=1'], args = [], like = likeOf(query.q), day = v => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '');
  if (like) { w.push('(msg LIKE ? OR who LIKE ? OR school LIKE ?)'); args.push(like, like, like); }
  // date range (Lagos days): from the start of `from` to the end of `to`
  if (day(query.from)) { w.push('at >= ?'); args.push(new Date(`${day(query.from)}T00:00:00`).toISOString()); }
  if (day(query.to)) { const e = new Date(`${day(query.to)}T00:00:00`); e.setDate(e.getDate() + 1); w.push('at < ?'); args.push(e.toISOString()); }
  const where = w.join(' AND '), total = one(`SELECT COUNT(*) n FROM audit WHERE ${where}`, ...args).n, pg = pageOf(query, total);
  return { rows: all(`SELECT * FROM audit WHERE ${where} ORDER BY at DESC, id DESC LIMIT ? OFFSET ?`, ...args, pg.size, pg.offset), total, page: pg.page, pages: pg.pages, size: pg.size };
});
route('POST', '/api/schools', SUPER, async ({ user, body }) => {
  const name = str(body.name), email = str(body.email).toLowerCase(), plan = PLANS.some(p => p[0] === body.plan) ? body.plan : 'Standard';
  if (!name) fail(400, 'Enter the school name.', { field: 'sn' }); if (!isEmail(email)) fail(400, 'Enter a valid email address.', { field: 'se' });
  if (one('SELECT id FROM users WHERE email=?', email)) fail(409, 'This email already has an account.', { field: 'se' });
  const uid = tx(() => {
    const sid = Number(run("INSERT INTO schools(name,short,city,plan,status,settings,created) VALUES(?,?,?,?,'Trial',?,?)", name, name.split(' ').slice(0, 2).join(' '), str(body.city) || '—', plan, JSON.stringify(DEFAULT_SETTINGS), nowIso()).lastInsertRowid);
    createSessionTerms(sid, body.term);
    run('UPDATE schools SET trial_ends=? WHERE id=?', billing.trialEndFor(), sid); // free trial starts today
    return Number(run("INSERT INTO users(school_id,name,email,role,status,created) VALUES(?,?,?,'admin','Invited',?)", sid, 'School Admin', email, nowIso()).lastInsertRowid);
  });
  audit(user, `Onboarded ${name}; invitation sent to ${email}`, null);
  return { ok: true, devLink: await emailLink(one('SELECT * FROM users WHERE id=?', uid), 'invite', user.id) };
});
// Change plan. Takes effect straight away; the next invoice is charged at the new plan's price.
function setPlan(s, plan, user) {
  if (!PLANS.some(p => p[0] === plan)) fail(400, 'Choose Basic, Standard or Premium.');
  if (s.plan === plan) return { ok: true, plan, features: featuresOf(plan) };
  const lost = featuresOf(s.plan).filter(k => !featuresOf(plan).includes(k)).map(k => FEATURES[k][1]);
  run('UPDATE schools SET plan=? WHERE id=?', plan, s.id);
  audit(user, `Changed ${s.name} from the ${s.plan} plan to ${plan}${lost.length ? ` (turns off: ${lost.join(', ')})` : ''}`, s.id);
  return { ok: true, plan, features: featuresOf(plan) };
}
// School Admin plan changes (upgrades during a billed term need a payment first) are in server/billing.js
route('POST', '/api/schools/:id/plan', SUPER, ({ user, params, body }) => {
  const s = school(+params.id) || fail(404, 'School not found.');
  const before = s.plan, r = setPlan(s, str(body.plan, 20), user);
  billing.dropUpgradeRequest(s.id, user); // the Super Admin's choice replaces any upgrade still waiting for payment
  if (school(s.id).plan !== before) billing.planChangedEmail(s.id, before, school(s.id).plan, true);
  return r;
});
route('POST', '/api/schools/:id/status', SUPER, ({ user, params, body }) => {
  const s = school(+params.id) || fail(404, 'School not found.'), st = body.status === 'Suspended' ? 'Suspended' : 'Active';
  run('UPDATE schools SET status=?, suspended_reason=? WHERE id=?', st, st === 'Suspended' ? 'manual' : null, s.id);
  // everyone but School Admins is signed out; School Admins stay signed in with Billing and Support only
  if (st === 'Suspended') run("DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE school_id=? AND role<>'admin')", s.id);
  audit(user, (st === 'Suspended' ? 'Suspended ' : 'Reactivated ') + s.name, null); return { ok: true };
});
route('DELETE', '/api/schools/:id', SUPER, ({ user, params }) => {
  const s = school(+params.id) || fail(404, 'School not found.');
  tx(() => {
    run('DELETE FROM daily_jobs WHERE school_id=?', s.id);
    run('DELETE FROM invoices WHERE school_id=?', s.id);
    run('DELETE FROM exceptions WHERE school_id=?', s.id);
    run('DELETE FROM notifications WHERE school_id=?', s.id);
    run('DELETE FROM events WHERE school_id=?', s.id);
    run('DELETE FROM scans WHERE school_id=?', s.id);
    run('DELETE FROM attendance WHERE school_id=?', s.id);
    run('DELETE FROM exams WHERE school_id=?', s.id);
    run('DELETE FROM exam_questions WHERE question_id IN (SELECT id FROM questions WHERE school_id=?)', s.id);
    run('DELETE FROM questions WHERE school_id=?', s.id);
    run('DELETE FROM sheets WHERE school_id=?', s.id);
    run('DELETE FROM terms WHERE school_id=?', s.id);
    run('DELETE FROM assignments WHERE school_id=?', s.id);
    run('DELETE FROM classes WHERE school_id=?', s.id);
    run('DELETE FROM past_results WHERE student_id IN (SELECT id FROM students WHERE school_id=?)', s.id);
    run('DELETE FROM students WHERE school_id=?', s.id);
    run('DELETE FROM users WHERE school_id=?', s.id);
    if (parentApp) parentApp.forgetSchool(s.id);
    run('DELETE FROM schools WHERE id=?', s.id);
  });
  audit(user, 'Deleted school ' + s.name, null);
  return { ok: true };
});
route('POST', '/api/users/:id/reset', SUPER, async ({ user, params }) => {
  const u = one('SELECT * FROM users WHERE id=?', +params.id) || fail(404, 'User not found.');
  run('DELETE FROM sessions WHERE user_id=?', u.id); audit(user, 'Reset access for ' + u.email, null);
  return { ok: true, devLink: await emailLink(u, u.status === 'Invited' ? 'invite' : 'reset', user.id) };
});
route('POST', '/api/users/:id/status', SUPER, ({ user, params, body }) => {
  const u = one('SELECT * FROM users WHERE id=?', +params.id) || fail(404, 'User not found.'); if (u.role === 'super') fail(400, 'Super Admin accounts cannot be suspended here.');
  const st = body.status === 'Suspended' ? 'Suspended' : (u.pw_hash ? 'Active' : 'Invited');
  run('UPDATE users SET status=? WHERE id=?', st, u.id); if (st === 'Suspended') run('DELETE FROM sessions WHERE user_id=?', u.id);
  audit(user, (st === 'Suspended' ? 'Suspended ' : 'Restored ') + u.email, null); return { ok: true };
});
route('POST', '/api/users/:id/unlock', SUPER, ({ user, params }) => unlockAccount(user, one('SELECT * FROM users WHERE id=?', +params.id) || fail(404, 'User not found.')));
// Someone lost their phone AND their recovery codes: the Super Admin turns their two-step verification off
route('POST', '/api/users/:id/2fa-reset', SUPER, ({ user, params }) => {
  const u = one('SELECT * FROM users WHERE id=?', +params.id) || fail(404, 'User not found.');
  if (u.id === user.id) fail(400, 'Turn off your own two-step verification in Account security.');
  if (!u.totp_on) fail(400, 'Two-step verification is already off for this account.');
  run('UPDATE users SET totp_on=0, totp_secret=NULL, totp_last=0, totp_recovery=NULL WHERE id=?', u.id);
  run('DELETE FROM sessions WHERE user_id=?', u.id);
  audit(user, `Turned off two-step verification for ${u.email}`, u.school_id);
  sendMessage('email', u.email, 'Two-step verification was turned off for your SIS account',
    `Hello ${u.name},\n\nSIS support turned off two-step verification for your account at your request. Sign in with your password, then turn it on again in Account security.\n\nIf you didn't ask for this, contact SIS support at once.\n${PUBLIC_URL}`).catch(() => {});
  return { ok: true };
});
/* ---------- billing (see server/billing.js) ---------- */
const billing = require('./billing')({ route, fail, one, all, run, tx, nowIso, today, ymd, str, school, activeTerm, termLabel, PLANS, sendMessage, audit, PUBLIC_URL, DEV_MODE, storage, setPlan });
function health() {
  const t0 = process.hrtime.bigint(); one('SELECT COUNT(*) FROM users'); const dbMs = Number(process.hrtime.bigint() - t0) / 1e6;
  const hour = new Date(Date.now() - 3600000).toISOString(), day = new Date(Date.now() - 86400000).toISOString();
  const ob = ch => one('SELECT COUNT(*) n, SUM(status=\'Failed\') bad FROM outbox WHERE channel=? AND created>=?', ch, hour);
  const st = o => !o.n ? 'Operational' : o.bad / o.n > 0.5 ? 'Outage' : o.bad ? 'Degraded' : 'Operational';
  const sms = ob('sms'), em = ob('email'), lastScan = one('SELECT MAX(at) at FROM scans'), pend = one("SELECT COUNT(*) n FROM notifications WHERE status IN ('Pending','Failed') AND created>=?", day).n;
  return { checked: nowIso(), uptime: Math.round((Date.now() - STARTED) / 1000), driver: deliveryDriver(), emailReady: brevoOn() || !!WEBHOOK, pendingNotices: pend, services: [
    ['Web application', 'Operational', 'Up ' + Math.round((Date.now() - STARTED) / 60000) + ' min'], ['Database', dbMs > 200 ? 'Degraded' : 'Operational', dbMs.toFixed(1) + ' ms query'],
    ['Gate scanner API', 'Operational', lastScan.at ? 'Last scan ' + new Date(lastScan.at).toLocaleString('en-GB') : 'No scans yet'],
    ['SMS delivery', st(sms), sms.n ? `${sms.n - (sms.bad || 0)}/${sms.n} sent in the last hour` : 'No SMS in the last hour'],
    ['Email delivery', st(em), em.n ? `${em.n - (em.bad || 0)}/${em.n} sent in the last hour` : 'No email in the last hour']] };
}
route('GET', '/api/health', SUPER, () => health());
// Super Admin: send a test email to yourself to check the email set-up
route('POST', '/api/super/test-email', SUPER, async ({ user }) => {
  const ok = await sendMessage('email', user.email, 'SIS test email', `Hello,\n\nThis is a test email from SIS. If you can read this, school emails (payments, invoices, plan changes, parent alerts) are working.\n\nSent through: ${deliveryDriver()}\n\n${PUBLIC_URL}`);
  const last = one("SELECT status, error FROM outbox WHERE channel='email' AND to_addr=? ORDER BY id DESC LIMIT 1", user.email);
  if (!ok) fail(502, `The email could not be sent: ${last && last.error ? last.error : 'unknown error'}`);
  return { ok: true, to: user.email, via: deliveryDriver(), consoleOnly: !brevoOn() && !WEBHOOK };
});

/* ======================= school admin ======================= */
const ADMIN = ['admin'];
const nextAdm = sid => { const yy = String(new Date().getFullYear()).slice(2), pre = 'SIS/' + yy + '/'; const max = all('SELECT id FROM students WHERE id LIKE ?', pre + '%').reduce((m, r) => Math.max(m, +r.id.slice(pre.length) || 0), 0); return pre + String(max + 1).padStart(3, '0'); };
function saveStudentRegistration(user, body, existingId = null) {
  const cfg = settingsOf(school(user.school_id));
  const isDraft = !!body.draft;
  const firstName = str(body.firstName, 80), middleName = str(body.middleName, 80), surname = str(body.surname, 80);
  const fullName = [firstName, middleName, surname].filter(Boolean).join(' ') || str(body.name, 160);
  const gender = str(body.gender, 20), dob = str(body.dob, 20), photo = storage.accept(typeof body.photo === 'string' ? body.photo : '', 'students');
  const nationality = str(body.nationality, 80), stateOrigin = str(body.stateOrigin, 80), lga = str(body.lga, 80), address = str(body.address, 300);

  const admissionType = str(body.admissionType, 30) || 'New';
  const admissionDate = str(body.admissionDate, 20) || today();
  const session = str(body.session, 30) || '2026/2027';
  const term = str(body.term, 30) || 'Term 1';
  const section = str(body.section, 40) || 'Junior Secondary';
  const classLevel = str(body.classLevel, 30);
  const arm = str(body.arm, 20);
  const cls = classLevel ? (arm ? (/\d$/.test(classLevel) && arm.length === 1 ? classLevel + arm.toUpperCase() : (classLevel.endsWith(arm) ? classLevel : `${classLevel} ${arm.length === 1 ? arm.toUpperCase() : arm}`)) : classLevel) : str(body.cls, 40);
  const boarding = str(body.boarding, 20) || 'Day';
  const prevSchool = str(body.prevSchool, 160);

  const g = body.guardian || {};
  const gn = str(g.name ?? body.gn, 120), grel = str(g.rel ?? body.grel, 40) || 'Parent';
  const gp = str(g.phone ?? body.gp, 30).replace(/\s/g, '');
  const gap = str(g.altPhone, 30).replace(/\s/g, '');
  const ge = str(g.email ?? body.ge, 120).toLowerCase();
  const gocc = str(g.occupation, 100), gaddr = str(g.address, 300);
  const emgn = str(g.emergName, 120), emgp = str(g.emergPhone, 30).replace(/\s/g, '');

  const medIn = body.medical || {};
  const medical = {
    bloodGroup: str(medIn.bloodGroup, 10), genotype: str(medIn.genotype, 10),
    allergies: str(medIn.allergies, 300), conditions: str(medIn.conditions, 300), specialNeeds: str(medIn.specialNeeds, 300)
  };
  const docIn = body.documents || {};
  const documents = {
    passport: str(docIn.passport, 120) || (photo ? 'Uploaded with photograph' : ''),
    birthCert: str(docIn.birthCert, 120),
    prevResult: str(docIn.prevResult, 120),
    transferCert: str(docIn.transferCert, 120)
  };
  const confIn = body.confirmation || {};
  const confirmation = {
    accurate: !!confIn.accurate, rules: !!confIn.rules, dataConsent: !!confIn.dataConsent,
    signerName: str(confIn.signerName, 120), signedAt: !isDraft ? nowIso() : ''
  };

  const e = {};
  if (isDraft) {
    if (!firstName && !surname && !fullName) e.fn = 'Enter at least the first name or surname to save a draft.';
  } else {
    if (!firstName) e.fn = 'Enter the first name.';
    if (!surname) e.ln = 'Enter the surname.';
    if (!['Male', 'Female'].includes(gender)) e.gd = 'Select gender.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) e.dob = 'Enter date of birth.';
    if (!photo) e.ph = 'Upload a student photograph.';
    if (!nationality) e.nat = 'Enter nationality.';
    if (!stateOrigin) e.st = 'Enter state of origin.';
    if (!lga) e.lga = 'Enter LGA.';
    if (!address) e.addr = 'Enter residential address.';

    if (!['New', 'Transfer', 'Returning'].includes(admissionType)) e.atype = 'Select admission type.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(admissionDate)) e.adate = 'Enter admission date.';
    if (!session) e.asess = 'Select academic session.';
    if (!term) e.aterm = 'Select admission term.';
    if (!section) e.asec = 'Select school section.';
    if (!classLevel && !cls) e.acls = 'Select a class.';
    if (!['Day', 'Boarding'].includes(boarding)) e.brd = 'Select boarding status.';

    if (!gn) e.gn = "Enter the parent/guardian's full name.";
    if (!grel) e.grel = 'Select relationship to student.';
    if (!isPhone(gp)) e.gp = 'Enter a valid Nigerian mobile number, for example 08031234567.';
    if (gap && !isPhone(gap)) e.gap = 'Enter a valid Nigerian mobile number or leave blank.';
    if (!isEmail(ge)) e.ge = 'Enter a valid guardian email address.';
    if (!gocc) e.gocc = 'Enter occupation.';
    if (!gaddr) e.gaddr = "Enter parent/guardian's residential address.";
    if (!emgn) e.emgn = 'Enter emergency contact name.';
    if (!isPhone(emgp)) e.emgp = 'Enter a valid emergency contact phone number.';

    if (!medical.bloodGroup) e.mbg = 'Select blood group.';
    if (!medical.genotype) e.mgeno = 'Select genotype.';
    if (!medical.allergies) e.malg = 'Enter known allergies (or "None").';
    if (!medical.conditions) e.mcond = 'Enter medical conditions (or "None").';
    if (!medical.specialNeeds) e.mspn = 'Enter special medical needs (or "None").';

    if (!photo && !documents.passport) e.doc_pass = 'Passport photograph is required.';
    if (cfg.requireBirthCert && !documents.birthCert) e.doc_birth = 'Birth certificate is required by school policy.';
    if (admissionType === 'Transfer' && !documents.prevResult) e.doc_prev = 'Previous school result is required for transfer students.';
    if (admissionType === 'Transfer' && !documents.transferCert) e.doc_trans = 'Transfer certificate is required for transfer students.';

    if (!confirmation.accurate) e.conf_acc = 'Confirm that the information supplied is accurate.';
    if (!confirmation.rules) e.conf_rules = 'Confirm agreement to school rules and regulations.';
    if (!confirmation.dataConsent) e.conf_data = 'Confirm consent to applicable student data processing.';
    if (!confirmation.signerName) e.conf_name = 'Enter parent/guardian name to confirm registration.';
  }
  if (Object.keys(e).length) fail(400, 'Please fix the highlighted fields.', { fields: e });

  const finalCls = cls || 'JSS 1A';
  const status = isDraft ? 'Draft' : 'Active';
  const id = existingId || nextAdm(user.school_id);

  tx(() => {
    if (!isDraft && !one('SELECT id FROM classes WHERE school_id=? AND name=?', user.school_id, finalCls)) {
      run('INSERT INTO classes(school_id,name,form_teacher_id) VALUES(?,?,NULL)', user.school_id, finalCls);
      subjectsOf(finalCls).forEach(sj => run('INSERT OR IGNORE INTO assignments(school_id,class_name,subject,teacher_id) VALUES(?,?,?,NULL)', user.school_id, finalCls, sj));
    }
    if (existingId) {
      run(`UPDATE students SET name=?, class_name=?, gender=?, dob=?, enrolled=?, status=?, first_name=?, middle_name=?, surname=?, photo=?, nationality=?, state_origin=?, lga=?, address=?,
        admission_type=?, session=?, term=?, section=?, arm=?, boarding=?, prev_school=?, medical=?, documents=?, confirmation=? WHERE id=? AND school_id=?`,
        fullName, finalCls, gender, dob, admissionDate, status, firstName, middleName, surname, photo, nationality, stateOrigin, lga, address,
        admissionType, session, term, section, arm, boarding, prevSchool, JSON.stringify(medical), JSON.stringify(documents), JSON.stringify(confirmation), id, user.school_id);
    } else {
      run(`INSERT INTO students(id,school_id,name,class_name,gender,dob,enrolled,status,first_name,middle_name,surname,photo,nationality,state_origin,lga,address,
        admission_type,session,term,section,arm,boarding,prev_school,medical,documents,confirmation) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id, user.school_id, fullName, finalCls, gender, dob, admissionDate, status, firstName, middleName, surname, photo, nationality, stateOrigin, lga, address,
        admissionType, session, term, section, arm, boarding, prevSchool, JSON.stringify(medical), JSON.stringify(documents), JSON.stringify(confirmation));
      run("INSERT INTO cards(student_id,status,ver) VALUES(?,'Not issued',1)", id);
    }
    run(`INSERT INTO guardians(student_id,name,phone,email,rel,alt_phone,occupation,address,emerg_name,emerg_phone) VALUES(?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(student_id) DO UPDATE SET name=excluded.name, phone=excluded.phone, email=excluded.email, rel=excluded.rel,
      alt_phone=excluded.alt_phone, occupation=excluded.occupation, address=excluded.address, emerg_name=excluded.emerg_name, emerg_phone=excluded.emerg_phone`,
      id, gn, gp, ge, grel, gap, gocc, gaddr, emgn, emgp);

    if (!isDraft) {
      const actTerm = activeTerm(user.school_id);
      if (actTerm) {
        run('UPDATE students SET billing_term_id=? WHERE id=? AND school_id=? AND billing_term_id IS NULL', actTerm.id, id, user.school_id);
        all("SELECT id FROM sheets WHERE school_id=? AND term_id=? AND class_name=? AND status IN ('Draft','Returned')", user.school_id, actTerm.id, finalCls)
          .forEach(sh => run('INSERT OR IGNORE INTO scores(sheet_id,student_id) VALUES(?,?)', sh.id, id));
      }
    }
  });

  audit(user, `${isDraft ? 'Saved student registration draft' : 'Registered student'} ${fullName} (${id}, ${finalCls})`);
  return {
    ok: true, id, status,
    confirmation: isDraft ? null : {
      id, name: fullName, cls: finalCls, arm, section, session, term,
      admissionType, admissionDate, boarding, guardianName: gn, guardianPhone: gp, guardianEmail: ge,
      registeredAt: confirmation.signedAt
    }
  };
}

// Students in pages, with search and filters: ?q=&cls=&status=&card=&att=&page=&size= (size=all needs a class)
route('GET', '/api/students', ADMIN, ({ user, query }) => Object.assign(studentPage(school(user.school_id), query), { stats: studentStats(school(user.school_id)) }));
// Gate scanner manual entry: quick search of active students
route('GET', '/api/students/search', ['admin', 'gate'], ({ user, query }) =>
  ({ rows: studentPage(school(user.school_id), { q: query.q, status: 'Active', size: 20 }).rows.map(x => ({ id: x.id, name: x.name, cls: x.cls, code: x.code })) }));
route('GET', '/api/students/:id', ADMIN, ({ user, params }) => {
  const sch = school(user.school_id), r = one(`SELECT ${STUDENT_COLS}, a.arr a_arr, a.dep a_dep, a.status a_status, a.notice a_notice, a.edited a_edited
    ${STUDENT_JOINS} LEFT JOIN attendance a ON a.student_id=s.id AND a.date=? WHERE s.school_id=? AND s.id=?`, today(), sch.id, (() => { try { return decodeURIComponent(params.id); } catch { return ''; } })());
  if (!r) fail(404, 'Student not found.');
  return { student: Object.assign(studentRow(r), { att: attOf(r), attStatus: r.a_status || missingLabel(sch) }) };
});
route('POST', '/api/students', ADMIN, ({ user, body }) => saveStudentRegistration(user, body, null));
const ownStudent = (u, id) => own(one('SELECT * FROM students WHERE id=?', decodeURIComponent(id)), u);
route('PUT', '/api/students/:id', ADMIN, ({ user, params, body }) => {
  const s = ownStudent(user, params.id);
  return saveStudentRegistration(user, body, s.id);
});
route('DELETE', '/api/students/:id', ADMIN, ({ user, params }) => {
  const s = ownStudent(user, params.id);
  tx(() => {
    run('DELETE FROM scores WHERE student_id=? AND sheet_id IN (SELECT id FROM sheets WHERE school_id=?)', s.id, user.school_id);
    run('DELETE FROM attempts WHERE student_id=? AND exam_id IN (SELECT id FROM exams WHERE school_id=?)', s.id, user.school_id);
    run('DELETE FROM past_results WHERE student_id=?', s.id);
    run('DELETE FROM notifications WHERE school_id=? AND student_id=?', user.school_id, s.id);
    run('DELETE FROM scans WHERE school_id=? AND student_id=?', user.school_id, s.id);
    run('DELETE FROM users WHERE school_id=? AND student_id=?', user.school_id, s.id);
    run('DELETE FROM students WHERE id=? AND school_id=?', s.id, user.school_id);
  });
  audit(user, `Deleted student ${s.id} (${s.name})`);
  return { ok: true };
});
route('POST', '/api/students/:id/portal', ADMIN, async ({ user, params, body }) => {
  const s = ownStudent(user, params.id);
  if (s.status === 'Draft') fail(400, 'Complete student registration before creating a portal login.');
  if (one("SELECT id FROM users WHERE student_id=? AND school_id=? AND role='student'", s.id, user.school_id)) {
    fail(409, 'This student already has a portal account.');
  }
  const g = one('SELECT email FROM guardians WHERE student_id=?', s.id);
  const email = str(body.email || (g && g.email), 160).toLowerCase();
  if (!isEmail(email)) fail(400, 'Enter a valid student or guardian email address.', { field: 'pe' });
  if (one('SELECT id FROM users WHERE email=?', email)) {
    fail(409, 'This email already has an account. Enter another email for this student.', { field: 'pe' });
  }
  const uid = Number(run(
    "INSERT INTO users(school_id,name,email,role,status,student_id,created) VALUES(?,?,?,'student','Invited',?,?)",
    user.school_id, s.name, email, s.id, nowIso()
  ).lastInsertRowid);
  audit(user, `Sent student portal invite for ${s.id} (${s.name}) to ${email}`);
  return { ok: true, email, devLink: await emailLink(one('SELECT * FROM users WHERE id=?', uid), 'invite', user.id) };
});
route('POST', '/api/students/:id/portal/resend', ADMIN, async ({ user, params }) => {
  const s = ownStudent(user, params.id);
  const u = one("SELECT * FROM users WHERE student_id=? AND school_id=? AND role='student'", s.id, user.school_id) || fail(404, 'No portal account found for this student.');
  if (u.status === 'Suspended') fail(400, 'Reactivate this portal account before sending a link.');
  const kind = u.status === 'Invited' ? 'invite' : 'reset';
  audit(user, `Sent ${kind} link for student ${s.id} (${u.email})`);
  return { ok: true, kind, devLink: await emailLink(u, kind, user.id) };
});
route('POST', '/api/students/:id/portal/status', ADMIN, ({ user, params, body }) => {
  const s = ownStudent(user, params.id);
  const u = one("SELECT * FROM users WHERE student_id=? AND school_id=? AND role='student'", s.id, user.school_id) || fail(404, 'No portal account found for this student.');
  const st = body.status === 'Suspended' ? 'Suspended' : (u.pw_hash ? 'Active' : 'Invited');
  run('UPDATE users SET status=? WHERE id=?', st, u.id);
  if (st === 'Suspended') run('DELETE FROM sessions WHERE user_id=?', u.id);
  audit(user, `${st === 'Suspended' ? 'Deactivated' : 'Reactivated'} student portal for ${s.id} (${u.email})`);
  return { ok: true };
});
route('PUT', '/api/students/:id/guardian', ADMIN, ({ user, params, body }) => {
  const s = ownStudent(user, params.id), gn = str(body.gn), gp = str(body.gp).replace(/\s/g, ''), ge = str(body.ge).toLowerCase();
  const grel = str(body.rel, 40) || 'Parent', gap = str(body.altPhone, 30).replace(/\s/g, ''), gocc = str(body.occupation, 100);
  const gaddr = str(body.address, 300), emgn = str(body.emergName, 120), emgp = str(body.emergPhone, 30).replace(/\s/g, ''), e = {};
  if (!gn) e.gn = "Enter the guardian's name."; if (!isPhone(gp)) e.gp = 'Enter a valid Nigerian mobile number.'; if (!isEmail(ge)) e.ge = 'Enter a valid guardian email address.';
  if (gap && !isPhone(gap)) e.gap = 'Enter a valid Nigerian mobile number or leave blank.';
  if (emgp && !isPhone(emgp)) e.emgp = 'Enter a valid emergency contact phone number.';
  if (Object.keys(e).length) fail(400, 'Please fix the highlighted fields.', { fields: e });
  run(`INSERT INTO guardians(student_id,name,phone,email,rel,alt_phone,occupation,address,emerg_name,emerg_phone) VALUES(?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(student_id) DO UPDATE SET name=excluded.name, phone=excluded.phone, email=excluded.email, rel=excluded.rel,
    alt_phone=excluded.alt_phone, occupation=excluded.occupation, address=excluded.address, emerg_name=excluded.emerg_name, emerg_phone=excluded.emerg_phone`,
    s.id, gn, gp, ge, grel, gap, gocc, gaddr, emgn, emgp);
  audit(user, 'Updated guardian contact for ' + s.name); return { ok: true };
});
route('POST', '/api/cards/bulk', ADMIN, ({ user }) => {
  const ids = all("SELECT s.id FROM students s JOIN cards c ON c.student_id=s.id WHERE s.school_id=? AND s.status='Active' AND c.status='Not issued'", user.school_id).map(r => r.id);
  ids.forEach(id => run("UPDATE cards SET status='Active', issued=? WHERE student_id=?", today(), id));
  if (ids.length) audit(user, `Generated ${ids.length} ID cards in bulk`); return { ok: true, n: ids.length };
});
route('POST', '/api/cards/:id', ADMIN, ({ user, params, body }) => {
  const s = ownStudent(user, params.id), c = one('SELECT * FROM cards WHERE student_id=?', s.id) || { status: 'Not issued', ver: 1 };
  if (body.action === 'generate') { if (c.status !== 'Not issued') fail(400, 'This student already has a card.'); run("INSERT INTO cards(student_id,status,ver,issued) VALUES(?,'Active',1,?) ON CONFLICT(student_id) DO UPDATE SET status='Active', issued=excluded.issued", s.id, today()); audit(user, 'Generated ID card for ' + s.name); return { ok: true, ver: 1 }; }
  if (body.action === 'deactivate') { if (c.status !== 'Active') fail(400, 'Only active cards can be deactivated.'); run("UPDATE cards SET status='Deactivated' WHERE student_id=?", s.id); audit(user, 'Deactivated ID card ' + s.id + ' (' + s.name + ')'); return { ok: true }; }
  if (body.action === 'reissue') { if (c.status === 'Not issued') fail(400, 'Generate a card first.'); run("UPDATE cards SET status='Active', ver=ver+1, issued=? WHERE student_id=?", today(), s.id); const v = c.ver + 1; audit(user, `Reissued ID card ${s.id} (v${v})`); return { ok: true, ver: v }; }
  fail(400, 'Unknown action.');
});
route('POST', '/api/staff', ADMIN, async ({ user, body }) => {
  const name = str(body.name), email = str(body.email).toLowerCase(), role = body.role === 'School Admin' ? 'admin' : 'teacher', e = {};
  if (!name) e.n = 'Enter the full name.'; if (!isEmail(email)) e.e = 'Enter a valid email address.'; else if (one('SELECT id FROM users WHERE email=?', email)) e.e = 'This email already has an account.';
  if (Object.keys(e).length) fail(400, 'Please fix the highlighted fields.', { fields: e });
  const id = Number(run("INSERT INTO users(school_id,name,email,role,status,created) VALUES(?,?,?,?,'Invited',?)", user.school_id, name, email, role, nowIso()).lastInsertRowid);
  audit(user, `Invited ${email} as ${body.role || 'Teacher'}`);
  return { ok: true, devLink: await emailLink(one('SELECT * FROM users WHERE id=?', id), 'invite', user.id) };
});
const ownStaff = (u, id) => { const s = one("SELECT * FROM users WHERE id=? AND role IN ('admin','teacher','gate')", +id); return own(s, u); };
route('POST', '/api/staff/:id/resend', ADMIN, async ({ user, params }) => { const s = ownStaff(user, params.id); if (s.status !== 'Invited') fail(400, 'This account is already active.'); return { ok: true, devLink: await emailLink(s, 'invite', user.id) }; });
route('POST', '/api/staff/:id/unlock', ADMIN, ({ user, params }) => unlockAccount(user, ownStaff(user, params.id)));
route('POST', '/api/students/:id/portal/unlock', ADMIN, ({ user, params }) => {
  const s = ownStudent(user, params.id);
  return unlockAccount(user, one("SELECT * FROM users WHERE student_id=? AND school_id=? AND role='student'", s.id, user.school_id) || fail(404, 'No portal account found for this student.'));
});
route('POST', '/api/staff/:id/status', ADMIN, ({ user, params, body }) => {
  const s = ownStaff(user, params.id); if (s.id === user.id) fail(400, 'You cannot deactivate your own account.');
  const st = body.status === 'Suspended' ? 'Suspended' : (s.pw_hash ? 'Active' : 'Invited');
  run('UPDATE users SET status=? WHERE id=?', st, s.id); if (st === 'Suspended') run('DELETE FROM sessions WHERE user_id=?', s.id);
  audit(user, (st === 'Suspended' ? 'Deactivated ' : 'Reactivated ') + s.email); return { ok: true };
});
route('DELETE', '/api/staff/:id', ADMIN, ({ user, params }) => {
  const s = ownStaff(user, params.id);
  if (s.id === user.id) fail(400, 'You cannot delete your own account.');
  tx(() => {
    run('UPDATE classes SET form_teacher_id=NULL WHERE school_id=? AND form_teacher_id=?', user.school_id, s.id);
    run('UPDATE assignments SET teacher_id=NULL WHERE school_id=? AND teacher_id=?', user.school_id, s.id);
    run('UPDATE sheets SET teacher_id=NULL WHERE school_id=? AND teacher_id=?', user.school_id, s.id);
    run('UPDATE exams SET teacher_id=NULL WHERE school_id=? AND teacher_id=?', user.school_id, s.id);
    run('DELETE FROM users WHERE id=? AND school_id=?', s.id, user.school_id);
  });
  audit(user, `Deleted staff ${s.name} (${s.email})`);
  return { ok: true };
});
route('POST', '/api/classes', ADMIN, ({ user, body }) => {
  const name = str(body.name, 40), t = body.teacherId ? ownStaff(user, body.teacherId) : null;
  const dept = ['Science', 'Arts', 'Commercial'].includes(body.department) ? body.department : '';
  if (!name) fail(400, 'Enter a class name.', { field: 'cn' }); if (one('SELECT id FROM classes WHERE school_id=? AND lower(name)=lower(?)', user.school_id, name)) fail(409, 'A class called ' + name + ' already exists.', { field: 'cn' });
  tx(() => {
    run('INSERT INTO classes(school_id,name,form_teacher_id,department) VALUES(?,?,?,?)', user.school_id, name, t ? t.id : null, dept || null);
    subjectsOf(name, dept).forEach(sj => run('INSERT OR IGNORE INTO assignments(school_id,class_name,subject,teacher_id) VALUES(?,?,?,NULL)', user.school_id, name, sj));
  });
  audit(user, 'Added class ' + name + (dept ? ` (${dept})` : '')); return { ok: true };
});
// Add a subject to one class ({ cls }) or to several at once ({ classes: [...] }); classes that already have it are skipped
route('POST', '/api/assignments', ADMIN, ({ user, body }) => {
  const subject = str(body.subject, 80), t = body.teacherId ? ownStaff(user, body.teacherId) : null;
  const many = Array.isArray(body.classes);
  const list = [...new Set((many ? body.classes : [body.cls]).slice(0, 100).map(c => str(c)).filter(Boolean))];
  if (subject.length < 2) fail(400, 'Enter a subject name.', { field: 'sj' });
  if (!list.length) fail(400, 'Choose at least one class.', { field: 'cls' });
  list.forEach(cls => { if (!one('SELECT id FROM classes WHERE school_id=? AND name=?', user.school_id, cls)) fail(404, `Class not found: ${cls}.`); });
  const has = cls => one('SELECT 1 FROM assignments WHERE school_id=? AND class_name=? AND lower(subject)=lower(?)', user.school_id, cls, subject);
  const added = list.filter(cls => !has(cls)), skipped = list.filter(cls => !added.includes(cls));
  if (!added.length) fail(409, list.length === 1 ? `${subject} is already in ${list[0]}.` : `${subject} is already in all the classes you chose.`, { field: 'sj' });
  tx(() => added.forEach(cls => run('INSERT INTO assignments(school_id,class_name,subject,teacher_id) VALUES(?,?,?,?)', user.school_id, cls, subject, t ? t.id : null)));
  audit(user, `Added subject ${subject} to ${added.join(', ')}`);
  return { ok: true, added, skipped };
});
route('DELETE', '/api/assignments', ADMIN, ({ user, body }) => {
  const cls = str(body.cls), subject = str(body.subject, 80);
  const exists = one('SELECT 1 FROM assignments WHERE school_id=? AND class_name=? AND subject=?', user.school_id, cls, subject);
  if (!exists) fail(404, 'Subject assignment not found.');
  tx(() => {
    run('DELETE FROM assignments WHERE school_id=? AND class_name=? AND subject=?', user.school_id, cls, subject);
    const term = activeTerm(user.school_id);
    if (term) {
      run("DELETE FROM sheets WHERE school_id=? AND term_id=? AND class_name=? AND subject=? AND status='Draft'", user.school_id, term.id, cls, subject);
    }
  });
  audit(user, `Deleted subject ${subject} from ${cls}`);
  return { ok: true };
});
route('PUT', '/api/assignments', ADMIN, ({ user, body }) => {
  const t = ownStaff(user, body.teacherId), cls = str(body.cls), sj = str(body.subject);
  if (!one('SELECT id FROM classes WHERE school_id=? AND name=?', user.school_id, cls)) fail(404, 'Class not found.');
  run('INSERT INTO assignments(school_id,class_name,subject,teacher_id) VALUES(?,?,?,?) ON CONFLICT(school_id,class_name,subject) DO UPDATE SET teacher_id=excluded.teacher_id', user.school_id, cls, sj, t.id);
  const term = activeTerm(user.school_id); if (term) run("UPDATE sheets SET teacher_id=? WHERE term_id=? AND class_name=? AND subject=? AND status IN ('Draft','Returned')", t.id, term.id, cls, sj);
  audit(user, `Reassigned ${sj} ${cls} to ${t.name}`); return { ok: true };
});
const ownSheet = (u, id) => {
  const sh = own(one('SELECT * FROM sheets WHERE id=?', +id), u);
  if (earlyOff(u.school_id, sh.class_name)) fail(400, 'Report cards for Creche, Nursery and KG are turned off for this school.');
  return sh;
};
route('POST', '/api/sheets/:id/approve', ADMIN, ({ user, params }) => { const s = ownSheet(user, params.id); if (s.status !== 'Pending') fail(400, 'Only submitted results can be approved.'); run("UPDATE sheets SET status='Approved' WHERE id=?", s.id); audit(user, `Approved results: ${s.class_name} ${s.subject}`); return { ok: true }; });
route('POST', '/api/sheets/:id/return', ADMIN, ({ user, params, body }) => {
  const s = ownSheet(user, params.id); if (!['Pending', 'Approved'].includes(s.status)) fail(400, 'These results cannot be returned now.');
  const c = str(body.comment, 500) || 'Please review and resubmit.'; run("UPDATE sheets SET status='Returned', comment=? WHERE id=?", c, s.id); audit(user, `Returned results: ${s.class_name} ${s.subject}. Comment: ${c}`);
  const t = s.teacher_id && one('SELECT * FROM users WHERE id=?', s.teacher_id); if (t) sendMessage('email', t.email, 'Results returned: ' + s.class_name + ' ' + s.subject, c);
  return { ok: true };
});
route('POST', '/api/sheets/:id/publish', ADMIN, ({ user, params }) => { const s = ownSheet(user, params.id); if (s.status !== 'Approved') fail(400, 'Approve the results before publishing.'); run("UPDATE sheets SET status='Published' WHERE id=?", s.id); audit(user, `Published results: ${s.class_name} ${s.subject}`); if (parentApp) parentApp.resultsPublished(s); return { ok: true }; });
route('GET', '/api/students/:id/results', ['admin'], ({ user, params }) => { const s = ownStudent(user, params.id); return { results: academics.resultsForStudent(user.school_id, s.id), days: all('SELECT * FROM attendance WHERE student_id=? ORDER BY date DESC LIMIT 10', s.id) }; });
// Results options: CBT for Primary 2–6, and report cards for Creche, Nursery and KG
route('PUT', '/api/settings/academic', ADMIN, ({ user, body }) => {
  const cur = settingsOf(school(user.school_id)), patch = {};
  if (body.cbtPrimary !== undefined) patch.cbtPrimary = !!body.cbtPrimary;
  if (body.earlyReports !== undefined) patch.earlyReports = !!body.earlyReports;
  saveSettings(user.school_id, patch);
  const said = [];
  if ('cbtPrimary' in patch && patch.cbtPrimary !== !!cur.cbtPrimary) said.push(`CBT for Primary 2–6 ${patch.cbtPrimary ? 'on' : 'off'}`);
  if ('earlyReports' in patch && patch.earlyReports !== (cur.earlyReports !== false)) said.push(`Early years report cards ${patch.earlyReports ? 'on' : 'off'}`);
  if (said.length) audit(user, 'Results options: ' + said.join(', '));
  return { ok: true, settings: settingsOf(school(user.school_id)) };
});
route('PUT', '/api/settings/grading', ADMIN, ({ user, body }) => {
  const g = settingsOf(school(user.school_id)).grades.map(x => x.slice()), mins = body.grades || {}; let prev = 101; const e = {};
  g.forEach(x => { if (x[0] === 'F') return; const v = +mins[x[0]]; if (!Number.isFinite(v) || v >= prev || v < 1) e['g_' + x[0]] = 'Must be lower than the grade above.'; else x[1] = v; prev = v; });
  if (Object.keys(e).length) fail(400, 'Please fix the grade boundaries.', { fields: e });
  saveSettings(user.school_id, { grades: g }); audit(user, 'Updated grade boundaries: ' + g.map(x => x[0] + ' ≥ ' + x[1]).join(', ')); return { ok: true };
});
// Score setup: up to 6 CA parts plus the exam, always adding up to 100
route('PUT', '/api/settings/assessment', ADMIN, ({ user, body }) => {
  const list = Array.isArray(body.parts) ? body.parts : [], e = {};
  if (list.length < 2) fail(400, 'Add at least one CA and the exam.');
  if (list.length > SCHEME_MAX_CA + 1) fail(400, `You can have up to ${SCHEME_MAX_CA} CA parts.`);
  const used = new Set(), labels = new Set(); let total = 0, n = 0;
  const out = list.map((c, i) => {
    const exam = i === list.length - 1, label = str(c && c.label, 20).replace(/\s+/g, ' '), max = Number(c && c.max);
    if (!label) e['as_l' + i] = 'Enter a name.';
    else if (labels.has(label.toLowerCase())) e['as_l' + i] = 'Each part needs a different name.';
    labels.add(label.toLowerCase());
    if (!Number.isInteger(max) || max < 1 || max > 100) e['as_m' + i] = 'Use a whole number from 1 to 100.';
    else total += max;
    let key = exam ? 'exam' : String(c && c.key || '');
    if (!exam && (!/^[a-z0-9]{1,12}$/.test(key) || key === 'exam' || used.has(key))) { do key = 'c' + (++n); while (used.has(key) || list.some(x => x && x.key === key)); }
    used.add(key);
    return exam ? { key, label, max, exam: true } : { key, label, max };
  });
  if (Object.keys(e).length) fail(400, 'Please fix the highlighted parts.', { fields: e });
  if (total !== 100) fail(400, `The parts add up to ${total}. They must add up to exactly 100.`, { total });
  const sid = user.school_id;
  saveSettings(sid, { assessment: out });
  // empty score sheets switch to the new setup; sheets that already have marks keep theirs
  const open = all("SELECT sh.* FROM sheets sh JOIN terms t ON t.id=sh.term_id WHERE sh.school_id=? AND t.status='Active' AND sh.status IN ('Draft','Returned')", sid)
    .filter(sh => !isEarlyCls(sh.class_name));
  let kept = 0;
  open.forEach(sh => {
    const hasMarks = all('SELECT * FROM scores WHERE sheet_id=?', sh.id).some(r => Object.values(partsOf(r)).some(v => v != null));
    if (!hasMarks) run('UPDATE sheets SET scheme=NULL WHERE id=?', sh.id);
    else if (JSON.stringify(schemeOf(sh)) !== JSON.stringify(out)) kept++;
  });
  audit(user, 'Updated score setup: ' + schemeText(out));
  return { ok: true, assessment: out, kept };
});
route('PUT', '/api/settings/school', ADMIN, ({ user, body }) => {
  const e = {}, phone = str(body.phone).replace(/\s/g, '');
  if (!str(body.name)) e.sn = 'School name is required.';
  if (!isEmail(body.email)) e.sem = 'Enter a valid email address.';
  if (phone && !isPhone(phone)) e.sph = 'Enter a valid Nigerian phone number.';
  // report card colours: "#RRGGBB", or empty to use the SIS default
  const hexOrEmpty = v => v === undefined ? undefined : str(v, 7) === '' ? '' : /^#[0-9a-fA-F]{6}$/.test(str(v, 7)) ? str(v, 7).toUpperCase() : null;
  const reportColor = hexOrEmpty(body.reportColor), reportAccent = hexOrEmpty(body.reportAccent);
  if (reportColor === null) e.rcMain = 'Choose a valid colour, for example #7F1D1D.';
  if (reportAccent === null) e.rcAccent = 'Choose a valid colour, for example #EAB308.';
  if (Object.keys(e).length) fail(400, 'Please fix the highlighted fields.', { fields: e });
  const logo = body.logo === undefined ? (school(user.school_id).logo || '') : storage.accept(body.logo, 'logos', school(user.school_id).logo || '');
  run('UPDATE schools SET name=?, motto=?, email=?, phone=?, address=?, logo=? WHERE id=?', str(body.name), str(body.motto), str(body.email).toLowerCase(), phone, str(body.address, 300), logo, user.school_id);
  if (body.requireBirthCert !== undefined) saveSettings(user.school_id, { requireBirthCert: !!body.requireBirthCert });
  if (reportColor !== undefined) saveSettings(user.school_id, { reportColor });
  if (reportAccent !== undefined) saveSettings(user.school_id, { reportAccent });
  audit(user, 'Updated school profile'); return { ok: true };
});
route('PUT', '/api/settings/logo', ADMIN, ({ user, body }) => {
  const logo = body.logo === '' ? '' : typeof body.logo === 'string' && (body.logo.startsWith('data:') || storage.exists(body.logo)) ? storage.accept(body.logo, 'logos') : fail(400, 'Upload a valid image file.');
  run('UPDATE schools SET logo=? WHERE id=?', logo, user.school_id);
  // optional: report card colours read from the new logo
  if (logo && body.reportColor !== undefined) saveSettings(user.school_id, { reportColor: cleanHex(body.reportColor), reportAccent: cleanHex(body.reportAccent) });
  audit(user, logo ? 'Updated school logo' : 'Removed school logo');
  return { ok: true, logo };
});
route('POST', '/api/events', ADMIN, ({ user, body }) => {
  const title = str(body.title, 120), eventDate = str(body.eventDate, 20), category = str(body.category, 40) || 'General';
  const startTime = str(body.startTime, 10), endTime = str(body.endTime, 10), location = str(body.location, 120);
  const audience = ['All', 'Students', 'Teachers'].includes(body.audience) ? body.audience : 'All';
  const description = str(body.description, 1000);
  const e = {};
  if (title.length < 2) e.et = 'Enter an event title.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) e.ed = 'Choose a valid event date.';
  if (description.length < 3) e.edesc = 'Write event details for students/teachers.';
  if (Object.keys(e).length) fail(400, 'Please fix the highlighted fields.', { fields: e });
  const id = Number(run(
    'INSERT INTO events(school_id,title,category,event_date,start_time,end_time,location,description,audience,created_by,created) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
    user.school_id, title, category, eventDate, startTime || null, endTime || null, location || null, description, audience, user.id, nowIso()
  ).lastInsertRowid);
  audit(user, `Posted school event: ${title} (${eventDate})`);
  if (parentApp) parentApp.eventCreated(user.school_id, { id, title, eventDate, audience });
  return { ok: true, id };
});
route('DELETE', '/api/events/:id', ADMIN, ({ user, params }) => {
  const ev = own(one('SELECT * FROM events WHERE id=?', +params.id), user);
  run('DELETE FROM events WHERE id=? AND school_id=?', ev.id, user.school_id);
  audit(user, `Deleted school event: ${ev.title}`);
  return { ok: true };
});
route('POST', '/api/events/seen', ['teacher', 'student'], ({ user }) => {
  run('UPDATE users SET events_seen_at=? WHERE id=?', nowIso(), user.id);
  return { ok: true };
});
route('PUT', '/api/settings/windows', ADMIN, ({ user, body }) => {
  const a1 = minsOf(body.arrOpen), a2 = minsOf(body.lateAfter), a3 = minsOf(body.arrClose), a4 = minsOf(body.depOpen), e = {};
  if (isNaN(a1)) e.a1 = 'Enter a time.'; if (isNaN(a2)) e.a2 = 'Enter a time.'; else if (a2 <= a1) e.a2 = 'Must be after the time arrival opens.';
  if (isNaN(a3)) e.a3 = 'Enter a time.'; else if (a3 <= a2) e.a3 = 'Must be after the late cut-off.'; if (isNaN(a4)) e.a4 = 'Enter a time.'; else if (a4 <= a3) e.a4 = 'Must be after arrival closes.';
  if (Object.keys(e).length) fail(400, 'Please fix the times.', { fields: e });
  saveSettings(user.school_id, { arrOpen: body.arrOpen, lateAfter: body.lateAfter, arrClose: body.arrClose, depOpen: body.depOpen });
  audit(user, `Changed gate windows: arrival ${body.arrOpen}–${body.arrClose}, late after ${body.lateAfter}, departure from ${body.depOpen}`); return { ok: true };
});
route('PUT', '/api/settings/notifications', ADMIN, ({ user, body }) => {
  const cur = settingsOf(school(user.school_id)), tpl = {}, e = {};
  Object.keys(cur.templates).forEach(k => { const v = str((body.templates || {})[k] ?? cur.templates[k], 400); if (!v.includes('{student}')) e['t_' + k] = 'Include {student} so guardians know who this is about.'; else if (v.length > 320) e['t_' + k] = 'Keep it under 320 characters.'; tpl[k] = v; });
  if (Object.keys(e).length) fail(400, 'Please fix the templates.', { fields: e });
  const notify = {}; Object.keys(cur.notify).forEach(k => notify[k] = (body.notify || {})[k] !== undefined ? !!body.notify[k] : cur.notify[k]);
  const was = channelsOf(school(user.school_id)), channels = {};
  ALERTS.forEach(k => { const c = (body.channels || {})[k]; channels[k] = c ? { sms: !!c.sms, email: !!c.email } : was[k]; });
  saveSettings(user.school_id, { templates: tpl, notify, channels });
  const label = { arrival: 'Arrival', late: 'Late', absent: 'Absent', departure: 'Departure', collected: 'Collected' };
  audit(user, 'Updated notification settings: ' + ALERTS.map(k => `${label[k]} ${[channels[k].sms && 'SMS', channels[k].email && 'email'].filter(Boolean).join('+') || 'off'}`).join(', '));
  return { ok: true, channels };
});
route('POST', '/api/terms/close', ADMIN, ({ user }) => {
  const t = activeTerm(user.school_id) || fail(400, 'There is no active term.');
  const next = one("SELECT * FROM terms WHERE school_id=? AND id>? AND status='Scheduled' ORDER BY id LIMIT 1", user.school_id, t.id);
  tx(() => { run("UPDATE terms SET status='Closed' WHERE id=?", t.id); if (next) run("UPDATE terms SET status='Active' WHERE id=?", next.id); });
  audit(user, `Closed ${termLabel(t)}${next ? '; ' + next.name + ' is now active' : ''}`);
  const inv = next ? billing.autoInvoice(user.school_id, user) : null; // the new term's SIS invoice
  return { ok: true, invoice: inv ? { id: inv.id, amount: inv.amount, due: inv.due, students: inv.students, carried: inv.carried, term: inv.term } : null };
});
// Choose the current term of this session (Settings). Earlier terms close, later ones become scheduled.
route('POST', '/api/terms/current', ADMIN, ({ user, body }) => {
  const name = TERM_NAMES.includes(body.term) ? body.term : fail(400, 'Choose Term 1, Term 2 or Term 3.');
  const cur = activeTerm(user.school_id) || one('SELECT * FROM terms WHERE school_id=? ORDER BY id DESC LIMIT 1', user.school_id) || fail(400, 'No academic session found.');
  const rows = all('SELECT * FROM terms WHERE school_id=? AND session=? ORDER BY id', user.school_id, cur.session);
  const target = rows.find(t => t.name === name) || fail(404, `${name} was not found in the ${cur.session} session.`);
  if (cur.status === 'Active' && target.id === cur.id) return { ok: true, unchanged: true };
  tx(() => rows.forEach(t => run('UPDATE terms SET status=? WHERE id=?', t.id < target.id ? 'Closed' : t.id === target.id ? 'Active' : 'Scheduled', t.id)));
  audit(user, `Set current term to ${termLabel(target)}${cur.status === 'Active' ? ` (was ${cur.name})` : ''}`);
  const inv = billing.autoInvoice(user.school_id, user); // the new term's SIS invoice
  return { ok: true, term: termLabel(target), invoice: inv ? { id: inv.id, amount: inv.amount, due: inv.due, students: inv.students, carried: inv.carried, term: inv.term } : null };
});
/* Class register: the form teacher (or a School Admin) marks Present / Late / Absent in class.
   Present and Late send the same arrival alert as a gate scan. Absent children get the usual absence
   alert when arrivals close (or straight away if they have already closed). */
route('POST', '/api/register', ['teacher', 'admin'], ({ user, body }) => {
  const s = school(user.school_id), cfg = settingsOf(s), cls = str(body.cls, 60);
  if (!one('SELECT 1 FROM classes WHERE school_id=? AND name=?', s.id, cls)) fail(404, 'Class not found.');
  if (user.role === 'teacher' && !one('SELECT 1 FROM classes WHERE school_id=? AND name=? AND form_teacher_id=?', s.id, cls, user.id)) fail(403, 'Only the form teacher of this class can mark its register.');
  const marks = (Array.isArray(body.marks) ? body.marks : []).filter(m => m && ['Present', 'Late', 'Absent'].includes(m.status));
  if (!marks.length) fail(400, 'Mark at least one child.');
  const inClass = new Map(all("SELECT id, name, class_name FROM students WHERE school_id=? AND class_name=? AND status='Active'", s.id, cls).map(x => [x.id, x]));
  const t = hhmm(new Date()), d = today(), closed = nowMins() >= minsOf(cfg.arrClose), out = { Present: 0, Late: 0, Absent: 0, alerts: 0 };
  const alerts = [];
  tx(() => marks.forEach(m => {
    const stu = inClass.get(m.id); if (!stu) return;
    const a = one('SELECT * FROM attendance WHERE student_id=? AND date=?', stu.id, d), st = { id: stu.id, name: stu.name, cls: stu.class_name };
    out[m.status]++;
    if (m.status === 'Absent') {
      if (a) { if (a.status !== 'Absent' || a.arr) run("UPDATE attendance SET status='Absent', arr=NULL, edited=1 WHERE student_id=? AND date=?", stu.id, d); }
      else run("INSERT INTO attendance(student_id,school_id,date,status,edited) VALUES(?,?,?,'Absent',1)", stu.id, s.id, d);
      if (closed && (!a || a.status !== 'Absent')) alerts.push([st, 'Absent', cfg.arrClose]);
      return;
    }
    if (a && a.arr) { if (a.status !== m.status) run('UPDATE attendance SET status=?, edited=1 WHERE student_id=? AND date=?', m.status, stu.id, d); return; } // already arrived (gate or earlier register)
    if (a) run("UPDATE attendance SET arr=?, status=?, notice='Pending', edited=0 WHERE student_id=? AND date=?", t, m.status, stu.id, d);
    else run("INSERT INTO attendance(student_id,school_id,date,arr,status,notice,edited) VALUES(?,?,?,?,?,'Pending',0)", stu.id, s.id, d, t, m.status);
    run("INSERT INTO scans(school_id,student_id,code,mode,at,result,by_user) VALUES(?,?,?,'Register',?,?,?)", s.id, stu.id, 'REGISTER', nowIso(), m.status, user.id);
    alerts.push([st, m.status === 'Late' ? 'Late arrival' : 'Arrival', t]);
  }));
  alerts.forEach(([st, kind, time]) => {
    const nid = queueNotification(s.id, st, kind, time);
    if (nid) out.alerts++; else if (kind !== 'Absent') run('UPDATE attendance SET notice=NULL WHERE student_id=? AND date=?', st.id, d);
  });
  audit(user, `Marked the class register for ${cls}: ${out.Present} present, ${out.Late} late, ${out.Absent} absent`);
  return Object.assign({ ok: true }, out);
});
route('POST', '/api/attendance/correct', ADMIN, ({ user, body }) => {
  const s = ownStudent(user, body.studentId), status = ['Present', 'Late', 'Absent', 'Early release'].includes(body.status) ? body.status : fail(400, 'Choose a status.'), reason = str(body.reason, 300);
  if (!reason) fail(400, 'Please give a reason for this correction.');
  const cur = one('SELECT * FROM attendance WHERE student_id=? AND date=?', s.id, today());
  if (cur) run('UPDATE attendance SET status=?, edited=1 WHERE student_id=? AND date=?', status, s.id, today());
  else run('INSERT INTO attendance(student_id,school_id,date,status,edited) VALUES(?,?,?,?,1)', s.id, user.school_id, today(), status);
  audit(user, `Corrected attendance: ${s.name}, ${cur ? cur.status : 'no record'} → ${status}. Reason: ${reason}`); return { ok: true };
});
route('POST', '/api/notifications/:id/retry', ADMIN, async ({ user, params }) => {
  const n = own(one('SELECT * FROM notifications WHERE id=?', +params.id), user); run("UPDATE notifications SET status='Retrying' WHERE id=?", n.id);
  await deliverNotification(n.id); return { ok: true, status: one('SELECT status FROM notifications WHERE id=?', n.id).status };
});
route('POST', '/api/exceptions/:id/resolve', ADMIN, ({ user, params }) => { const x = own(one('SELECT * FROM exceptions WHERE id=?', +params.id), user); run("UPDATE exceptions SET status='Resolved' WHERE id=?", x.id); audit(user, 'Resolved gate exception: ' + x.type); return { ok: true }; });

/* ======================= exams (admin + teacher) ======================= */
const STAFF_EXAM = ['admin', 'teacher'];
const ownExam = (u, id) => { const x = own(one('SELECT * FROM exams WHERE id=?', +id), u); if (u.role === 'teacher' && x.teacher_id !== u.id) fail(403, 'You can only manage exams you created.'); return x; };
route('POST', '/api/exams', ['teacher'], ({ user, body }) => {
  const title = str(body.title), cls = str(body.cls), subject = str(body.subject), mins = +body.mins, e = {};
  const kind = body.kind === 'CA Test' ? 'CA Test' : 'Exam';
  const publish = body.publish !== false;
  if (!cbtAllowed(school(user.school_id), cls)) fail(400, cbtRefusal(school(user.school_id)), { field: 'xc' });
  if (!title) e.xt = 'Give the exam a title.'; if (!/^\d{4}-\d{2}-\d{2}$/.test(body.date || '')) e.xd = 'Choose a date.'; if (!/^\d{2}:\d{2}$/.test(body.time || '')) e.xtm = 'Choose a start time.';
  if (!(mins >= 5 && mins <= 180)) e.xm = 'Duration must be 5 to 180 minutes.';
  const starts = new Date(body.date + 'T' + body.time + ':00');
  if (publish && !isNaN(starts) && starts.getTime() < Date.now() - 60000) e.xd = 'Start date and time cannot be in the past.';
  const qids = (Array.isArray(body.questionIds) ? body.questionIds : []).map(Number).filter(id => { const q = one('SELECT * FROM questions WHERE id=? AND school_id=?', id, user.school_id); return q && q.subject === subject; });
  if (!qids.length) e.xq = 'Select at least one question from the bank.';
  if (Object.keys(e).length) fail(400, 'Please fix the highlighted fields.', { fields: e });
  if (!one('SELECT 1 FROM assignments WHERE school_id=? AND class_name=? AND subject=? AND teacher_id=?', user.school_id, cls, subject, user.id)) fail(403, 'Not assigned.', { denied: cls + ' ' + subject });
  const ends = new Date(starts.getTime() + (mins + 60) * 60000), s = body.settings || {};
  const settings = { shuf: !!s.shuf, opt: !!s.opt, tab: !!s.tab, back: !!s.back, max: [2, 3, 5].includes(+s.max) ? +s.max : 3 };
  const initialStatus = publish ? 'Scheduled' : 'Draft';
  const id = tx(() => {
    const id = Number(run("INSERT INTO exams(school_id,title,kind,class_name,subject,teacher_id,starts,ends,mins,status,settings,instructions,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
      user.school_id, title, kind, cls, subject, user.id, starts.toISOString(), ends.toISOString(), mins, initialStatus, JSON.stringify(settings), str(body.instructions, 1000), nowIso()).lastInsertRowid);
    qids.forEach((q, i) => run('INSERT INTO exam_questions(exam_id,pos,question_id) VALUES(?,?,?)', id, i, q)); return id;
  });
  audit(user, `${publish ? 'Set' : 'Created draft'} ${kind.toLowerCase()}: ${title}`); return { ok: true, id };
});
route('POST', '/api/exams/:id/schedule', STAFF_EXAM, ({ user, params, body }) => {
  const x = ownExam(user, params.id);
  if (!cbtAllowed(school(x.school_id), x.class_name)) fail(400, cbtRefusal(school(x.school_id)));
  if (x.status !== 'Draft') fail(400, 'Only drafts can be scheduled.');
  if (!one('SELECT 1 FROM exam_questions WHERE exam_id=?', x.id)) fail(400, 'Add at least one question before scheduling.');
  let starts = x.starts ? new Date(x.starts) : null;
  if (body.date && body.time) starts = new Date(body.date + 'T' + body.time + ':00');
  if (!starts || isNaN(starts)) fail(400, 'Choose a start date and time.', { field: 'sd' });
  if (starts.getTime() < Date.now() - 60000) fail(400, 'The start time is in the past. Choose a later time.', { field: 'sd' });
  run("UPDATE exams SET status='Scheduled', starts=?, ends=? WHERE id=?", starts.toISOString(), new Date(starts.getTime() + (x.mins + 60) * 60000).toISOString(), x.id);
  audit(user, 'Scheduled exam ' + x.title + ' for ' + starts.toLocaleString('en-GB')); return { ok: true };
});
route('POST', '/api/exams/:id/cancel', STAFF_EXAM, ({ user, params }) => { const x = ownExam(user, params.id); if (examStatus(x) !== 'Scheduled') fail(400, 'Only upcoming exams can be cancelled.'); run("UPDATE exams SET status='Draft' WHERE id=?", x.id); audit(user, 'Cancelled exam ' + x.title); return { ok: true }; });
route('POST', '/api/exams/:id/open', STAFF_EXAM, ({ user, params }) => {
  const x = ownExam(user, params.id);
  if (!cbtAllowed(school(x.school_id), x.class_name)) fail(400, cbtRefusal(school(x.school_id)));
  if (!['Draft', 'Scheduled'].includes(examStatus(x))) fail(400, 'This exam cannot be opened now.');
  if (!one('SELECT 1 FROM exam_questions WHERE exam_id=?', x.id)) fail(400, 'Add at least one question first.');
  run("UPDATE exams SET status='Scheduled', starts=?, ends=? WHERE id=?", nowIso(), new Date(Date.now() + (x.mins + 60) * 60000).toISOString(), x.id); audit(user, 'Opened exam now: ' + x.title); return { ok: true };
});
route('POST', '/api/exams/:id/close', STAFF_EXAM, ({ user, params }) => {
  const x = ownExam(user, params.id); if (examStatus(x) !== 'Live') fail(400, 'Only live exams can be closed.');
  run('UPDATE exams SET ends=? WHERE id=?', nowIso(), x.id); all("SELECT id FROM attempts WHERE exam_id=? AND status='In progress'", x.id).forEach(a => submitAttempt(a.id, true));
  audit(user, 'Closed exam ' + x.title); return { ok: true };
});
route('POST', '/api/exams/:id/release', STAFF_EXAM, ({ user, params }) => {
  const x = ownExam(user, params.id); if (examStatus(x) !== 'Closed') fail(400, 'Close the exam before releasing results.');
  if (one("SELECT COUNT(*) n FROM attempts WHERE exam_id=? AND status='Submitted' AND theory_max>0 AND theory IS NULL", x.id).n) fail(400, 'Some submissions still need theory marks.');
  run('UPDATE exams SET released=1 WHERE id=?', x.id); audit(user, 'Released CBT results: ' + x.title); return { ok: true };
});
route('GET', '/api/exams/:id/monitor', STAFF_EXAM, ({ user, params }) => {
  const x = ownExam(user, params.id), total = one('SELECT COUNT(*) n FROM exam_questions WHERE exam_id=?', x.id).n;
  const rows = all("SELECT id, name FROM students WHERE school_id=? AND class_name=? AND status='Active' ORDER BY id", user.school_id, x.class_name).map(s => {
    const a = one('SELECT * FROM attempts WHERE exam_id=? AND student_id=?', x.id, s.id);
    if (!a) return { name: s.name, status: 'Not started', answered: 0, total, warns: 0 };
    const answered = Object.values(J(a.answers, {})).filter(v => v !== null && v !== '').length;
    const st = a.status === 'Submitted' ? 'Submitted' : (Date.now() - Date.parse(a.last_seen || a.started) > 45000 ? 'Offline' : 'In progress');
    return { name: s.name, status: st, answered, total, warns: a.warns, auto: !!a.auto };
  });
  return { exam: examRow(x), rows, at: nowIso() };
});
route('GET', '/api/exams/:id/submissions', STAFF_EXAM, ({ user, params }) => {
  const x = ownExam(user, params.id), theoryQs = all("SELECT q.* FROM exam_questions eq JOIN questions q ON q.id=eq.question_id WHERE eq.exam_id=? AND q.type='Theory' ORDER BY eq.pos", x.id);
  return { exam: examRow(x), theoryQs: theoryQs.map(questionRow), rows: all("SELECT a.*, s.name FROM attempts a JOIN students s ON s.id=a.student_id WHERE a.exam_id=? AND a.status='Submitted' ORDER BY s.name", x.id).map(a => ({
    id: a.id, name: a.name, objective: a.objective, objectiveMax: a.objective_max, theory: a.theory, theoryMax: a.theory_max, warns: a.warns, auto: !!a.auto,
    theoryAnswers: theoryQs.map(q => J(a.answers, {})[q.id] || '') })) };
});
route('POST', '/api/attempts/:id/theory', STAFF_EXAM, ({ user, params, body }) => {
  const a = one('SELECT * FROM attempts WHERE id=?', +params.id) || fail(404, 'Not found.'); const x = ownExam(user, a.exam_id), v = +body.score;
  if (body.score === '' || body.score == null || !(v >= 0 && v <= a.theory_max)) fail(400, `Enter a score from 0 to ${a.theory_max}.`, { field: 'ts' });
  run('UPDATE attempts SET theory=? WHERE id=?', v, a.id); const s = one('SELECT name FROM students WHERE id=?', a.student_id);
  audit(user, `Marked theory for ${s.name} (${x.title}): ${v}/${a.theory_max}`); return { ok: true };
});
/* ---------- flagged questions: what students flagged, and how the teacher settled it ---------- */
route('GET', '/api/exams/:id/flags', STAFF_EXAM, ({ user, params }) => {
  const x = ownExam(user, params.id), fixes = all('SELECT * FROM exam_fixes WHERE exam_id=?', x.id);
  const atts = all("SELECT a.*, s.name FROM attempts a JOIN students s ON s.id=a.student_id WHERE a.exam_id=? AND a.status='Submitted' ORDER BY s.name", x.id);
  const qs = all('SELECT q.* FROM exam_questions eq JOIN questions q ON q.id=eq.question_id WHERE eq.exam_id=? ORDER BY eq.pos', x.id);
  return { exam: examRow(x), submitted: atts.length, questions: qs.map((q, i) => {
    const opts = J(q.options, null), picks = opts ? opts.map(() => 0) : null, by = []; let blank = 0;
    atts.forEach(a => {
      if (J(a.flags, []).map(Number).includes(q.id)) by.push(a.name);
      if (!opts) return; const o = pickedOption(a, q.id); if (o === null) blank++; else if (picks[o] != null) picks[o]++;
    });
    const f = fixes.find(r => r.question_id === q.id);
    return { id: q.id, no: i + 1, type: q.type, text: q.text, options: opts, answer: q.answer, picks, blank, flaggedBy: by,
      fix: f ? { action: f.action, answers: J(f.answers, []), note: f.note, by: f.by_name, at: f.at, bank: !!f.bank } : null };
  }) };
});
route('POST', '/api/exams/:id/questions/:qid/fix', STAFF_EXAM, ({ user, params, body }) => {
  const x = ownExam(user, params.id), qid = +params.qid;
  if (!one('SELECT 1 FROM exam_questions WHERE exam_id=? AND question_id=?', x.id, qid)) fail(404, 'That question is not in this exam.');
  const q = one('SELECT * FROM questions WHERE id=?', qid), opts = J(q.options, null), action = String(body.action || '');
  const prev = one('SELECT * FROM exam_fixes WHERE exam_id=? AND question_id=?', x.id, qid), label = `Q${one('SELECT pos FROM exam_questions WHERE exam_id=? AND question_id=?', x.id, qid).pos + 1}`;
  // put the question bank back if this fix changed it and nobody has changed it since
  const undoBank = () => { if (prev && prev.bank && prev.old_answer != null && J(prev.answers, [])[0] === q.answer) run('UPDATE questions SET answer=? WHERE id=?', prev.old_answer, qid); };
  let changed = 0;
  tx(() => {
    if (action === 'undo') {
      if (!prev) fail(400, 'This question has not been resolved yet.');
      undoBank(); run('DELETE FROM exam_fixes WHERE exam_id=? AND question_id=?', x.id, qid);
    } else {
      if (!['keep', 'answer', 'void'].includes(action)) fail(400, 'Choose how to resolve this question.');
      if (action !== 'keep' && q.type !== 'Objective') fail(400, 'Theory answers are marked by hand. Change the marks from the Scores list instead.');
      let answers = null, bank = 0;
      if (action === 'answer') {
        answers = [...new Set((Array.isArray(body.answers) ? body.answers : []).map(Number))].filter(n => Number.isInteger(n) && n >= 0 && n < opts.length).sort();
        if (!answers.length) fail(400, 'Choose the correct answer.', { field: 'fixAns' });
        if (answers.length === 1 && answers[0] === q.answer && !(prev && prev.bank)) fail(400, `${'ABCD'[q.answer]} is already the correct answer. Choose "Keep as it is" instead.`, { field: 'fixAns' });
        if (answers.length === opts.length) fail(400, 'Every option is ticked. Choose "Give everyone the mark" instead.', { field: 'fixAns' });
      }
      undoBank();
      const old = one('SELECT answer FROM questions WHERE id=?', qid).answer;
      if (action === 'answer' && answers.length === 1 && body.updateBank) { run('UPDATE questions SET answer=? WHERE id=?', answers[0], qid); bank = 1; }
      run('INSERT OR REPLACE INTO exam_fixes(exam_id,question_id,action,answers,note,by_name,at,old_answer,bank) VALUES(?,?,?,?,?,?,?,?,?)',
        x.id, qid, action, answers ? JSON.stringify(answers) : null, str(body.note, 300) || null, user.name, nowIso(), old, bank);
    }
    changed = remarkExam(x.id);
  });
  const what = { undo: 'Undid the fix for', keep: 'Kept', answer: 'Changed the correct answer for', void: 'Gave everyone the mark for' }[action];
  audit(user, `${what} ${label} in ${x.title}${changed ? ` (${changed} score${changed === 1 ? '' : 's'} changed)` : ''}`);
  return { ok: true, changed };
});
route('POST', '/api/questions', STAFF_EXAM, ({ user, body }) => {
  const type = body.type === 'Theory' ? 'Theory' : 'Objective', text = str(body.text, 1000), subject = str(body.subject, 60), e = {};
  if (text.length < 10) e.qx = 'Write the full question (at least 10 characters).'; if (!subject) e.qsub = 'Choose a subject.';
  let options = null, answer = null;
  if (type === 'Objective') { options = [0, 1, 2, 3].map(i => str((body.options || [])[i], 200)); options.forEach((o, i) => { if (!o) e['qo' + i] = 'Enter option ' + 'ABCD'[i] + '.'; }); answer = +body.answer; if (!(answer >= 0 && answer <= 3)) e.qa = 'Choose the correct option.'; }
  if (Object.keys(e).length) fail(400, 'Please fix the highlighted fields.', { fields: e });
  const id = Number(run('INSERT INTO questions(school_id,subject,topic,type,text,options,answer,created_by) VALUES(?,?,?,?,?,?,?,?)', user.school_id, subject, str(body.topic, 60) || 'General', type, text, options ? JSON.stringify(options) : null, answer, user.id).lastInsertRowid);
  return { ok: true, id };
});

/* ======================= teacher scores ======================= */
function saveScores(user, sh, rows, requireComplete) {
  if (isEarlyCls(sh.class_name)) return saveRatings(sh, rows, requireComplete);
  const scheme = schemeOf(sh);
  const allowed = new Set(all('SELECT student_id FROM scores WHERE sheet_id=?', sh.id).map(r => r.student_id)); let errors = 0, changes = 0, marked = false;
  const clean = (Array.isArray(rows) ? rows : []).filter(r => allowed.has(r.adm)).map(r => {
    const o = { adm: r.adm, parts: {} };
    scheme.forEach(c => {
      const v = r[c.key];
      if (v === '' || v == null) { o.parts[c.key] = null; if (requireComplete) errors++; }
      else if (!(+v >= 0 && +v <= c.max)) { errors++; o.parts[c.key] = null; }
      else { o.parts[c.key] = +v; marked = true; }
    });
    return o;
  });
  if (requireComplete) errors += (allowed.size - new Set(clean.map(o => o.adm)).size) * scheme.length;
  if (errors) fail(400, `${errors} score${errors > 1 ? 's are' : ' is'} missing or out of range.`);
  tx(() => {
    clean.forEach(o => {
      const old = partsOf(one('SELECT * FROM scores WHERE sheet_id=? AND student_id=?', sh.id, o.adm));
      scheme.forEach(c => { if ((old[c.key] ?? null) !== o.parts[c.key]) changes++; });
      run('UPDATE scores SET parts=? WHERE sheet_id=? AND student_id=?', JSON.stringify(o.parts), sh.id, o.adm);
    });
    // once marks are in, the sheet keeps this setup even if the school changes it later
    if (marked && !sh.scheme) run('UPDATE sheets SET scheme=? WHERE id=?', JSON.stringify(scheme), sh.id);
  });
  return changes;
}
// Early years: one rating (Emerging / Developing / Achieved) and a short remark per child
function saveRatings(sh, rows, requireComplete) {
  const allowed = new Set(all('SELECT student_id FROM scores WHERE sheet_id=?', sh.id).map(r => r.student_id));
  const clean = (Array.isArray(rows) ? rows : []).filter(r => allowed.has(r.adm)).map(r => ({ adm: r.adm, rating: RATINGS.includes(r.rating) ? r.rating : null, remark: str(r.remark, 200) }));
  if (requireComplete) {
    const missing = clean.filter(o => !o.rating).length + (allowed.size - new Set(clean.map(o => o.adm)).size);
    if (missing) fail(400, `${missing} child${missing > 1 ? 'ren have' : ' has'} no rating yet. Choose Emerging, Developing or Achieved for everyone.`);
  }
  let changes = 0;
  tx(() => clean.forEach(o => {
    const old = one('SELECT rating, remark FROM scores WHERE sheet_id=? AND student_id=?', sh.id, o.adm);
    if ((old.rating || null) !== o.rating) changes++;
    if ((old.remark || '') !== o.remark) changes++;
    run('UPDATE scores SET rating=?, remark=? WHERE sheet_id=? AND student_id=?', o.rating, o.remark || null, sh.id, o.adm);
  }));
  return changes;
}
const teacherSheet = (u, id) => { const sh = ownSheet(u, id); if (sh.teacher_id !== u.id) fail(403, 'You are not assigned to this class and subject.'); if (!['Draft', 'Returned'].includes(sh.status)) fail(400, 'These scores are locked while under review.'); if (one('SELECT status FROM terms WHERE id=?', sh.term_id).status !== 'Active') fail(400, 'This term is closed.'); return sh; };
route('PUT', '/api/sheets/:id/scores', ['teacher'], ({ user, params, body }) => { const sh = teacherSheet(user, params.id); saveScores(user, sh, body.rows, false); return { ok: true }; });
route('POST', '/api/sheets/:id/submit', ['teacher'], ({ user, params, body }) => {
  const sh = teacherSheet(user, params.id), n = saveScores(user, sh, body.rows, true);
  run("UPDATE sheets SET status='Pending', submitted=? WHERE id=?", nowIso(), sh.id);
  audit(user, sh.status === 'Returned' ? `Resubmitted scores after return: ${sh.class_name} ${sh.subject} (${n} score${n === 1 ? '' : 's'} changed)` : `Submitted scores: ${sh.class_name} ${sh.subject}`); return { ok: true };
});

/* ======================= student CBT ======================= */
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function attemptView(a) {
  const x = one('SELECT * FROM exams WHERE id=?', a.exam_id), settings = J(x.settings, {}), perms = J(a.perms, {});
  const questions = J(a.qorder, []).map(id => { const q = one('SELECT * FROM questions WHERE id=?', id), opts = J(q.options, null); return { id: q.id, type: q.type, text: q.text, options: opts ? (perms[q.id] || opts.map((_, i) => i)).map(i => opts[i]) : null }; });
  return { attempt: { id: a.id, status: a.status, started: a.started, deadline: a.deadline, answers: J(a.answers, {}), flags: J(a.flags, []), warns: a.warns, maxWarns: settings.max || 3, tab: settings.tab !== false, noBack: !!settings.back, furthest: a.furthest, ref: a.ref, auto: !!a.auto, now: nowIso() },
    exam: { id: x.id, title: x.title, mins: x.mins }, questions };
}
// Teacher fixes for one exam: { questionId: { action: 'keep'|'answer'|'void', answers: [option indexes] } }
function examFixes(examId) {
  const m = {}; all('SELECT * FROM exam_fixes WHERE exam_id=?', examId).forEach(f => { m[f.question_id] = { action: f.action, answers: J(f.answers, []) }; }); return m;
}
// The original option index a student picked (options can be shuffled per student), or null if blank
const pickedOption = (a, qid) => { const d = J(a.answers, {})[qid], perms = J(a.perms, {}); if (d === undefined || d === null || d === '') return null; return perms[qid] ? perms[qid][+d] : +d; };
// Marks the objective questions of an attempt, applying any teacher fixes for the exam
function markObjective(a, fixes) {
  let obj = 0, objMax = 0, thMax = 0;
  J(a.qorder, []).forEach(qid => {
    const q = one('SELECT * FROM questions WHERE id=?', qid); if (q.type === 'Theory') { thMax += 10; return; }
    objMax++; const f = fixes[qid];
    if (f && f.action === 'void') { obj++; return; } // everyone gets this mark
    const orig = pickedOption(a, qid); if (orig === null) return;
    if (f && f.action === 'answer' ? f.answers.includes(orig) : orig === q.answer) obj++;
  });
  return { obj, objMax, thMax };
}
function submitAttempt(id, auto) {
  const a = one('SELECT * FROM attempts WHERE id=?', id); if (!a || a.status === 'Submitted') return;
  const { obj, objMax, thMax } = markObjective(a, examFixes(a.exam_id));
  run("UPDATE attempts SET status='Submitted', submitted=?, objective=?, objective_max=?, theory_max=?, auto=?, ref=? WHERE id=?", nowIso(), obj, objMax, thMax, auto ? 1 : 0, 'CBT-' + crypto.randomInt(100000, 999999), id);
}
// Re-marks every submitted attempt after a fix; returns how many students' scores changed
function remarkExam(examId) {
  const fixes = examFixes(examId); let changed = 0;
  all("SELECT * FROM attempts WHERE exam_id=? AND status='Submitted'", examId).forEach(a => {
    const { obj } = markObjective(a, fixes); if (obj !== a.objective) { run('UPDATE attempts SET objective=? WHERE id=?', obj, a.id); changed++; }
  });
  return changed;
}
const myAttempt = (u, id) => { const a = one('SELECT * FROM attempts WHERE id=?', +id); if (!a || a.student_id !== u.student_id) fail(404, 'Not found.'); if (a.status === 'In progress' && Date.now() > Date.parse(a.deadline) + 30000) { submitAttempt(a.id, false); return one('SELECT * FROM attempts WHERE id=?', a.id); } return a; };
route('POST', '/api/exams/:id/start', ['student'], ({ user, params }) => {
  const x = own(one('SELECT * FROM exams WHERE id=?', +params.id), user), me = one('SELECT * FROM students WHERE id=?', user.student_id);
  if (!cbtAllowed(school(me.school_id), me.class_name)) fail(403, 'CBT exams are not turned on for your class.');
  if (x.class_name !== me.class_name) fail(403, 'This exam is not assigned to your class.');
  let a = one('SELECT * FROM attempts WHERE exam_id=? AND student_id=?', x.id, me.id);
  if (a) { a = myAttempt(user, a.id); if (a.status === 'Submitted') fail(400, 'You have already submitted this exam.'); return attemptView(a); }
  if (examStatus(x) !== 'Live') fail(400, examStatus(x) === 'Scheduled' ? 'This exam has not started yet.' : 'This exam is closed.');
  const settings = J(x.settings, {}), qs = all('SELECT q.* FROM exam_questions eq JOIN questions q ON q.id=eq.question_id WHERE eq.exam_id=? ORDER BY eq.pos', x.id);
  const order = qs.map(q => q.id); if (settings.shuf) shuffle(order);
  const perms = {}; if (settings.opt) qs.forEach(q => { const o = J(q.options, null); if (o) perms[q.id] = shuffle(o.map((_, i) => i)); });
  const deadline = new Date(Math.min(Date.now() + x.mins * 60000, Date.parse(x.ends))).toISOString();
  run("INSERT INTO attempts(exam_id,student_id,status,started,deadline,last_seen,qorder,perms) VALUES(?,?,'In progress',?,?,?,?,?)", x.id, me.id, nowIso(), deadline, nowIso(), JSON.stringify(order), JSON.stringify(perms));
  audit(user, 'Started exam: ' + x.title);
  return attemptView(one('SELECT * FROM attempts WHERE exam_id=? AND student_id=?', x.id, me.id));
});
route('GET', '/api/attempts/:id', ['student'], ({ user, params }) => attemptView(myAttempt(user, params.id)));
function saveAnswers(a, body) {
  const x = one('SELECT * FROM exams WHERE id=?', a.exam_id), settings = J(x.settings, {}), order = J(a.qorder, []), cur = J(a.answers, {}), inc = body.answers || {};
  const furthest = Math.max(a.furthest, Math.min(order.length - 1, Math.max(0, +body.cur || 0)));
  order.forEach((qid, pos) => { if (!(qid in inc)) return; if (settings.back && pos < furthest && pos < a.furthest) return; const v = inc[qid]; cur[qid] = typeof v === 'string' ? v.slice(0, 5000) : (v === null ? null : Math.max(0, Math.min(3, +v))); });
  const flags = (Array.isArray(body.flags) ? body.flags : J(a.flags, [])).map(Number).filter(n => order.includes(n));
  run('UPDATE attempts SET answers=?, flags=?, furthest=?, last_seen=? WHERE id=?', JSON.stringify(cur), JSON.stringify(flags), furthest, nowIso(), a.id);
}
route('PUT', '/api/attempts/:id', ['student'], ({ user, params, body }) => { const a = myAttempt(user, params.id); if (a.status !== 'In progress') return { submitted: true }; saveAnswers(a, body); return { ok: true, saved: nowIso() }; });
route('POST', '/api/attempts/:id/warn', ['student'], ({ user, params }) => {
  const a = myAttempt(user, params.id); if (a.status !== 'In progress') return { submitted: true, warns: a.warns };
  const x = one('SELECT * FROM exams WHERE id=?', a.exam_id), max = J(x.settings, {}).max || 3, w = a.warns + 1;
  run('UPDATE attempts SET warns=?, last_seen=? WHERE id=?', w, nowIso(), a.id);
  audit(user, `Integrity warning ${w} of ${max}: ${user.name} left the exam screen (${x.title})`);
  if (w >= max) { submitAttempt(a.id, true); return { submitted: true, warns: w, ref: one('SELECT ref FROM attempts WHERE id=?', a.id).ref }; }
  return { warns: w };
});
route('POST', '/api/attempts/:id/submit', ['student'], ({ user, params, body }) => {
  const a = myAttempt(user, params.id); if (a.status === 'In progress') { saveAnswers(a, body); submitAttempt(a.id, false); const x = one('SELECT title FROM exams WHERE id=?', a.exam_id); audit(user, 'Submitted exam: ' + x.title); }
  const r = one('SELECT ref, answers, auto FROM attempts WHERE id=?', a.id); return { ok: true, ref: r.ref, answered: Object.values(J(r.answers, {})).filter(v => v !== null && v !== '').length, auto: !!r.auto };
});

/* ======================= gate ======================= */
route('POST', '/api/gate/scan', ['admin'], ({ user, body }) => {
  const s = school(user.school_id), cfg = settingsOf(s), mode = body.mode === 'Departure' ? 'Departure' : 'Arrival', manual = body.manual ? str(body.manual.reason, 100) || 'Manual entry' : null;
  const now = new Date(), t = hhmm(now), m = nowMins(), code = str(body.code, 60).toUpperCase();
  const log = (sid, result) => run('INSERT INTO scans(school_id,student_id,code,mode,at,result,by_user) VALUES(?,?,?,?,?,?,?)', s.id, sid, code, mode, nowIso(), result, user.id);
  let stu;
  if (manual) { stu = one("SELECT * FROM students WHERE id=? AND school_id=? AND status='Active'", str(body.studentId, 40), s.id); if (!stu) fail(404, 'Student not found.'); }
  else {
    const mm = /^(.+)-V(\d+)$/.exec(code), id = mm ? mm[1] : code, ver = mm ? +mm[2] : 1;
    stu = one('SELECT * FROM students WHERE id=? AND school_id=?', id, s.id);
    if (!stu) { log(null, 'Unknown'); run("INSERT INTO exceptions(school_id,at,type,detail) VALUES(?,?,'Unknown card',?)", s.id, nowIso(), `Card ${code} scanned at the gate. No student found.`); return { type: 'invalid', reason: 'Student or card not found.', code }; }
    const c = one('SELECT * FROM cards WHERE student_id=?', stu.id) || { status: 'Not issued', ver: 1 };
    const reject = reason => { log(stu.id, 'Rejected'); run("INSERT INTO exceptions(school_id,at,type,detail) VALUES(?,?,'Rejected card',?)", s.id, nowIso(), `${stu.name}: ${reason} (card ${code}).`); return { type: 'invalid', reason, code }; };
    if (stu.status !== 'Active') return reject('This student is not active.');
    if (c.status !== 'Active') return reject('Invalid or deactivated card.');
    if (ver !== c.ver) return reject(ver < c.ver ? 'This card was replaced by a newer card.' : 'Invalid card version.');
    if (mode === 'Arrival' && (m < minsOf(cfg.arrOpen) || m > minsOf(cfg.arrClose))) { log(stu.id, 'Outside window'); return { type: 'invalid', reason: `Arrival scans are accepted from ${fmt12(cfg.arrOpen)} to ${fmt12(cfg.arrClose)}. Use manual entry.`, code }; }
    if (mode === 'Departure' && m < minsOf(cfg.depOpen)) { log(stu.id, 'Outside window'); return { type: 'invalid', reason: `Departure scans open at ${fmt12(cfg.depOpen)}. Use manual entry for early release.`, code }; }
  }
  const st = { id: stu.id, name: stu.name, cls: stu.class_name }, a = one('SELECT * FROM attendance WHERE student_id=? AND date=?', stu.id, today());
  if (mode === 'Arrival') {
    if (a && a.arr) { log(stu.id, 'Duplicate'); run("INSERT INTO exceptions(school_id,at,type,detail) VALUES(?,?,'Repeat scan',?)", s.id, nowIso(), `${stu.name} scanned again for arrival. First arrival ${fmt12(a.arr)}; repeat ignored.`); return { type: 'dup', student: st, mode, time: a.arr }; }
    const status = m > minsOf(cfg.lateAfter) ? 'Late' : 'Present';
    if (a) run("UPDATE attendance SET arr=?, status=?, notice='Pending', edited=? WHERE student_id=? AND date=?", t, status, manual ? 1 : 0, stu.id, today());
    else run("INSERT INTO attendance(student_id,school_id,date,arr,status,notice,edited) VALUES(?,?,?,?,?,'Pending',?)", stu.id, s.id, today(), t, status, manual ? 1 : 0);
    log(stu.id, status); if (manual) audit(user, `Manual arrival for ${stu.name} (${manual})`);
    const nid = queueNotification(s.id, st, status === 'Late' ? 'Late arrival' : 'Arrival', t); if (!nid) run('UPDATE attendance SET notice=NULL WHERE student_id=? AND date=?', stu.id, today());
    return { type: 'success', student: st, mode, status, time: t, at: nowIso(), notified: !!nid };
  }
  if (pickup.enabledFor(s, stu.class_name)) { log(stu.id, 'Use pick-up'); return { type: 'invalid', reason: `${stu.name} is in ${stu.class_name}, which uses safe pick-up. Open Pick-up to check who is collecting them.`, code, pickup: true }; }
  if (a && a.dep) { log(stu.id, 'Duplicate'); return { type: 'dup', student: st, mode, time: a.dep }; }
  if (a) run("UPDATE attendance SET dep=?, notice='Pending', edited=CASE WHEN ? THEN 1 ELSE edited END WHERE student_id=? AND date=?", t, manual ? 1 : 0, stu.id, today());
  else run("INSERT INTO attendance(student_id,school_id,date,dep,status,notice,edited) VALUES(?,?,?,?,'Departed','Pending',?)", stu.id, s.id, today(), t, manual ? 1 : 0);
  log(stu.id, 'Departed'); if (manual) audit(user, `Manual departure for ${stu.name} (${manual})`);
  const nid = queueNotification(s.id, st, 'Departure', t);
  return { type: 'success', student: st, mode, status: 'Departed', time: t, at: nowIso(), notified: !!nid };
});

/* ---------- report cards, promotion, bulk import (see server/academics.js) ---------- */
const academics = require('./academics')({ route, fail, one, all, run, tx, nowIso, today, str, school, activeTerm, termLabel, settingsOf, gradeOf, audit, isPhone, isEmail, nextAdm, subjectsOf, isEarlyCls, earlyOff, RATINGS, ADMIN, schemeOf, partsOf, splitScore });

/* ---------- parent profile links (see server/parentlinks.js) ---------- */
const parentLinks = require('./parentlinks')({ hasFeature, route, fail, one, all, run, tx, nowIso, today, str, school, audit, isPhone, isEmail, sendMessage, PUBLIC_URL, ADMIN, storage });

/* ---------- safe pick-up (see server/pickup.js) ---------- */
const pickup = require('./pickup')({ hasFeature, needFeature, route, fail, one, all, run, tx, nowIso, today, str, school, audit, isPhone, sendMessage, storage, settingsOf, saveSettings, hhmm, fmt12, notifyCustom, linkFromToken: parentLinks.linkFromToken, ADMIN,
  pushToStudent: (...a) => (parentApp ? parentApp.pushToStudent(...a) : Promise.resolve(0)) });
/* ---------- parent app with free phone alerts (see server/parentapp.js) ---------- */
parentApp = require('./parentapp')({ route, fail, one, all, run, tx, nowIso, today, str, school, schoolInfo, audit, isEmail, sendMessage, PUBLIC_URL, ADMIN, hasFeature,
  studentsOf, academics, eventsFor, termLabel, pickup, createProfileLink: parentLinks.createLink, storage, isSchoolDay });
// Demo site only: add Nursery and Primary pupils so visitors can try safe pick-up and early-years report cards
// Export all of a school's data, and backups (nightly copy + full download for the Super Admin)
const exporter = require('./exporter')({ route, one, all, run, fail, audit, school, J, ymd, termLabel, schemeOf, partsOf, splitScore, storage, DB_FILE, SUPER, ADMIN,
  enabled: (LIVE && !DEMO_SITE) || process.env.BACKUPS === '1' });

/* ---------- weekly off-site backup to Google Drive (see server/drive.js) ---------- */
const drive = require('./drive')({ route, one, all, run, fail, audit, sendMessage, buildFullBackup: exporter.buildFullBackup, PUBLIC_URL, SUPER, DEMO_SITE,
  enabled: (LIVE && !DEMO_SITE) || process.env.BACKUPS === '1', clientId: GOOGLE_CLIENT_ID, clientSecret: GOOGLE_CLIENT_SECRET });

/* ---------- support channel and app updates (see server/support.js) ---------- */
const support = require('./support')({ route, fail, one, all, run, tx, nowIso, str, school, audit, sendMessage, PUBLIC_URL, storage });
if (DEMO_SITE) require('./demo')({ one, run, tx, ymd, hhmm, storage }); // after support and billing tables exist

/* ======================= background jobs ======================= */
function jobs() {
  try {
    const now = new Date(), d = today();
    all("SELECT id FROM attempts WHERE status='In progress' AND deadline<?", new Date(Date.now() - 30000).toISOString()).forEach(a => submitAttempt(a.id, false));
    run('DELETE FROM sessions WHERE last_seen<?', new Date(Date.now() - IDLE_MS).toISOString());
    billing.runDaily().catch(e => console.error('billing job error', e)); // once a day: overdue, reminders, grace period
    if (!isSchoolDay(now)) return;
    all("SELECT * FROM schools WHERE status<>'Suspended'").forEach(s => {
      const cfg = settingsOf(s); if (nowMins() < minsOf(cfg.arrClose) || nowMins() > minsOf(cfg.arrClose) + 120 || one("SELECT 1 FROM daily_jobs WHERE school_id=? AND date=? AND job='absent'", s.id, d)) return;
      run("INSERT INTO daily_jobs(school_id,date,job) VALUES(?,?,'absent')", s.id, d);
      if (!alertOn(s, 'Absent')) return;
      all("SELECT s.id, s.name FROM students s WHERE s.school_id=? AND s.status='Active' AND NOT EXISTS (SELECT 1 FROM attendance a WHERE a.student_id=s.id AND a.date=? AND (a.arr IS NOT NULL OR a.status<>'Absent' AND a.edited=1))", s.id, d)
        .forEach(st => queueNotification(s.id, st, 'Absent', cfg.arrClose));
    });
  } catch (e) { console.error('job error', e); }
}
setInterval(jobs, 60000).unref(); setTimeout(jobs, 3000).unref();

/* ======================= http server ======================= */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.csv': 'text/csv; charset=utf-8' };
const SEC_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Frame-Options': 'DENY',
  // camera only for this site (gate scanner); no microphone, location or payment APIs
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=(), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin-allow-popups', // Google sign-in opens a popup
  // live site: browsers must always use HTTPS for the next 2 years
  ...(COOKIE_SECURE ? { 'Strict-Transport-Security': 'max-age=63072000; includeSubDomains' } : {}),
  'Content-Security-Policy': "default-src 'self'; script-src 'self' https://accounts.google.com/gsi/client; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com/gsi/style; font-src https://fonts.gstatic.com; img-src 'self' data: blob: https://*.googleusercontent.com; media-src 'self' blob:; connect-src 'self' https://accounts.google.com/gsi/; frame-src https://accounts.google.com/gsi/; frame-ancestors 'none'" };
// Send a file as a download (exports, backups); temporary files are deleted once sent
function sendDownload(res, d) {
  let size;
  try { size = fs.statSync(d.path).size; } catch { return sendJson(res, 404, { error: 'File not found.' }); }
  res.writeHead(200, Object.assign({ 'Content-Type': d.type || 'application/octet-stream', 'Content-Length': size, 'Cache-Control': 'no-store',
    'Content-Disposition': `attachment; filename="${String(d.name).replace(/[^A-Za-z0-9._-]/g, '_')}"` }, SEC_HEADERS));
  const done = () => { if (d.temp) fs.rm(d.path, { force: true }, () => {}); };
  fs.createReadStream(d.path).on('error', () => { res.destroy(); done(); }).on('close', done).pipe(res);
}
function sendJson(res, status, obj) { const b = JSON.stringify(obj); res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, SEC_HEADERS)); res.end(b); }
function readRaw(req) {
  return new Promise((resolve, reject) => { let size = 0; const chunks = []; req.on('data', c => { size += c.length; if (size > 1e6) { reject(new HttpError(413, 'Request too large.')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks))); req.on('error', reject); });
}
function readBody(req) {
  return new Promise((resolve, reject) => { let size = 0; const chunks = []; req.on('data', c => { size += c.length; if (size > 5e6) { reject(new HttpError(413, 'Request too large.')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { if (!chunks.length) return resolve({}); try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(new HttpError(400, 'Invalid JSON.')); } }); req.on('error', reject); });
}
function serveStatic(req, res, pathname) {
  let p; try { p = decodeURIComponent(pathname); } catch { res.writeHead(400); return res.end(); }
  if (p === '/' || !path.extname(p)) p = '/index.html';
  const file = path.normalize(path.join(STATIC, p)); if (!file.startsWith(STATIC + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    res.writeHead(200, Object.assign({ 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': p === '/index.html' || p === '/sw.js' ? 'no-cache' : 'public, max-age=300' }, SEC_HEADERS)); res.end(data);
  });
}
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'), pathname = url.pathname;
  if (pathname.startsWith('/uploads/')) return storage.serve(req, res, pathname);
  if (!pathname.startsWith('/api/')) return serveStatic(req, res, pathname);
  if (pathname === '/api/paystack/webhook' && req.method === 'POST') {
    try { const status = billing.handleWebhook(await readRaw(req), req.headers); return sendJson(res, status, status === 200 ? { ok: true } : { error: 'Rejected.' }); }
    catch (e) { console.error('paystack webhook', e); return sendJson(res, 500, { error: 'Webhook error.' }); }
  }
  try {
    limit(req, 'api', 3000, 60000, 'Too many requests from your network. Please slow down.'); // whole schools share one IP
    const r = ROUTES.find(r => r.method === req.method && r.re.test(pathname)); if (!r) fail(404, 'Not found.');
    if (!r.roles) limit(req, 'public', 300, 60000, 'Too many requests. Please wait a minute.'); // routes open without signing in
    if (req.method !== 'GET' && !/^application\/json/.test(req.headers['content-type'] || '')) fail(415, 'Send JSON.'); // blocks cross-site form posts (CSRF)
    const session = loadSession(req);
    if (r.roles) { if (!session.user) fail(401, 'Your session has ended. Please sign in again.', { expired: !!session.expired }); if (!r.roles.includes(session.user.role)) fail(403, "You don't have permission to do that."); }
    if (r.feature && session.user && session.user.school_id) needFeature(school(session.user.school_id), r.feature);
    if (session.billingLock && !BILLING_LOCK_ROUTES.test(r.pattern)) fail(403, lockMessage(session.user.school_id), { billingLock: true });
    const body = req.method === 'GET' ? {} : await readBody(req);
    const out = await r.fn({ req, res, session, user: session.user, body, params: r.re.exec(pathname).groups || {}, query: Object.fromEntries(url.searchParams) });
    if (out && out.__download) return sendDownload(res, out.__download);
    if (out && out.__redirect) { res.writeHead(302, Object.assign({ Location: out.__redirect, 'Cache-Control': 'no-store' }, SEC_HEADERS)); return res.end(); }
    sendJson(res, 200, out || { ok: true });
  } catch (e) {
    if (e instanceof HttpError) { if (e.status === 429 && e.extra && e.extra.retryAfter) res.setHeader('Retry-After', String(e.extra.retryAfter)); return sendJson(res, e.status, Object.assign({ error: e.message }, e.extra)); }
    console.error(e); sendJson(res, 500, { error: 'Something went wrong on the server. Please try again.' });
  }
});
server.listen(PORT, HOST, () => {
  console.log(`SIS running at ${PUBLIC_URL}  (${deliveryDriver()})`);
  if (DEV_MODE) console.log('DEV MODE is ON: reset/invite links show in the UI and Google sign-in is simulated. Never use dev mode on a live server.');
  if (DEMO_SITE) console.log('DEMO SITE: sample data only, reset every night at 03:00.');
});
// Demo site: restart at 03:00 each night; the database is recreated with fresh sample data on start
if (DEMO_SITE) setInterval(() => { const d = new Date(); if (d.getHours() === 3 && d.getMinutes() < 2 && process.uptime() > 3600) { console.log('Nightly demo reset.'); process.exit(1); } }, 60000).unref();
storage.migrate({ all, run, db }); // older installs kept images inside the database
server.billing = billing; // used by the tests
server.storage = storage;
server.drive = drive;
server.academics = academics;
module.exports = server;
