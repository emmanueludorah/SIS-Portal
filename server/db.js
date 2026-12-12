'use strict';
/* SQLite schema + first-run seed (uses Node's built-in node:sqlite, no npm packages). */
const { DatabaseSync } = require('node:sqlite');
const crypto = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');

const DB_FILE = process.env.SIS_DB || path.join(__dirname, '..', 'data', 'sis.db');
fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
// Public demo site (DEMO_SITE=1): start from fresh sample data every time the server starts
if (process.env.DEMO_SITE === '1') ['', '-wal', '-shm'].forEach(x => { try { fs.unlinkSync(DB_FILE + x); } catch { /* not there */ } });
const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;');

const one = (sql, ...a) => db.prepare(sql).get(...a);
const all = (sql, ...a) => db.prepare(sql).all(...a);
const run = (sql, ...a) => db.prepare(sql).run(...a);
function tx(fn) { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } }

/* ---------- password hashing (scrypt) ---------- */
function hashPw(pw) { const salt = crypto.randomBytes(16).toString('hex'); return 'scrypt$' + salt + '$' + crypto.scryptSync(pw, salt, 64).toString('hex'); }
function checkPw(pw, stored) {
  if (!stored || !stored.startsWith('scrypt$')) return false;
  const [, salt, hex] = stored.split('$'); const a = Buffer.from(hex, 'hex'), b = crypto.scryptSync(String(pw), salt, 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/* ---------- local date helpers ---------- */
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const hhmm = d => pad(d.getHours()) + ':' + pad(d.getMinutes());

const EARLY_CHILDHOOD = ['Literacy & Phonics', 'Numeracy', 'Rhymes & Songs', 'Creative Arts & Colouring', 'Pre-Science & Health Habits', 'Social Habits', 'Handwriting & Motor Skills'];
const PRIMARY = ['English Language', 'Mathematics', 'Basic Science & Technology', 'Social Studies', 'Civic Education', 'Christian Religious Studies', 'Islamic Studies', 'Quantitative Reasoning', 'Verbal Reasoning', 'Computer Studies', 'Agricultural Science', 'Creative Arts'];
const JUNIOR = [
  'English Studies', 'Mathematics', 'Intermediate Science',
  'Physical and Health Education', 'Digital Technologies', 'Nigerian History',
  'Social and Citizenship Studies', 'Cultural and Creative Arts (CCA)',
  'Business Studies', 'Christian Religious Studies (CRS)', 'Islamic Studies',
  'Nigerian Language (Hausa, Igbo or Yoruba)', 'French', 'Trade Subject'
];
const SS_COMMON = ['English Language', 'General Mathematics', 'Digital Technologies', 'Citizenship and Heritage Studies', 'Trade Subject'];
const SS_SCIENCE = [
  'English Language', 'General Mathematics', 'Biology', 'Chemistry', 'Physics',
  'Agricultural Science', 'Further Mathematics', 'Geography', 'Technical Drawing',
  'Foods and Nutrition', 'Physical Education', 'Health Education',
  'Digital Technologies', 'Citizenship and Heritage Studies', 'Trade Subject'
];
const SS_ARTS = [
  'English Language', 'General Mathematics', 'Literature in English', 'Government',
  'Christian Religious Studies', 'Islamic Studies', 'Nigerian History', 'French',
  'Arabic', 'Igbo Language', 'Yoruba Language', 'Hausa Language', 'Visual Arts',
  'Music', 'Home Management', 'Catering Craft', 'Digital Technologies',
  'Citizenship and Heritage Studies', 'Trade Subject'
];
const SS_COMMERCIAL = [
  'English Language', 'General Mathematics', 'Financial Accounting', 'Commerce',
  'Economics', 'Marketing', 'Government', 'Geography', 'Literature in English',
  'Digital Technologies', 'Citizenship and Heritage Studies', 'Trade Subject'
];
const SENIOR = [...new Set([...SS_SCIENCE, ...SS_ARTS, ...SS_COMMERCIAL])];
const DEPARTMENTS = { Science: SS_SCIENCE, Arts: SS_ARTS, Commercial: SS_COMMERCIAL };
const ssDeptOf = (cls, dept) => {
  const d = String(dept || '').trim().toLowerCase();
  const c = String(cls || '').toLowerCase();
  if (d === 'science' || c.includes('science')) return 'Science';
  if (d === 'arts' || d.includes('arts') || d.includes('humanities')) return 'Arts';
  if (d === 'commercial' || c.includes('commercial') || c.includes('business')) return 'Commercial';
  return '';
};
const subjectsOf = (c, dept) => {
  if (/^(Creche|KG|Nursery)/i.test(c)) return EARLY_CHILDHOOD;
  if (/^(Primary|Grade)/i.test(c)) return PRIMARY; // some schools call primary classes "Grade 1–6"
  if (/^SS/i.test(c)) {
    const resolved = ssDeptOf(c, dept);
    return resolved ? DEPARTMENTS[resolved] : SENIOR;
  }
  return JUNIOR;
};
const PLANS = [['Basic', 900, 'Records, Excel import, results and report cards'], ['Standard', 2000, 'Basic + gate attendance, parent app and alerts, CBT'], ['Premium', 2500, 'Standard + safe pick-up, priority support']];
// Paid features and the lowest plan that includes them. Everything not listed here is in every plan.
const FEATURES = {
  gate: ['Standard', 'QR ID cards and gate scanner'],
  alerts: ['Standard', 'Parent alerts'],
  cbt: ['Standard', 'CBT exams'],
  parentLinks: ['Standard', 'Parent profile links'],
  parentApp: ['Standard', 'Parent app with free alerts'],
  pickup: ['Premium', 'Safe pick-up'],
  priority: ['Premium', 'Priority support']
};
const PLAN_RANK = { Basic: 0, Standard: 1, Premium: 2 };
const featuresOf = plan => Object.keys(FEATURES).filter(k => (PLAN_RANK[plan] ?? 1) >= PLAN_RANK[FEATURES[k][0]]);
// How each subject's 100 marks are split. Schools can change this in Results → Grading setup.
// The keys match the original score columns, so older score sheets keep reading correctly.
const DEFAULT_ASSESSMENT = [
  { key: 'ca1', label: 'CA 1', max: 10 }, { key: 'ca2', label: 'CA 2', max: 10 }, { key: 'test', label: 'Test', max: 20 },
  { key: 'assign', label: 'Assignment', max: 10 }, { key: 'exam', label: 'Exam', max: 50, exam: true }
];
const DEFAULT_SETTINGS = {
  arrOpen: '06:30', lateAfter: '08:30', arrClose: '12:00', depOpen: '13:00',
  requireBirthCert: false,
  notify: { sms: true, email: true, arrival: true, late: true, departure: true, absent: true },
  // how each alert reaches parents; departure is email-only by default to keep SMS costs down
  channels: {
    arrival: { sms: true, email: true }, late: { sms: true, email: true }, absent: { sms: true, email: true },
    departure: { sms: false, email: true }, collected: { sms: true, email: true }
  },
  templates: {
    arrival: 'Dear parent, {student} arrived at {school} at {time}.',
    late: 'Dear parent, {student} arrived late at {school} at {time}.',
    departure: 'Dear parent, {student} left {school} at {time}.',
    absent: 'Dear parent, {student} has not arrived at {school} today. Please contact the school.'
  },
  cbtPrimary: false, // CBT for Primary 2–6 as well as JSS/SS
  earlyReports: true, // report cards (skill ratings) for Creche, Nursery and KG
  grades: [['A', 70, 'Excellent'], ['B', 60, 'Very good'], ['C', 50, 'Good'], ['D', 45, 'Fair'], ['E', 40, 'Pass'], ['F', 0, 'Fail']],
  assessment: DEFAULT_ASSESSMENT
};

db.exec(`
CREATE TABLE IF NOT EXISTS schools(id INTEGER PRIMARY KEY, name TEXT NOT NULL, short TEXT, city TEXT, plan TEXT NOT NULL DEFAULT 'Standard', status TEXT NOT NULL DEFAULT 'Trial',
  motto TEXT, email TEXT, phone TEXT, address TEXT, settings TEXT NOT NULL DEFAULT '{}', created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, school_id INTEGER REFERENCES schools(id), name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, role TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Invited', pw_hash TEXT, fails INTEGER NOT NULL DEFAULT 0, locked_until TEXT, last_login TEXT, student_id TEXT, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, created TEXT NOT NULL, last_seen TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tokens(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, expires TEXT NOT NULL, used INTEGER NOT NULL DEFAULT 0, by_user INTEGER);
CREATE TABLE IF NOT EXISTS terms(id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL REFERENCES schools(id), session TEXT NOT NULL, name TEXT NOT NULL, starts TEXT, ends TEXT, status TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS classes(id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL REFERENCES schools(id), name TEXT NOT NULL, form_teacher_id INTEGER REFERENCES users(id), UNIQUE(school_id, name));
CREATE TABLE IF NOT EXISTS assignments(school_id INTEGER NOT NULL, class_name TEXT NOT NULL, subject TEXT NOT NULL, teacher_id INTEGER REFERENCES users(id), PRIMARY KEY(school_id, class_name, subject));
CREATE TABLE IF NOT EXISTS students(id TEXT PRIMARY KEY, school_id INTEGER NOT NULL REFERENCES schools(id), name TEXT NOT NULL, class_name TEXT NOT NULL, gender TEXT, dob TEXT, enrolled TEXT, status TEXT NOT NULL DEFAULT 'Active');
CREATE TABLE IF NOT EXISTS guardians(student_id TEXT PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE, name TEXT, phone TEXT, email TEXT, rel TEXT);
CREATE TABLE IF NOT EXISTS cards(student_id TEXT PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE, status TEXT NOT NULL, ver INTEGER NOT NULL DEFAULT 1, issued TEXT);
CREATE TABLE IF NOT EXISTS attendance(student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE, school_id INTEGER NOT NULL, date TEXT NOT NULL, arr TEXT, dep TEXT, status TEXT NOT NULL,
  notice TEXT, edited INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(student_id, date));
CREATE TABLE IF NOT EXISTS scans(id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL, student_id TEXT, code TEXT, mode TEXT, at TEXT NOT NULL, result TEXT NOT NULL, by_user INTEGER);
CREATE TABLE IF NOT EXISTS notifications(id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL, student_id TEXT, kind TEXT NOT NULL, created TEXT NOT NULL, status TEXT NOT NULL, body TEXT, channels TEXT, error TEXT, attempts INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS outbox(id INTEGER PRIMARY KEY, created TEXT NOT NULL, channel TEXT NOT NULL, to_addr TEXT NOT NULL, subject TEXT, body TEXT NOT NULL, status TEXT NOT NULL, notification_id INTEGER, error TEXT);
CREATE TABLE IF NOT EXISTS exceptions(id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL, at TEXT NOT NULL, type TEXT NOT NULL, detail TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Open');
CREATE TABLE IF NOT EXISTS sheets(id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL, term_id INTEGER NOT NULL REFERENCES terms(id), class_name TEXT NOT NULL, subject TEXT NOT NULL, teacher_id INTEGER REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'Draft', submitted TEXT, comment TEXT, UNIQUE(term_id, class_name, subject));
CREATE TABLE IF NOT EXISTS scores(sheet_id INTEGER NOT NULL REFERENCES sheets(id) ON DELETE CASCADE, student_id TEXT NOT NULL, ca1 REAL, ca2 REAL, test REAL, assign REAL, exam REAL, remark TEXT, PRIMARY KEY(sheet_id, student_id));
CREATE TABLE IF NOT EXISTS past_results(student_id TEXT NOT NULL, term TEXT NOT NULL, class_name TEXT, subject TEXT NOT NULL, ca REAL NOT NULL, exam REAL NOT NULL, remark TEXT, PRIMARY KEY(student_id, term, subject));
CREATE TABLE IF NOT EXISTS questions(id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL, subject TEXT NOT NULL, topic TEXT, type TEXT NOT NULL, text TEXT NOT NULL, options TEXT, answer INTEGER, created_by INTEGER);
CREATE TABLE IF NOT EXISTS exams(id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL, title TEXT NOT NULL, class_name TEXT NOT NULL, subject TEXT NOT NULL, teacher_id INTEGER REFERENCES users(id),
  starts TEXT, ends TEXT, mins INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'Draft', released INTEGER NOT NULL DEFAULT 0, settings TEXT NOT NULL DEFAULT '{}', instructions TEXT, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS exam_questions(exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE, pos INTEGER NOT NULL, question_id INTEGER NOT NULL REFERENCES questions(id), PRIMARY KEY(exam_id, question_id));
CREATE TABLE IF NOT EXISTS attempts(id INTEGER PRIMARY KEY, exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE, student_id TEXT NOT NULL, status TEXT NOT NULL, started TEXT NOT NULL, deadline TEXT NOT NULL,
  last_seen TEXT, submitted TEXT, qorder TEXT NOT NULL, perms TEXT NOT NULL, answers TEXT NOT NULL DEFAULT '{}', flags TEXT NOT NULL DEFAULT '[]', furthest INTEGER NOT NULL DEFAULT 0, warns INTEGER NOT NULL DEFAULT 0,
  auto INTEGER NOT NULL DEFAULT 0, objective INTEGER, objective_max INTEGER, theory REAL, theory_max INTEGER, ref TEXT, UNIQUE(exam_id, student_id));
-- how a teacher settled a question after students sat the exam (one row per exam and question)
CREATE TABLE IF NOT EXISTS exam_fixes(exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE, question_id INTEGER NOT NULL, action TEXT NOT NULL, answers TEXT,
  note TEXT, by_name TEXT, at TEXT NOT NULL, old_answer INTEGER, bank INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(exam_id, question_id));
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, at TEXT NOT NULL, who TEXT NOT NULL, school_id INTEGER, school TEXT, msg TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS invoices(id TEXT PRIMARY KEY, school_id INTEGER NOT NULL REFERENCES schools(id), amount INTEGER NOT NULL, due TEXT NOT NULL, status TEXT NOT NULL, term TEXT);
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL REFERENCES schools(id), title TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'General',
  event_date TEXT NOT NULL, start_time TEXT, end_time TEXT, location TEXT, description TEXT NOT NULL DEFAULT '', audience TEXT NOT NULL DEFAULT 'All',
  created_by INTEGER REFERENCES users(id), created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS daily_jobs(school_id INTEGER NOT NULL, date TEXT NOT NULL, job TEXT NOT NULL, PRIMARY KEY(school_id, date, job));
CREATE INDEX IF NOT EXISTS ix_att_school_date ON attendance(school_id, date);
CREATE INDEX IF NOT EXISTS ix_notif_school ON notifications(school_id, created);
CREATE INDEX IF NOT EXISTS ix_audit_at ON audit(at);
CREATE INDEX IF NOT EXISTS ix_events_school ON events(school_id, event_date);
CREATE INDEX IF NOT EXISTS ix_students_school ON students(school_id, status, class_name);
CREATE INDEX IF NOT EXISTS ix_users_school ON users(school_id, role);
CREATE INDEX IF NOT EXISTS ix_invoices_school ON invoices(school_id, status);
CREATE INDEX IF NOT EXISTS ix_audit_school ON audit(school_id, at);
CREATE INDEX IF NOT EXISTS ix_scans_school ON scans(school_id, at);
`);

function ensureCols(table, cols) {
  const have = new Set(all(`PRAGMA table_info(${table})`).map(r => r.name));
  cols.forEach(([name, type]) => {
    if (!have.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
  });
}
ensureCols('students', [
  ['first_name', 'TEXT'], ['middle_name', 'TEXT'], ['surname', 'TEXT'], ['photo', 'TEXT'],
  ['nationality', 'TEXT'], ['state_origin', 'TEXT'], ['lga', 'TEXT'], ['address', 'TEXT'],
  ['admission_type', 'TEXT'], ['session', 'TEXT'], ['term', 'TEXT'], ['section', 'TEXT'],
  ['arm', 'TEXT'], ['boarding', 'TEXT'], ['prev_school', 'TEXT'],
  ['medical', 'TEXT'], ['documents', 'TEXT'], ['confirmation', 'TEXT']
]);
ensureCols('guardians', [
  ['alt_phone', 'TEXT'], ['occupation', 'TEXT'], ['address', 'TEXT'],
  ['emerg_name', 'TEXT'], ['emerg_phone', 'TEXT']
]);
ensureCols('users', [
  ['auth_provider', "TEXT NOT NULL DEFAULT 'email'"],
  ['events_seen_at', 'TEXT']
]);
// two-step verification (authenticator app): secret, on/off, last used time step (no replays), recovery code hashes
ensureCols('users', [['totp_secret', 'TEXT'], ['totp_on', 'INTEGER NOT NULL DEFAULT 0'], ['totp_last', 'INTEGER NOT NULL DEFAULT 0'], ['totp_recovery', 'TEXT']]);
ensureCols('schools', [
  ['logo', 'TEXT']
]);
ensureCols('classes', [
  ['department', 'TEXT']
]);
ensureCols('exams', [
  ['kind', "TEXT NOT NULL DEFAULT 'Exam'"]
]);

/* ---------- billing ---------- */
db.exec(`
CREATE TABLE IF NOT EXISTS invoice_items(id INTEGER PRIMARY KEY, invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE, term_id INTEGER, student_id TEXT,
  student_name TEXT, kind TEXT NOT NULL, unit INTEGER NOT NULL, amount INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS invoice_reminders(invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE, offset_days INTEGER NOT NULL, sent TEXT NOT NULL, skipped INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(invoice_id, offset_days));
CREATE TABLE IF NOT EXISTS payments(reference TEXT PRIMARY KEY, invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE, school_id INTEGER NOT NULL, amount INTEGER NOT NULL,
  provider TEXT NOT NULL, status TEXT NOT NULL, created TEXT NOT NULL, paid_at TEXT, channel TEXT, error TEXT);
CREATE TABLE IF NOT EXISTS platform_settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_items_invoice ON invoice_items(invoice_id);
CREATE INDEX IF NOT EXISTS ix_items_term ON invoice_items(term_id, student_id);
`);
ensureCols('payments', [['receipt', 'TEXT'], ['payer', 'TEXT'], ['sent_on', 'TEXT'], ['note', 'TEXT'], ['reviewed_by', 'TEXT'], ['reviewed_at', 'TEXT'], ['reason', 'TEXT']]); // bank transfer receipts
ensureCols('invoices', [
  ['term_id', 'INTEGER'], ['created', 'TEXT'], ['students', 'INTEGER'], ['paid_at', 'TEXT'], ['paid_via', 'TEXT']
]);
// billing_term_id = the term in which the student first became Active (used to bill students added after an invoice)
ensureCols('students', [['billing_term_id', 'INTEGER']]);
// why a school is suspended: 'billing' (automatic, unpaid invoice) or 'manual' (Super Admin)
ensureCols('schools', [['suspended_reason', 'TEXT']]);
// pricing: 'term' = one invoice per term, 'session' = one invoice for the rest of the session (discounted)
ensureCols('schools', [['billing_cycle', "TEXT NOT NULL DEFAULT 'term'"]]);
ensureCols('invoices', [['cycle', 'TEXT'], ['gross', 'INTEGER'], ['discounts', 'TEXT'], ['covers', 'TEXT']]);
// free trial: last day of the trial (YYYY-MM-DD); invoices.source='trial' marks the first invoice made when a trial ends
ensureCols('schools', [['trial_ends', 'TEXT']]);
ensureCols('invoices', [['source', 'TEXT']]);
// plan upgrade during a billed term: invoices.source='upgrade', the plan it switches to once paid, and its invoice lines
ensureCols('invoices', [['upgrade_to', 'TEXT'], ['upgrade_lines', 'TEXT']]);
// early years (Creche, Nursery, KG): a skill rating per subject instead of numeric scores
ensureCols('scores', [['rating', 'TEXT']]);
// school-defined score setup: marks per part are kept as JSON, and each sheet keeps the setup it was marked with
ensureCols('scores', [['parts', 'TEXT']]);
ensureCols('sheets', [['scheme', 'TEXT']]);
db.exec('CREATE TABLE IF NOT EXISTS trial_notices(school_id INTEGER NOT NULL, kind TEXT NOT NULL, sent TEXT NOT NULL, PRIMARY KEY(school_id, kind))');
// link older invoices to their term so a term is never billed twice
run(`UPDATE invoices SET term_id=(SELECT t.id FROM terms t WHERE t.school_id=invoices.school_id AND t.name || ', ' || t.session = invoices.term)
  WHERE term_id IS NULL AND term IS NOT NULL`);

// One-time curriculum sync for pre-existing local databases missing the revised subjects
if (one('SELECT COUNT(*) n FROM schools').n && !one("SELECT 1 FROM assignments WHERE subject='Digital Technologies'")) {
  all("SELECT school_id, name, department FROM classes WHERE name LIKE 'JSS%' OR name LIKE 'SS%'").forEach(c => {
    subjectsOf(c.name, c.department).forEach(sj => {
      run('INSERT OR IGNORE INTO assignments(school_id,class_name,subject,teacher_id) VALUES(?,?,?,NULL)', c.school_id, c.name, sj);
    });
  });
}

/* ---------- seed ---------- */
function seed() {
  if (one('SELECT COUNT(*) n FROM schools').n) return false;
  const now = new Date(), iso = d => d.toISOString(), PW = hashPw('demo1234');
  const daysAgo = n => { const d = new Date(now); d.setDate(d.getDate() - n); return d; };
  const at = (d, h, m) => { const x = new Date(d); x.setHours(h, m, 0, 0); return x; };
  let rnd = 20261126; const rand = () => { rnd = (rnd * 1103515245 + 12345) >>> 0; return (rnd >>> 8) / 16777216; };
  const ri = (a, b) => a + Math.floor(rand() * (b - a + 1));

  tx(() => {
    const schools = [
      ['Greenfield Secondary School', 'Greenfield', 'Lagos', 'Standard', 'Active', 'admin@greenfield.sch'],
      ['Kings Crest College', 'Kings Crest', 'Abuja', 'Premium', 'Active', 'admin@kingscrest.sch'],
      ["St. Mary's Girls Academy", 'St. Mary', 'Ibadan', 'Standard', 'Active', 'admin@stmarys.sch'],
      ['Bright Future Primary', 'Bright Future', 'Kano', 'Basic', 'Trial', 'head@brightfuture.sch'],
      ['Hillside International', 'Hillside', 'Port Harcourt', 'Premium', 'Suspended', 'admin@hillside.sch'],
      ['Unity High School', 'Unity', 'Enugu', 'Standard', 'Active', 'admin@unity.sch']
    ];
    schools.forEach((s, i) => run(`INSERT INTO schools(id,name,short,city,plan,status,motto,email,phone,address,settings,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
      i + 1, s[0], s[1], s[2], s[3], s[4], i === 0 ? 'Knowledge and character' : '', i === 0 ? 'info@greenfield.sch' : '', i === 0 ? '08031230000' : '', i === 0 ? '12 School Road, Ikeja, Lagos' : '',
      JSON.stringify(DEFAULT_SETTINGS), iso(daysAgo(400 - i * 30))));
    for (let sid = 1; sid <= schools.length; sid++) {
      [['Term 1', '2026-09-07', '2026-12-18', 'Active'], ['Term 2', '2027-01-11', '2027-03-26', 'Scheduled'], ['Term 3', '2027-04-19', '2027-07-23', 'Scheduled']]
        .forEach(t => run('INSERT INTO terms(school_id,session,name,starts,ends,status) VALUES(?,?,?,?,?,?)', sid, '2026/2027', t[0], t[1], t[2], t[3]));
    }
    const U = {}; // email -> id
    const addUser = (school, name, email, role, status, last, studentId) => {
      const r = run('INSERT INTO users(school_id,name,email,role,status,pw_hash,last_login,student_id,created) VALUES(?,?,?,?,?,?,?,?,?)',
        school, name, email, role, status, status === 'Invited' ? null : PW, last ? iso(last) : null, studentId || null, iso(daysAgo(200)));
      return (U[email] = Number(r.lastInsertRowid));
    };
    addUser(null, 'Dr. Ngozi Okoro', 'super@sis.app', 'super', 'Active', daysAgo(0));
    addUser(1, 'Mr. Tunde Bello', 'admin@greenfield.sch', 'admin', 'Active', daysAgo(0));
    addUser(1, 'Mrs. Folake Adeyemi', 'teacher@greenfield.sch', 'teacher', 'Active', daysAgo(0));
    addUser(1, 'Mr. Chinedu Okafor', 'c.okafor@greenfield.sch', 'teacher', 'Active', daysAgo(1));
    addUser(1, 'Mrs. Aisha Bello', 'a.bello@greenfield.sch', 'teacher', 'Active', daysAgo(2));
    addUser(1, 'Mr. Danjuma Musa', 'd.musa@greenfield.sch', 'teacher', 'Invited');
    addUser(1, 'Mr. Segun Ojo', 'gate@greenfield.sch', 'gate', 'Active', daysAgo(0));
    addUser(1, 'Mrs. Kemi Former', 'former@greenfield.sch', 'teacher', 'Suspended', daysAgo(90));
    [['Mr. Emeka Obi', 'eobi'], ['Mrs. Ruth Eze', 'reze'], ['Mr. Ibrahim Sani', 'isani'], ['Mr. Kunle Ajayi', 'kajayi'], ['Ms. Ada Nwosu', 'anwosu'], ['Mrs. Zainab Lawal', 'zlawal'], ['Mr. Peter Okon', 'pokon'],
      ['Mrs. Grace Ibe', 'gibe'], ['Mr. Samuel Dada', 'sdada'], ['Ms. Hadiza Umar', 'humar'], ['Mr. Tayo Bankole', 'tbankole'], ['Mrs. Joy Chukwu', 'jchukwu'], ['Mr. Femi Coker', 'fcoker']]
      .forEach(t => addUser(1, t[0], t[1] + '@greenfield.sch', 'teacher', 'Active', daysAgo(ri(0, 6))));
    addUser(2, 'Mrs. Hauwa Garba', 'admin@kingscrest.sch', 'admin', 'Active', daysAgo(1));
    addUser(3, 'Mrs. Bisi Coker', 'admin@stmarys.sch', 'admin', 'Active', daysAgo(3));
    addUser(4, 'Mr. Emeka Obi', 'head@brightfuture.sch', 'admin', 'Invited');
    addUser(5, 'Ms. Sade Williams', 'admin@hillside.sch', 'admin', 'Suspended', daysAgo(15));
    addUser(6, 'Mr. Obinna Eke', 'admin@unity.sch', 'admin', 'Active', daysAgo(2));
    const T = name => one('SELECT id FROM users WHERE school_id=1 AND name=?', name).id;

    // classes + subject teachers
    const classes = [['JSS 1A', 'Mrs. Aisha Bello'], ['JSS 2A', 'Mrs. Folake Adeyemi'], ['JSS 2B', 'Mr. Danjuma Musa'], ['JSS 3A', 'Mr. Chinedu Okafor'], ['JSS 3C', 'Mrs. Aisha Bello'], ['SS 1B', 'Mr. Chinedu Okafor', 'Science'], ['SS 2A', 'Mr. Danjuma Musa', 'Science']];
    classes.forEach(c => run('INSERT INTO classes(school_id,name,form_teacher_id,department) VALUES(1,?,?,?)', c[0], T(c[1]), c[2] || null));
    const SUBJ_T = {
      'English Studies': 'Mrs. Aisha Bello', 'English Language': 'Mrs. Aisha Bello',
      'General Mathematics': 'Mr. Emeka Obi', 'Intermediate Science': 'Mr. Ibrahim Sani',
      'Physical and Health Education': 'Mr. Tayo Bankole', 'Physical Education': 'Mr. Tayo Bankole', 'Health Education': 'Mr. Tayo Bankole',
      'Digital Technologies': 'Mr. Kunle Ajayi', 'Nigerian History': 'Ms. Ada Nwosu',
      'Social and Citizenship Studies': 'Mrs. Zainab Lawal', 'Citizenship and Heritage Studies': 'Mrs. Zainab Lawal',
      'Cultural and Creative Arts (CCA)': 'Mrs. Grace Ibe', 'Visual Arts': 'Mrs. Grace Ibe', Music: 'Mrs. Grace Ibe',
      'Business Studies': 'Mrs. Joy Chukwu', 'Financial Accounting': 'Mrs. Joy Chukwu', Commerce: 'Mrs. Joy Chukwu', Marketing: 'Mrs. Joy Chukwu',
      'Christian Religious Studies (CRS)': 'Mr. Samuel Dada', 'Christian Religious Studies': 'Mr. Samuel Dada',
      'Islamic Studies': 'Ms. Hadiza Umar', 'Nigerian Language (Hausa, Igbo or Yoruba)': 'Mr. Femi Coker',
      'Yoruba Language': 'Mr. Femi Coker', 'Igbo Language': 'Mrs. Joy Chukwu', 'Hausa Language': 'Ms. Hadiza Umar',
      French: 'Mrs. Grace Ibe', Arabic: 'Ms. Hadiza Umar', 'Trade Subject': 'Mr. Peter Okon',
      Physics: 'Mr. Chinedu Okafor', Chemistry: 'Mrs. Ruth Eze', Biology: 'Mr. Danjuma Musa',
      'Agricultural Science': 'Mr. Peter Okon', 'Further Mathematics': 'Mr. Emeka Obi',
      Geography: 'Mr. Ibrahim Sani', 'Technical Drawing': 'Mr. Kunle Ajayi',
      'Foods and Nutrition': 'Mrs. Ruth Eze', 'Home Management': 'Mrs. Grace Ibe', 'Catering Craft': 'Mrs. Joy Chukwu',
      Economics: 'Mr. Samuel Dada', Government: 'Ms. Ada Nwosu', 'Literature in English': 'Mrs. Aisha Bello'
    };
    classes.forEach(([cls, , dept]) => subjectsOf(cls, dept).forEach(sj => {
      const t = sj === 'Mathematics' ? (['JSS 2A', 'JSS 2B', 'JSS 3A'].includes(cls) ? 'Mrs. Folake Adeyemi' : 'Mr. Emeka Obi') : (SUBJ_T[sj] || 'Mr. Emeka Obi');
      run('INSERT INTO assignments(school_id,class_name,subject,teacher_id) VALUES(1,?,?,?)', cls, sj, T(t));
    }));

    // students, guardians, cards
    const stu = [
      ['SIS/24/001', 'Tolu Adeyemi', 'JSS 2A', 'Mr. Adeyemi', '08031234501', 'adeyemi@example.com', 'F'], ['SIS/24/002', 'Chidi Bakare', 'JSS 2A', 'Mrs. Bakare', '08031234502', 'bakare@example.com', 'M'],
      ['SIS/24/003', 'Amaka Eze', 'JSS 2A', 'Mr. Eze', '08031234503', 'eze@example.com', 'F'], ['SIS/24/004', 'Zainab Hassan', 'JSS 2A', 'Mrs. Hassan', '08031234504', 'hassan@example.com', 'F'],
      ['SIS/24/005', 'Musa Ibrahim', 'JSS 2A', 'Mr. Ibrahim', '08031234505', 'ibrahim@example.com', 'M'], ['SIS/24/006', 'Grace Johnson', 'JSS 2A', 'Mrs. Johnson', '08031234506', 'johnson@example.com', 'F'],
      ['SIS/24/007', 'Daniel Okafor', 'JSS 2A', 'Mr. Okafor', '08031234507', 'okafor@example.com', 'M'], ['SIS/24/008', 'Amina Yusuf', 'JSS 2A', 'Mr. Yusuf', '08031234508', 'yusuf@example.com', 'F']
    ];
    [['SIS/24/101', 'Ife Balogun', 'JSS 2B'], ['SIS/24/102', 'Kelechi Nwosu', 'JSS 2B'], ['SIS/24/103', 'Halima Sani', 'JSS 2B'], ['SIS/24/201', 'Bola Adekunle', 'JSS 1A'], ['SIS/24/202', 'Emeka Obi', 'JSS 1A'],
      ['SIS/24/301', 'Ngozi Eze', 'JSS 3C'], ['SIS/24/302', 'Yusuf Lawal', 'JSS 3C'], ['SIS/24/401', 'Funmi Alade', 'SS 1B'], ['SIS/24/402', 'Segun Ojo', 'SS 1B'], ['SIS/24/501', 'Rita Okon', 'SS 2A'],
      ['SIS/24/502', 'Uche Nnamdi', 'SS 2A'], ['SIS/24/503', 'Bisi Akande', 'SS 2A'], ['SIS/24/504', 'Joseph Danladi', 'SS 2A']]
      .forEach((r, i) => stu.push([r[0], r[1], r[2], 'Guardian of ' + r[1].split(' ')[0], '0803123' + (4600 + i), '', i % 2 ? 'M' : 'F']));
    stu.forEach((s, i) => {
      run('INSERT INTO students(id,school_id,name,class_name,gender,dob,enrolled,status) VALUES(?,1,?,?,?,?,?,?)', s[0], s[1], s[2], s[6], '2012-03-' + pad(1 + i), '2024-09-09', 'Active');
      run('INSERT INTO guardians(student_id,name,phone,email,rel) VALUES(?,?,?,?,?)', s[0], s[3], s[4], s[5], 'Parent');
      const status = s[0] === 'SIS/24/008' ? 'Deactivated' : (i >= 8 + 6 && i < 8 + 10) ? 'Not issued' : 'Active';
      run('INSERT INTO cards(student_id,status,ver,issued) VALUES(?,?,1,?)', s[0], status, status === 'Not issued' ? null : '2024-09-20');
    });
    run("UPDATE students SET billing_term_id=(SELECT id FROM terms WHERE school_id=1 AND name='Term 1') WHERE school_id=1 AND status='Active'");
    addUser(1, 'Tolu Adeyemi', 'student@greenfield.sch', 'student', 'Active', daysAgo(1), 'SIS/24/001');
    const S = stu.map(s => ({ id: s[0], name: s[1], cls: s[2] }));

    // attendance history: last 7 school days
    const isSchoolDay = d => d.getDay() > 0 && d.getDay() < 6;
    for (let k = 1, done = 0; done < 7; k++) {
      const d = daysAgo(k); if (!isSchoolDay(d)) continue; done++;
      S.forEach(s => {
        if (s.id === 'SIS/24/008') return; const r = rand(); if (r < 0.06) return; // absent
        const late = r > 0.9, a = late ? at(d, 8, ri(31, 55)) : at(d, 7, ri(30, 59)), dep = at(d, 15, ri(0, 25));
        run('INSERT INTO attendance(student_id,school_id,date,arr,dep,status,notice) VALUES(?,1,?,?,?,?,?)', s.id, ymd(d), hhmm(a), hhmm(dep), late ? 'Late' : 'Present', 'Delivered');
      });
    }
    // today's early arrivals (only if the morning has already passed)
    if (now.getHours() * 60 + now.getMinutes() >= 8 * 60 + 45 && isSchoolDay(now)) {
      [['SIS/24/002', '07:46', 'Present', 'Delivered'], ['SIS/24/003', '08:41', 'Late', 'Failed'], ['SIS/24/004', '07:44', 'Present', 'Delivered'], ['SIS/24/005', '07:43', 'Present', 'Delivered'], ['SIS/24/007', '07:42', 'Present', 'Delivered']]
        .forEach(([id, t, status, notice]) => {
          run('INSERT INTO attendance(student_id,school_id,date,arr,status,notice) VALUES(?,1,?,?,?,?)', id, ymd(now), t, status, notice);
          const [h, m] = t.split(':').map(Number), s = S.find(x => x.id === id);
          run('INSERT INTO scans(school_id,student_id,code,mode,at,result,by_user) VALUES(1,?,?,?,?,?,?)', id, id, 'Arrival', iso(at(now, h, m)), status, U['gate@greenfield.sch']);
          run('INSERT INTO notifications(school_id,student_id,kind,created,status,body,channels,error,attempts) VALUES(1,?,?,?,?,?,?,?,1)', id, status === 'Late' ? 'Late arrival' : 'Arrival', iso(at(now, h, m)), notice,
            `Dear parent, ${s.name} ${status === 'Late' ? 'arrived late' : 'arrived'} at Greenfield Secondary School at ${t}.`, 'SMS + email', notice === 'Failed' ? 'SMS gateway timeout' : null);
        });
    }
    run("INSERT INTO exceptions(school_id,at,type,detail,status) VALUES(1,?,'Unknown card','Card 00482913 scanned at Entrance 1. No student found.','Open')", iso(at(daysAgo(0), 7, 12)));
    run("INSERT INTO exceptions(school_id,at,type,detail,status) VALUES(1,?,'Repeat scan','Chidi Bakare scanned twice for arrival. Second scan ignored.','Open')", iso(at(daysAgo(0), 7, 50)));
    run("INSERT INTO exceptions(school_id,at,type,detail,status) VALUES(1,?,'Manual entry','Ife Balogun marked Present by admin. Reason: forgotten card.','Resolved')", iso(at(daysAgo(1), 9, 5)));

    // current-term score sheets
    const term1 = one("SELECT id FROM terms WHERE school_id=1 AND name='Term 1'").id;
    const addSheet = (cls, subj, teacher, status, comment, daysBack, rows) => {
      const id = Number(run('INSERT INTO sheets(school_id,term_id,class_name,subject,teacher_id,status,submitted,comment) VALUES(1,?,?,?,?,?,?,?)', term1, cls, subj, T(teacher), status, iso(daysAgo(daysBack)), comment).lastInsertRowid);
      S.filter(s => s.cls === cls).forEach((s, i) => { const r = rows ? rows[i] : [ri(5, 10), ri(5, 10), ri(10, 19), ri(5, 10), ri(22, 48)]; run('INSERT INTO scores(sheet_id,student_id,ca1,ca2,test,assign,exam) VALUES(?,?,?,?,?,?,?)', id, s.id, ...r); });
    };
    addSheet('JSS 2A', 'Mathematics', 'Mrs. Folake Adeyemi', 'Returned', 'Amaka Eze has 12 for CA 1, but CA 1 is out of 10. Please correct and resubmit.', 1,
      [[8, 9, 16, 8, 41], [9, 8, 15, 9, 44], [12, 7, 14, 8, 39], [7, 8, 12, 7, 35], [10, 9, 18, 9, 46], [6, 7, 10, 6, 22], [9, 9, 17, 8, 43], [8, 8, 15, 9, 40]]);
    addSheet('SS 1B', 'Physics', 'Mr. Chinedu Okafor', 'Pending', null, 1);
    addSheet('JSS 3C', 'English Language', 'Mrs. Aisha Bello', 'Returned', 'Recheck exam scores for 2 students.', 2);
    addSheet('SS 2A', 'Biology', 'Mr. Danjuma Musa', 'Approved', null, 3);

    // past published results (last three closed terms)
    const remarks = t => t >= 70 ? 'Excellent' : t >= 60 ? 'Very good' : t >= 50 ? 'Good' : t >= 40 ? 'Fair, needs more effort' : 'Needs serious improvement';
    const pastTerms = [['Term 3, 2025/2026', 0], ['Term 2, 2025/2026', -3], ['Term 1, 2025/2026', -5]];
    S.forEach((s, si) => {
      const prevCls = s.cls.replace(/(\d)/, d => String(Math.max(1, +d - 1)));
      const base = 45 + ((si * 37) % 35);
      pastTerms.forEach(([term, drift]) => {
        const subs = s.id === 'SIS/24/001' && term.startsWith('Term 3')
          ? [['Mathematics', 34, 52, 'Excellent work'], ['English Language', 30, 44, 'Good, improve essays'], ['Basic Science', 28, 40, 'Practice calculations'], ['Basic Technology', 31, 42, 'Very good'], ['Social Studies', 25, 36, 'Revise key dates'], ['Civic Education', 33, 50, 'Excellent']]
          : subjectsOf(prevCls).slice(0, 6).map(sj => { const t = Math.max(25, Math.min(97, base + drift + ri(-12, 12))); const ca = Math.round(t * 0.4); return [sj, ca, t - ca, remarks(t)]; });
        subs.forEach(r => run('INSERT INTO past_results(student_id,term,class_name,subject,ca,exam,remark) VALUES(?,?,?,?,?,?,?)', s.id, term, prevCls, r[0], r[1], r[2], r[3]));
      });
    });

    // question bank (objective questions carry options + answer index)
    const Q = {};
    const addQ = (key, subject, topic, type, text, options, answer) => { Q[key] = Number(run('INSERT INTO questions(school_id,subject,topic,type,text,options,answer,created_by) VALUES(1,?,?,?,?,?,?,?)', subject, topic, type, text, options ? JSON.stringify(options) : null, answer ?? null, U['teacher@greenfield.sch']).lastInsertRowid); };
    addQ('m1', 'Mathematics', 'Algebra', 'Objective', 'If 3x + 7 = 25, what is the value of x?', ['x = 4', 'x = 6', 'x = 8', 'x = 18'], 1);
    addQ('m2', 'Mathematics', 'Percentages', 'Objective', 'What is 15% of 200?', ['15', '20', '30', '45'], 2);
    addQ('m3', 'Mathematics', 'Algebra', 'Objective', 'Simplify 2(3a + 4) - 5a.', ['a + 8', '11a + 4', 'a + 4', '5a + 8'], 0);
    addQ('m4', 'Mathematics', 'Geometry', 'Objective', 'The sum of angles in a triangle is:', ['90°', '180°', '270°', '360°'], 1);
    addQ('m5', 'Mathematics', 'Number', 'Objective', 'Which of these is a prime number?', ['21', '27', '29', '33'], 2);
    addQ('m6', 'Mathematics', 'LCM', 'Objective', 'What is the LCM of 4 and 6?', ['10', '12', '18', '24'], 1);
    addQ('m7', 'Mathematics', 'Fractions', 'Objective', 'Express 0.25 as a fraction.', ['1/2', '1/3', '1/4', '2/5'], 2);
    addQ('m8', 'Mathematics', 'Mensuration', 'Objective', 'The perimeter of a square with side 5 cm is:', ['10 cm', '15 cm', '20 cm', '25 cm'], 2);
    addQ('m9', 'Mathematics', 'Statistics', 'Objective', 'Find the mean of 4, 6, 8, 10 and 12.', ['6', '7', '8', '9'], 2);
    addQ('m10', 'Mathematics', 'Ratio', 'Objective', 'Share ₦600 in the ratio 1 : 2.', ['₦100 and ₦500', '₦200 and ₦400', '₦300 and ₦300', '₦250 and ₦350'], 1);
    addQ('m11', 'Mathematics', 'Number', 'Theory', 'Explain why 29 is a prime number.');
    addQ('m12', 'Mathematics', 'Geometry', 'Theory', 'Prove that the angles of a triangle add up to 180°.');
    addQ('p1', 'Physics', 'Motion', 'Objective', 'Which quantity is a vector?', ['Speed', 'Mass', 'Velocity', 'Time'], 2);
    addQ('p2', 'Physics', 'Energy', 'Theory', 'State the principle of conservation of energy.');
    addQ('b1', 'Biology', 'Cells', 'Objective', "Which organelle produces most of the cell's energy?", ['Nucleus', 'Mitochondrion', 'Ribosome', 'Vacuole'], 1);
    addQ('b2', 'Biology', 'Cells', 'Theory', 'Describe two functions of the cell membrane.');
    addQ('e1', 'English Language', 'Grammar', 'Objective', 'Choose the correct plural of "criterion".', ['Criterions', 'Criteria', 'Criterias', 'Criterion'], 1);

    // exams
    const S1 = { shuf: true, opt: true, tab: true, back: false, max: 3 };
    const addExam = (title, cls, subj, teacher, starts, ends, mins, status, released, qs) => {
      const id = Number(run('INSERT INTO exams(school_id,title,class_name,subject,teacher_id,starts,ends,mins,status,released,settings,instructions,created) VALUES(1,?,?,?,?,?,?,?,?,?,?,?,?)',
        title, cls, subj, T(teacher), starts ? iso(starts) : null, ends ? iso(ends) : null, mins, status, released, JSON.stringify(S1), 'Answer all questions. Your answers save automatically.', iso(daysAgo(10))).lastInsertRowid);
      qs.forEach((k, i) => run('INSERT INTO exam_questions(exam_id,pos,question_id) VALUES(?,?,?)', id, i, Q[k]));
      return id;
    };
    const live = new Date(now.getTime() - 15 * 60000), liveEnd = new Date(now.getTime() + 30 * 86400000);
    const e1 = addExam('JSS 2 Mathematics · Term 1 CBT', 'JSS 2A', 'Mathematics', 'Mrs. Folake Adeyemi', live, liveEnd, 45, 'Scheduled', 0, ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8']);
    const fri = new Date(now); fri.setDate(fri.getDate() + ((5 - fri.getDay() + 7) % 7 || 7)); fri.setHours(11, 0, 0, 0);
    addExam('SS 1 Physics CBT', 'SS 1B', 'Physics', 'Mr. Chinedu Okafor', fri, new Date(fri.getTime() + (90 + 60) * 60000), 90, 'Scheduled', 0, ['p1', 'p2']);
    addExam('JSS 3 English CBT', 'JSS 3C', 'English Language', 'Mrs. Aisha Bello', null, null, 45, 'Draft', 0, ['e1']);
    const bioStart = at(daysAgo(10), 10, 0);
    const e4 = addExam('SS 2 Biology Mid-term', 'SS 2A', 'Biology', 'Mr. Danjuma Musa', bioStart, new Date(bioStart.getTime() + 2 * 3600000), 60, 'Scheduled', 0, ['b1', 'b2']);
    // seeded submissions
    const addAttempt = (exam, sid, answers, warns, auto, objective, objMax, theory, theoryMax, qorder, theoryText, flags = []) => {
      const started = exam === e4 ? bioStart : at(now, now.getHours(), Math.max(0, now.getMinutes() - 14));
      const ans = Object.assign({}, answers); if (theoryText) ans[Q.b2] = theoryText;
      run(`INSERT INTO attempts(exam_id,student_id,status,started,deadline,last_seen,submitted,qorder,perms,answers,flags,furthest,warns,auto,objective,objective_max,theory,theory_max,ref)
        VALUES(?,?,'Submitted',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, exam, sid, iso(started), iso(new Date(started.getTime() + 3600000)), iso(started), iso(new Date(started.getTime() + 20 * 60000)),
        JSON.stringify(qorder), '{}', JSON.stringify(ans), JSON.stringify(flags), qorder.length - 1, warns, auto, objective, objMax, theory, theoryMax, 'CBT-' + ri(100000, 999999));
    };
    const mq = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8'].map(k => Q[k]);
    const correct = { [Q.m1]: 1, [Q.m2]: 2, [Q.m3]: 0, [Q.m4]: 1, [Q.m5]: 2, [Q.m6]: 1, [Q.m7]: 2, [Q.m8]: 2 };
    // students flag questions they were unsure about; teachers see these under "Flagged questions"
    addAttempt(e1, 'SIS/24/003', correct, 0, 0, 8, 8, null, 0, mq, null, [Q.m5]);
    addAttempt(e1, 'SIS/24/007', Object.assign({}, correct, { [Q.m5]: 0, [Q.m8]: 1 }), 3, 1, 6, 8, null, 0, mq, null, [Q.m5, Q.m8]);
    [['SIS/24/501', 1, 6, 'It controls what enters and leaves the cell and protects the cell.'], ['SIS/24/502', 1, null, 'It holds the cell together.'], ['SIS/24/503', 0, null, 'The membrane lets water in.'], ['SIS/24/504', 1, null, 'Selective permeability; cell recognition.']]
      .forEach(([sid, a, th, txt]) => addAttempt(e4, sid, { [Q.b1]: a ? 1 : 0 }, 0, 0, a, 1, th, 10, [Q.b1, Q.b2], txt));

    // audit history
    [[0, 7, 20, 'System', null, 'Platform', 'SMS gateway latency above 5 s; retries queued'], [0, 7, 2, 'admin@greenfield.sch', 1, 'Greenfield', 'Approved results: SS 2A Biology'],
      [1, 16, 40, 'super@sis.app', null, 'Platform', 'Suspended Hillside International (unpaid invoice INV-1043)'], [1, 14, 12, 'admin@kingscrest.sch', 2, 'Kings Crest', 'Corrected attendance: Ife Balogun, Late → Present. Reason: gate offline'],
      [1, 11, 3, 'teacher@greenfield.sch', 1, 'Greenfield', 'Submitted scores: JSS 2A Mathematics'], [2, 9, 30, 'admin@stmarys.sch', 3, 'St. Mary', 'Deactivated ID card: SIS/23/114 (lost)'],
      [2, 8, 15, 'super@sis.app', null, 'Platform', 'Onboarded Bright Future Primary (trial, 14 days)']]
      .forEach(a => run('INSERT INTO audit(at,who,school_id,school,msg) VALUES(?,?,?,?,?)', iso(at(daysAgo(a[0]), a[1], a[2])), a[3], a[4], a[5], a[6]));

    // invoices
    [['INV-1048', 6, 980 * 2000, '2026-11-05', 'Paid', 980], ['INV-1049', 3, 860 * 2000, '2026-11-10', 'Overdue', 860], ['INV-1050', 1, 1240 * 2000, '2026-11-15', 'Paid', 1240],
      ['INV-1051', 2, 2150 * 2500, '2026-11-30', 'Due', 2150], ['INV-1043', 5, 1530 * 2500, '2026-10-28', 'Overdue', 1530]]
      .forEach(i => run(`INSERT INTO invoices(id,school_id,amount,due,status,term,term_id,created,students,paid_at,paid_via)
        VALUES(?,?,?,?,?,'Term 1, 2026/2027',(SELECT id FROM terms WHERE school_id=? AND name='Term 1'),?,?,?,?)`,
        i[0], i[1], i[2], i[3], i[4], i[1], iso(daysAgo(20)), i[5], i[4] === 'Paid' ? iso(daysAgo(5)) : null, i[4] === 'Paid' ? 'Manual' : null));
    run("UPDATE schools SET suspended_reason='manual' WHERE status='Suspended'");
  });
  return true;
}

module.exports = { FEATURES, PLAN_RANK, featuresOf, DB_FILE, db, one, all, run, tx, hashPw, checkPw, seed, ymd, hhmm, pad, EARLY_CHILDHOOD, PRIMARY, JUNIOR, SENIOR, SS_COMMON, SS_SCIENCE, SS_ARTS, SS_COMMERCIAL, DEPARTMENTS, subjectsOf, PLANS, DEFAULT_SETTINGS, DEFAULT_ASSESSMENT };
