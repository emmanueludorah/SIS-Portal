'use strict';
/*
 * Parent app: one private link per family (the parent's phone number at one school).
 * The parent opens it on their phone, adds it to the Home Screen and turns on alerts.
 * - Alerts are free phone notifications (Web Push, see server/webpush.js). When a parent's
 *   phone gets the alert, the SMS for that alert is skipped, which saves the school money.
 * - The app shows each child's day, alerts, results and the school calendar, and lets the
 *   parent set up Safe pick-up. The school's current logo is shown (and used as the app icon).
 * - The link is the key (no password). If a phone is lost, the school sends a new link and
 *   the old one stops working. If the school changes the parent's phone number, the old
 *   link no longer finds any children.
 */
const crypto = require('node:crypto');
const wp = require('./webpush');

const MAX_DEVICES = 10; // per family link

module.exports = function createParentApp(ctx) {
  const { route, fail, one, all, run, tx, nowIso, today, str, school, schoolInfo, audit, isEmail, sendMessage, PUBLIC_URL, ADMIN, hasFeature,
    studentsOf, academics, eventsFor, termLabel, pickup, createProfileLink, storage, isSchoolDay } = ctx;

  run(`CREATE TABLE IF NOT EXISTS family_links(token TEXT PRIMARY KEY, school_id INTEGER NOT NULL, phone TEXT NOT NULL, created TEXT NOT NULL,
    sent_via TEXT, opened TEXT, last_seen TEXT, revoked TEXT)`);
  run('CREATE INDEX IF NOT EXISTS ix_family_links_phone ON family_links(school_id, phone)');
  run(`CREATE TABLE IF NOT EXISTS push_subs(endpoint TEXT PRIMARY KEY, token TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL,
    created TEXT NOT NULL, last_ok TEXT, fails INTEGER NOT NULL DEFAULT 0)`);
  run('CREATE INDEX IF NOT EXISTS ix_push_subs_token ON push_subs(token)');
  run(`CREATE TABLE IF NOT EXISTS family_messages(id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL, student_id TEXT, kind TEXT NOT NULL,
    title TEXT NOT NULL, body TEXT NOT NULL, created TEXT NOT NULL, dedupe TEXT UNIQUE)`);
  run('CREATE INDEX IF NOT EXISTS ix_family_messages ON family_messages(school_id, student_id, id)');
  const cols = new Set(all('PRAGMA table_info(schools)').map(c => c.name));
  if (!cols.has('app_icon')) run('ALTER TABLE schools ADD COLUMN app_icon TEXT');
  if (!cols.has('app_icon_src')) run('ALTER TABLE schools ADD COLUMN app_icon_src TEXT');

  // 0803…, +234803…, 234 803… are the same family
  const normPhone = p => { const d = String(p || '').replace(/\D/g, ''); return d.startsWith('234') && d.length === 13 ? '0' + d.slice(3) : d; };
  const validPhone = p => /^0[789][01]\d{8}$/.test(p);
  const firstName = s => s.first_name || String(s.name).split(' ')[0];
  const listNames = a => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
  const urlOf = l => `${PUBLIC_URL}/?f=${l.token}`;
  const waNumber = ph => '234' + normPhone(ph).slice(1);
  const appIconOf = sc => (sc.app_icon && sc.app_icon_src === sc.logo ? sc.app_icon : '');

  /* ---------- keys for push (made once, kept in the database; or set VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY) ---------- */
  let keys = null;
  function vapid() {
    if (keys) return keys;
    if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
      const pub = Buffer.from(process.env.VAPID_PUBLIC_KEY, 'base64url');
      keys = { publicKey: process.env.VAPID_PUBLIC_KEY, privateJwk: { kty: 'EC', crv: 'P-256', d: process.env.VAPID_PRIVATE_KEY, x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') } };
      return keys;
    }
    const r = one("SELECT value FROM platform_settings WHERE key='vapid'");
    if (r) return (keys = JSON.parse(r.value));
    keys = wp.createVapidKeys();
    run("INSERT OR IGNORE INTO platform_settings(key,value) VALUES('vapid',?)", JSON.stringify(keys));
    return (keys = JSON.parse(one("SELECT value FROM platform_settings WHERE key='vapid'").value));
  }
  const subject = () => process.env.VAPID_SUBJECT || (PUBLIC_URL.startsWith('https://') ? PUBLIC_URL : 'mailto:support@sisportal.com.ng');

  /* ---------- families ---------- */
  // Active children whose parent phone is this number
  function familyKids(schoolId, phone) {
    return all("SELECT s.*, g.name g_name, g.phone g_phone, g.email g_email FROM students s JOIN guardians g ON g.student_id=s.id WHERE s.school_id=? AND s.status='Active' ORDER BY s.class_name, s.name", schoolId)
      .filter(r => normPhone(r.g_phone) === phone);
  }
  function family(t) {
    const l = t ? one('SELECT * FROM family_links WHERE token=?', str(t, 100)) : null;
    if (!l || l.revoked) fail(404, 'This link is no longer valid. Please ask the school to send you a new one.');
    const sc = school(l.school_id);
    if (!sc || sc.status === 'Suspended' || !hasFeature(sc, 'parentApp')) fail(404, 'The parent app is not available for this school right now. Please contact the school.');
    const kids = familyKids(sc.id, l.phone);
    if (!kids.length) fail(404, 'No children were found for this link. Please ask the school to send you a new one.');
    return { l, sc, kids };
  }
  function linkFor(schoolId, phone, via) {
    let l = one('SELECT * FROM family_links WHERE school_id=? AND phone=? AND revoked IS NULL ORDER BY created DESC LIMIT 1', schoolId, phone);
    if (!l) {
      const token = crypto.randomBytes(24).toString('base64url');
      run('INSERT INTO family_links(token,school_id,phone,created,sent_via) VALUES(?,?,?,?,?)', token, schoolId, phone, nowIso(), via || null);
      l = one('SELECT * FROM family_links WHERE token=?', token);
    } else if (via) run('UPDATE family_links SET sent_via=? WHERE token=?', via, l.token);
    return l;
  }
  const kidOf = (kids, id) => kids.find(k => k.id === String(id || '')) || fail(404, 'Child not found.');

  /* ---------- sending alerts ---------- */
  async function pushTokens(tokens, msg) {
    if (!tokens.length) return 0;
    const subs = all(`SELECT * FROM push_subs WHERE token IN (${tokens.map(() => '?').join(',')})`, ...tokens), k = vapid();
    let ok = 0;
    await Promise.all(subs.map(async s => {
      const r = await wp.sendPush({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, Object.assign({}, msg, { url: `/?f=${s.token}` }), k, subject());
      if (r.ok) { ok++; run('UPDATE push_subs SET last_ok=?, fails=0 WHERE endpoint=?', nowIso(), s.endpoint); }
      else if (r.gone) run('DELETE FROM push_subs WHERE endpoint=?', s.endpoint); // the parent turned alerts off or removed the app
      else run('UPDATE push_subs SET fails=fails+1 WHERE endpoint=?', s.endpoint);
    }));
    run('DELETE FROM push_subs WHERE fails>=30');
    return ok;
  }
  const record = (schoolId, studentId, m) => run('INSERT OR IGNORE INTO family_messages(school_id,student_id,kind,title,body,created,dedupe) VALUES(?,?,?,?,?,?,?)',
    schoolId, studentId || null, m.kind, m.title, m.body, nowIso(), m.dedupe || null).changes > 0;
  const payload = (sc, m) => ({ title: m.title, body: m.body, icon: appIconOf(sc) || sc.logo || '/icon-192.png', tag: m.tag || m.kind });

  // One child's family. Returns how many phones received it (0 = send an SMS instead).
  async function pushToStudent(schoolId, studentId, m) {
    const sc = school(schoolId);
    if (!sc || !hasFeature(sc, 'parentApp')) return 0;
    if (!record(schoolId, studentId, m)) return 0; // already sent (dedupe)
    const g = one('SELECT phone FROM guardians WHERE student_id=?', studentId);
    const phone = g && normPhone(g.phone); if (!phone) return 0;
    const tokens = all('SELECT token FROM family_links WHERE school_id=? AND phone=? AND revoked IS NULL', schoolId, phone).map(r => r.token);
    return pushTokens(tokens, payload(sc, m));
  }
  // Every family at the school (e.g. a new date on the school calendar)
  async function pushToSchool(schoolId, m) {
    const sc = school(schoolId);
    if (!sc || !hasFeature(sc, 'parentApp') || !record(schoolId, null, m)) return 0;
    return pushTokens(all('SELECT token FROM family_links WHERE school_id=? AND revoked IS NULL', schoolId).map(r => r.token), payload(sc, m));
  }
  // Called after a score sheet is published: when every subject of the class is out, tell the families
  function resultsPublished(sheet) {
    const left = one("SELECT COUNT(*) n FROM sheets WHERE school_id=? AND term_id=? AND class_name=? AND status<>'Published'", sheet.school_id, sheet.term_id, sheet.class_name).n;
    if (left) return;
    const term = one('SELECT * FROM terms WHERE id=?', sheet.term_id), sc = school(sheet.school_id);
    all("SELECT * FROM students WHERE school_id=? AND class_name=? AND status='Active'", sheet.school_id, sheet.class_name).forEach(s =>
      pushToStudent(sc.id, s.id, { kind: 'Results', title: sc.name, body: `${firstName(s)}'s ${termLabel(term)} results are ready. Tap to view the report card.`, dedupe: `results:${sheet.term_id}:${s.id}`, tag: `results-${s.id}` })
        .catch(e => console.error('push results', e)));
  }
  function eventCreated(schoolId, ev) {
    if (!['All', 'Students'].includes(ev.audience) || ev.eventDate < today()) return;
    const sc = school(schoolId);
    const day = new Date(ev.eventDate + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    pushToSchool(schoolId, { kind: 'Calendar', title: sc.name, body: `${ev.title} · ${day}`, dedupe: `event:${ev.id}`, tag: `event-${ev.id}` }).catch(e => console.error('push event', e));
  }

  /* ---------- the parent's app ---------- */
  route('GET', '/api/family', null, ({ query }) => {
    const { l, sc, kids } = family(query.t);
    run('UPDATE family_links SET opened=COALESCE(opened,?), last_seen=? WHERE token=?', nowIso(), nowIso(), l.token);
    const ids = kids.map(k => k.id), d = today();
    const rows = studentsOf(sc.id, `AND s.id IN (${ids.map(() => '?').join(',')})`, ...ids);
    const messages = all(`SELECT * FROM family_messages WHERE school_id=? AND (student_id IS NULL OR student_id IN (${ids.map(() => '?').join(',')})) ORDER BY id DESC LIMIT 40`, sc.id, ...ids)
      .map(m => ({ id: m.id, studentId: m.student_id, kind: m.kind, body: m.body, at: m.created }));
    return {
      school: Object.assign(schoolInfo(sc), { appIcon: appIconOf(sc) }),
      parent: { name: kids[0].g_name || 'Parent', phone: l.phone },
      push: { publicKey: vapid().publicKey, devices: one('SELECT COUNT(*) n FROM push_subs WHERE token=?', l.token).n },
      profileLinks: hasFeature(sc, 'parentLinks'),
      children: kids.map(k => {
        const s = rows.find(r => r.id === k.id), a = one('SELECT * FROM attendance WHERE student_id=? AND date=?', k.id, d) || {};
        const collected = one('SELECT person_name, rel, at FROM pickups WHERE student_id=? AND date=? ORDER BY id DESC LIMIT 1', k.id, d);
        return {
          id: k.id, name: k.name, firstName: firstName(k), cls: k.class_name, photo: k.photo || '', student: s,
          today: { schoolDay: isSchoolDay ? isSchoolDay(new Date()) : true, arr: a.arr || null, dep: a.dep || null, status: a.status || null, collected: collected ? { name: collected.person_name, rel: collected.rel || '', at: collected.at } : null },
          days: all('SELECT date, arr, dep, status FROM attendance WHERE student_id=? ORDER BY date DESC LIMIT 14', k.id),
          results: academics.resultsForStudent(sc.id, k.id),
          pickup: pickup.parentView(sc, k)
        };
      }),
      events: eventsFor(sc.id, 'student').filter(e => e.eventDate >= d).slice(0, 12),
      messages
    };
  });

  // Install details for this family's app: the school's name and logo
  route('GET', '/api/family/manifest', null, ({ query }) => {
    const { l, sc } = family(query.t), icon = appIconOf(sc);
    return {
      name: sc.name, short_name: (sc.short || sc.name).slice(0, 12), id: `/?f=${l.token}`, start_url: `/?f=${l.token}`, scope: '/',
      display: 'standalone', background_color: '#F4F7FA', theme_color: '#0B2545', description: `${sc.name} parent app`,
      icons: icon ? [{ src: icon, sizes: '512x512', type: 'image/png', purpose: 'any' }, { src: icon, sizes: '192x192', type: 'image/png', purpose: 'any' }]
        : [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }]
    };
  });

  route('POST', '/api/family/push', null, ({ body }) => {
    const { l } = family(body.t), s = body.sub || {};
    const sub = { endpoint: str(s.endpoint, 1000), keys: { p256dh: str(s.keys && s.keys.p256dh, 200), auth: str(s.keys && s.keys.auth, 100) } };
    if (!wp.validSubscription(sub)) fail(400, 'This phone could not turn on alerts. Please try again.');
    tx(() => {
      run('INSERT INTO push_subs(endpoint,token,p256dh,auth,created) VALUES(?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET token=excluded.token, p256dh=excluded.p256dh, auth=excluded.auth, fails=0',
        sub.endpoint, l.token, sub.keys.p256dh, sub.keys.auth, nowIso());
      const extra = all('SELECT endpoint FROM push_subs WHERE token=? ORDER BY created DESC', l.token).slice(MAX_DEVICES);
      extra.forEach(e => run('DELETE FROM push_subs WHERE endpoint=?', e.endpoint));
    });
    return { ok: true };
  });
  route('POST', '/api/family/push/off', null, ({ body }) => {
    const { l } = family(body.t);
    run('DELETE FROM push_subs WHERE endpoint=? AND token=?', str(body.endpoint, 1000), l.token);
    return { ok: true };
  });
  route('POST', '/api/family/push/test', null, async ({ body }) => {
    const { l, sc, kids } = family(body.t);
    const n = await pushTokens([l.token], payload(sc, { kind: 'Test', title: sc.name, body: `Alerts are on. You will get a message when ${listNames(kids.map(firstName))} ${kids.length > 1 ? 'arrive' : 'arrives'} and ${kids.length > 1 ? 'leave' : 'leaves'} school.` }));
    return { ok: true, delivered: n };
  });

  // A fresh profile form link, so the parent can update a child's photo and details from the app
  route('POST', '/api/family/profile-link', null, ({ body }) => {
    const { sc, kids } = family(body.t);
    if (!hasFeature(sc, 'parentLinks')) fail(400, 'Profile updates are not available at this school.');
    return { url: createProfileLink(kidOf(kids, body.studentId), 'app', null).url };
  });

  // Safe pick-up from the app (same rules as the profile link; the school sees it straight away)
  route('POST', '/api/family/pickup', null, ({ body }) => {
    const { sc, kids } = family(body.t);
    const ids = [...new Set((Array.isArray(body.studentIds) ? body.studentIds : [body.studentId]).map(String))];
    const targets = ids.map(id => kidOf(kids, id)).filter(k => pickup.enabledFor(sc, k.class_name));
    if (!targets.length) fail(400, 'Safe pick-up is not used for this class.');
    tx(() => targets.forEach(k => pickup.addPerson(sc, k, Object.assign({}, body.person || {}, { kind: 'approved' }), 'parent')));
    return { ok: true, pickup: Object.fromEntries(kids.map(k => [k.id, pickup.parentView(sc, k)])) };
  });
  route('POST', '/api/family/pickup/remove', null, ({ body }) => {
    const { sc, kids } = family(body.t);
    const p = one("SELECT * FROM pickup_people WHERE id=? AND kind='approved' AND removed IS NULL", +body.id);
    if (!p || !kids.some(k => k.id === p.student_id)) fail(404, 'Not found.');
    pickup.removePerson(sc, p, 'parent');
    return { ok: true, pickup: Object.fromEntries(kids.map(k => [k.id, pickup.parentView(sc, k)])) };
  });

  /* ---------- school admin: send the app link ---------- */
  function familiesOf(schoolId) {
    const by = new Map();
    all("SELECT s.id, s.name, s.class_name, g.name g_name, g.phone g_phone, g.email g_email FROM students s JOIN guardians g ON g.student_id=s.id WHERE s.school_id=? AND s.status='Active' ORDER BY s.class_name, s.name", schoolId)
      .forEach(r => {
        const phone = normPhone(r.g_phone); if (!validPhone(phone)) return;
        if (!by.has(phone)) by.set(phone, { phone, name: r.g_name || '', email: '', children: [] });
        const f = by.get(phone); if (!f.email && isEmail(r.g_email)) f.email = r.g_email; if (!f.name && r.g_name) f.name = r.g_name;
        f.children.push({ id: r.id, name: r.name, firstName: r.name.split(' ')[0], cls: r.class_name });
      });
    const links = new Map(all('SELECT * FROM family_links WHERE school_id=? AND revoked IS NULL', schoolId).map(l => [l.phone, l]));
    const devices = new Map(all('SELECT token, COUNT(*) n FROM push_subs GROUP BY token').map(r => [r.token, r.n]));
    return [...by.values()].map(f => {
      const l = links.get(f.phone);
      return Object.assign(f, { link: l ? { created: l.created, via: l.sent_via, opened: l.opened, lastSeen: l.last_seen } : null, devices: l ? devices.get(l.token) || 0 : 0 });
    });
  }
  const waText = (sc, f, url) => `Good day ${f.name || 'Parent'},\n\n${sc.name} now has a parent app. You will get free alerts on your phone when ${listNames(f.children.map(c => c.firstName))} ${f.children.length > 1 ? 'arrive at' : 'arrives at'} and ${f.children.length > 1 ? 'leave' : 'leaves'} school, and you can see results${hasFeature(sc, 'pickup') ? `, the school calendar and who can pick up your ${f.children.length > 1 ? 'children' : 'child'}` : ' and the school calendar'}.\n\nOpen this private link on your phone, tap "Add to Home Screen", then "Turn on alerts":\n${url}\n\nPlease keep this link to yourself. Thank you,\n${sc.name}`;
  const familyOr404 = (schoolId, phone) => familiesOf(schoolId).find(f => f.phone === normPhone(phone)) || fail(404, 'No parent found with this phone number.');

  route('GET', '/api/family-links', ADMIN, ({ user }) => {
    const families = familiesOf(user.school_id);
    const noPhone = one("SELECT COUNT(*) n FROM students s LEFT JOIN guardians g ON g.student_id=s.id WHERE s.school_id=? AND s.status='Active'", user.school_id).n - families.reduce((a, f) => a + f.children.length, 0);
    return { families, noPhone, counts: { families: families.length, sent: families.filter(f => f.link).length, installed: families.filter(f => f.devices).length } };
  });
  route('POST', '/api/family-links/link', ADMIN, ({ user, body }) => {
    const sc = school(user.school_id), f = familyOr404(sc.id, body.phone), via = body.via === 'whatsapp' ? 'whatsapp' : 'copy';
    const l = linkFor(sc.id, f.phone, via), url = urlOf(l);
    audit(user, `${via === 'whatsapp' ? 'Sent' : 'Copied'} the parent app link for ${listNames(f.children.map(c => c.name))}`);
    return { url, whatsapp: `https://wa.me/${waNumber(f.phone)}?text=${encodeURIComponent(waText(sc, f, url))}` };
  });
  route('POST', '/api/family-links/email-all', ADMIN, async ({ user, body }) => {
    const sc = school(user.school_id), onlyNew = body.onlyNew !== false, sends = [];
    let sent = 0, noEmail = 0;
    familiesOf(sc.id).forEach(f => {
      if (onlyNew && f.link) return;
      if (!f.email) { noEmail++; return; }
      const url = urlOf(linkFor(sc.id, f.phone, 'email'));
      sends.push(() => sendMessage('email', f.email, `${sc.name} parent app`, waText(sc, f, url)));
      sent++;
    });
    for (let i = 0; i < sends.length; i += 25) await Promise.all(sends.slice(i, i + 25).map(fn => fn()));
    audit(user, `Emailed the parent app link to ${sent} famil${sent === 1 ? 'y' : 'ies'}`);
    return { ok: true, sent, noEmail };
  });
  // Lost phone: the old link and its alerts stop; a new link is made
  route('POST', '/api/family-links/reset', ADMIN, ({ user, body }) => {
    const sc = school(user.school_id), f = familyOr404(sc.id, body.phone);
    tx(() => {
      all('SELECT token FROM family_links WHERE school_id=? AND phone=? AND revoked IS NULL', sc.id, f.phone).forEach(l => {
        run('UPDATE family_links SET revoked=? WHERE token=?', nowIso(), l.token);
        run('DELETE FROM push_subs WHERE token=?', l.token);
      });
    });
    const url = urlOf(linkFor(sc.id, f.phone, 'copy'));
    audit(user, `Replaced the parent app link for ${listNames(f.children.map(c => c.name))} (old link stopped)`);
    return { url, whatsapp: `https://wa.me/${waNumber(f.phone)}?text=${encodeURIComponent(waText(sc, f, url))}` };
  });

  // The app icon is drawn from the school logo in the admin's browser (a square PNG) and saved here
  route('PUT', '/api/settings/app-icon', ADMIN, ({ user, body }) => {
    const sc = school(user.school_id);
    if (!sc.logo || body.src !== sc.logo) return { ok: false }; // the logo changed again meanwhile
    if (typeof body.icon !== 'string' || !body.icon.startsWith('data:image/png;base64,')) fail(400, 'Send a PNG icon.');
    const icon = storage.accept(body.icon, 'logos', sc.app_icon || '');
    run('UPDATE schools SET app_icon=?, app_icon_src=? WHERE id=?', icon, sc.logo, sc.id);
    return { ok: true, icon };
  });

  // Removes a school's parent-app data (when the school is deleted)
  function forgetSchool(schoolId) {
    all('SELECT token FROM family_links WHERE school_id=?', schoolId).forEach(l => run('DELETE FROM push_subs WHERE token=?', l.token));
    run('DELETE FROM family_links WHERE school_id=?', schoolId);
    run('DELETE FROM family_messages WHERE school_id=?', schoolId);
  }

  return { pushToStudent, pushToSchool, resultsPublished, eventCreated, familiesOf, linkFor, normPhone, forgetSchool, vapid, appIconOf };
};
