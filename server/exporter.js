'use strict';
/*
 * Data export and backups.
 *  - Export all of one school's data: a ZIP with an Excel workbook (one sheet per kind of record)
 *    and the school's photos. The Students sheet uses the same columns as the Excel student import.
 *  - Backups: a copy of the whole database every night (last 3 kept), and a full backup
 *    (database + all uploaded photos) the Super Admin can download at any time.
 */
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { zipToFile, xlsx } = require('./zip');

const KEEP_NIGHTLY = 3; // kept small to save space: a full weekly copy also goes to Google Drive (server/drive.js)
const NIGHTLY_RE = /^sis-\d{4}-\d{2}-\d{2}\.db$/;
const IMPORT_TITLES = ['First name *', 'Middle name', 'Surname *', 'Gender *', 'Date of birth', 'Class *', 'Admission date', 'Admission number',
  'Guardian name *', 'Guardian phone *', 'Guardian email', 'Guardian relationship', 'Address', 'State of origin', 'LGA'];

module.exports = function createExporter(ctx) {
  const { route, one, all, run, fail, audit, school, J, ymd, termLabel, schemeOf, partsOf, splitScore, storage, DB_FILE, SUPER, ADMIN, enabled } = ctx;
  const BACKUP_DIR = process.env.BACKUP_DIR || path.join(path.dirname(DB_FILE), 'backups');
  const slug = s => String(s || 'school').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'school';
  const stamp = () => { const d = new Date(); return `${ymd(d)}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`; };
  const tmpFile = ext => path.join(os.tmpdir(), `sis-${crypto.randomBytes(8).toString('hex')}${ext}`);
  const safeName = s => String(s || '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'file';

  // A photo saved as /uploads/... (or, for older records, as a data: URL) → { buf, ext }
  function photoBytes(url) {
    if (!url) return null;
    const m = storage.URL_RE.exec(url);
    if (m) { const f = path.join(storage.ROOT, m[1], `${m[2]}.${m[3]}`); return fs.existsSync(f) ? { buf: fs.readFileSync(f), ext: m[3] } : null; }
    const d = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(String(url));
    return d ? { buf: Buffer.from(d[2], 'base64'), ext: d[1] === 'jpeg' ? 'jpg' : d[1] } : null;
  }
  const yesNo = v => (v ? 'Yes' : 'No');

  /* ---------------- export one school ---------------- */
  async function exportSchool(sid, user) {
    const sc = school(sid);
    if (!sc) fail(404, 'School not found.');
    const S = J(sc.settings, {});
    const students = all('SELECT s.*, g.name g_name, g.phone g_phone, g.email g_email, g.rel g_rel, g.alt_phone g_alt, g.occupation g_occ, g.address g_addr, g.emerg_name g_en, g.emerg_phone g_ep FROM students s LEFT JOIN guardians g ON g.student_id=s.id WHERE s.school_id=? ORDER BY s.class_name, s.name', sid);
    const nameOf = Object.fromEntries(students.map(s => [s.id, s.name]));
    const users = all('SELECT * FROM users WHERE school_id=? ORDER BY role, name', sid);
    const userName = Object.fromEntries(users.map(u => [u.id, u.name]));
    const terms = all('SELECT * FROM terms WHERE school_id=? ORDER BY id', sid);
    const termOf = Object.fromEntries(terms.map(t => [t.id, termLabel(t)]));
    const photos = []; // [zip path, url]

    const sheets = [];

    sheets.push({ name: 'Students', rows: [IMPORT_TITLES.concat(['Status', 'Nationality', 'Admission type', 'Session', 'Term', 'Section', 'Arm', 'Boarding', 'Previous school',
      'Guardian other phone', 'Guardian occupation', 'Guardian address', 'Emergency contact', 'Emergency phone', 'Blood group', 'Genotype', 'Allergies', 'Medical conditions',
      'Special needs', 'Documents', 'Photo file'])].concat(students.map(s => {
      const md = J(s.medical, {}), docs = J(s.documents, {}), parts = String(s.name || '').split(/\s+/);
      const photo = s.photo ? `photos/students/${safeName(s.id)}` : '';
      if (photo) photos.push([photo, s.photo]);
      return [s.first_name || parts[0] || '', s.middle_name || '', s.surname || (parts.length > 1 ? parts[parts.length - 1] : ''), s.gender || '', s.dob || '', s.class_name || '',
        s.enrolled || '', s.id, s.g_name || '', s.g_phone || '', s.g_email || '', s.g_rel || '', s.address || '', s.state_origin || '', s.lga || '',
        s.status || '', s.nationality || '', s.admission_type || '', s.session || '', s.term || '', s.section || '', s.arm || '', s.boarding || '', s.prev_school || '',
        s.g_alt || '', s.g_occ || '', s.g_addr || '', s.g_en || '', s.g_ep || '', md.bloodGroup || '', md.genotype || '', md.allergies || '', md.conditions || '',
        md.specialNeeds || '', Object.entries(docs).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('; '), photo ? photo + '.(jpg/png)' : ''];
    })) });

    sheets.push({ name: 'School', rows: [['Field', 'Value'],
      ['School name', sc.name], ['Short name', sc.short], ['City', sc.city], ['Address', sc.address], ['Email', sc.email], ['Phone', sc.phone], ['Motto', sc.motto],
      ['Plan', sc.plan], ['Status', sc.status], ['Created', sc.created], ['Exported', new Date().toISOString()], ['Exported by', user.name || user.email],
      ['Grading', (S.grades || []).map(g => `${g[0]} ${g[1]}+`).join(', ')],
      ['Score setup', (S.assessment || []).map(c => `${c.label} ${c.max}`).join(' + ')]] });
    if (sc.logo) photos.push([`logo/school-logo`, sc.logo]);
    sheets.push({ name: 'Users', rows: [['Name', 'Email', 'Role', 'Linked student', 'Status', 'Sign-in method', 'Last sign-in', 'Created']]
      .concat(users.map(u => [u.name, u.email, u.role, u.student_id || '', u.status, u.auth_provider || 'password', u.last_login || '', u.created || ''])) });
    sheets.push({ name: 'Classes', rows: [['Class', 'Department', 'Form teacher']]
      .concat(all('SELECT * FROM classes WHERE school_id=? ORDER BY name', sid).map(c => [c.name, c.department || '', userName[c.form_teacher_id] || ''])) });
    sheets.push({ name: 'Subjects and teachers', rows: [['Class', 'Subject', 'Teacher']]
      .concat(all('SELECT * FROM assignments WHERE school_id=? ORDER BY class_name, subject', sid).map(a => [a.class_name, a.subject, userName[a.teacher_id] || ''])) });
    sheets.push({ name: 'Terms', rows: [['Session', 'Term', 'Starts', 'Ends', 'Status']].concat(terms.map(t => [t.session, t.name, t.starts || '', t.ends || '', t.status || ''])) });
    sheets.push({ name: 'Attendance', rows: [['Date', 'Admission number', 'Student', 'Arrived', 'Left', 'Status', 'Parent notice', 'Edited']]
      .concat(all('SELECT * FROM attendance WHERE school_id=? ORDER BY date, student_id', sid).map(a => [a.date, a.student_id, nameOf[a.student_id] || '', a.arr || '', a.dep || '', a.status || '', a.notice || '', a.edited || ''])) });

    const scoreRows = [['Term', 'Class', 'Subject', 'Sheet status', 'Teacher', 'Admission number', 'Student', 'Marks', 'CA', 'Exam', 'Total', 'Rating', 'Remark']];
    const sheetsOf = all('SELECT * FROM sheets WHERE school_id=? ORDER BY term_id, class_name, subject', sid);
    sheetsOf.forEach(sh => {
      const scheme = schemeOf(sh);
      all('SELECT * FROM scores WHERE sheet_id=? ORDER BY student_id', sh.id).forEach(r => {
        const p = partsOf(r), x = splitScore(scheme, p);
        const marks = r.rating ? '' : scheme.map(c => `${c.label} ${p[c.key] ?? '-'}/${c.max}`).join(', ');
        scoreRows.push([termOf[sh.term_id] || '', sh.class_name, sh.subject, sh.status, userName[sh.teacher_id] || '', r.student_id, nameOf[r.student_id] || '',
          marks, x.any ? x.ca : '', x.any ? x.exam : '', x.any ? x.ca + x.exam : '', r.rating || '', r.remark || '']);
      });
    });
    sheets.push({ name: 'Scores', rows: scoreRows });
    sheets.push({ name: 'Earlier results', rows: [['Term', 'Class', 'Subject', 'Admission number', 'Student', 'CA', 'Exam', 'Remark']]
      .concat(all('SELECT p.* FROM past_results p JOIN students s ON s.id=p.student_id WHERE s.school_id=? ORDER BY p.term, p.class_name', sid)
        .map(p => [p.term, p.class_name, p.subject, p.student_id, nameOf[p.student_id] || '', p.ca, p.exam, p.remark || ''])) });
    sheets.push({ name: 'Report card comments', rows: [['Term', 'Admission number', 'Student', 'Form teacher', 'Principal / head teacher', 'Updated']]
      .concat(all('SELECT * FROM report_comments WHERE school_id=? ORDER BY term, student_id', sid).map(c => [c.term, c.student_id, nameOf[c.student_id] || '', c.teacher_comment || '', c.principal_comment || '', c.updated || ''])) });
    sheets.push({ name: 'Promotions', rows: [['Session', 'Admission number', 'Student', 'From', 'To', 'Decision', 'When']]
      .concat(all('SELECT * FROM promotions WHERE school_id=? ORDER BY id', sid).map(p => [p.session, p.student_id, nameOf[p.student_id] || '', p.from_class, p.to_class || '', p.decision, p.at])) });

    const pk = all('SELECT * FROM pickup_people WHERE school_id=? ORDER BY student_id, id', sid);
    sheets.push({ name: 'Pick-up people', rows: [['Admission number', 'Student', 'Name', 'Relationship', 'Phone', 'Type', 'Valid on', 'Card code', 'Added by', 'Added', 'Removed', 'Photo file']]
      .concat(pk.map(p => {
        const photo = p.photo ? `photos/pickup/${safeName(p.student_id)}-${safeName(p.name)}` : '';
        if (photo) photos.push([photo, p.photo]);
        return [p.student_id, nameOf[p.student_id] || '', p.name || '', p.rel || '', p.phone || '', p.kind === 'blocked' ? 'Do not release' : p.valid_on ? 'One day only' : 'Approved',
          p.valid_on || '', p.code || '', p.added_by || '', p.created || '', p.removed || '', photo ? photo + '.(jpg/png)' : ''];
      })) });
    sheets.push({ name: 'Pick-ups', rows: [['Date', 'Time', 'Admission number', 'Student', 'Collected by', 'Relationship', 'How', 'Note', 'Released by']]
      .concat(all('SELECT * FROM pickups WHERE school_id=? ORDER BY at', sid).map(p => [p.date, String(p.at || '').slice(11, 16), p.student_id, nameOf[p.student_id] || '',
        p.person_name || '', p.rel || '', p.method || '', p.note || '', userName[p.by_user] || ''])) });
    sheets.push({ name: 'ID cards', rows: [['Admission number', 'Student', 'Status', 'Version', 'Issued']]
      .concat(all('SELECT c.* FROM cards c JOIN students s ON s.id=c.student_id WHERE s.school_id=? ORDER BY c.student_id', sid).map(c => [c.student_id, nameOf[c.student_id] || '', c.status, c.ver, c.issued || ''])) });

    const exams = all('SELECT * FROM exams WHERE school_id=? ORDER BY id', sid);
    sheets.push({ name: 'CBT exams', rows: [['Title', 'Class', 'Subject', 'Teacher', 'Starts', 'Ends', 'Minutes', 'Status', 'Results released']]
      .concat(exams.map(e => [e.title, e.class_name, e.subject, userName[e.teacher_id] || '', e.starts || '', e.ends || '', e.mins, e.status || '', yesNo(e.released)])) });
    const examTitle = Object.fromEntries(exams.map(e => [e.id, e.title]));
    sheets.push({ name: 'CBT results', rows: [['Exam', 'Admission number', 'Student', 'Status', 'Started', 'Submitted', 'Objective', 'Objective max', 'Theory', 'Theory max', 'Tab-switch warnings']]
      .concat(all('SELECT a.* FROM attempts a JOIN exams e ON e.id=a.exam_id WHERE e.school_id=? ORDER BY a.exam_id, a.student_id', sid)
        .map(a => [examTitle[a.exam_id] || '', a.student_id, nameOf[a.student_id] || '', a.status || '', a.started || '', a.submitted || '', a.objective ?? '', a.objective_max ?? '', a.theory ?? '', a.theory_max ?? '', a.warns ?? ''])) });
    sheets.push({ name: 'CBT question bank', rows: [['Subject', 'Topic', 'Type', 'Question', 'Options', 'Answer']]
      .concat(all('SELECT * FROM questions WHERE school_id=? ORDER BY subject, id', sid).map(q => {
        const o = J(q.options, null);
        return [q.subject, q.topic || '', q.type, q.text, Array.isArray(o) ? o.join(' | ') : (q.options || ''), Array.isArray(J(q.answer, null)) ? J(q.answer).join(', ') : (q.answer ?? '')];
      })) });
    sheets.push({ name: 'Messages to parents', rows: [['Sent', 'Admission number', 'Student', 'Kind', 'Message', 'Channels', 'Status']]
      .concat(all('SELECT * FROM notifications WHERE school_id=? ORDER BY id', sid).map(n => [n.created, n.student_id || '', nameOf[n.student_id] || '', n.kind || '', n.body || '', n.channels || '', n.status || ''])) });
    sheets.push({ name: 'Invoices', rows: [['Invoice', 'Term', 'Students', 'Amount (NGN)', 'Due', 'Status', 'Paid', 'Paid via', 'Created']]
      .concat(all('SELECT * FROM invoices WHERE school_id=? ORDER BY id', sid).map(i => [i.id, i.term || '', i.students ?? '', i.amount, i.due || '', i.status, i.paid_at || '', i.paid_via || '', i.created || ''])) });
    sheets.push({ name: 'Payments', rows: [['Reference', 'Invoice', 'Amount (NGN)', 'Provider', 'Status', 'Paid', 'Channel']]
      .concat(all('SELECT * FROM payments WHERE school_id=? ORDER BY created', sid).map(p => [p.reference, p.invoice_id, p.amount, p.provider || '', p.status || '', p.paid_at || '', p.channel || ''])) });
    sheets.push({ name: 'Support chat', rows: [['Conversation', 'Status', 'From', 'Message', 'Sent']]
      .concat(all('SELECT t.subject, t.status, m.author, m.side, m.body, m.created FROM support_messages m JOIN support_tickets t ON t.id=m.ticket_id WHERE t.school_id=? ORDER BY t.id, m.id', sid)
        .map(m => [m.subject, m.status, m.author || m.side, m.body || '', m.created])) });
    sheets.push({ name: 'Activity log', rows: [['When', 'Who', 'What']].concat(all('SELECT * FROM audit WHERE school_id=? ORDER BY id', sid).map(a => [a.at, a.who, a.msg])) });

    const file = tmpFile('.zip'), z = await zipToFile(file);
    try {
      await z.add('README.txt', [
        `${sc.name}: all school data exported from SIS on ${new Date().toUTCString()}.`, '',
        `${slug(sc.name)}-data.xlsx  - every record, one sheet per kind, Students first (then attendance, scores, report comments, pick-up, CBT, invoices...).`,
        '  The Students sheet is first and uses the same columns as the SIS Excel student import, so this file can be imported again as it is.',
        'photos/students/  - student photos, named by admission number.',
        'photos/pickup/    - photos of adults approved to collect children.',
        'logo/             - the school logo.', '',
        'This file contains personal information about children and families. Keep it private and delete copies you no longer need.'
      ].join('\r\n'));
      await z.add(`${slug(sc.name)}-data.xlsx`, await xlsx(sheets), { compress: false });
      for (const [name, url] of photos) { const p = photoBytes(url); if (p) await z.add(`${name}.${p.ext}`, p.buf, { compress: false }); }
      await z.close();
    } catch (e) { await z.abort(); throw e; }
    audit(user, `Exported all school data (${students.length} student${students.length === 1 ? '' : 's'})`, sid);
    return { __download: { path: file, name: `${slug(sc.name)}-sis-data-${stamp()}.zip`, type: 'application/zip', temp: true } };
  }

  route('GET', '/api/export/school', ADMIN, ({ user }) => exportSchool(user.school_id, user));
  route('GET', '/api/super/schools/:id/export', SUPER, ({ user, params }) => exportSchool(+params.id, user));

  /* ---------------- backups ---------------- */
  const listBackups = () => {
    if (!fs.existsSync(BACKUP_DIR)) return [];
    return fs.readdirSync(BACKUP_DIR).filter(n => NIGHTLY_RE.test(n)).sort().reverse()
      .map(n => { const st = fs.statSync(path.join(BACKUP_DIR, n)); return { name: n, size: st.size, at: st.mtime.toISOString() }; });
  };
  // a consistent copy of the live database (safe while SIS is running)
  const copyDatabase = file => run('VACUUM INTO ?', file);

  function nightly(force) {
    try {
      const d = new Date(), file = path.join(BACKUP_DIR, `sis-${ymd(d)}.db`);
      if (!force && (d.getHours() < 2 || fs.existsSync(file))) return null;
      fs.mkdirSync(BACKUP_DIR, { recursive: true });
      const tmp = file + '.part';
      fs.rmSync(tmp, { force: true });
      copyDatabase(tmp);
      fs.renameSync(tmp, file);
      listBackups().slice(KEEP_NIGHTLY).forEach(b => fs.rmSync(path.join(BACKUP_DIR, b.name), { force: true }));
      console.log(`Backup saved: ${file}`);
      return file;
    } catch (e) { console.error('Nightly backup failed:', e.message); return null; }
  }
  if (enabled) { setTimeout(() => nightly(false), 30000).unref(); setInterval(() => nightly(false), 10 * 60000).unref(); }

  route('GET', '/api/super/backups', SUPER, () => ({ enabled, keep: KEEP_NIGHTLY, backups: listBackups() }));
  route('GET', '/api/super/backups/file', SUPER, ({ user, query }) => {
    const name = String(query.name || '');
    if (!NIGHTLY_RE.test(name) || !fs.existsSync(path.join(BACKUP_DIR, name))) fail(404, 'Backup not found.');
    audit(user, `Downloaded nightly backup ${name}`, null);
    return { __download: { path: path.join(BACKUP_DIR, name), name, type: 'application/octet-stream' } };
  });
  route('POST', '/api/super/backups/now', SUPER, ({ user }) => {
    const file = nightly(true);
    if (!file) fail(500, 'The backup could not be saved. Check the server logs.');
    audit(user, `Saved a backup now (${path.basename(file)})`, null);
    return { ok: true, backups: listBackups() };
  });
  // Full backup: the whole database plus every uploaded photo, as one ZIP in a temporary file
  async function buildFullBackup() {
    const dbCopy = tmpFile('.db'), file = tmpFile('.zip');
    copyDatabase(dbCopy);
    const z = await zipToFile(file);
    try {
      await z.add('README.txt', [
        `SIS full backup, ${new Date().toUTCString()}.`, '',
        'sis.db    - the whole database (all schools).',
        'uploads/  - every uploaded photo and logo.', '',
        'To restore: stop SIS, put sis.db where SIS_DB points (e.g. /data/sis.db) and the uploads folder next to it (/data/uploads), then start SIS again.',
        'This file contains personal information about children and families. Keep it private.'
      ].join('\r\n'));
      await z.add('sis.db', await fsp.readFile(dbCopy));
      for (const kind of fs.existsSync(storage.ROOT) ? fs.readdirSync(storage.ROOT) : []) {
        const dir = path.join(storage.ROOT, kind);
        if (!fs.statSync(dir).isDirectory()) continue;
        for (const f of fs.readdirSync(dir)) await z.add(`uploads/${kind}/${f}`, await fsp.readFile(path.join(dir, f)), { compress: false });
      }
      await z.close();
    } catch (e) { await z.abort(); await fsp.rm(file, { force: true }); throw e; } finally { await fsp.rm(dbCopy, { force: true }); }
    return { path: file, name: `sis-full-backup-${stamp()}.zip` };
  }
  route('GET', '/api/super/backups/full', SUPER, async ({ user }) => {
    const zip = await buildFullBackup();
    audit(user, 'Downloaded a full backup', null);
    return { __download: { path: zip.path, name: zip.name, type: 'application/zip', temp: true } };
  });

  return { nightly, listBackups, buildFullBackup, BACKUP_DIR };
};
