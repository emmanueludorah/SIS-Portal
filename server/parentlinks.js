'use strict';
/*
 * Parent profile links: the school sends each parent a private link (SMS, email or WhatsApp).
 * The parent opens it on their phone, sees their child already filled in, adds the photo and the
 * missing details, and submits. Nobody at the school has to type the profile.
 */
const crypto = require('node:crypto');

const LINK_DAYS = 30;
const BLOOD = ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'Unknown'];
const GENO = ['AA', 'AS', 'AC', 'SS', 'SC', 'Unknown'];
const RELS = ['Mother', 'Father', 'Guardian', 'Relative', 'Parent'];
const FIELD_LABELS = {
  photo: 'Photo', dob: 'Date of birth', gender: 'Gender', address: 'Home address', stateOrigin: 'State of origin',
  bloodGroup: 'Blood group', genotype: 'Genotype', guardianPhone: 'Parent phone', guardianRel: 'Relationship', emergency: 'Emergency contact'
};

module.exports = function createParentLinks(ctx) {
  const { route, fail, one, all, run, tx, nowIso, today, str, school, audit, isPhone, isEmail, sendMessage, PUBLIC_URL, ADMIN, storage, hasFeature } = ctx;

  run(`CREATE TABLE IF NOT EXISTS profile_links(token_hash TEXT PRIMARY KEY, student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    school_id INTEGER NOT NULL, created TEXT NOT NULL, expires TEXT NOT NULL, sent_via TEXT, sent_to TEXT, opened TEXT, submitted TEXT, revoked INTEGER NOT NULL DEFAULT 0)`);
  run('CREATE INDEX IF NOT EXISTS ix_profile_links_student ON profile_links(student_id)');
  run(`CREATE TABLE IF NOT EXISTS profile_updates(id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL, student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    at TEXT NOT NULL, changes TEXT NOT NULL, note TEXT)`);
  if (!all('PRAGMA table_info(students)').some(c => c.name === 'profile_completed')) run('ALTER TABLE students ADD COLUMN profile_completed TEXT');

  const hash = t => crypto.createHash('sha256').update(String(t)).digest('hex');
  const J = (s, d) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
  const addDays = n => new Date(Date.now() + n * 86400000).toISOString();
  const firstName = s => s.first_name || String(s.name).split(' ')[0];
  const shortDate = iso => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

  // What is still missing from a student's profile (shown to the school, and drives "incomplete")
  function missingOf(s, g) {
    const med = J(s.medical, {}), m = [];
    if (!s.photo) m.push('photo');
    if (!s.dob) m.push('dob');
    if (!s.gender) m.push('gender');
    if (!s.address) m.push('address');
    if (!s.state_origin) m.push('stateOrigin');
    if (!med.bloodGroup) m.push('bloodGroup');
    if (!med.genotype) m.push('genotype');
    if (!g || !isPhone(g.phone)) m.push('guardianPhone');
    if (!g || !g.rel || g.rel === 'Parent') m.push('guardianRel');
    if (!g || !g.emerg_phone) m.push('emergency');
    return m;
  }

  // WhatsApp needs the number in international form without "+" (0803… -> 234803…)
  const waNumber = ph => { const d = String(ph || '').replace(/\D/g, ''); return d.startsWith('234') ? d : d.startsWith('0') ? '234' + d.slice(1) : d; };
  const waMessage = (sc, s, g, url, expires) => {
    const fn = firstName(s);
    return `Good day ${g.name || 'Parent'},\n\nThis is ${sc.name}. We are updating our student records, and we would like you to complete ${s.name}'s school profile: a recent photo, date of birth, address and medical details.\n\nPlease use this private link. It takes about 3 minutes:\n${url}\n\nThe link is only for ${fn} and expires on ${shortDate(expires)}. If you have any questions, please reply to this message.\n\nThank you,\n${sc.name}`;
  };

  const activeLink = sid => one('SELECT * FROM profile_links WHERE student_id=? AND revoked=0 AND expires>? ORDER BY created DESC LIMIT 1', sid, nowIso());

  function createLink(s, via, to) {
    run('UPDATE profile_links SET revoked=1 WHERE student_id=? AND revoked=0', s.id); // only the newest link works
    const token = crypto.randomBytes(24).toString('base64url');
    const expires = addDays(LINK_DAYS);
    run('INSERT INTO profile_links(token_hash,student_id,school_id,created,expires,sent_via,sent_to) VALUES(?,?,?,?,?,?,?)', hash(token), s.id, s.school_id, nowIso(), expires, via || null, to || null);
    return { url: `${PUBLIC_URL}/?p=${token}`, expires };
  }

  function linkFromToken(t) {
    const l = t ? one('SELECT * FROM profile_links WHERE token_hash=?', hash(t)) : null;
    if (!l || l.revoked || l.expires < nowIso()) fail(404, 'This link has expired or is no longer valid. Please ask the school to send you a new one.');
    const s = one('SELECT * FROM students WHERE id=? AND school_id=?', l.student_id, l.school_id);
    const sc = s && school(s.school_id);
    if (!s || s.status === 'Draft' || !sc || sc.status === 'Suspended' || !hasFeature(sc, 'parentLinks')) fail(404, 'This link is no longer available. Please contact the school.');
    return { l, s, sc };
  }

  /* ---------------- school admin ---------------- */
  route('GET', '/api/profile-links', ADMIN, ({ user }) => {
    const sid = user.school_id, now = nowIso();
    const studs = all("SELECT s.id, s.name, s.class_name, s.photo IS NOT NULL AND s.photo<>'' AS has_photo, s.dob, s.gender, s.address, s.state_origin, s.medical, s.profile_completed FROM students s WHERE s.school_id=? AND s.status='Active' ORDER BY s.class_name, s.name", sid);
    const links = {}; all('SELECT * FROM profile_links WHERE school_id=? AND revoked=0 AND expires>? ORDER BY created', sid, now).forEach(l => { links[l.student_id] = l; });
    const gs = {}; all('SELECT g.* FROM guardians g JOIN students s ON s.id=g.student_id WHERE s.school_id=?', sid).forEach(g => { gs[g.student_id] = g; });
    const list = studs.map(s => {
      const missing = missingOf(Object.assign({}, s, { photo: s.has_photo ? 'y' : '' }), gs[s.id]), l = links[s.id], g = gs[s.id] || {};
      return {
        id: s.id, name: s.name, cls: s.class_name, missing: missing.map(k => FIELD_LABELS[k]), complete: !missing.length,
        guardian: g.name || '', phone: g.phone || '', email: g.email || '', completedAt: s.profile_completed || null,
        link: l ? { created: l.created, via: l.sent_via, opened: l.opened, submitted: l.submitted, expires: l.expires } : null
      };
    });
    const updates = all(`SELECT u.id, u.student_id, u.at, u.changes, u.note, s.name, s.class_name cls FROM profile_updates u JOIN students s ON s.id=u.student_id
      WHERE u.school_id=? ORDER BY u.id DESC LIMIT 30`, sid).map(u => Object.assign(u, { changes: J(u.changes, []) }));
    return {
      students: list, updates, linkDays: LINK_DAYS,
      counts: { total: list.length, incomplete: list.filter(s => !s.complete).length, sent: list.filter(s => s.link && !s.link.submitted).length, byParents: list.filter(s => s.completedAt).length }
    };
  });

  route('POST', '/api/profile-links/send', ADMIN, async ({ user, body }) => {
    const sid = user.school_id, sc = school(sid);
    const channel = ['sms', 'email', 'both', 'none', 'whatsapp'].includes(body.channel) ? body.channel : 'sms';
    // WhatsApp opens one chat at a time, so it is for one student only (the admin sends it from their own WhatsApp)
    if (channel === 'whatsapp' && !(Array.isArray(body.ids) && body.ids.length === 1)) fail(400, 'WhatsApp works for one parent at a time.');
    const skipDays = Math.max(0, Math.min(60, +body.skipRecentDays || 0));
    const onlyIncomplete = body.onlyIncomplete !== false;
    const ids = Array.isArray(body.ids) ? new Set(body.ids.map(String)) : null;
    const cls = str(body.cls, 60);
    let studs = all("SELECT * FROM students WHERE school_id=? AND status='Active' ORDER BY class_name, name", sid);
    if (ids) studs = studs.filter(s => ids.has(s.id));
    if (cls) studs = studs.filter(s => s.class_name === cls);
    if (studs.length > 3000) fail(400, 'Send to at most 3,000 students at a time. Choose a class.');
    const recentCut = new Date(Date.now() - skipDays * 86400000).toISOString();
    const out = { created: 0, sms: 0, email: 0, skipped: [], links: [] }, sends = [];
    tx(() => studs.forEach(s => {
      const g = one('SELECT * FROM guardians WHERE student_id=?', s.id) || {};
      if (onlyIncomplete && !missingOf(s, g).length) return;
      const cur = activeLink(s.id);
      if (!ids && skipDays && cur && cur.created > recentCut && !cur.submitted) { out.skipped.push({ id: s.id, name: s.name, reason: `Link already sent in the last ${skipDays} days` }); return; }
      const phoneOk = isPhone(g.phone), emailOk = isEmail(g.email);
      if (channel === 'whatsapp') {
        if (!phoneOk) { out.skipped.push({ id: s.id, name: s.name, reason: 'No valid parent phone number' }); return; }
        const { url, expires } = createLink(s, 'whatsapp', g.phone);
        out.created++;
        out.links.push({ id: s.id, name: s.name, cls: s.class_name, guardian: g.name || '', phone: g.phone || '', url,
          whatsapp: `https://wa.me/${waNumber(g.phone)}?text=${encodeURIComponent(waMessage(sc, s, g, url, expires))}` });
        return;
      }
      const wantSms = channel === 'sms' || channel === 'both', wantEmail = channel === 'email' || channel === 'both';
      if (channel !== 'none' && !(wantSms && phoneOk) && !(wantEmail && emailOk)) {
        out.skipped.push({ id: s.id, name: s.name, reason: wantSms && !wantEmail ? 'No valid parent phone number' : wantEmail && !wantSms ? 'No parent email' : 'No valid parent phone or email' });
        return;
      }
      const via = channel === 'none' ? 'link' : [wantSms && phoneOk ? 'sms' : null, wantEmail && emailOk ? 'email' : null].filter(Boolean).join('+');
      const { url, expires } = createLink(s, via, [wantSms && phoneOk ? g.phone : null, wantEmail && emailOk ? g.email : null].filter(Boolean).join(', '));
      out.created++;
      out.links.push({ id: s.id, name: s.name, cls: s.class_name, guardian: g.name || '', phone: g.phone || '', url });
      const fn = firstName(s);
      if (wantSms && phoneOk) {
        sends.push(() => sendMessage('sms', g.phone, null, `${sc.name}: Please complete ${fn}'s school profile (photo and details) here: ${url} Link expires ${shortDate(expires)}.`));
        out.sms++;
      }
      if (wantEmail && emailOk) {
        sends.push(() => sendMessage('email', g.email, `Complete ${fn}'s school profile`, `Dear ${g.name || 'Parent'},\n\n${sc.name} is moving its student records online. Please take 3 minutes to add ${s.name}'s photo and details using this private link:\n\n${url}\n\nThe link is only for ${fn} and expires on ${shortDate(expires)}.\n\nThank you,\n${sc.name}`));
        out.email++;
      }
    }));
    for (let i = 0; i < sends.length; i += 25) await Promise.all(sends.slice(i, i + 25).map(f => f())); // send in small batches
    audit(user, `Sent ${out.created} parent profile link${out.created === 1 ? '' : 's'} (${channel}${cls ? ', ' + cls : ''})`);
    return Object.assign({ ok: true }, out);
  });

  /* ---------------- parent (no sign-in; the private link is the key) ---------------- */
  route('GET', '/api/profile-link', null, ({ query }) => {
    const { l, s, sc } = linkFromToken(str(query.t, 100));
    if (!l.opened) run('UPDATE profile_links SET opened=? WHERE token_hash=?', nowIso(), l.token_hash);
    const g = one('SELECT * FROM guardians WHERE student_id=?', s.id) || {}, med = J(s.medical, {});
    return {
      // school colours (same as the report card) so the parent's page matches the school's branding
      school: { name: sc.name, logo: sc.logo || '', motto: sc.motto || '', settings: (({ reportColor, reportAccent }) => ({ reportColor: reportColor || '', reportAccent: reportAccent || '' }))(J(sc.settings, {})) },
      student: {
        id: s.id, name: s.name, firstName: firstName(s), cls: s.class_name, gender: s.gender === 'M' ? 'Male' : s.gender === 'F' ? 'Female' : s.gender || '',
        dob: s.dob || '', photo: s.photo || '', nationality: s.nationality || 'Nigerian', stateOrigin: s.state_origin || '', lga: s.lga || '', address: s.address || '',
        medical: { bloodGroup: med.bloodGroup || '', genotype: med.genotype || '', allergies: med.allergies || '', conditions: med.conditions || '', specialNeeds: med.specialNeeds || '' }
      },
      guardian: { name: g.name || '', rel: g.rel && g.rel !== 'Parent' ? g.rel : '', phone: g.phone || '', altPhone: g.alt_phone || '', email: g.email || '', occupation: g.occupation || '', address: g.address || '', emergName: g.emerg_name || '', emergPhone: g.emerg_phone || '' },
      submitted: l.submitted, expires: l.expires
    };
  });

  route('POST', '/api/profile-link', null, ({ body }) => {
    const { l, s, sc } = linkFromToken(str(body.t, 100));
    const e = {}, g0 = one('SELECT * FROM guardians WHERE student_id=?', s.id) || {}, med0 = J(s.medical, {});
    const gIn = body.guardian || {}, mIn = body.medical || {};
    const v = {
      photo: typeof body.photo === 'string' && body.photo.startsWith('data:image/') ? body.photo : '',
      gender: ['Male', 'Female'].includes(body.gender) ? body.gender : '', dob: str(body.dob, 10), nationality: str(body.nationality, 60) || 'Nigerian',
      stateOrigin: str(body.stateOrigin, 60), lga: str(body.lga, 80), address: str(body.address, 300), note: str(body.note, 500),
      g: { name: str(gIn.name, 120), rel: str(gIn.rel, 30), phone: str(gIn.phone, 20).replace(/[\s-]/g, ''), altPhone: str(gIn.altPhone, 20).replace(/[\s-]/g, ''), email: str(gIn.email, 160).toLowerCase(),
        occupation: str(gIn.occupation, 100), address: str(gIn.address, 300), emergName: str(gIn.emergName, 120), emergPhone: str(gIn.emergPhone, 20).replace(/[\s-]/g, '') },
      m: { bloodGroup: str(mIn.bloodGroup, 10), genotype: str(mIn.genotype, 10), allergies: str(mIn.allergies, 300), conditions: str(mIn.conditions, 300), specialNeeds: str(mIn.specialNeeds, 300) }
    };
    if (v.photo.length > 2800000) e.photo = 'The photo is too large. Please choose a smaller one.';
    if (!v.photo && !s.photo) e.photo = "Please add a clear photo of your child's face.";
    if (!v.gender) e.gender = 'Choose Male or Female.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.dob) || isNaN(Date.parse(v.dob)) || v.dob > today() || v.dob < '1995-01-01') e.dob = 'Enter a valid date of birth.';
    if (!v.address) e.address = 'Enter your home address.';
    if (!v.stateOrigin) e.stateOrigin = 'Enter state of origin.';
    if (!v.g.name) e.gName = 'Enter your full name.';
    if (!RELS.includes(v.g.rel)) e.gRel = 'Choose your relationship to the child.';
    if (!isPhone(v.g.phone)) e.gPhone = 'Enter a Nigerian phone number, e.g. 08031234567.';
    if (v.g.altPhone && !isPhone(v.g.altPhone)) e.gAltPhone = 'Enter a valid phone number or leave it empty.';
    if (!isEmail(v.g.email)) e.gEmail = v.g.email ? 'Enter a valid email address.' : 'Enter your email address.';
    if (!v.g.emergName) e.emergName = 'Enter someone we can call if we cannot reach you.';
    if (!isPhone(v.g.emergPhone)) e.emergPhone = 'Enter a valid phone number for the emergency contact.';
    if (!BLOOD.includes(v.m.bloodGroup)) e.bloodGroup = "Choose a blood group (or \"I don't know\").";
    if (!GENO.includes(v.m.genotype)) e.genotype = "Choose a genotype (or \"I don't know\").";
    if (body.consent !== true) e.consent = 'Please confirm the details are correct and agree to the school storing them.';
    if (Object.keys(e).length) fail(400, 'Please check the highlighted fields.', { fields: e });
    const newPhoto = v.photo ? storage.accept(v.photo, 'students', s.photo || '', { strict: false }) : s.photo || '';
    if (v.photo && newPhoto === (s.photo || '') && !s.photo) fail(400, 'Please check the highlighted fields.', { fields: { photo: 'This photo could not be read. Please choose a JPG or PNG photo.' } });

    // record what changed, for the school's review list
    const pairs = [
      ['Photo', s.photo ? 'on file' : '', newPhoto && newPhoto !== s.photo ? 'new photo' : s.photo ? 'on file' : ''],
      ['Gender', s.gender || '', v.gender], ['Date of birth', s.dob || '', v.dob], ['Nationality', s.nationality || '', v.nationality], ['State of origin', s.state_origin || '', v.stateOrigin],
      ['LGA', s.lga || '', v.lga], ['Home address', s.address || '', v.address],
      ['Blood group', med0.bloodGroup || '', v.m.bloodGroup], ['Genotype', med0.genotype || '', v.m.genotype], ['Allergies', med0.allergies || '', v.m.allergies],
      ['Medical conditions', med0.conditions || '', v.m.conditions], ['Special needs', med0.specialNeeds || '', v.m.specialNeeds],
      ['Parent name', g0.name || '', v.g.name], ['Relationship', g0.rel || '', v.g.rel], ['Parent phone', g0.phone || '', v.g.phone], ['Other phone', g0.alt_phone || '', v.g.altPhone],
      ['Parent email', g0.email || '', v.g.email], ['Occupation', g0.occupation || '', v.g.occupation], ['Parent address', g0.address || '', v.g.address],
      ['Emergency contact', g0.emerg_name || '', v.g.emergName], ['Emergency phone', g0.emerg_phone || '', v.g.emergPhone]
    ];
    const changes = pairs.filter(p => String(p[1]) !== String(p[2])).map(([field, from, to]) => ({ field, from, to }));
    const at = nowIso();
    tx(() => {
      run('UPDATE students SET gender=?, dob=?, photo=?, nationality=?, state_origin=?, lga=?, address=?, medical=?, profile_completed=? WHERE id=?',
        v.gender, v.dob, newPhoto, v.nationality, v.stateOrigin, v.lga, v.address, JSON.stringify(Object.assign({}, med0, v.m)), at, s.id);
      if (one('SELECT 1 FROM guardians WHERE student_id=?', s.id)) {
        run('UPDATE guardians SET name=?, rel=?, phone=?, alt_phone=?, email=?, occupation=?, address=?, emerg_name=?, emerg_phone=? WHERE student_id=?',
          v.g.name, v.g.rel, v.g.phone, v.g.altPhone, v.g.email, v.g.occupation, v.g.address || v.address, v.g.emergName, v.g.emergPhone, s.id);
      } else {
        run('INSERT INTO guardians(student_id,name,rel,phone,alt_phone,email,occupation,address,emerg_name,emerg_phone) VALUES(?,?,?,?,?,?,?,?,?,?)',
          s.id, v.g.name, v.g.rel, v.g.phone, v.g.altPhone, v.g.email, v.g.occupation, v.g.address || v.address, v.g.emergName, v.g.emergPhone);
      }
      run('INSERT INTO profile_updates(school_id,student_id,at,changes,note) VALUES(?,?,?,?,?)', s.school_id, s.id, at, JSON.stringify(changes), v.note || null);
      run('UPDATE profile_links SET submitted=? WHERE token_hash=?', at, l.token_hash);
    });
    audit(null, `Parent completed the profile of ${s.name} (${s.id}) using a profile link${v.note ? ' and left a note' : ''}`, sc.id);
    return { ok: true, name: s.name };
  });

  return { missingOf, createLink, linkFromToken };
};
