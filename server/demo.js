'use strict';
/* Extra sample data for the public demo site only (DEMO_SITE=1).
   Adds a Nursery and a Primary class to the sample school so visitors can try
   safe pick-up and early-years report cards. The faces are drawn illustrations, not real people. */
const AVATARS = require('./demo-avatars.json');
const { EARLY_CHILDHOOD } = require('./db');

// [admission no, name, class, gender, guardian, guardian rel, guardian phone, guardian avatar]
const PUPILS = [
  ['SIS/25/101', 'Chiamaka Obi', 'Nursery 2A', 'F', 'Ngozi Obi', 'Mother', '08035550101', 1],
  ['SIS/25/102', 'David Adeyemi', 'Nursery 2A', 'M', 'Kunle Adeyemi', 'Father', '08035550102', 0],
  ['SIS/25/103', 'Fatima Bello', 'Nursery 2A', 'F', 'Aisha Bello', 'Mother', '08035550103', 3],
  ['SIS/25/104', 'Tobi Okafor', 'Nursery 2A', 'M', 'Adaeze Okafor', 'Mother', '08035550104', 7],
  ['SIS/25/105', 'Zara Musa', 'Nursery 2A', 'F', 'Halima Musa', 'Mother', '08035550105', 5],
  ['SIS/25/106', 'Kelechi Nwosu', 'Nursery 2A', 'M', 'Obinna Nwosu', 'Father', '08035550106', 2],
  ['SIS/25/201', 'Ayomide Balogun', 'Primary 3A', 'F', 'Funke Balogun', 'Mother', '08035550201', 1],
  ['SIS/25/202', 'Emeka Eze', 'Primary 3A', 'M', 'Chinedu Eze', 'Father', '08035550202', 6],
  ['SIS/25/203', 'Hauwa Sani', 'Primary 3A', 'F', 'Maryam Sani', 'Mother', '08035550203', 3],
  ['SIS/25/204', 'Chidera Okafor', 'Primary 3A', 'F', 'Adaeze Okafor', 'Mother', '08035550104', 7], // Tobi's sister: one card collects both
  ['SIS/25/205', 'Precious Udoh', 'Primary 3A', 'F', 'Imaobong Udoh', 'Mother', '08035550205', 5],
  ['SIS/25/206', 'Ibrahim Lawal', 'Primary 3A', 'M', 'Yusuf Lawal', 'Father', '08035550206', 2]
];
// more approved adults: [admission no, name, rel, phone, avatar]
const EXTRA = [
  ['SIS/25/101', 'Emmanuel Obi', 'Father', '08035550111', 0],
  ['SIS/25/102', 'Sunday Ajayi', 'Driver', '08035550112', 6],
  ['SIS/25/104', 'Musa Danjuma', 'Driver', '08035550114', 2],
  ['SIS/25/204', 'Musa Danjuma', 'Driver', '08035550114', 2],
  ['SIS/25/106', 'Grace Nwosu', 'Grandparent', '08035550116', 7],
  ['SIS/25/203', 'Alhaji Sani', 'Grandparent', '08035550213', 4],
  ['SIS/25/205', 'Blessing Akpan', 'Nanny', '08035550215', 3]
];
const RATED = ['Achieved', 'Developing', 'Achieved', 'Emerging', 'Developing', 'Achieved'];
const REMARK = { Achieved: 'Does this confidently.', Developing: 'Getting better every week.', Emerging: 'Just starting; keep practising at home.' };

// A tiny one-page PDF "receipt" for the payment waiting to be confirmed (clearly marked as a sample)
function samplePdf(lines) {
  const text = lines.map((l, i) => `BT /F1 ${i ? 12 : 16} Tf 50 ${770 - i * 26} Td (${l.replace(/[()\\]/g, '')}) Tj ET`).join('\n');
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let pdf = '%PDF-1.4\n';
  const at = objs.map((o, i) => { const off = Buffer.byteLength(pdf); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; return off; });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return 'data:application/pdf;base64,' + Buffer.from(pdf).toString('base64');
}

const helpbot = require('./helpbot');

module.exports = function addDemoExtras({ one, run, tx, ymd, hhmm, storage }) {
  if (!one('SELECT id FROM schools WHERE id=1') || one("SELECT id FROM classes WHERE school_id=1 AND name='Nursery 2A'")) return;
  const teacher = one("SELECT id FROM users WHERE email='teacher@greenfield.sch'");
  const term = one("SELECT * FROM terms WHERE school_id=1 AND status='Active' ORDER BY id DESC LIMIT 1");
  const now = new Date(), today = ymd(now), iso = d => d.toISOString();
  const at = (h, m) => { const d = new Date(now); d.setHours(h, m, 0, 0); return d; };
  const mins = now.getHours() * 60 + now.getMinutes(), schoolDay = now.getDay() > 0 && now.getDay() < 6;
  const codes = {};
  const codeFor = phone => (codes[phone] = codes[phone] || 'PUGF' + phone.slice(-6));
  const addPerson = (sid, name, rel, phone, avatar, extra = {}) => run(
    'INSERT INTO pickup_people(school_id,student_id,name,rel,phone,photo,kind,valid_on,code,added_by,created) VALUES(1,?,?,?,?,?,?,?,?,?,?)',
    sid, name, rel, phone, avatar == null ? null : AVATARS[avatar], extra.kind || 'approved', extra.validOn || null,
    extra.kind === 'blocked' || extra.validOn ? null : codeFor(phone), extra.by || 'parent', iso(now));

  tx(() => {
    run("INSERT INTO classes(school_id,name,form_teacher_id) VALUES(1,'Nursery 2A',?),(1,'Primary 3A',?)", teacher ? teacher.id : null, teacher ? teacher.id : null);
    PUPILS.forEach(([id, name, cls, g, gName, gRel, gPhone, av], i) => {
      run("INSERT INTO students(id,school_id,name,class_name,gender,dob,enrolled,status) VALUES(?,1,?,?,?,?,'2025-09-08','Active')",
        id, name, cls, g, (cls.startsWith('Nursery') ? '2022-0' : '2018-0') + (1 + (i % 9)) + '-1' + (i % 9));
      run('INSERT INTO guardians(student_id,name,phone,email,rel) VALUES(?,?,?,?,?)', id, gName, gPhone, gName.toLowerCase().replace(/\s+/g, '.') + '@example.com', gRel);
      run("INSERT INTO cards(student_id,status,ver,issued) VALUES(?,'Active',1,'2025-09-15')", id);
      if (term) run('UPDATE students SET billing_term_id=? WHERE id=?', term.id, id);
      addPerson(id, gName, gRel, gPhone, av);
    });
    EXTRA.forEach(([sid, name, rel, phone, av]) => addPerson(sid, name, rel, phone, av));
    // a one-day permission and a do-not-release person (only the school sees that list)
    addPerson('SIS/25/105', 'Ibrahim Musa', 'Uncle', '08035550125', 0, { validOn: today });
    addPerson('SIS/25/201', 'Segun Balogun', null, null, null, { kind: 'blocked', by: 'school' });

    // the last 7 school days, like the rest of the sample school
    for (let k = 1, done = 0; done < 7 && k < 20; k++) {
      const d = new Date(now); d.setDate(d.getDate() - k);
      if (d.getDay() === 0 || d.getDay() === 6) continue; done++;
      PUPILS.forEach(([id], i) => {
        if ((i + k) % 11 === 0) return; // the odd absence
        const late = (i * 3 + k) % 13 === 0, a = new Date(d); a.setHours(late ? 8 : 7, late ? 35 : 30 + ((i * 7 + k) % 28), 0, 0);
        const dep = new Date(d); dep.setHours(i < 6 ? 12 : 14, 30 + ((i + k) % 25), 0, 0);
        run('INSERT INTO attendance(student_id,school_id,date,arr,dep,status,notice) VALUES(?,1,?,?,?,?,?)', id, ymd(d), hhmm(a), hhmm(dep), late ? 'Late' : 'Present', 'Delivered');
      });
    }
    // today: everyone arrived (one absent); after midday some have already been collected
    if (schoolDay && mins >= 8 * 60 + 45) {
      PUPILS.forEach(([id], i) => {
        if (id === 'SIS/25/206') return;
        const t = hhmm(at(7, 30 + ((i * 7) % 40)));
        run("INSERT INTO attendance(student_id,school_id,date,arr,status,notice) VALUES(?,1,?,?,'Present','Delivered')", id, today, t);
      });
      if (mins >= 13 * 60) {
        [['SIS/25/101', 'Ngozi Obi', 'Mother', 'card', 12, 34], ['SIS/25/103', 'Aisha Bello', 'Mother', 'list', 12, 41], ['SIS/25/102', 'Sunday Ajayi', 'Driver', 'card', 12, 52]]
          .forEach(([id, name, rel, method, h, m]) => {
            const p = one('SELECT id FROM pickup_people WHERE student_id=? AND name=?', id, name);
            run('INSERT INTO pickups(school_id,student_id,date,person_id,person_name,rel,method,by_user,at) VALUES(1,?,?,?,?,?,?,NULL,?)', id, today, p && p.id, name, rel, method, iso(at(h, m)));
            run("UPDATE attendance SET dep=? WHERE student_id=? AND date=?", hhmm(at(h, m)), id, today);
          });
      }
    }

    // published early-years report for Nursery 2A this term
    if (term) {
      const label = `${term.name}, ${term.session}`;
      EARLY_CHILDHOOD.forEach((subject, si) => {
        const sh = Number(run("INSERT INTO sheets(school_id,term_id,class_name,subject,teacher_id,status,submitted) VALUES(1,?,'Nursery 2A',?,?,'Published',?)",
          term.id, subject, teacher ? teacher.id : null, iso(now)).lastInsertRowid);
        PUPILS.filter(p => p[2] === 'Nursery 2A').forEach(([id], pi) => {
          const rating = RATED[(pi + si) % RATED.length];
          run('INSERT INTO scores(sheet_id,student_id,rating,remark) VALUES(?,?,?,?)', sh, id, rating, REMARK[rating]);
        });
      });
      PUPILS.filter(p => p[2] === 'Nursery 2A').forEach(([id, name]) => run(
        'INSERT OR REPLACE INTO report_comments(school_id,term,student_id,teacher_comment,principal_comment,updated) VALUES(1,?,?,?,?,?)',
        label, id, `${name.split(' ')[0]} is a cheerful child who loves songs and stories, and is learning to share with friends.`,
        'A lovely term. Keep reading together at home.', iso(now)));
    }
    // ---- Calendar: upcoming school events ----
    const admin = one("SELECT id FROM users WHERE email='admin@greenfield.sch'");
    const dayFrom = n => { const d = new Date(now); d.setDate(d.getDate() + n); if (d.getDay() === 6) d.setDate(d.getDate() + 2); if (d.getDay() === 0) d.setDate(d.getDate() + 1); return ymd(d); }; // weekdays only
    [[-6, 'Inter-house sports', 'Sports', '09:00', '14:00', 'School field', 'Red, Blue, Green and Yellow houses compete. Parents are welcome.', 'All'],
      [2, 'PTA meeting', 'PTA / Meeting', '10:00', '12:00', 'School hall', 'Termly meeting with parents: results, fees and the new pick-up system.', 'All'],
      [4, 'First term examinations begin', 'Examination', '08:00', null, null, 'Exams run for one week. Students should come with their ID cards.', 'Students'],
      [9, 'Staff meeting: report cards', 'Academic', '14:00', '15:30', 'Staff room', 'Final check of scores and comments before report cards are printed.', 'Teachers'],
      [11, 'Christmas carol service', 'General', '11:00', '13:00', 'School hall', 'Students perform carols. Parents and guardians are invited.', 'All'],
      [14, 'School closes for Christmas', 'Holiday', null, null, null, 'Second term starts on 11 January.', 'All']]
      .forEach(([d, title, cat, st, en, loc, desc, aud]) => run(
        'INSERT INTO events(school_id,title,category,event_date,start_time,end_time,location,description,audience,created_by,created) VALUES(1,?,?,?,?,?,?,?,?,?,?)',
        title, cat, dayFrom(d), st, en, loc, desc, aud, admin ? admin.id : null, iso(now)));

    // ---- Support chats (with help bot replies and read ticks) ----
    const ago = mi => iso(new Date(now.getTime() - mi * 60000));
    const ticket = (sid, by, subject, cat, status, lastFrom, created, schoolRead, supportRead, msgs) => {
      const tid = Number(run('INSERT INTO support_tickets(school_id,created_by,subject,category,status,created,updated,last_from,school_read,support_read) VALUES(?,?,?,?,?,?,?,?,?,?)',
        sid, by, subject, cat, status, created, msgs[msgs.length - 1][3], lastFrom, schoolRead, supportRead).lastInsertRowid);
      msgs.forEach(([side, author, body, at, bot]) => run('INSERT INTO support_messages(ticket_id,user_id,author,side,body,created,bot) VALUES(?,?,?,?,?,?,?)',
        tid, side === 'school' ? by : null, author, side, body, at, bot ? JSON.stringify(bot) : null));
    };
    const reply = text => helpbot.replyFor(text);
    const supName = 'Dr. Ngozi Okoro', gAdmin = admin ? admin.id : null, kAdmin = one("SELECT id FROM users WHERE email='admin@kingscrest.sch'");
    let r = reply('How do I print all report cards at once?');
    ticket(1, gAdmin, 'How do I print all report cards at once?', 'Question', 'Answered', 'support', ago(2900), ago(2780), ago(2790), [
      ['school', 'Mr. Tunde Bello', 'We want to print report cards for the whole of JSS 2A before the PTA meeting. Is there a quick way?', ago(2900)],
      ['bot', helpbot.BOT_NAME, r.body, ago(2900), { found: r.found.map(a => a.id) }],
      ['support', supName, 'Hi Mr. Bello. Yes: go to Results → Report cards, choose the term and JSS 2A, then tap "Print all report cards". Each student prints on its own A4 page.', ago(2800)],
      ['school', 'Mr. Tunde Bello', 'It worked, thank you!', ago(2785)]]);
    r = reply('A teacher is locked out after typing the wrong password');
    ticket(1, gAdmin, 'A teacher is locked out', 'Problem / bug', 'Resolved', 'school', ago(1500), ago(1490), ago(1400), [
      ['school', 'Mr. Tunde Bello', 'Mrs. Bello typed the wrong password many times and now cannot sign in.', ago(1500)],
      ['bot', helpbot.BOT_NAME, r.body, ago(1500), { found: r.found.map(a => a.id) }],
      ['bot', helpbot.BOT_NAME, 'Great, glad that helped! I have marked this conversation as solved. If you need anything else, just write here and it reopens for the SIS team.', ago(1490), { solved: true }]]);
    r = reply('Can we have a second School Admin for our bursar?');
    ticket(1, gAdmin, 'Can we have a second School Admin?', 'Question', 'Open', 'school', ago(35), ago(35), null, [
      ['school', 'Mr. Tunde Bello', 'Our bursar needs to see billing. Can we add another School Admin account for her?', ago(35)],
      ['bot', helpbot.BOT_NAME, r.body, ago(35), { found: r.found.map(a => a.id) }]]);
    r = reply('Parents are not getting SMS alerts');
    if (kAdmin) ticket(2, kAdmin.id, 'Some parents are not getting SMS', 'Problem / bug', 'Open', 'school', ago(90), ago(90), null, [
      ['school', 'Mrs. Hauwa Garba', 'About five parents in SS 1 say they did not get the arrival SMS this morning.', ago(90)],
      ['bot', helpbot.BOT_NAME, r.body, ago(90), { found: r.found.map(a => a.id) }]]);
    run("INSERT INTO contact_inquiries(name,email,school_name,phone,message,status,created) VALUES('Mrs. Grace Eze','grace.eze@example.com','Royal Gems Academy, Owerri','08030000001','We have 420 students and would like a demo of the gate scanner and report cards next week.','Open',?)", ago(300));
    run("INSERT INTO app_updates(title,body,audience,created,created_by) VALUES(?,?,'all',?,NULL)", 'New: help bot and read ticks in Support',
      'When you send a message, the SIS help bot now replies straight away with the steps for common questions. Your messages also show blue ticks once someone from SIS has read them.', ago(600));

    // ---- Billing: next term's invoice for Greenfield (to show Pay now) and a receipt waiting for the Super Admin ----
    const t2 = one("SELECT id FROM terms WHERE school_id=1 AND name='Term 2'");
    const kids = one("SELECT COUNT(*) n FROM students WHERE school_id=1 AND status='Active'").n;
    if (!one("SELECT 1 FROM invoices WHERE id='INV-1054'")) run("INSERT INTO invoices(id,school_id,amount,due,status,term,term_id,created,students) VALUES('INV-1054',1,?,'2027-01-25','Due','Term 2, 2026/2027',?,?,?)", kids * 2500, t2 ? t2.id : null, iso(now), kids);
    const receipt = storage && storage.saveDataUrl(samplePdf(['SAMPLE RECEIPT (demo only, not a real payment)', 'Bank transfer to: SIS Demo, do not pay', 'From: Kings Crest College', 'Amount: NGN 5,375,000', 'Narration: INV-1051']), 'receipts');
    if (receipt && one("SELECT 1 FROM invoices WHERE id='INV-1051'")) run("INSERT INTO payments(reference,invoice_id,school_id,amount,provider,status,created,receipt,payer,sent_on,note) VALUES('BANK-INV-1051-demo','INV-1051',2,5375000,'Bank transfer','Pending',?,?,'Kings Crest College','" + ymd(now) + "','Paid from our school account at Zenith.')", ago(180), receipt);

    // ---- Parent app: a short history for the Okafor family (Tobi and Chidera) so the demo app is not empty ----
    // (taken from their last school day, so it matches the attendance the app shows)
    if (one("SELECT name FROM sqlite_master WHERE type='table' AND name='family_messages'")) {
      const fmt = hm => { const [h, m] = hm.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
      const when = (date, hm) => { const [y, mo, d] = date.split('-').map(Number), [h, m] = hm.split(':').map(Number); return new Date(y, mo - 1, d, h, m); };
      const msg = (sid, kind, body, w) => run('INSERT OR IGNORE INTO family_messages(school_id,student_id,kind,title,body,created,dedupe) VALUES(1,?,?,?,?,?,?)',
        sid, kind, 'Greenfield Secondary School', body, iso(w), `demo:${kind}:${sid}`);
      [['SIS/25/104', 'Tobi Okafor'], ['SIS/25/204', 'Chidera Okafor']].forEach(([sid, name]) => {
        const a = one('SELECT date, arr, dep FROM attendance WHERE student_id=? AND arr IS NOT NULL AND dep IS NOT NULL ORDER BY date DESC LIMIT 1', sid);
        if (!a) return;
        msg(sid, 'Arrival', `Dear parent, ${name} arrived at Greenfield Secondary School at ${fmt(a.arr)}.`, when(a.date, a.arr));
        msg(sid, 'Collected', `Dear parent, ${name} was collected from Greenfield Secondary School by Musa Danjuma (Driver) at ${fmt(a.dep)}.`, when(a.date, a.dep));
      });
    }

    // Sample bank details so visitors can see the Pay now screen (clearly not a real account)
    run("INSERT OR IGNORE INTO platform_settings(key,value) VALUES('bank',?)", JSON.stringify({
      bankName: 'Sample Bank (demo only)', accountName: 'SIS Demo, do not pay', accountNumber: '0000000000',
      instructions: 'This is the demo site. No real payment is needed.'
    }));
  });
};
