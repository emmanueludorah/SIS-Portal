'use strict';
/*
 * Safe pick-up: parents choose who may collect their child (with photos). At home time the school
 * scans a pick-up card or the child's ID card, sees the approved people's photos and releases the
 * child to one of them. Every release is logged and the parent gets an SMS straight away.
 *
 * - Approved people: added by the parent (from their profile link) or by the school. The main parent
 *   gets an SMS whenever the list changes, so nobody can quietly add themselves.
 * - One-day permission: valid only today ("Uncle Tunde is picking Ada today").
 * - Do-not-release: added by the school only; never shown to parents.
 * - Pick-up cards: one QR code per approved person (by phone number), covering all their children.
 */
const crypto = require('node:crypto');

const RELS = ['Mother', 'Father', 'Guardian', 'Grandparent', 'Aunty', 'Uncle', 'Sibling', 'Driver', 'Nanny', 'Neighbour', 'Other'];
const STAGES = ['Creche', 'Nursery', 'KG', 'Primary', 'JSS', 'SS'];
const DEFAULT_STAGES = ['Creche', 'Nursery', 'KG', 'Primary'];
const MAX_APPROVED = 6;
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

module.exports = function createPickup(ctx) {
  const { hasFeature, route, fail, one, all, run, tx, nowIso, today, str, school, audit, isPhone, sendMessage, storage, settingsOf, saveSettings, hhmm, fmt12, notifyCustom, linkFromToken, ADMIN, pushToStudent } = ctx;

  run(`CREATE TABLE IF NOT EXISTS pickup_people(id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL, student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    name TEXT NOT NULL, rel TEXT, phone TEXT, photo TEXT, kind TEXT NOT NULL DEFAULT 'approved', valid_on TEXT, code TEXT, added_by TEXT, created TEXT NOT NULL, removed TEXT)`);
  run('CREATE INDEX IF NOT EXISTS ix_pickup_people_student ON pickup_people(student_id)');
  run('CREATE INDEX IF NOT EXISTS ix_pickup_people_code ON pickup_people(school_id, code)');
  run(`CREATE TABLE IF NOT EXISTS pickups(id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL, student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    date TEXT NOT NULL, person_id INTEGER, person_name TEXT NOT NULL, rel TEXT, method TEXT NOT NULL, note TEXT, by_user INTEGER, at TEXT NOT NULL)`);
  run('CREATE INDEX IF NOT EXISTS ix_pickups_day ON pickups(school_id, date)');

  const cleanPhone = v => str(v, 20).replace(/[\s-]/g, '');
  const firstName = s => s.first_name || String(s.name).split(' ')[0];
  const stageOf = cls => { const m = /^(Creche|Nursery|KG|Primary|Grade|JSS|SS)/i.exec(String(cls || '').trim()); return m ? (/^grade$/i.test(m[1]) ? 'Primary' : STAGES.find(x => x.toLowerCase() === m[1].toLowerCase())) : null; };
  const stagesOf = sch => { const v = settingsOf(sch).pickup; return v && Array.isArray(v.stages) ? v.stages.filter(x => STAGES.includes(x)) : DEFAULT_STAGES; };
  const enabledFor = (sch, cls) => hasFeature(sch, 'pickup') && stagesOf(sch).includes(stageOf(cls));
  const newCode = () => 'PU' + Array.from(crypto.randomBytes(8), b => CODE_CHARS[b % CODE_CHARS.length]).join('');

  const personOut = p => ({ id: p.id, name: p.name, rel: p.rel || '', phone: p.phone || '', photo: p.photo || '', kind: p.kind, oneDay: !!p.valid_on, validOn: p.valid_on || null, code: p.code || null, addedBy: p.added_by || '' });
  const childOut = s => ({ id: s.id, name: s.name, firstName: firstName(s), cls: s.class_name, photo: s.photo || '' });
  // People who may collect this child today (permanent ones + one-day permissions for today), and blocked people
  const approvedFor = sid => all("SELECT * FROM pickup_people WHERE student_id=? AND kind='approved' AND removed IS NULL AND (valid_on IS NULL OR valid_on=?) ORDER BY valid_on IS NOT NULL, id", sid, today());
  const blockedFor = sid => all("SELECT * FROM pickup_people WHERE student_id=? AND kind='blocked' AND removed IS NULL ORDER BY id", sid);
  const collectedToday = sid => one('SELECT p.*, u.name staff FROM pickups p LEFT JOIN users u ON u.id=p.by_user WHERE p.student_id=? AND p.date=? ORDER BY p.id DESC LIMIT 1', sid, today());
  const guardianOf = sid => one('SELECT * FROM guardians WHERE student_id=?', sid) || {};
  const collectedOut = c => (c ? { name: c.person_name, rel: c.rel || '', method: c.method, at: c.at, staff: c.staff || '' } : null);

  // Tell the main parent whenever the pick-up list changes: in the parent app if they have it, otherwise by SMS
  function tellParent(sch, stu, msg) {
    const g = guardianOf(stu.id), text = `${msg} If you did not ask for this, call the school straight away.`;
    Promise.resolve(pushToStudent ? pushToStudent(sch.id, stu.id, { kind: 'Pick-up', title: sch.name, body: text, tag: `pickup-${stu.id}` }) : 0)
      .catch(() => 0)
      .then(n => { if (!n && g.phone && isPhone(g.phone)) return sendMessage('sms', g.phone, null, `${sch.name}: ${text}`); })
      .catch(() => {});
  }

  function addPerson(sch, stu, input, by, user) {
    const kind = input.kind === 'blocked' ? 'blocked' : 'approved';
    const v = { name: str(input.name, 80), rel: str(input.rel, 30), phone: cleanPhone(input.phone), photo: typeof input.photo === 'string' ? input.photo : '', oneDay: kind === 'approved' && !!input.oneDay };
    const e = {};
    if (v.name.length < 2) e.pName = 'Enter their full name.';
    if (kind === 'approved' && !RELS.includes(v.rel)) e.pRel = 'Choose how they are related to the child.';
    if (kind === 'approved' && !isPhone(v.phone)) e.pPhone = 'Enter a Nigerian phone number, e.g. 08031234567.';
    if (kind === 'blocked' && v.phone && !isPhone(v.phone)) e.pPhone = 'Enter a valid phone number or leave it empty.';
    if (by === 'parent' && kind === 'approved' && !v.photo) e.pPhoto = 'Add a clear photo of their face so the school can check it at pick-up.';
    if (v.photo && !v.photo.startsWith('data:image/') && !v.photo.startsWith('/uploads/')) e.pPhoto = 'Choose a JPG or PNG photo.';
    if (Object.keys(e).length) fail(400, 'Please check the highlighted fields.', { fields: e });
    if (kind === 'approved' && !v.oneDay && approvedFor(stu.id).filter(p => !p.valid_on).length >= MAX_APPROVED) fail(400, `A child can have up to ${MAX_APPROVED} approved pick-up people. Remove someone first.`);
    const photo = v.photo && v.photo.startsWith('data:image/') ? storage.accept(v.photo, 'pickup', '', { strict: true }) : '';
    let code = null;
    if (kind === 'approved' && !v.oneDay) {
      const same = one("SELECT code FROM pickup_people WHERE school_id=? AND phone=? AND kind='approved' AND removed IS NULL AND code IS NOT NULL LIMIT 1", sch.id, v.phone);
      code = same ? same.code : newCode();
    }
    const id = Number(run('INSERT INTO pickup_people(school_id,student_id,name,rel,phone,photo,kind,valid_on,code,added_by,created) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
      sch.id, stu.id, v.name, v.rel || null, v.phone || null, photo || null, kind, v.oneDay ? today() : null, code, by, nowIso()).lastInsertRowid);
    if (kind === 'approved') tellParent(sch, stu, `${v.name}${v.rel ? ` (${v.rel})` : ''} can now pick up ${firstName(stu)} from school${v.oneDay ? ' today only' : ''}.`);
    audit(user || null, `${kind === 'blocked' ? 'Added a do-not-release person' : v.oneDay ? 'Added a one-day pick-up person' : 'Added a pick-up person'} for ${stu.name} (${by === 'parent' ? 'by parent' : 'by school'})`, sch.id);
    return personOut(one('SELECT * FROM pickup_people WHERE id=?', id));
  }

  function removePerson(sch, p, by, user) {
    const stu = one('SELECT * FROM students WHERE id=?', p.student_id);
    run('UPDATE pickup_people SET removed=? WHERE id=?', nowIso(), p.id);
    if (p.kind === 'approved' && !p.valid_on) tellParent(sch, stu, `${p.name} can no longer pick up ${firstName(stu)} from school.`);
    audit(user || null, `Removed ${p.kind === 'blocked' ? 'a do-not-release person' : 'a pick-up person'} for ${stu.name} (${by === 'parent' ? 'by parent' : 'by school'})`, sch.id);
  }

  // Everything the person at the gate needs to release one child
  function childView(sch, stu) {
    const a = one('SELECT * FROM attendance WHERE student_id=? AND date=?', stu.id, today()) || {};
    const g = guardianOf(stu.id);
    return {
      type: 'child', enabled: enabledFor(sch, stu.class_name),
      child: Object.assign(childOut(stu), { arrived: a.arr || null, departed: a.dep || null }),
      guardian: { name: g.name || '', phone: g.phone || '', rel: g.rel || '' },
      people: approvedFor(stu.id).map(personOut), blocked: blockedFor(stu.id).map(personOut),
      collected: collectedOut(collectedToday(stu.id))
    };
  }
  const ownStu = (user, id) => {
    let sid = String(id || '');
    try { sid = decodeURIComponent(sid); } catch { /* keep as is */ }
    const s = one('SELECT * FROM students WHERE id=? AND school_id=?', sid, user.school_id);
    if (!s) fail(404, 'Student not found.');
    return s;
  };

  /* ---------------- school (admin) ---------------- */
  route('GET', '/api/pickup/student/:id', ADMIN, ({ user, params }) => childView(school(user.school_id), ownStu(user, params.id)));

  route('POST', '/api/pickup/people', ADMIN, ({ user, body }) => {
    const sch = school(user.school_id), stu = ownStu(user, body.studentId);
    return { ok: true, person: addPerson(sch, stu, body, 'school', user) };
  });

  route('DELETE', '/api/pickup/people/:id', ADMIN, ({ user, params }) => {
    const p = one('SELECT * FROM pickup_people WHERE id=? AND school_id=? AND removed IS NULL', +params.id, user.school_id);
    if (!p) fail(404, 'Not found.');
    removePerson(school(user.school_id), p, 'school', user);
    return { ok: true };
  });

  // Scan a pick-up card (PU…) or a child's ID card
  route('POST', '/api/pickup/scan', ADMIN, ({ user, body }) => {
    const sch = school(user.school_id), code = str(body.code, 60).toUpperCase().trim();
    if (!code) fail(400, 'Scan a pick-up card or a child’s ID card.');
    if (/^PU[A-Z0-9]{8}$/.test(code)) {
      const rows = all("SELECT * FROM pickup_people WHERE school_id=? AND code=? AND kind='approved' AND removed IS NULL", sch.id, code);
      if (!rows.length) fail(404, 'This pick-up card is not valid any more. Do not release a child with it. Call the parent.');
      const kids = rows.map(p => one("SELECT * FROM students WHERE id=? AND status='Active'", p.student_id)).filter(Boolean);
      return {
        type: 'card', person: personOut(rows[0]),
        children: kids.map(s => {
          const v = childView(sch, s), blocked = v.blocked.some(b => b.phone && b.phone === rows[0].phone);
          return Object.assign(v.child, { personId: rows.find(p => p.student_id === s.id).id, collected: v.collected, blocked, guardian: v.guardian });
        })
      };
    }
    const m = /^(.+)-V(\d+)$/.exec(code), id = m ? m[1] : code;
    const stu = one("SELECT * FROM students WHERE id=? AND school_id=? AND status='Active'", id, sch.id);
    if (!stu) fail(404, 'No child found for this card. Search by name instead.');
    return childView(sch, stu);
  });

  // Release a child to someone. method: card | list (approved person) | phone (parent approved by phone)
  route('POST', '/api/pickup/release', ADMIN, ({ user, body }) => {
    const sch = school(user.school_id), stu = ownStu(user, body.studentId);
    if (stu.status !== 'Active') fail(400, 'This student is not active.');
    const done = collectedToday(stu.id);
    if (done) fail(409, `${firstName(stu)} was already collected by ${done.person_name} at ${fmt12(hhmm(new Date(done.at)))}.`);
    let name, rel, personId = null, method;
    if (body.personId) {
      const p = one('SELECT * FROM pickup_people WHERE id=? AND student_id=? AND removed IS NULL', +body.personId, stu.id);
      if (!p) fail(404, 'This person is not on the pick-up list. Call the parent before releasing.');
      if (p.kind === 'blocked') fail(403, `Do not release ${firstName(stu)} to ${p.name}. Call the parent and the School Admin.`);
      if (p.valid_on && p.valid_on !== today()) fail(403, `${p.name} was only allowed on ${p.valid_on}. Call the parent.`);
      name = p.name; rel = p.rel || ''; personId = p.id; method = body.method === 'card' ? 'card' : 'list';
    } else {
      if (body.method !== 'phone') fail(400, 'Choose who is collecting the child.');
      name = str(body.name, 80); rel = str(body.rel, 30); method = 'phone';
      if (name.length < 2) fail(400, 'Enter the name of the person collecting the child.', { field: 'pcName' });
      const blocked = blockedFor(stu.id).find(b => b.name.toLowerCase() === name.toLowerCase());
      if (blocked) fail(403, `Do not release ${firstName(stu)} to ${blocked.name}. Call the parent and the School Admin.`);
      // a phone release needs the full record: who, how they're related, and what the parent said
      if (!rel) fail(400, 'Choose how this person is related to the child.', { field: 'pcRel' });
      if (str(body.note, 200).length < 5) fail(400, 'Add a short note, e.g. when the parent called and what ID they showed.', { field: 'pcNote' });
    }
    const note = str(body.note, 200) || (method === 'phone' ? 'Parent approved by phone call' : null);
    const t = hhmm(new Date()), d = today();
    tx(() => {
      run('INSERT INTO pickups(school_id,student_id,date,person_id,person_name,rel,method,note,by_user,at) VALUES(?,?,?,?,?,?,?,?,?,?)', sch.id, stu.id, d, personId, name, rel || null, method, note, user.id, nowIso());
      const a = one('SELECT * FROM attendance WHERE student_id=? AND date=?', stu.id, d);
      if (a) run("UPDATE attendance SET dep=?, notice='Pending' WHERE student_id=? AND date=?", t, stu.id, d);
      else run("INSERT INTO attendance(student_id,school_id,date,dep,status,notice,edited) VALUES(?,?,?,?,'Departed','Pending',0)", stu.id, sch.id, d, t);
      run("INSERT INTO scans(school_id,student_id,code,mode,at,result,by_user) VALUES(?,?,?,'Pick-up',?,'Collected',?)", sch.id, stu.id, 'PICKUP', nowIso(), user.id);
    });
    const nid = notifyCustom(sch.id, { id: stu.id, name: stu.name }, 'Collected', `Dear parent, ${stu.name} was collected from ${sch.name} by ${name}${rel ? ` (${rel})` : ''} at ${fmt12(t)}.`);
    if (!nid) run('UPDATE attendance SET notice=NULL WHERE student_id=? AND date=?', stu.id, d);
    audit(user, `Released ${stu.name} to ${name}${rel ? ` (${rel})` : ''}: ${method === 'phone' ? 'approved by parent on the phone' : method === 'card' ? 'pick-up card' : 'pick-up list'}`);
    return { ok: true, time: t, notified: !!nid, name };
  });

  // Today: children still waiting to be collected, and who collected whom
  route('GET', '/api/pickup/today', ADMIN, ({ user }) => {
    const sch = school(user.school_id), d = today(), stages = stagesOf(sch);
    const waiting = all(`SELECT s.*, a.arr FROM students s JOIN attendance a ON a.student_id=s.id AND a.date=?
        WHERE s.school_id=? AND s.status='Active' AND a.arr IS NOT NULL AND a.dep IS NULL
        AND NOT EXISTS (SELECT 1 FROM pickups p WHERE p.student_id=s.id AND p.date=?) ORDER BY s.class_name, s.name`, d, sch.id, d)
      .filter(s => stages.includes(stageOf(s.class_name)))
      .map(s => Object.assign(childOut(s), { arrived: s.arr, guardian: (({ name, phone }) => ({ name: name || '', phone: phone || '' }))(guardianOf(s.id)) }));
    const released = all('SELECT p.*, s.name child, s.class_name cls, u.name staff FROM pickups p JOIN students s ON s.id=p.student_id LEFT JOIN users u ON u.id=p.by_user WHERE p.school_id=? AND p.date=? ORDER BY p.id DESC', sch.id, d)
      .map(p => ({ id: p.id, studentId: p.student_id, child: p.child, cls: p.cls, name: p.person_name, rel: p.rel || '', method: p.method, note: p.note || '', at: p.at, staff: p.staff || '' }));
    const closing = settingsOf(sch).depOpen;
    return { waiting, released, stages, closing };
  });

  // Pick-up cards: one per approved person, listing every child they can collect
  route('GET', '/api/pickup/cards', ADMIN, ({ user }) => {
    const rows = all(`SELECT p.*, s.name child, s.class_name cls FROM pickup_people p JOIN students s ON s.id=p.student_id
      WHERE p.school_id=? AND p.kind='approved' AND p.removed IS NULL AND p.code IS NOT NULL AND s.status='Active' ORDER BY p.name`, user.school_id);
    const by = new Map();
    rows.forEach(p => {
      if (!by.has(p.code)) by.set(p.code, Object.assign(personOut(p), { children: [] }));
      by.get(p.code).children.push({ id: p.student_id, name: p.child, cls: p.cls });
    });
    return { cards: [...by.values()] };
  });

  // What parents set up themselves (from the parent app or profile link), newest first
  route('GET', '/api/pickup/parent-changes', ADMIN, ({ user }) => {
    const rows = all(`SELECT p.*, s.name child, s.class_name cls FROM pickup_people p JOIN students s ON s.id=p.student_id
      WHERE p.school_id=? AND p.added_by='parent' AND p.kind='approved' ORDER BY COALESCE(p.removed, p.created) DESC LIMIT 20`, user.school_id);
    return { changes: rows.map(p => ({ id: p.id, studentId: p.student_id, child: p.child, cls: p.cls, name: p.name, rel: p.rel || '', photo: p.photo || '', oneDay: !!p.valid_on, at: p.removed || p.created, removed: !!p.removed })) };
  });

  route('PUT', '/api/settings/pickup', ADMIN, ({ user, body }) => {
    const stages = (Array.isArray(body.stages) ? body.stages : []).filter(x => STAGES.includes(x));
    saveSettings(user.school_id, { pickup: { stages } });
    audit(user, `Safe pick-up is now on for: ${stages.length ? stages.join(', ') : 'no classes'}`);
    return { ok: true, stages };
  });

  /* ---------------- parent (the private profile link is the key) ---------------- */
  // What the parent sees: approved people only (do-not-release people are never shown to parents)
  function parentView(sch, stu) {
    return { enabled: enabledFor(sch, stu.class_name), firstName: firstName(stu), max: MAX_APPROVED, rels: RELS, people: approvedFor(stu.id).map(personOut).map(({ code, addedBy, kind, ...p }) => p) };
  }
  route('GET', '/api/profile-link/pickup', null, ({ query }) => {
    const { s, sc } = linkFromToken(str(query.t, 100));
    if (!hasFeature(sc, 'pickup')) return { enabled: false, people: [] };
    return parentView(sc, s);
  });
  route('POST', '/api/profile-link/pickup', null, ({ body }) => {
    const { s, sc } = linkFromToken(str(body.t, 100));
    if (!enabledFor(sc, s.class_name)) fail(400, 'Safe pick-up is not used for this class.');
    addPerson(sc, s, Object.assign({}, body.person || {}, { kind: 'approved' }), 'parent');
    return Object.assign({ ok: true }, parentView(sc, s));
  });
  route('POST', '/api/profile-link/pickup/remove', null, ({ body }) => {
    const { s, sc } = linkFromToken(str(body.t, 100));
    if (!hasFeature(sc, 'pickup')) fail(400, 'Safe pick-up is not used at this school.');
    const p = one("SELECT * FROM pickup_people WHERE id=? AND student_id=? AND kind='approved' AND removed IS NULL", +body.id, s.id);
    if (!p) fail(404, 'Not found.');
    removePerson(sc, p, 'parent');
    return Object.assign({ ok: true }, parentView(sc, s));
  });

  return { enabledFor, stagesOf, RELS, STAGES, addPerson, removePerson, parentView };
};
