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

module.exports = function addDemoExtras({ one, run, tx, ymd, hhmm }) {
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
    // Sample bank details so visitors can see the Pay now screen (clearly not a real account)
    run("INSERT OR IGNORE INTO platform_settings(key,value) VALUES('bank',?)", JSON.stringify({
      bankName: 'Sample Bank (demo only)', accountName: 'SIS Demo, do not pay', accountNumber: '0000000000',
      instructions: 'This is the demo site. No real payment is needed.'
    }));
  });
};
