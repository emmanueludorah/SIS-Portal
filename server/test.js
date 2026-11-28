'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sis-test-'));
process.env.SIS_DB = path.join(tmpDir, 'test.db');
process.env.PORT = '0';
process.env.DEV_MODE = '1';

const server = require('./server');
const dbm = require('./db');
const crypto = require('node:crypto');
let baseUrl = '';

async function req(method, urlPath, body, cookie) {
  const headers = {};
  if (body !== undefined || method !== 'GET') headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const r = await fetch(baseUrl + urlPath, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : (method !== 'GET' ? '{}' : undefined)
  });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { }
  return { status: r.status, headers: r.headers, json, text, cookie: r.headers.get('set-cookie') };
}

async function loginAs(email) {
  const r = await req('POST', '/api/auth/login', { email, password: 'demo1234' });
  assert.equal(r.status, 200);
  assert.ok(r.cookie);
  return r.cookie.split(';')[0];
}

describe('SIS full-stack integration', () => {
  before(async () => {
    await new Promise(resolve => {
      if (server.listening) return resolve();
      server.once('listening', resolve);
    });
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(() => {
    server.close();
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { }
  });

  it('serves built React app and all static JS/CSS assets', async () => {
    const r = await req('GET', '/');
    assert.equal(r.status, 200);
    assert.ok(r.text.includes('id="root"'), 'Expected React root mount in index.html');
    const assets = [...r.text.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(m => m[1]);
    assert.ok(assets.length >= 2, 'Expected Vite JS and CSS bundle links in index.html');
    for (const p of assets) {
      const a = await req('GET', p);
      assert.equal(a.status, 200, `Expected 200 for ${p}`);
    }
  });

  it('enforces auth and role boundaries across all roles', async () => {
    const unauth = await req('GET', '/api/data');
    assert.equal(unauth.status, 401);

    const superCookie = await loginAs('super@sis.app');
    const adminCookie = await loginAs('admin@greenfield.sch');
    const teacherCookie = await loginAs('teacher@greenfield.sch');
    const studentCookie = await loginAs('student@greenfield.sch');

    // Separate gate login is deactivated
    const gateLogin = await req('POST', '/api/auth/login', { email: 'gate@greenfield.sch', password: 'demo1234' });
    assert.equal(gateLogin.status, 403);

    for (const [label, c] of [['super', superCookie], ['admin', adminCookie], ['teacher', teacherCookie], ['student', studentCookie]]) {
      const d = await req('GET', '/api/data', undefined, c);
      assert.equal(d.status, 200, `${label} /api/data failed`);
      assert.equal(d.json.me.role, label);
    }

    // Teacher cannot approve sheets
    const denied = await req('POST', '/api/sheets/1/approve', {}, teacherCookie);
    assert.equal(denied.status, 403);

    // Student cannot add student
    const deniedStu = await req('POST', '/api/students', { name: 'X' }, studentCookie);
    assert.equal(deniedStu.status, 403);
  });

  it('supports draft/full student registration, card deactivation, and gate manual entry', async () => {
    const adminCookie = await loginAs('admin@greenfield.sch');

    const invalidReg = await req('POST', '/api/students', { firstName: 'Kemi', surname: 'Ade' }, adminCookie);
    assert.equal(invalidReg.status, 400);
    assert.ok(invalidReg.json.fields.ph);
    assert.ok(invalidReg.json.fields.st);
    assert.ok(invalidReg.json.fields.lga);
    assert.ok(invalidReg.json.fields.psch);
    assert.ok(invalidReg.json.fields.gocc);
    assert.ok(invalidReg.json.fields.mbg);
    assert.ok(invalidReg.json.fields.conf_acc);

    const draft = await req('POST', '/api/students', {
      draft: true, firstName: 'Kemi', surname: 'Ade', classLevel: 'JSS 2', arm: 'A'
    }, adminCookie);
    assert.equal(draft.status, 200);
    assert.equal(draft.json.status, 'Draft');

    const photo = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/';
    const missingTransferDocs = await req('PUT', `/api/students/${encodeURIComponent(draft.json.id)}`, {
      firstName: 'Kemi', middleName: 'Bola', surname: 'Ade', gender: 'Female', dob: '2013-05-12',
      photo, nationality: 'Nigerian', stateOrigin: 'Lagos', lga: 'Ikeja', address: '14 Allen Avenue, Ikeja',
      admissionType: 'Transfer', admissionDate: '2026-11-28', session: '2026/2027', term: 'Term 1',
      section: 'Junior Secondary', classLevel: 'JSS 2', arm: 'A', boarding: 'Day', prevSchool: 'Oak College',
      guardian: {
        name: 'Mrs. Ade', rel: 'Mother', phone: '08031234599', email: 'mrs.ade@example.com',
        occupation: 'Accountant', address: '14 Allen Avenue, Ikeja', emergName: 'Mr. Ade', emergPhone: '08031234588'
      },
      medical: { bloodGroup: 'O+', genotype: 'AA', allergies: 'None', conditions: 'None', specialNeeds: 'None' },
      documents: { passport: 'kemi.jpg' },
      confirmation: { accurate: true, rules: true, dataConsent: true, signerName: 'Mrs. Ade' }
    }, adminCookie);
    assert.equal(missingTransferDocs.status, 400);
    assert.ok(missingTransferDocs.json.fields.doc_prev);
    assert.ok(missingTransferDocs.json.fields.doc_trans);

    const completed = await req('PUT', `/api/students/${encodeURIComponent(draft.json.id)}`, {
      firstName: 'Kemi', middleName: 'Bola', surname: 'Ade', gender: 'Female', dob: '2013-05-12',
      photo, nationality: 'Nigerian', stateOrigin: 'Lagos', lga: 'Ikeja', address: '14 Allen Avenue, Ikeja',
      admissionType: 'Transfer', admissionDate: '2026-11-28', session: '2026/2027', term: 'Term 1',
      section: 'Junior Secondary', classLevel: 'JSS 2', arm: 'A', boarding: 'Day', prevSchool: 'Oak College',
      guardian: {
        name: 'Mrs. Ade', rel: 'Mother', phone: '08031234599', email: 'mrs.ade@example.com',
        occupation: 'Accountant', address: '14 Allen Avenue, Ikeja', emergName: 'Mr. Ade', emergPhone: '08031234588'
      },
      medical: { bloodGroup: 'O+', genotype: 'AA', allergies: 'None', conditions: 'None', specialNeeds: 'None' },
      documents: { passport: 'kemi.jpg', prevResult: 'result.pdf', transferCert: 'transfer.pdf' },
      confirmation: { accurate: true, rules: true, dataConsent: true, signerName: 'Mrs. Ade' }
    }, adminCookie);
    assert.equal(completed.status, 200);
    assert.equal(completed.json.status, 'Active');
    assert.equal(completed.json.confirmation.cls, 'JSS 2A');
    const sid = completed.json.id;

    // Issue student portal activation link using guardian/student email, activate, sign in, and change password
    const portalInvite = await req('POST', `/api/students/${encodeURIComponent(sid)}/portal`, { email: 'kemi.ade@gmail.com' }, adminCookie);
    assert.equal(portalInvite.status, 200);
    assert.ok(portalInvite.json.devLink && portalInvite.json.devLink.includes('?t='));
    const tok = new URL(portalInvite.json.devLink).searchParams.get('t');
    const tokInfo = await req('GET', `/api/auth/token/${encodeURIComponent(tok)}`);
    assert.equal(tokInfo.status, 200);
    assert.equal(tokInfo.json.role, 'Student');

    const activated = await req('POST', '/api/auth/invite', { token: tok, password: 'FirstPassword1', terms: true });
    assert.equal(activated.status, 200);

    const stuLogin = await req('POST', '/api/auth/login', { email: 'kemi.ade@gmail.com', password: 'FirstPassword1' });
    assert.equal(stuLogin.status, 200);
    assert.equal(stuLogin.json.user.studentId, sid);
    const stuCookie = stuLogin.cookie.split(';')[0];

    const changePw = await req('POST', '/api/auth/password', { current: 'FirstPassword1', password: 'MyOwnPassword2' }, stuCookie);
    assert.equal(changePw.status, 200);
    const relogin = await req('POST', '/api/auth/login', { email: 'kemi.ade@gmail.com', password: 'MyOwnPassword2' });
    assert.equal(relogin.status, 200);

    const gen = await req('POST', `/api/cards/${encodeURIComponent(sid)}`, { action: 'generate' }, adminCookie);
    assert.equal(gen.status, 200);

    const deact = await req('POST', `/api/cards/${encodeURIComponent(sid)}`, { action: 'deactivate' }, adminCookie);
    assert.equal(deact.status, 200);

    const badScan = await req('POST', '/api/gate/scan', { mode: 'Arrival', code: sid }, adminCookie);
    assert.equal(badScan.status, 200);
    assert.equal(badScan.json.type, 'invalid');

    const manual = await req('POST', '/api/gate/scan', { mode: 'Arrival', studentId: sid, manual: { reason: 'Forgotten card' } }, adminCookie);
    assert.equal(manual.status, 200);
    assert.equal(manual.json.type, 'success');

    // School Admin sees updated counts and can also scan departures inside Admin dashboard
    const adminData = await req('GET', '/api/data', undefined, adminCookie);
    assert.equal(adminData.status, 200);
    assert.ok(adminData.json.counts && adminData.json.counts.arr >= 1);
    const adminDep = await req('POST', '/api/gate/scan', { mode: 'Departure', studentId: sid, manual: { reason: 'Authorized exception' } }, adminCookie);
    assert.equal(adminDep.status, 200);
    assert.equal(adminDep.json.type, 'success');
  });

  it('supports teacher score edit/submit, admin approve/publish, and student CBT flow', async () => {
    const teacherCookie = await loginAs('teacher@greenfield.sch');
    const adminCookie = await loginAs('admin@greenfield.sch');
    const studentCookie = await loginAs('student@greenfield.sch');

    const tData = await req('GET', '/api/data', undefined, teacherCookie);
    const sheet = tData.json.sheets.find(s => s.cls === 'JSS 2A' && s.subject === 'Mathematics');
    assert.ok(sheet);
    const fixedRows = sheet.scores.map(r => Object.assign({}, r, {
      ca1: r.ca1 == null ? 8 : Math.min(10, r.ca1),
      ca2: r.ca2 == null ? 8 : Math.min(10, r.ca2),
      test: r.test == null ? 16 : Math.min(20, r.test),
      assign: r.assign == null ? 8 : Math.min(10, r.assign),
      exam: r.exam == null ? 40 : Math.min(50, r.exam)
    }));
    const sub = await req('POST', `/api/sheets/${sheet.id}/submit`, { rows: fixedRows }, teacherCookie);
    assert.equal(sub.status, 200);

    const app = await req('POST', `/api/sheets/${sheet.id}/approve`, {}, adminCookie);
    assert.equal(app.status, 200);
    const pub = await req('POST', `/api/sheets/${sheet.id}/publish`, {}, adminCookie);
    assert.equal(pub.status, 200);

    // Student live CBT exam start, save, submit
    const sData = await req('GET', '/api/data', undefined, studentCookie);
    const liveExam = sData.json.exams.find(e => e.status === 'Live');
    assert.ok(liveExam);

    const start = await req('POST', `/api/exams/${liveExam.id}/start`, {}, studentCookie);
    assert.equal(start.status, 200);
    const aid = start.json.attempt.id;
    const answers = {};
    start.json.questions.forEach(q => { answers[q.id] = 0; });

    const save = await req('PUT', `/api/attempts/${aid}`, { answers, flags: [start.json.questions[0].id], cur: 0 }, studentCookie);
    assert.equal(save.status, 200);

    const finish = await req('POST', `/api/attempts/${aid}/submit`, { answers, flags: [], cur: 0 }, studentCookie);
    assert.equal(finish.status, 200);
    assert.ok(finish.json.ref.startsWith('CBT-'));

    // Teacher sets an upcoming CA Test -> appears in student portal with start date, blocked until start time; immediate start time opens immediately
    const td2 = await req('GET', '/api/data', undefined, teacherCookie);
    const mqid = td2.json.questions.find(q => q.subject === 'Mathematics')?.id;
    assert.ok(mqid);
    const tom = new Date(Date.now() + 86400000);
    const pad2 = n => String(n).padStart(2, '0');
    const tomDate = `${tom.getFullYear()}-${pad2(tom.getMonth() + 1)}-${pad2(tom.getDate())}`;

    const upcomingCA = await req('POST', '/api/exams', {
      title: 'JSS 2 Math CA Test 1',
      kind: 'CA Test',
      cls: 'JSS 2A',
      subject: 'Mathematics',
      date: tomDate,
      time: '10:00',
      mins: 20,
      questionIds: [mqid],
      publish: true
    }, teacherCookie);
    assert.equal(upcomingCA.status, 200);

    const sUpcomingData = await req('GET', '/api/data', undefined, studentCookie);
    const foundCA = sUpcomingData.json.exams.find(e => e.id === upcomingCA.json.id);
    assert.ok(foundCA);
    assert.equal(foundCA.kind, 'CA Test');
    assert.equal(foundCA.status, 'Scheduled');
    assert.ok(foundCA.starts);

    const earlyStart = await req('POST', `/api/exams/${upcomingCA.json.id}/start`, {}, studentCookie);
    assert.equal(earlyStart.status, 400);

    const nowD = new Date();
    const nowDate = `${nowD.getFullYear()}-${pad2(nowD.getMonth() + 1)}-${pad2(nowD.getDate())}`;
    const nowTime = `${pad2(nowD.getHours())}:${pad2(nowD.getMinutes())}`;
    const openCA = await req('POST', '/api/exams', {
      title: 'JSS 2 Math CA Test Open Now',
      kind: 'CA Test',
      cls: 'JSS 2A',
      subject: 'Mathematics',
      date: nowDate,
      time: nowTime,
      mins: 20,
      questionIds: [mqid],
      publish: true
    }, teacherCookie);
    assert.equal(openCA.status, 200);
    const sOpenData = await req('GET', '/api/data', undefined, studentCookie);
    const foundOpenCA = sOpenData.json.exams.find(e => e.id === openCA.json.id);
    assert.equal(foundOpenCA.status, 'Live');
  });

  it('supports school sign-up with personal Gmail and Google sign-in/sign-up', async () => {
    const cfg = await req('GET', '/api/auth/config');
    assert.equal(cfg.status, 200);
    assert.equal(cfg.json.devGoogle, true);

    const emailRes = await req('POST', '/api/auth/signup', {
      schoolName: 'Sunrise Academy',
      city: 'Lagos',
      plan: 'Standard',
      name: 'Mrs. Chidinma Okonkwo',
      email: 'sunrise.academy@gmail.com',
      password: 'Password123',
      terms: true
    });
    assert.equal(emailRes.status, 200);
    assert.equal(emailRes.json.user.role, 'admin');
    assert.equal(emailRes.json.user.school.name, 'Sunrise Academy');
    assert.ok(emailRes.cookie);

    const emailData = await req('GET', '/api/data', undefined, emailRes.cookie.split(';')[0]);
    assert.equal(emailData.status, 200);
    assert.equal(emailData.json.school.name, 'Sunrise Academy');
    assert.ok(emailData.json.term);

    // Duplicate email rejected
    const dupRes = await req('POST', '/api/auth/signup', {
      schoolName: 'Another School',
      name: 'Someone',
      email: 'sunrise.academy@gmail.com',
      password: 'Password123',
      terms: true
    });
    assert.equal(dupRes.status, 409);

    // Google sign-up creates a school and signs in
    const gSignup = await req('POST', '/api/auth/google', {
      intent: 'signup',
      schoolName: 'Royal Crown Academy',
      city: 'Abuja',
      plan: 'Premium',
      name: 'Mr. Musa Ibrahim',
      email: 'royalcrown@gmail.com',
      terms: true
    });
    assert.equal(gSignup.status, 200);
    assert.equal(gSignup.json.user.role, 'admin');
    assert.equal(gSignup.json.user.school.name, 'Royal Crown Academy');

    // Password login rejects Google-only account cleanly
    const pwAttempt = await req('POST', '/api/auth/login', { email: 'royalcrown@gmail.com', password: 'Password123' });
    assert.equal(pwAttempt.status, 401);
    assert.ok(pwAttempt.json.error.includes('Google'));

    // Google sign-in succeeds for Google account, rejects email-only account in local dev mode
    const gSignin = await req('POST', '/api/auth/google', { intent: 'signin', email: 'royalcrown@gmail.com' });
    assert.equal(gSignin.status, 200);
    assert.ok(gSignin.cookie);

    const gEmailOnly = await req('POST', '/api/auth/google', { intent: 'signin', email: 'sunrise.academy@gmail.com' });
    assert.equal(gEmailOnly.status, 403);
  });

  it('allows school admins to delete staff/students and super admins to delete schools', async () => {
    const adminCookie = await loginAs('admin@greenfield.sch');
    const superCookie = await loginAs('super@sis.app');

    // School Admin cannot delete own account
    const adminMe = await req('GET', '/api/data', undefined, adminCookie);
    const selfDel = await req('DELETE', `/api/staff/${adminMe.json.me.id}`, undefined, adminCookie);
    assert.equal(selfDel.status, 400);

    // School Admin deletes a teacher who left (even one assigned to classes/subjects/sheets)
    const staffToDel = adminMe.json.staff.find(s => s.email === 'c.okafor@greenfield.sch');
    assert.ok(staffToDel);
    const delStaff = await req('DELETE', `/api/staff/${staffToDel.id}`, undefined, adminCookie);
    assert.equal(delStaff.status, 200);
    const afterStaff = await req('GET', '/api/data', undefined, adminCookie);
    assert.equal(afterStaff.json.staff.some(s => s.id === staffToDel.id), false);

    // School Admin deletes a student who left (including cards/scores)
    const delStu = await req('DELETE', '/api/students/SIS%2F24%2F008', undefined, adminCookie);
    assert.equal(delStu.status, 200);
    const afterStu = await req('GET', '/api/data', undefined, adminCookie);
    assert.equal(afterStu.json.students.some(s => s.id === 'SIS/24/008'), false);

    // Super Admin deletes a school and all its records cleanly
    const superData = await req('GET', '/api/data', undefined, superCookie);
    const targetSchool = superData.json.schools.find(s => s.name === 'Sunrise Academy');
    assert.ok(targetSchool);
    const delSchool = await req('DELETE', `/api/schools/${targetSchool.id}`, undefined, superCookie);
    assert.equal(delSchool.status, 200);
    const afterSuper = await req('GET', '/api/data', undefined, superCookie);
    assert.equal(afterSuper.json.schools.some(s => s.id === targetSchool.id), false);
  });

  it('populates JSS & SS department subjects, adds/deletes subjects, and restricts CBT to JSS/SS', async () => {
    const adminCookie = await loginAs('admin@greenfield.sch');
    const teacherCookie = await loginAs('teacher@greenfield.sch');

    // Create SS 1 Arts and Primary 4A classes
    const artsCls = await req('POST', '/api/classes', { name: 'SS 1 Arts', department: 'Arts' }, adminCookie);
    assert.equal(artsCls.status, 200);
    const priCls = await req('POST', '/api/classes', { name: 'Primary 4A' }, adminCookie);
    assert.equal(priCls.status, 200);

    const d = await req('GET', '/api/data', undefined, adminCookie);
    const artsSubjs = d.json.assignments.filter(a => a.cls === 'SS 1 Arts').map(a => a.subject);
    assert.ok(artsSubjs.includes('Literature in English'));
    assert.ok(artsSubjs.includes('Citizenship and Heritage Studies'));
    assert.ok(artsSubjs.includes('Catering Craft'));

    const jssSubjs = d.json.assignments.filter(a => a.cls === 'JSS 2A').map(a => a.subject);
    assert.ok(jssSubjs.includes('Intermediate Science'));
    assert.ok(jssSubjs.includes('Social and Citizenship Studies'));
    assert.ok(jssSubjs.includes('Trade Subject'));

    // Add and delete a custom subject
    const addSj = await req('POST', '/api/assignments', { cls: 'SS 1 Arts', subject: 'Robotics' }, adminCookie);
    assert.equal(addSj.status, 200);
    const dupSj = await req('POST', '/api/assignments', { cls: 'SS 1 Arts', subject: 'Robotics' }, adminCookie);
    assert.equal(dupSj.status, 409);
    const delSj = await req('DELETE', '/api/assignments', { cls: 'SS 1 Arts', subject: 'Robotics' }, adminCookie);
    assert.equal(delSj.status, 200);

    // CBT creation blocked for Primary / Early Childhood classes
    const td = await req('GET', '/api/data', undefined, teacherCookie);
    const qid = td.json.questions.find(q => q.subject === 'Mathematics')?.id;
    assert.ok(qid);
    const badExam = await req('POST', '/api/exams', {
      title: 'Primary 4 Test',
      cls: 'Primary 4A',
      subject: 'Mathematics',
      date: '2026-12-01',
      time: '09:00',
      mins: 30,
      questionIds: [qid]
    }, teacherCookie);
    assert.equal(badExam.status, 400);
    assert.ok(badExam.json.error.includes('Junior and Senior Secondary'));
  });

  it('supports school logo settings and school calendar events with unread notifications', async () => {
    const adminCookie = await loginAs('admin@greenfield.sch');
    const teacherCookie = await loginAs('teacher@greenfield.sch');
    const studentCookie = await loginAs('student@greenfield.sch');

    const logoData = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const saveLogo = await req('PUT', '/api/settings/logo', { logo: logoData }, adminCookie);
    assert.equal(saveLogo.status, 200);
    assert.equal(saveLogo.json.logo, logoData);

    const saveSch = await req('PUT', '/api/settings/school', {
      name: 'Greenfield Secondary School',
      motto: 'Knowledge and character',
      email: 'info@greenfield.sch',
      phone: '',
      address: '12 School Road, Ikeja, Lagos',
      logo: logoData
    }, adminCookie);
    assert.equal(saveSch.status, 200);

    const postEv = await req('POST', '/api/events', {
      title: 'Inter-House Sports Day',
      category: 'Sports',
      eventDate: '2026-12-10',
      startTime: '09:00',
      endTime: '14:00',
      location: 'Main Field',
      audience: 'All',
      description: 'All students and teachers should gather at the main field in house colors.'
    }, adminCookie);
    assert.equal(postEv.status, 200);

    const postTeachersOnly = await req('POST', '/api/events', {
      title: 'Staff Curriculum Briefing',
      category: 'PTA / Meeting',
      eventDate: '2026-12-11',
      startTime: '15:00',
      audience: 'Teachers',
      description: 'Briefing in the staff room.'
    }, adminCookie);
    assert.equal(postTeachersOnly.status, 200);

    // Student sees only public/student event + unread badge = 1
    const sData1 = await req('GET', '/api/data', undefined, studentCookie);
    assert.equal(sData1.json.school.logo, logoData);
    assert.equal(sData1.json.eventsUnread, 1);
    assert.equal(sData1.json.events.length, 1);
    assert.equal(sData1.json.events[0].title, 'Inter-House Sports Day');

    // Teacher sees both events + unread badge = 2
    const tData1 = await req('GET', '/api/data', undefined, teacherCookie);
    assert.equal(tData1.json.eventsUnread, 2);
    assert.equal(tData1.json.events.length, 2);

    // Marking seen clears unread count
    const seenRes = await req('POST', '/api/events/seen', {}, studentCookie);
    assert.equal(seenRes.status, 200);
    const sData2 = await req('GET', '/api/data', undefined, studentCookie);
    assert.equal(sData2.json.eventsUnread, 0);

    // Admin deletes event
    const delEv = await req('DELETE', `/api/events/${postTeachersOnly.json.id}`, undefined, adminCookie);
    assert.equal(delEv.status, 200);
  });
  it('bills per term, carries late students forward, automates overdue/reminders/suspension, and takes payments', async () => {
    const superCookie = await loginAs('super@sis.app');
    const billing = server.billing;
    const fullStudent = (first, phone) => ({
      firstName: first, middleName: 'Test', surname: 'Pupil', gender: 'Female', dob: '2013-05-12',
      photo: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/', nationality: 'Nigerian', stateOrigin: 'Lagos', lga: 'Ikeja', address: '1 Test Road, Ikeja',
      admissionType: 'Transfer', admissionDate: '2026-11-28', session: '2026/2027', term: 'Term 1',
      section: 'Junior Secondary', classLevel: 'JSS 1', arm: 'A', boarding: 'Day', prevSchool: 'Oak College',
      guardian: { name: 'Mrs. Pupil', rel: 'Mother', phone, email: 'parent.' + first.toLowerCase() + '@example.com', occupation: 'Trader', address: '1 Test Road, Ikeja', emergName: 'Mr. Pupil', emergPhone: '08031234588' },
      medical: { bloodGroup: 'O+', genotype: 'AA', allergies: 'None', conditions: 'None', specialNeeds: 'None' },
      documents: { passport: 'p.jpg', prevResult: 'r.pdf', transferCert: 't.pdf' },
      confirmation: { accurate: true, rules: true, dataConsent: true, signerName: 'Mrs. Pupil' }
    });

    // Onboard a new school, activate its admin, switch it from Trial to Active
    const ob = await req('POST', '/api/schools', { name: 'Billing Test College', email: 'admin@billingtest.sch', city: 'Lagos', plan: 'Basic' }, superCookie);
    assert.equal(ob.status, 200);
    const tok = new URL(ob.json.devLink).searchParams.get('t');
    assert.equal((await req('POST', '/api/auth/invite', { token: tok, password: 'Billing123', terms: true })).status, 200);
    const sd = await req('GET', '/api/data', undefined, superCookie);
    const sch = sd.json.schools.find(x => x.name === 'Billing Test College');
    // Trial schools are not billed
    let gen = await req('POST', '/api/invoices/generate', {}, superCookie);
    assert.equal(gen.status, 200);
    assert.ok(!gen.json.made.some(m => m.school === 'Billing Test College'));
    assert.equal((await req('POST', `/api/schools/${sch.id}/status`, { status: 'Active' }, superCookie)).status, 200);

    const login = await req('POST', '/api/auth/login', { email: 'admin@billingtest.sch', password: 'Billing123' });
    const admin = login.cookie.split(';')[0];
    for (const [n, ph] of [['Ada', '08031110001'], ['Bayo', '08031110002']]) {
      assert.equal((await req('POST', '/api/students', fullStudent(n, ph), admin)).status, 200);
    }

    // Term 1 invoice: 2 students x N900 (Basic), due in 14 days by default
    gen = await req('POST', '/api/invoices/generate', {}, superCookie);
    const inv1 = gen.json.made.find(m => m.school === 'Billing Test College');
    assert.ok(inv1);
    assert.equal(inv1.students, 2);
    assert.equal(inv1.carried, 0);
    assert.equal(inv1.amount, 1800);
    assert.equal(inv1.due, billing.addDays(dbm.ymd(new Date()), 14));
    // Generating again does not bill the same term twice
    gen = await req('POST', '/api/invoices/generate', {}, superCookie);
    assert.ok(!gen.json.made.some(m => m.school === 'Billing Test College'));

    // A student added after the invoice is carried into next term's invoice
    assert.equal((await req('POST', '/api/students', fullStudent('Chika', '08031110003'), admin)).status, 200);
    assert.equal((await req('PUT', '/api/billing/settings', { dueDays: 30, graceDays: 7, reminders: [-3, 0, 3], graceAction: 'banner' }, superCookie)).status, 200);
    assert.equal((await req('POST', '/api/terms/close', {}, admin)).status, 200);
    gen = await req('POST', '/api/invoices/generate', {}, superCookie);
    const inv2 = gen.json.made.find(m => m.school === 'Billing Test College');
    assert.ok(inv2);
    assert.equal(inv2.students, 3);
    assert.equal(inv2.carried, 1);
    assert.equal(inv2.amount, 4 * 900);
    assert.equal(inv2.due, billing.addDays(dbm.ymd(new Date()), 30));
    const detail = await req('GET', `/api/invoices/${inv2.id}`, undefined, admin);
    assert.equal(detail.status, 200);
    assert.equal(detail.json.carried.length, 1);
    assert.ok(detail.json.lines.some(l => l.label.startsWith('Late additions from Term 1')));
    // Other schools cannot see this invoice
    const otherAdmin = await loginAs('admin@greenfield.sch');
    assert.equal((await req('GET', `/api/invoices/${inv2.id}`, undefined, otherAdmin)).status, 404);

    // Settle term 1 manually so only inv2 is open
    assert.equal((await req('POST', `/api/invoices/${inv1.id}/paid`, {}, superCookie)).status, 200);

    // Reminder 3 days before the due date (sent once)
    const outboxFor = id => dbm.all("SELECT * FROM outbox WHERE subject LIKE ?", `%${id}%`).length;
    await billing.runDaily({ date: billing.addDays(inv2.due, -3), force: true });
    assert.equal(outboxFor(inv2.id), 1);
    await billing.runDaily({ date: billing.addDays(inv2.due, -3), force: true });
    assert.equal(outboxFor(inv2.id), 1);
    let ad = await req('GET', '/api/data', undefined, admin);
    assert.ok(ad.json.invoices.find(i => i.id === inv2.id));

    // Overdue the day after the due date
    await billing.runDaily({ date: billing.addDays(inv2.due, 1), force: true });
    assert.equal(dbm.one('SELECT status FROM invoices WHERE id=?', inv2.id).status, 'Overdue');
    assert.equal(billing.schoolAlert(sch.id, billing.addDays(inv2.due, 1)).level, 'bad');

    // Banner mode: nothing is suspended after the grace period
    await billing.runDaily({ date: billing.addDays(inv2.due, 9), force: true });
    assert.equal(dbm.one('SELECT status FROM schools WHERE id=?', sch.id).status, 'Active');

    // Suspend mode: the school is suspended after the grace period
    await req('PUT', '/api/billing/settings', { dueDays: 30, graceDays: 7, reminders: [-3, 0, 3], graceAction: 'suspend' }, superCookie);
    const sum = await billing.runDaily({ date: billing.addDays(inv2.due, 9), force: true });
    assert.ok(sum.suspended >= 1); // seeded schools with old unpaid invoices are suspended too
    const susp = dbm.one('SELECT status, suspended_reason FROM schools WHERE id=?', sch.id);
    assert.deepEqual([susp.status, susp.suspended_reason], ['Suspended', 'billing']);

    // The School Admin can still sign in, but only to pay
    const relog = await req('POST', '/api/auth/login', { email: 'admin@billingtest.sch', password: 'Billing123' });
    assert.equal(relog.status, 200);
    const locked = relog.cookie.split(';')[0];
    ad = await req('GET', '/api/data', undefined, locked);
    assert.equal(ad.json.billingLocked, true);
    const blocked = await req('POST', '/api/students', fullStudent('Dayo', '08031110004'), locked);
    assert.equal(blocked.status, 403);
    assert.equal(blocked.json.billingLock, true);

    // Pay (dev mode without Paystack = simulated payment) -> access restored automatically
    const pay = await req('POST', `/api/billing/invoices/${inv2.id}/pay`, {}, locked);
    assert.equal(pay.json.simulate, true);
    assert.equal((await req('POST', `/api/billing/invoices/${inv2.id}/simulate`, {}, locked)).status, 200);
    assert.equal(dbm.one('SELECT status FROM invoices WHERE id=?', inv2.id).status, 'Paid');
    assert.equal(dbm.one('SELECT status FROM schools WHERE id=?', sch.id).status, 'Active');
    ad = await req('GET', '/api/data', undefined, locked);
    assert.equal(ad.json.billingLocked, undefined);

    // Paystack webhook: rejected without the key, rejected with a bad signature, settles with a valid one
    const inv3 = dbm.one("SELECT * FROM invoices WHERE status<>'Paid' AND school_id=2");
    dbm.run("INSERT INTO payments(reference,invoice_id,school_id,amount,provider,status,created) VALUES('TESTREF1',?,?,?,'Paystack','Pending',?)", inv3.id, inv3.school_id, inv3.amount, new Date().toISOString());
    const body = JSON.stringify({ event: 'charge.success', data: { reference: 'TESTREF1', status: 'success', amount: inv3.amount * 100, currency: 'NGN', channel: 'card' } });
    const hook = sig => fetch(baseUrl + '/api/paystack/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-paystack-signature': sig }, body });
    assert.equal((await hook('x')).status, 404);
    process.env.PAYSTACK_SECRET_KEY = 'sk_test_dummy';
    try {
      assert.equal((await hook('0'.repeat(128))).status, 401);
      const sig = crypto.createHmac('sha512', 'sk_test_dummy').update(body).digest('hex');
      assert.equal((await hook(sig)).status, 200);
      assert.equal(dbm.one('SELECT status FROM invoices WHERE id=?', inv3.id).status, 'Paid');
      assert.equal(dbm.one("SELECT status FROM payments WHERE reference='TESTREF1'").status, 'Success');
    } finally {
      delete process.env.PAYSTACK_SECRET_KEY;
    }
  });
});
