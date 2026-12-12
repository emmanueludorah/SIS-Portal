'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sis-test-'));
process.env.SIS_RATE_LIMIT = 'off'; // the security test turns limits on for itself
process.env.SIS_DB = path.join(tmpDir, 'test.db');
process.env.PORT = '0';
process.env.DEV_MODE = '1';
process.env.SIS_PUSH_TEST = '1'; // lets the parent app send to a fake push service on 127.0.0.1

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
    assert.ok(!invalidReg.json.fields.psch && !invalidReg.json.fields.aarm); // previous school and class arm are optional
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
    assert.equal(emailData.json.school.settings.reportColor || '', ''); // no logo → SIS colours

    // sign-up with a logo keeps the colours read from it
    const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const logoSignup = await req('POST', '/api/auth/signup', {
      schoolName: 'Crown Heights College', city: 'Abuja', plan: 'Standard', logo: tinyPng,
      reportColor: '#800020', reportAccent: '#e6b41e', name: 'Mr. Bayo Ade', email: 'crown.heights@gmail.com', password: 'Password123', terms: true
    });
    assert.equal(logoSignup.status, 200);
    const crownCookie = logoSignup.cookie.split(';')[0];
    let crown = (await req('GET', '/api/data', undefined, crownCookie)).json.school.settings;
    assert.equal(crown.reportColor, '#800020');
    assert.equal(crown.reportAccent, '#E6B41E');
    // uploading a new logo with colours updates them; junk colours are ignored
    assert.equal((await req('PUT', '/api/settings/logo', { logo: tinyPng, reportColor: '#006E32', reportAccent: 'gold' }, crownCookie)).status, 200);
    crown = (await req('GET', '/api/data', undefined, crownCookie)).json.school.settings;
    assert.equal(crown.reportColor, '#006E32');
    assert.equal(crown.reportAccent, '');

    // sign-up can start in any term; Settings can change the current term later
    const termSignup = await req('POST', '/api/auth/signup', {
      schoolName: 'Harmony Schools', city: 'Enugu', plan: 'Basic', term: 'Term 2',
      name: 'Mrs. Ngozi Eze', email: 'harmony.schools@gmail.com', password: 'Password123', terms: true
    });
    assert.equal(termSignup.status, 200);
    const harmonyCookie = termSignup.cookie.split(';')[0];
    const termsOf = async () => (await req('GET', '/api/data', undefined, harmonyCookie)).json.terms.map(t => t.name + ':' + t.status).join(',');
    assert.equal(await termsOf(), 'Term 1:Closed,Term 2:Active,Term 3:Scheduled');
    const d0 = new Date(), expSession = d0.getMonth() >= 8 ? `${d0.getFullYear()}/${d0.getFullYear() + 1}` : `${d0.getFullYear() - 1}/${d0.getFullYear()}`;
    assert.equal((await req('GET', '/api/data', undefined, harmonyCookie)).json.terms[0].session, expSession);
    assert.equal((await req('POST', '/api/terms/current', { term: 'Term 3' }, harmonyCookie)).status, 200);
    assert.equal(await termsOf(), 'Term 1:Closed,Term 2:Closed,Term 3:Active');
    assert.equal((await req('POST', '/api/terms/current', { term: 'Term 1' }, harmonyCookie)).status, 200); // correcting a mistake
    assert.equal(await termsOf(), 'Term 1:Active,Term 2:Scheduled,Term 3:Scheduled');
    assert.equal((await req('POST', '/api/terms/current', { term: 'Term 4' }, harmonyCookie)).status, 400);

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
    const afterStu = await req('GET', '/api/students?q=' + encodeURIComponent('SIS/24/008'), undefined, adminCookie);
    assert.equal(afterStu.json.rows.some(s => s.id === 'SIS/24/008'), false);

    // Super Admin deletes a school and all its records cleanly
    const superData = await req('GET', '/api/super/schools?q=Sunrise', undefined, superCookie);
    const targetSchool = superData.json.rows.find(s => s.name === 'Sunrise Academy');
    assert.ok(targetSchool);
    const delSchool = await req('DELETE', `/api/schools/${targetSchool.id}`, undefined, superCookie);
    assert.equal(delSchool.status, 200);
    const afterSuper = await req('GET', '/api/super/schools?q=Sunrise', undefined, superCookie);
    assert.equal(afterSuper.json.rows.some(s => s.id === targetSchool.id), false);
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
    assert.ok(badExam.json.error.includes('JSS and SS'));
  });

  it('supports school logo settings and school calendar events with unread notifications', async () => {
    const adminCookie = await loginAs('admin@greenfield.sch');
    const teacherCookie = await loginAs('teacher@greenfield.sch');
    const studentCookie = await loginAs('student@greenfield.sch');

    const logoData = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const saveLogo = await req('PUT', '/api/settings/logo', { logo: logoData }, adminCookie);
    assert.equal(saveLogo.status, 200);
    // the logo is stored as a file, not inside the database
    assert.match(saveLogo.json.logo, /^\/uploads\/logos\/[a-f0-9]{64}\.png$/);
    const logoUrl = saveLogo.json.logo;
    const img = await fetch(baseUrl + logoUrl);
    assert.equal(img.status, 200);
    assert.equal(img.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await img.arrayBuffer()), Buffer.from(logoData.split(',')[1], 'base64'));
    assert.equal((await fetch(baseUrl + '/uploads/logos/../../server/db.js')).status, 404);
    assert.equal((await req('PUT', '/api/settings/logo', { logo: 'data:image/png;base64,bm90IGFuIGltYWdl' }, adminCookie)).status, 400); // not really a PNG

    const saveSch = await req('PUT', '/api/settings/school', {
      name: 'Greenfield Secondary School',
      motto: 'Knowledge and character',
      email: 'info@greenfield.sch',
      phone: '',
      address: '12 School Road, Ikeja, Lagos',
      logo: logoUrl // sending back the stored URL keeps the logo
    }, adminCookie);
    assert.equal(saveSch.status, 200);
    assert.equal(dbm.one('SELECT logo FROM schools WHERE id=1').logo, logoUrl);

    // report card colours: saved per school, bad values rejected, empty = SIS default
    const schBase = { name: 'Greenfield Secondary School', motto: 'Knowledge and character', email: 'info@greenfield.sch', phone: '', address: '12 School Road, Ikeja, Lagos' };
    const badColour = await req('PUT', '/api/settings/school', { ...schBase, reportColor: 'red', reportAccent: '#EAB308' }, adminCookie);
    assert.equal(badColour.status, 400);
    assert.ok(badColour.json.fields.rcMain);
    const goodColour = await req('PUT', '/api/settings/school', { ...schBase, reportColor: '#7f1d1d', reportAccent: '#EAB308' }, adminCookie);
    assert.equal(goodColour.status, 200);
    let schData = (await req('GET', '/api/data', undefined, adminCookie)).json.school.settings;
    assert.equal(schData.reportColor, '#7F1D1D');
    assert.equal(schData.reportAccent, '#EAB308');
    assert.equal((await req('PUT', '/api/settings/school', { ...schBase, reportColor: '', reportAccent: '' }, adminCookie)).status, 200);
    schData = (await req('GET', '/api/data', undefined, adminCookie)).json.school.settings;
    assert.equal(schData.reportColor, '');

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
    assert.equal(sData1.json.school.logo, logoUrl);

    // older databases: images stored inline are moved into files on startup
    const inline = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/';
    dbm.run("UPDATE students SET photo=? WHERE id='SIS/24/003'", inline);
    assert.ok(server.storage.migrate({ all: dbm.all, run: dbm.run, db: dbm.db }) >= 1);
    const moved = dbm.one("SELECT photo FROM students WHERE id='SIS/24/003'").photo;
    assert.match(moved, /^\/uploads\/students\//);
    assert.equal((await fetch(baseUrl + moved)).status, 200);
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
    const sd = await req('GET', '/api/super/schools?q=' + encodeURIComponent('Billing Test College'), undefined, superCookie);
    const sch = sd.json.rows.find(x => x.name === 'Billing Test College');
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
    // Moving to the next term makes its invoice automatically and emails the School Admin
    const closed = await req('POST', '/api/terms/close', {}, admin);
    assert.equal(closed.status, 200);
    const inv2 = closed.json.invoice;
    assert.ok(inv2);
    assert.ok(dbm.one("SELECT 1 FROM outbox WHERE to_addr='admin@billingtest.sch' AND subject LIKE 'Your SIS invoice for Term 2%'"));
    gen = await req('POST', '/api/invoices/generate', {}, superCookie);
    assert.ok(!gen.json.made.some(m => m.school === 'Billing Test College')); // not billed twice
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
  it('builds report cards with class position, subject stats, cumulative results and comments', async () => {
    const adminCookie = await loginAs('admin@greenfield.sch');
    const teacherCookie = await loginAs('teacher@greenfield.sch'); // form teacher of JSS 2A
    const term = 'Term 1, 2026/2027';

    const cls = await req('GET', `/api/reportcards/classes?term=${encodeURIComponent(term)}`, undefined, adminCookie);
    assert.equal(cls.status, 200);
    assert.ok(cls.json.classes.includes('JSS 2A'));
    const rc = await req('GET', `/api/reportcards?term=${encodeURIComponent(term)}&cls=JSS%202A`, undefined, adminCookie);
    assert.equal(rc.status, 200);
    const list = rc.json.students;
    assert.ok(list.length >= 5);
    // positions are consistent with averages (ties share a position)
    for (let i = 1; i < list.length; i++) assert.ok(list[i - 1].avg >= list[i].avg && list[i - 1].pos <= list[i].pos, 'sorted by position');
    assert.equal(list[0].pos, 1);
    const row = list[0].rows[0];
    for (const k of ['classAvg', 'high', 'low', 'pos', 'of', 'grade']) assert.ok(row[k] !== undefined, 'subject row has ' + k);
    assert.ok(row.high >= row.classAvg && row.classAvg >= row.low);
    assert.ok(list[0].classAvg > 0);
    assert.ok(list[0].suggested.principal.length > 5);

    // comments: admin writes both; the form teacher writes only the teacher comment
    const sid = list[0].id;
    assert.equal((await req('PUT', '/api/reportcards/comments', { term, cls: 'JSS 2A', comments: [{ id: sid, teacher: 'Neat and hardworking.', principal: 'Excellent result.' }] }, adminCookie)).status, 200);
    assert.equal((await req('PUT', '/api/reportcards/comments', { term, cls: 'JSS 2A', comments: [{ id: sid, teacher: 'A pleasure to teach.', principal: 'Hacked' }] }, teacherCookie)).status, 200);
    const rc2 = await req('GET', `/api/reportcards?term=${encodeURIComponent(term)}&cls=JSS%202A`, undefined, teacherCookie);
    const mine = rc2.json.students.find(s => s.id === sid);
    assert.equal(mine.comments.teacher, 'A pleasure to teach.');
    assert.equal(mine.comments.principal, 'Excellent result.');
    // a teacher cannot open a class they are not form teacher of
    assert.equal((await req('GET', `/api/reportcards?term=${encodeURIComponent(term)}&cls=SS%202A`, undefined, teacherCookie)).status, 403);

    // cumulative: Term 3 of last session has Terms 1-3 of that session
    const past = await req('GET', `/api/reportcards?term=${encodeURIComponent('Term 3, 2025/2026')}&cls=JSS%201A`, undefined, adminCookie);
    assert.equal(past.status, 200);
    const p0 = past.json.students[0];
    assert.equal(p0.cum.terms.length, 3);
    assert.ok(p0.cum.avg > 0 && p0.cum.pos >= 1);

    // the student portal shows each term in the class the student was in at the time
    const studentCookie = await loginAs('student@greenfield.sch');
    const sd = await req('GET', '/api/data', undefined, studentCookie);
    const t3 = sd.json.results.find(r => r.term === 'Term 3, 2025/2026');
    const t1 = sd.json.results.find(r => r.term === term);
    assert.equal(t3.cls, 'JSS 1A');
    assert.equal(t1.cls, 'JSS 2A');
  });

  it('imports students from a spreadsheet with row-by-row checks', async () => {
    const adminCookie = await loginAs('admin@greenfield.sch');
    // Greenfield moves to Premium (safe pick-up is tested later); import itself works on every plan
    const up = await req('POST', '/api/schools/1/plan', { plan: 'Premium' }, await loginAs('super@sis.app'));
    assert.equal(up.status, 200);
    assert.ok(up.json.features.includes('pickup') && !up.json.features.includes('import'));
    const rows = [
      { _row: 2, firstName: 'Ifeoma', surname: 'Nwankwo', gender: 'F', dob: '2013-02-14', cls: 'JSS 1A', guardianName: 'Mrs. Nwankwo', guardianPhone: '8031112222', guardianEmail: 'nwankwo@example.com' },
      { _row: 3, firstName: 'Musa', surname: 'Bello', gender: 'male', cls: 'JSS 4Z', guardianName: 'Mr. Bello', guardianPhone: '08051112222', guardianEmail: 'bello@example.com' },
      { _row: 4, firstName: 'Bad', surname: 'Phone', gender: 'M', cls: 'JSS 1A', guardianName: 'X', guardianPhone: '12345' },
      { _row: 5, firstName: '', surname: 'Nofirst', gender: 'X', cls: '', guardianName: '', guardianPhone: '' },
      { _row: 6, firstName: 'Ifeoma', surname: 'Nwankwo', gender: 'F', dob: '2013-02-14', cls: 'JSS 1A', guardianName: 'Mrs. Nwankwo', guardianPhone: '08031112222', guardianEmail: 'nwankwo2@example.com' },
      { _row: 7, firstName: 'Taken', surname: 'Number', gender: 'M', cls: 'JSS 1A', guardianName: 'Y', guardianPhone: '08031112223', admissionNo: 'SIS/24/001' }
    ];
    const dry = await req('POST', '/api/students/import', { rows, dryRun: true, createClasses: false }, adminCookie);
    assert.equal(dry.status, 200);
    assert.equal(dry.json.valid, 1);
    const err = n => dry.json.results.find(r => r.row === n).errors.join(' | ');
    assert.ok(err(3).includes('does not exist'));
    assert.ok(err(4).includes('Nigerian number'));
    assert.ok(err(5).includes('First name') && err(5).includes('Gender') && err(5).includes('Class'));
    assert.ok(err(6).includes('twice'));
    assert.ok(err(7).includes('already used'));

    const before = (await req('GET', '/api/data', undefined, adminCookie)).json.stats.total;
    const imp = await req('POST', '/api/students/import', { rows, createClasses: true }, adminCookie);
    assert.equal(imp.status, 200);
    assert.equal(imp.json.created, 2);
    assert.deepEqual(imp.json.newClasses, ['JSS 4Z']);
    const after = await req('GET', '/api/data', undefined, adminCookie);
    assert.equal(after.json.stats.total, before + 2);
    const ife = (await req('GET', '/api/students?q=Ifeoma', undefined, adminCookie)).json.rows.find(s => s.name === 'Ifeoma Nwankwo');
    assert.equal(ife.status, 'Active');
    assert.equal(ife.guardian ? ife.guardian.phone : dbm.one('SELECT phone FROM guardians WHERE student_id=?', ife.id).phone, '08031112222');
    assert.ok(after.json.classes.some(c => c.name === 'JSS 4Z'));
    // importing the same file again does not create duplicates
    const again = await req('POST', '/api/students/import', { rows: rows.slice(0, 2), dryRun: true }, adminCookie);
    assert.equal(again.json.valid, 0);
    assert.ok(again.json.results[0].errors[0].startsWith('Already registered'));
  });

  it('promotes students at the end of the session, with repeat/graduate decisions and undo', async () => {
    const login = await req('POST', '/api/auth/login', { email: 'admin@billingtest.sch', password: 'Billing123' });
    const admin = login.cookie.split(';')[0];
    const pv = await req('GET', '/api/promotion', undefined, admin);
    assert.equal(pv.status, 200);
    assert.equal(pv.json.session, '2026/2027');
    assert.equal(pv.json.nextSession, '2027/2028');
    const jss1 = pv.json.classes.find(c => c.name === 'JSS 1A');
    assert.equal(jss1.target, 'JSS 2A');
    const studs = pv.json.students;
    const [a, b, c] = ['Ada', 'Bayo', 'Chika'].map(n => studs.find(s => s.name.startsWith(n)));
    const termsBefore = dbm.all('SELECT id, status FROM terms WHERE school_id=(SELECT school_id FROM students WHERE id=?) ORDER BY id', a.id);

    const done = await req('POST', '/api/promotion', { classTargets: { 'JSS 1A': 'JSS 2A' }, decisions: { [c.id]: 'repeat', [a.id]: 'graduate' }, nextSessionStart: '2027-09-13' }, admin);
    assert.equal(done.status, 200);
    assert.equal(done.json.promoted, 1);
    assert.equal(done.json.repeated, 1);
    assert.equal(done.json.graduated, 1);
    assert.deepEqual(done.json.newClasses, ['JSS 2A']);
    const st = id => dbm.one('SELECT class_name, status FROM students WHERE id=?', id);
    assert.deepEqual([st(b.id).class_name, st(b.id).status], ['JSS 2A', 'Active']);
    assert.equal(st(c.id).class_name, 'JSS 1A');
    assert.equal(st(a.id).status, 'Graduated');
    const sch = dbm.one('SELECT school_id FROM students WHERE id=?', a.id).school_id;
    const active = dbm.one("SELECT * FROM terms WHERE school_id=? AND status='Active'", sch);
    assert.deepEqual([active.session, active.name, active.starts], ['2027/2028', 'Term 1', '2027-09-13']);
    // cannot promote twice in a row
    assert.equal((await req('POST', '/api/promotion', { classTargets: {}, decisions: {} }, admin)).status, 409);

    // undo puts everything back exactly
    const undo = await req('POST', '/api/promotion/undo', {}, admin);
    assert.equal(undo.status, 200);
    assert.deepEqual([st(b.id).class_name, st(a.id).status], ['JSS 1A', 'Active']);
    assert.deepEqual(dbm.all('SELECT id, status FROM terms WHERE school_id=? ORDER BY id', sch), termsBefore);
  });
  it('lets parents complete imported profiles through a private link', async () => {
    const admin = await loginAs('admin@greenfield.sch');
    let pl = await req('GET', '/api/profile-links', undefined, admin);
    assert.equal(pl.status, 200);
    const ife = pl.json.students.find(s => s.name === 'Ifeoma Nwankwo'); // imported earlier, so details are missing
    assert.ok(ife && !ife.complete && ife.missing.includes('Photo') && ife.link === null);

    const sent = await req('POST', '/api/profile-links/send', { ids: [ife.id], channel: 'sms' }, admin);
    assert.equal(sent.status, 200);
    assert.equal(sent.json.created, 1);
    assert.equal(sent.json.sms, 1);
    const sms = dbm.one("SELECT * FROM outbox WHERE channel='sms' AND to_addr='08031112222' ORDER BY id DESC LIMIT 1");
    const token = /\?p=([\w-]+)/.exec(sms.body)[1];
    assert.equal(sent.json.links[0].url.endsWith(token), true);

    // the parent opens the link without signing in
    const open = await req('GET', `/api/profile-link?t=${token}`);
    assert.equal(open.status, 200);
    assert.equal(open.json.student.name, 'Ifeoma Nwankwo');
    assert.equal(open.json.guardian.phone, '08031112222');
    // the parent's page gets the school's colours (same as its report cards), but nothing else from settings
    assert.deepEqual(Object.keys(open.json.school.settings).sort(), ['reportAccent', 'reportColor']);
    assert.equal((await req('GET', '/api/profile-link?t=not-a-real-token')).status, 404);

    // missing answers are reported field by field
    const bad = await req('POST', '/api/profile-link', { t: token, gender: 'Female', consent: false });
    assert.equal(bad.status, 400);
    for (const k of ['photo', 'dob', 'address', 'gRel', 'gEmail', 'emergPhone', 'bloodGroup', 'consent']) assert.ok(bad.json.fields[k], 'error for ' + k);

    const good = {
      t: token, photo: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/', gender: 'Female', dob: '2013-02-14', nationality: 'Nigerian', stateOrigin: 'Enugu', lga: 'Nsukka',
      address: '4 Unity Close, Ikeja', medical: { bloodGroup: 'O+', genotype: 'AA', allergies: 'None', conditions: '', specialNeeds: '' },
      guardian: { name: 'Mrs. Chinwe Nwankwo', rel: 'Mother', phone: '0803 111 2222', altPhone: '', email: 'nwankwo@example.com', occupation: 'Nurse', address: '', emergName: 'Mr. Obi Nwankwo', emergPhone: '08051239999' },
      note: 'Her middle name is Adaora.', consent: true
    };
    const ok = await req('POST', '/api/profile-link', good);
    assert.equal(ok.status, 200);
    const st = dbm.one('SELECT * FROM students WHERE id=?', ife.id);
    assert.deepEqual([st.dob, st.state_origin, !!st.photo, !!st.profile_completed], ['2013-02-14', 'Enugu', true, true]);
    assert.match(st.photo, /^\/uploads\/students\/[a-f0-9]{64}\.jpg$/); // saved as a file
    const g = dbm.one('SELECT * FROM guardians WHERE student_id=?', ife.id);
    assert.deepEqual([g.rel, g.phone, g.emerg_phone, g.address], ['Mother', '08031112222', '08051239999', '4 Unity Close, Ikeja']);

    pl = await req('GET', '/api/profile-links', undefined, admin);
    const after = pl.json.students.find(s => s.id === ife.id);
    assert.equal(after.complete, true, JSON.stringify(after.missing));
    assert.ok(after.link.submitted);
    const upd = pl.json.updates.find(u => u.student_id === ife.id);
    assert.equal(upd.note, 'Her middle name is Adaora.');
    assert.ok(upd.changes.some(c => c.field === 'State of origin' && c.to === 'Enugu'));
    assert.ok(!upd.changes.some(c => c.field === 'Date of birth')); // unchanged fields are not listed

    // a new link replaces the old one; only the newest works
    const again = await req('POST', '/api/profile-links/send', { ids: [ife.id], channel: 'none', onlyIncomplete: false }, admin);
    assert.equal(again.json.created, 1);
    assert.equal((await req('GET', `/api/profile-link?t=${token}`)).status, 404);
    // only complete students are skipped when sending to "missing details"
    const bulk = await req('POST', '/api/profile-links/send', { cls: 'JSS 1A', channel: 'none', onlyIncomplete: true }, admin);
    assert.ok(!bulk.json.links.some(l => l.id === ife.id));
    // WhatsApp: one parent at a time; opens the parent's chat with the message and a new private link
    assert.equal((await req('POST', '/api/profile-links/send', { cls: 'JSS 1A', channel: 'whatsapp' }, admin)).status, 400);
    const wa = await req('POST', '/api/profile-links/send', { ids: [ife.id], channel: 'whatsapp', onlyIncomplete: false }, admin);
    assert.equal(wa.status, 200);
    assert.equal(wa.json.sms + wa.json.email, 0); // SIS sends nothing itself; the admin sends it from WhatsApp
    const waUrl = new URL(wa.json.links[0].whatsapp);
    assert.equal(waUrl.host, 'wa.me');
    const gPhone = dbm.one('SELECT phone FROM guardians WHERE student_id=?', ife.id).phone.replace(/\D/g, '');
    assert.equal(waUrl.pathname, '/' + (gPhone.startsWith('0') ? '234' + gPhone.slice(1) : gPhone));
    const text = waUrl.searchParams.get('text');
    assert.ok(text.includes(wa.json.links[0].url));
    assert.ok(text.includes('Greenfield'));
    assert.match(text, /^Good day /);
    assert.equal((await req('GET', `/api/profile-link?t=${new URL(wa.json.links[0].url).searchParams.get('p')}`)).status, 200);
    assert.equal(dbm.one('SELECT sent_via FROM profile_links WHERE student_id=? AND revoked=0', ife.id).sent_via, 'whatsapp');
    // no valid phone: skipped with a reason
    const g0 = dbm.one('SELECT phone FROM guardians WHERE student_id=?', ife.id).phone;
    dbm.run('UPDATE guardians SET phone=? WHERE student_id=?', '12345', ife.id);
    const noPhone = await req('POST', '/api/profile-links/send', { ids: [ife.id], channel: 'whatsapp', onlyIncomplete: false }, admin);
    assert.equal(noPhone.json.created, 0);
    assert.match(noPhone.json.skipped[0].reason, /phone/);
    dbm.run('UPDATE guardians SET phone=? WHERE student_id=?', g0, ife.id);
    // other roles cannot send links
    assert.equal((await req('POST', '/api/profile-links/send', { channel: 'none' }, await loginAs('teacher@greenfield.sch'))).status, 403);
  });
  it('prices large schools with volume discounts and per-session billing', async () => {
    const sup = await loginAs('super@sis.app');
    const admin = (await req('POST', '/api/auth/login', { email: 'admin@billingtest.sch', password: 'Billing123' })).cookie.split(';')[0];
    const settings = { dueDays: 14, graceDays: 7, reminders: [-3, 0, 3], graceAction: 'banner', volumeTiers: [[3, 10], [1000, 20]], yearlyDiscount: 15 };
    assert.equal((await req('PUT', '/api/billing/settings', settings, sup)).status, 200);
    assert.equal((await req('PUT', '/api/billing/settings', { ...settings, volumeTiers: [[10, 80]] }, sup)).status, 400);

    // the school switches to paying once per session and sees its price (Term 2 is active: 2 terms left)
    const cyc = await req('PUT', '/api/billing/cycle', { cycle: 'session' }, admin);
    assert.equal(cyc.status, 200);
    const p = cyc.json.pricing;
    assert.deepEqual([p.students, p.volumePct, p.terms, p.perTerm], [3, 10, 2, 2430]); // 3 x N900 - 10%
    assert.equal(p.perSession, 5400 - 540 - 810); // 2 terms, minus volume 10%, minus yearly 15%
    assert.equal(p.saving, 2430 * 2 - p.perSession);

    // new session: one invoice covers all three terms
    assert.equal((await req('POST', '/api/promotion', { classTargets: { 'JSS 1A': 'JSS 2A' }, decisions: {} }, admin)).status, 200);
    let gen = await req('POST', '/api/invoices/generate', {}, sup);
    const inv = gen.json.made.find(m => m.school === 'Billing Test College');
    assert.deepEqual([inv.cycle, inv.terms, inv.gross, inv.amount], ['session', 3, 8100, 8100 - 810 - 1215]);
    assert.equal(inv.term, 'Term 1–3, 2027/2028');
    const det = await req('GET', `/api/invoices/${inv.id}`, undefined, admin);
    assert.ok(det.json.lines.some(l => l.label.startsWith('Active students × 3 terms') && l.amount === 8100));
    assert.ok(det.json.lines.some(l => l.label.startsWith('Volume discount') && l.amount === -810));
    assert.ok(det.json.lines.some(l => l.label.startsWith('Pay-per-session discount') && l.amount === -1215));
    assert.equal(det.json.students.length, 3);

    // Term 2 is already covered by the session invoice
    assert.equal((await req('POST', '/api/terms/close', {}, admin)).status, 200);
    gen = await req('POST', '/api/invoices/generate', {}, sup);
    assert.ok(!gen.json.made.some(m => m.school === 'Billing Test College'));
    assert.ok(gen.json.skipped.some(x => x.school === 'Billing Test College' && x.reason.startsWith('Already invoiced')));

    // a student who joins in Term 2 is billed one term as a late addition on the next invoice
    const imp = await req('POST', '/api/students/import', { rows: [{ firstName: 'Dayo', surname: 'Late', gender: 'M', cls: 'JSS 2A', guardianName: 'Mr. Late', guardianPhone: '08031110009', guardianEmail: 'late@example.com' }] }, admin);
    assert.equal(imp.json.created, 1);
    assert.equal((await req('POST', '/api/promotion', { classTargets: { 'JSS 2A': 'JSS 3A' }, decisions: {} }, admin)).status, 200);
    gen = await req('POST', '/api/invoices/generate', {}, sup);
    const inv3 = gen.json.made.find(m => m.school === 'Billing Test College');
    assert.deepEqual([inv3.students, inv3.carried, inv3.gross], [4, 1, 4 * 900 * 3 + 900]);
    assert.equal(inv3.amount, 11700 - 1170 - 1620);

    // back to defaults
    await req('PUT', '/api/billing/cycle', { cycle: 'term' }, admin);
    await req('PUT', '/api/billing/settings', { ...settings, volumeTiers: [[500, 5], [1000, 10], [2000, 15]], yearlyDiscount: 10 }, sup);
  });
  it('gives new schools a 30-day free trial, pauses access when it ends, and activates on payment', async () => {
    const sup = await loginAs('super@sis.app');
    const billing = server.billing, today = dbm.ymd(new Date());
    const onboard = async (name, email, plan) => {
      const ob = await req('POST', '/api/schools', { name, email, city: 'Abuja', plan }, sup);
      assert.equal(ob.status, 200);
      const tok = new URL(ob.json.devLink).searchParams.get('t');
      assert.equal((await req('POST', '/api/auth/invite', { token: tok, password: 'Trial12345', terms: true })).status, 200);
      const cookie = (await req('POST', '/api/auth/login', { email, password: 'Trial12345' })).cookie.split(';')[0];
      return { cookie, sch: dbm.one('SELECT * FROM schools WHERE name=?', name) };
    };
    const kid = (n, ph) => ({ firstName: n, surname: 'Pupil', gender: 'F', cls: 'JSS 1A', guardianName: 'Parent', guardianPhone: ph, guardianEmail: `parent.${n.toLowerCase()}@example.com` });
    const mails = (to, like) => dbm.all("SELECT * FROM outbox WHERE channel='email' AND to_addr=? AND subject LIKE ?", to, like).length;

    // a new school starts a 30-day trial and sees a countdown
    const { cookie: admin, sch } = await onboard('Trial Academy', 'admin@trialacademy.sch', 'Basic');
    assert.deepEqual([sch.status, sch.trial_ends], ['Trial', billing.addDays(today, 30)]);
    let ad = await req('GET', '/api/data', undefined, admin);
    assert.equal(ad.json.trial.daysLeft, 30);
    assert.equal(ad.json.billingAlert.trial, true);
    assert.equal((await req('POST', '/api/students/import', { rows: [kid('Amara', '08032220001'), kid('Bisi', '08032220002')] }, admin)).json.created, 2);

    // reminders 7 days and 1 day before the end (each sent once)
    await billing.runDaily({ date: billing.addDays(sch.trial_ends, -7), force: true });
    await billing.runDaily({ date: billing.addDays(sch.trial_ends, -6), force: true });
    assert.equal(mails('admin@trialacademy.sch', '%free trial ends in 7 days%'), 1);
    await billing.runDaily({ date: billing.addDays(sch.trial_ends, -1), force: true });
    assert.equal(mails('admin@trialacademy.sch', '%free trial ends in 1 day%'), 1);

    // day 30: access stops; nothing is invoiced until the school chooses a plan
    const sum = await billing.runDaily({ date: sch.trial_ends, force: true });
    assert.ok(sum.trialsEnded >= 1);
    const s1 = dbm.one('SELECT status, suspended_reason FROM schools WHERE id=?', sch.id);
    assert.deepEqual([s1.status, s1.suspended_reason], ['Suspended', 'trial']);
    assert.equal(dbm.one("SELECT COUNT(*) n FROM invoices WHERE school_id=?", sch.id).n, 0);
    assert.equal(mails('admin@trialacademy.sch', '%free trial has ended%'), 1);

    // the School Admin can still sign in, but only to pay
    const locked = (await req('POST', '/api/auth/login', { email: 'admin@trialacademy.sch', password: 'Trial12345' })).cookie.split(';')[0];
    ad = await req('GET', '/api/data', undefined, locked);
    assert.deepEqual([ad.json.billingLocked, ad.json.lockReason], [true, 'trial']);
    assert.equal((await req('POST', '/api/students/import', { rows: [kid('Chi', '08032220003')] }, locked)).status, 403);

    // the school picks a plan (Standard: 2 x 2,000); the old Basic plan can't be changed for free
    assert.equal((await req('POST', '/api/billing/plan', { plan: 'Standard' }, locked)).status, 400);
    assert.deepEqual(ad.json.pricing.plans.Standard.perTerm, 4000);
    const pickB = await req('POST', '/api/billing/activate', { plan: 'Premium' }, locked);
    assert.equal(pickB.json.amount, 5000);
    const pick = await req('POST', '/api/billing/activate', { plan: 'Standard' }, locked); // a new choice replaces the unpaid one
    assert.deepEqual([pick.status, pick.json.amount, pick.json.plan], [200, 4000, 'Standard']);
    assert.equal(dbm.one("SELECT COUNT(*) n FROM invoices WHERE school_id=? AND status<>'Paid'", sch.id).n, 1);
    ad = await req('GET', '/api/data', undefined, locked);
    assert.deepEqual([ad.json.upgrade.plan, ad.json.upgrade.activation], ['Standard', true]);
    assert.equal(dbm.one('SELECT plan FROM schools WHERE id=?', sch.id).plan, 'Basic'); // not until it is paid

    // paying makes the school Active on the plan it paid for
    assert.equal((await req('POST', `/api/billing/invoices/${pick.json.invoiceId}/simulate`, {}, locked)).status, 200);
    const s2 = dbm.one('SELECT status, suspended_reason, plan FROM schools WHERE id=?', sch.id);
    assert.deepEqual([s2.status, s2.suspended_reason, s2.plan], ['Active', null, 'Standard']);

    // a school can pay during the trial to become Active straight away
    const early = await onboard('Early Bird School', 'admin@earlybird.sch', 'Standard');
    assert.equal((await req('POST', '/api/billing/activate', {}, early.cookie)).status, 400); // no students yet
    await req('POST', '/api/students/import', { rows: [kid('Dayo', '08032220004')] }, early.cookie);
    const act = await req('POST', '/api/billing/activate', { plan: 'Standard' }, early.cookie);
    assert.deepEqual([act.status, act.json.amount], [200, 2000]);
    assert.equal((await req('POST', `/api/billing/invoices/${act.json.invoiceId}/simulate`, {}, early.cookie)).status, 200);
    assert.equal(dbm.one('SELECT status FROM schools WHERE id=?', early.sch.id).status, 'Active');

    // the Super Admin can give more days, even after the trial has ended
    const slow = await onboard('Slow Start School', 'admin@slowstart.sch', 'Basic');
    await billing.runDaily({ date: slow.sch.trial_ends, force: true });
    assert.equal(dbm.one('SELECT status FROM schools WHERE id=?', slow.sch.id).status, 'Suspended');
    const ext = await req('POST', `/api/schools/${slow.sch.id}/trial`, { days: 14 }, sup);
    assert.equal(ext.status, 200);
    const s3 = dbm.one('SELECT * FROM schools WHERE id=?', slow.sch.id);
    assert.deepEqual([s3.status, s3.trial_ends], ['Trial', billing.addDays(slow.sch.trial_ends, 14)]);
    assert.equal((await req('POST', `/api/schools/${early.sch.id}/trial`, { days: 14 }, sup)).status, 400); // already active
  });
  it('lets school admins message SIS support and shows app updates on the notification bell', async () => {
    const sup = await loginAs('super@sis.app'), admin = await loginAs('admin@greenfield.sch');
    const teacher = await loginAs('teacher@greenfield.sch'), student = await loginAs('student@greenfield.sch');
    const shot = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

    // only School Admins can open a support conversation
    assert.equal((await req('POST', '/api/support', { subject: 'Hi', body: 'Hello there' }, teacher)).status, 403);
    assert.equal((await req('GET', '/api/support', undefined, student)).status, 403);
    assert.equal((await req('POST', '/api/support', { subject: '', body: '' }, admin)).status, 400);
    const made = await req('POST', '/api/support', { category: 'Problem / bug', subject: 'Report cards not printing', body: 'When I click print nothing happens.', attachment: shot }, admin);
    assert.equal(made.status, 200);
    const id = made.json.id;
    assert.equal(dbm.all("SELECT * FROM outbox WHERE to_addr='super@sis.app' AND subject LIKE '%Report cards not printing%'").length, 1);

    // the Super Admin sees it on the bell; another school can't see it at all
    let sd = await req('GET', '/api/data', undefined, sup);
    assert.ok(sd.json.supportUnread >= 1);
    assert.ok(sd.json.supportRecent.some(t => t.title === 'Greenfield Secondary School: Report cards not printing'));
    const other = await loginAs('admin@kingscrest.sch');
    assert.equal((await req('GET', `/api/support/${id}`, undefined, other)).status, 404);
    assert.ok(!(await req('GET', '/api/support', undefined, other)).json.tickets.some(t => t.id === id));

    // Super Admin opens (marks read) and replies
    const th = await req('GET', `/api/support/${id}`, undefined, sup);
    assert.match(th.json.messages[0].attachment, /^\/uploads\/support\/[a-f0-9]{64}\.png$/);
    sd = await req('GET', '/api/data', undefined, sup);
    assert.ok(!sd.json.supportRecent.some(t => t.id === id));
    assert.equal((await req('POST', `/api/support/${id}/reply`, { body: 'Thanks, this is fixed now. Please try again.' }, sup)).status, 200);
    assert.equal(dbm.one('SELECT status FROM support_tickets WHERE id=?', id).status, 'Answered');
    assert.equal(dbm.all("SELECT * FROM outbox WHERE to_addr='admin@greenfield.sch' AND subject LIKE 'SIS Support replied%'").length, 1);

    // the School Admin gets a badge until they open it; replies come from "SIS Support"
    let ad = await req('GET', '/api/data', undefined, admin);
    assert.equal(ad.json.supportUnread, 1);
    assert.equal(ad.json.supportRecent[0].title, 'Support replied: Report cards not printing');
    const at = await req('GET', `/api/support/${id}`, undefined, admin);
    assert.equal(at.json.messages.find(m => m.side === 'support').author, 'SIS Support');
    ad = await req('GET', '/api/data', undefined, admin);
    assert.equal(ad.json.supportUnread, 0);
    assert.equal((await req('POST', `/api/support/${id}/reply`, { body: 'Working now, thank you!' }, admin)).status, 200);
    assert.equal(dbm.one('SELECT status FROM support_tickets WHERE id=?', id).status, 'Open');
    assert.equal((await req('POST', `/api/support/${id}/status`, { status: 'Resolved' }, admin)).status, 200);

    // app updates: only the Super Admin posts; each audience sees its own; badge clears when the bell is opened
    assert.equal((await req('POST', '/api/updates', { title: 'Hello', body: 'Not allowed' }, teacher)).status, 403);
    const u1 = await req('POST', '/api/updates', { title: 'New: print all report cards', body: 'You can now print a whole class at once.', audience: 'admin' }, sup);
    assert.equal(u1.status, 200);
    ad = await req('GET', '/api/data', undefined, admin);
    assert.equal(ad.json.updatesUnread, 1);
    assert.equal(ad.json.updates[0].title, 'New: print all report cards');
    assert.equal((await req('GET', '/api/data', undefined, teacher)).json.updatesUnread, 0);
    await req('POST', '/api/updates', { title: 'Faster pages', body: 'Photos now load much faster.', audience: 'all' }, sup);
    assert.equal((await req('GET', '/api/data', undefined, teacher)).json.updatesUnread, 1);
    assert.equal((await req('GET', '/api/data', undefined, student)).json.updatesUnread, 1);
    assert.equal((await req('GET', '/api/data', undefined, admin)).json.updatesUnread, 2);
    assert.equal((await req('POST', '/api/updates/seen', {}, admin)).status, 200);
    assert.equal((await req('GET', '/api/data', undefined, admin)).json.updatesUnread, 0);
    assert.equal((await req('DELETE', `/api/updates/${u1.json.id}`, undefined, sup)).status, 200);

    // public landing contact inquiry reaches Super Admin support inbox
    const pub = await req('POST', '/api/public/contact', {
      name: 'Mrs. Grace Obi', email: 'grace@newacademy.sch', schoolName: 'New Academy', message: 'Interested in Standard plan for 400 students.'
    });
    assert.equal(pub.status, 200);
    const supInbox = await req('GET', '/api/support', undefined, sup);
    assert.ok(supInbox.json.inquiries.some(q => q.id === pub.json.id && q.status === 'Open'));
    const resInq = await req('POST', `/api/contact/${pub.json.id}/status`, { status: 'Resolved' }, sup);
    assert.equal(resInq.status, 200);
    assert.equal(resInq.json.status, 'Resolved');
  });

  it('the help bot answers new support messages, and ticks turn blue once a person reads them', async () => {
    const admin = await loginAs('admin@greenfield.sch');
    const sup = await loginAs('super@sis.app');

    // quick answers while typing
    assert.equal((await req('GET', '/api/support/suggest?q=how%20do%20I%20pay', undefined, sup)).status, 403);
    const sug = await req('GET', '/api/support/suggest?q=' + encodeURIComponent('My teacher did not receive the invitation email'), undefined, admin);
    assert.equal(sug.json.answers[0].id, 'staff-invite');
    assert.deepEqual((await req('GET', '/api/support/suggest?q=hello', undefined, admin)).json.answers, []);

    // a matching question: the bot answers straight away, and the SIS team still sees it as new
    const made = await req('POST', '/api/support', { category: 'Billing', subject: 'How do I pay my invoice?', body: 'Where do I find your account number?' }, admin);
    const id = made.json.id;
    let th = (await req('GET', `/api/support/${id}`, undefined, admin)).json;
    assert.equal(th.messages.length, 2);
    const bot = th.messages[1];
    assert.equal(bot.side, 'bot');
    assert.equal(bot.author, 'SIS Help Bot');
    assert.match(bot.body, /How to pay an invoice/);
    assert.equal(bot.canSolve, true);
    assert.equal(th.messages[0].read, false); // grey ticks: nobody at SIS has opened it
    assert.equal(th.ticket.lastRead, false);
    assert.equal(th.ticket.preview, 'Where do I find your account number?'); // the list shows the school's message, not the bot's
    assert.ok((await req('GET', '/api/data', undefined, sup)).json.supportRecent.some(t => t.id === id));
    assert.equal((await req('GET', '/api/data', undefined, admin)).json.supportRecent.some(t => t.id === id), false); // the bot is not "Support replied"
    assert.ok(dbm.one("SELECT body FROM outbox WHERE subject LIKE '%How do I pay my invoice?%' ORDER BY id DESC LIMIT 1").body.includes('The help bot suggested: How to pay an invoice'));

    // a person at SIS opens it: blue ticks
    const supView = (await req('GET', `/api/support/${id}`, undefined, sup)).json;
    assert.equal(supView.messages[1].bot, true);
    assert.equal(supView.messages[1].canSolve, false); // only the school can say it is solved
    th = (await req('GET', `/api/support/${id}`, undefined, admin)).json;
    assert.equal(th.messages[0].read, true);
    assert.equal(th.ticket.lastRead, true);
    assert.equal((await req('GET', '/api/support', undefined, admin)).json.tickets.find(t => t.id === id).lastRead, true);

    // SIS replies: the school sees the reply; the reply turns blue for SIS once the school opens it
    await req('POST', `/api/support/${id}/reply`, { body: 'It is on the Billing page under Pay now.' }, sup);
    let sv = (await req('GET', `/api/support/${id}`, undefined, sup)).json;
    assert.equal(sv.messages[2].read, false);
    th = (await req('GET', `/api/support/${id}`, undefined, admin)).json;
    assert.equal(th.messages[1].canSolve, false); // a person has replied, so the bot steps back
    sv = (await req('GET', `/api/support/${id}`, undefined, sup)).json;
    assert.equal(sv.messages[2].read, true);
    assert.equal(sv.messages[1].read, undefined); // bot messages have no ticks

    // "Yes, that solved it"
    const t2 = (await req('POST', '/api/support', { category: 'Question', subject: 'Teacher locked out', body: 'Mrs Bello typed the wrong password many times' }, admin)).json.id;
    assert.equal((await req('POST', `/api/support/${t2}/solved`, {}, sup)).status, 403);
    assert.equal((await req('POST', `/api/support/${t2}/solved`, {}, await loginAs('admin@kingscrest.sch'))).status, 404);
    assert.equal((await req('POST', `/api/support/${t2}/solved`, {}, admin)).status, 200);
    th = (await req('GET', `/api/support/${t2}`, undefined, admin)).json;
    assert.equal(th.ticket.status, 'Resolved');
    assert.match(th.messages[th.messages.length - 1].body, /glad that helped/);
    assert.equal(th.messages[1].canSolve, false);
    assert.equal((await req('POST', `/api/support/${t2}/solved`, {}, admin)).status, 400);
    assert.ok(!(await req('GET', '/api/data', undefined, sup)).json.supportRecent.some(t => t.id === t2));
    assert.ok((await req('GET', '/api/support', undefined, sup)).json.counts.botSolved >= 1);

    // nothing matches: a polite note, no button
    const t3 = (await req('POST', '/api/support', { category: 'Feature request', subject: 'Hostel management', body: 'Please add hostel management for boarders.' }, admin)).json.id;
    th = (await req('GET', `/api/support/${t3}`, undefined, admin)).json;
    assert.match(th.messages[1].body, /A person from the SIS team will reply here soon/);
    assert.equal(th.messages[1].canSolve, false);
    assert.equal((await req('POST', `/api/support/${t3}/solved`, {}, admin)).status, 400);
  });

  it('lists students in pages with search and filters, and opens one student', async () => {
    const admin = await loginAs('admin@greenfield.sch');
    const teacher = await loginAs('teacher@greenfield.sch');
    const data = (await req('GET', '/api/data', undefined, admin)).json;
    assert.equal(data.students, undefined); // the dashboard no longer downloads every student
    assert.ok(data.stats.total > 5 && data.stats.active > 0);

    const p1 = (await req('GET', '/api/students?size=5&page=1', undefined, admin)).json;
    assert.equal(p1.rows.length, 5);
    assert.equal(p1.total, data.stats.total);
    assert.equal(p1.pages, Math.ceil(p1.total / 5));
    const p2 = (await req('GET', '/api/students?size=5&page=2', undefined, admin)).json;
    assert.equal(p2.page, 2);
    assert.ok(!p2.rows.some(r => p1.rows.some(x => x.id === r.id))); // no repeats across pages
    assert.equal((await req('GET', '/api/students?size=5&page=999', undefined, admin)).json.page, p1.pages); // past the end → last page

    const one = p1.rows[0];
    const found = (await req('GET', '/api/students?q=' + encodeURIComponent(one.name.split(' ')[0]), undefined, admin)).json;
    assert.ok(found.rows.some(r => r.id === one.id));
    const byClass = (await req('GET', '/api/students?cls=' + encodeURIComponent(one.cls) + '&size=all', undefined, admin)).json;
    assert.ok(byClass.rows.length >= 1 && byClass.rows.every(r => r.cls === one.cls));
    assert.equal((await req('GET', '/api/students?size=all', undefined, admin)).status, 400); // whole school in one go is not allowed

    const cardCounts = data.stats.cards;
    const active = (await req('GET', '/api/students?card=Active&size=200', undefined, admin)).json;
    assert.equal(active.total, cardCounts.Active);
    assert.ok(active.rows.every(r => r.card === 'Active'));

    const ids = (await req('GET', '/api/students?ids=' + encodeURIComponent(p1.rows.slice(0, 3).map(r => r.id).join(',')) + '&size=all&status=All', undefined, admin)).json;
    assert.equal(ids.rows.length, 3);

    const det = await req('GET', '/api/students/' + encodeURIComponent(one.id), undefined, admin);
    assert.equal(det.status, 200);
    assert.equal(det.json.student.id, one.id);
    assert.ok('guardian' in det.json.student && 'attStatus' in det.json.student);
    assert.equal((await req('GET', '/api/students/' + encodeURIComponent('NOPE/1'), undefined, admin)).status, 404);

    // gate scanner manual search
    const srch = (await req('GET', '/api/students/search?q=' + encodeURIComponent(one.id), undefined, admin)).json;
    assert.ok(srch.rows.some(r => r.id === one.id && r.code));

    // teachers can't list the whole school
    assert.equal((await req('GET', '/api/students', undefined, teacher)).status, 403);
  });

  it('gives the super admin totals on the dashboard and paged lists of schools, users, invoices and audit logs', async () => {
    const sup = await loginAs('super@sis.app');
    const data = (await req('GET', '/api/data', undefined, sup)).json;
    for (const k of ['schools', 'users', 'invoices']) assert.equal(data[k], undefined); // no full lists on the dashboard
    assert.ok(data.audit.length <= 6);
    assert.ok(data.overview.schools >= 3 && data.overview.students > 0);
    assert.equal(data.overview.schools, Object.values(data.overview.byStatus).reduce((a, n) => a + n, 0));
    assert.ok(data.billingTotals.n >= 1);

    const sp = (await req('GET', '/api/super/schools?size=2', undefined, sup)).json;
    assert.equal(sp.rows.length, 2);
    assert.equal(sp.total, data.overview.schools);
    assert.equal(sp.pages, Math.ceil(sp.total / 2));
    assert.ok('students' in sp.rows[0] && 'staff' in sp.rows[0] && 'admin' in sp.rows[0]);
    const gf = (await req('GET', '/api/super/schools?q=Greenfield', undefined, sup)).json;
    assert.ok(gf.rows.length >= 1 && gf.rows.every(r => /Greenfield/i.test(r.name + r.city + (r.email || ''))));
    assert.ok(gf.rows[0].students > 0);
    const act = (await req('GET', '/api/super/schools?status=Active&size=200', undefined, sup)).json;
    assert.ok(act.rows.every(r => r.status === 'Active'));
    assert.equal(act.total, sp.counts.Active || 0);

    const teachers = (await req('GET', '/api/super/users?role=Teacher&size=200', undefined, sup)).json;
    assert.ok(teachers.total > 0 && teachers.rows.every(u => u.role === 'teacher'));
    const found = (await req('GET', '/api/super/users?q=greenfield', undefined, sup)).json;
    assert.ok(found.rows.length > 0);

    const inv = (await req('GET', '/api/super/invoices', undefined, sup)).json;
    assert.equal(inv.total, data.billingTotals.n);
    assert.equal(inv.totals.billed, inv.rows.reduce((a, i) => a + i.amount, 0)); // demo data fits on one page
    const unpaid = (await req('GET', '/api/super/invoices?status=Unpaid', undefined, sup)).json;
    assert.ok(unpaid.rows.every(i => i.status !== 'Paid'));
    assert.equal(unpaid.total, inv.totals.unpaid);

    const au = (await req('GET', '/api/super/audit?size=3', undefined, sup)).json;
    assert.ok(au.rows.length <= 3 && au.total >= au.rows.length);
    const auAll = (await req('GET', '/api/super/audit?size=all', undefined, sup)).json;
    assert.equal(auAll.rows.length, au.total);

    // only the super admin can use these lists
    const admin = await loginAs('admin@greenfield.sch');
    for (const path of ['/api/super/schools', '/api/super/users', '/api/super/invoices', '/api/super/audit']) {
      assert.equal((await req('GET', path, undefined, admin)).status, 403);
    }
  });

  it('rates early years classes on skills (no scores or positions) and shows them on the report card', async () => {
    const admin = await loginAs('admin@greenfield.sch');
    const teacher = await loginAs('teacher@greenfield.sch');
    const teacherId = dbm.one("SELECT id FROM users WHERE email='teacher@greenfield.sch'").id;
    assert.equal((await req('POST', '/api/classes', { name: 'Nursery 1' }, admin)).status, 200);
    dbm.run("INSERT INTO students(id,school_id,name,class_name,status) VALUES('NUR/26/001',1,'Ada Obi','Nursery 1','Active'),('NUR/26/002',1,'Tobi Bello','Nursery 1','Active')");
    assert.equal((await req('PUT', '/api/assignments', { cls: 'Nursery 1', subject: 'Numeracy', teacherId }, admin)).status, 200); // nursery classes come with early-years subjects

    const sheet = (await req('GET', '/api/data', undefined, teacher)).json.sheets.find(x => x.cls === 'Nursery 1' && x.subject === 'Numeracy');
    assert.ok(sheet && sheet.early);
    assert.deepEqual(Object.keys(sheet.scores[0]).sort(), ['adm', 'name', 'rating', 'remark']);

    // can't submit until every child is rated; bad ratings are ignored
    assert.equal((await req('PUT', `/api/sheets/${sheet.id}/scores`, { rows: [{ adm: 'NUR/26/001', rating: 'Achieved', remark: 'Counts to 20' }, { adm: 'NUR/26/002', rating: 'Excellent' }] }, teacher)).status, 200);
    const early = await req('POST', `/api/sheets/${sheet.id}/submit`, { rows: [{ adm: 'NUR/26/001', rating: 'Achieved', remark: 'Counts to 20' }] }, teacher);
    assert.equal(early.status, 400);
    assert.match(early.json.error, /no rating/i);
    const rows = [{ adm: 'NUR/26/001', rating: 'Achieved', remark: 'Counts to 20' }, { adm: 'NUR/26/002', rating: 'Developing', remark: '' }];
    assert.equal((await req('POST', `/api/sheets/${sheet.id}/submit`, { rows }, teacher)).status, 200);
    assert.equal((await req('POST', `/api/sheets/${sheet.id}/approve`, {}, admin)).status, 200);
    assert.equal((await req('POST', `/api/sheets/${sheet.id}/publish`, {}, admin)).status, 200);

    const rc = (await req('GET', `/api/reportcards?cls=${encodeURIComponent('Nursery 1')}&term=${encodeURIComponent(sheet.term)}`, undefined, admin)).json.students;
    assert.equal(rc.length, 2);
    const ada = rc.find(x => x.id === 'NUR/26/001');
    assert.equal(ada.early, true);
    assert.equal(ada.pos, undefined); // no class position for young children
    assert.equal(ada.avg, undefined);
    assert.deepEqual(ada.counts, { Emerging: 0, Developing: 0, Achieved: 1 });
    assert.deepEqual(ada.rows[0], { subject: 'Numeracy', rating: 'Achieved', remark: 'Counts to 20' });
    assert.ok(ada.suggested.teacher.length > 10);
    // promotion still works for nursery children (recommended to move up)
    const promo = (await req('GET', '/api/promotion', undefined, admin)).json;
    assert.equal(promo.students.find(x => x.id === 'NUR/26/001').recommend, 'promote');
  });

  it('saves early years report card comments, and the school can turn early years report cards off and on', async () => {
    const admin = await loginAs('admin@greenfield.sch');
    const teacher = await loginAs('teacher@greenfield.sch');
    const term = (await req('GET', '/api/data', undefined, teacher)).json.term.label;
    const cls = encodeURIComponent('Nursery 1'), t = encodeURIComponent(term);
    const saved = await req('PUT', '/api/reportcards/comments', { cls: 'Nursery 1', term, comments: [{ id: 'NUR/26/001', teacher: 'A lovely term.', principal: 'Well done, Ada.' }] }, admin);
    assert.equal(saved.json.n, 1); // used to save nothing for early years classes
    assert.equal((await req('GET', `/api/reportcards?cls=${cls}&term=${t}`, undefined, admin)).json.students.find(x => x.id === 'NUR/26/001').comments.principal, 'Well done, Ada.');

    // default: on
    assert.equal((await req('GET', '/api/data', undefined, admin)).json.school.settings.earlyReports, true);
    const assign = await req('POST', '/api/assignments', { cls: 'Nursery 1', subject: 'Phonics', teacherId: dbm.one("SELECT id FROM users WHERE email='teacher@greenfield.sch'").id }, admin);
    assert.equal(assign.status, 200);
    const phonics = (await req('GET', '/api/data', undefined, teacher)).json.sheets.find(x => x.cls === 'Nursery 1' && x.subject === 'Phonics');
    assert.ok(phonics);

    // only admins can change it
    assert.equal((await req('PUT', '/api/settings/academic', { earlyReports: false }, teacher)).status, 403);
    assert.equal((await req('PUT', '/api/settings/academic', { earlyReports: false }, admin)).status, 200);
    const td = (await req('GET', '/api/data', undefined, teacher)).json;
    assert.ok(!td.sheets.some(x => x.cls === 'Nursery 1'));
    assert.ok(td.sheets.some(x => x.cls === 'JSS 2A')); // other classes untouched
    assert.equal((await req('PUT', `/api/sheets/${phonics.id}/scores`, { rows: [{ adm: 'NUR/26/001', rating: 'Achieved' }] }, teacher)).status, 400);
    assert.ok(!(await req('GET', `/api/reportcards/classes?term=${t}`, undefined, admin)).json.classes.includes('Nursery 1'));
    assert.deepEqual((await req('GET', `/api/reportcards?cls=${cls}&term=${t}`, undefined, admin)).json.students, []);
    assert.ok(!(await req('GET', '/api/data', undefined, admin)).json.sheets.some(x => x.cls === 'Nursery 1'));
    assert.deepEqual((await req('GET', `/api/students/${encodeURIComponent('NUR/26/001')}/results`, undefined, admin)).json.results, []);

    // back on: the saved ratings and comments come back
    assert.equal((await req('PUT', '/api/settings/academic', { earlyReports: true }, admin)).status, 200);
    const rc = (await req('GET', `/api/reportcards?cls=${cls}&term=${t}`, undefined, admin)).json.students;
    assert.equal(rc.find(x => x.id === 'NUR/26/001').rows[0].rating, 'Achieved');
    assert.ok((await req('GET', '/api/data', undefined, teacher)).json.sheets.some(x => x.cls === 'Nursery 1' && x.subject === 'Phonics'));
    assert.ok(JSON.stringify((await req('GET', '/api/super/audit', undefined, await loginAs('super@sis.app'))).json).includes('Early years report cards off'));
  });

  it('lets a school turn CBT on for Primary 2–6 (never Primary 1 or the early years)', async () => {
    const admin = await loginAs('admin@greenfield.sch');
    const teacher = await loginAs('teacher@greenfield.sch');
    const teacherId = dbm.one("SELECT id FROM users WHERE email='teacher@greenfield.sch'").id;
    await req('POST', '/api/classes', { name: 'Primary 1A' }, admin);
    for (const cls of ['Primary 4A', 'Primary 1A', 'Nursery 1']) assert.equal((await req('PUT', '/api/assignments', { cls, subject: 'Mathematics', teacherId }, admin)).status, 200);
    const qid = (await req('GET', '/api/data', undefined, teacher)).json.questions.find(q => q.subject === 'Mathematics').id;
    const exam = cls => req('POST', '/api/exams', { title: `${cls} Maths`, cls, subject: 'Mathematics', date: '2026-12-20', time: '09:00', mins: 30, questionIds: [qid] }, teacher);

    let r = await exam('Primary 4A');
    assert.equal(r.status, 400);
    assert.match(r.json.error, /Primary 2–6 in Results/);
    assert.equal((await req('PUT', '/api/settings/academic', { cbtPrimary: true }, admin)).json.settings.cbtPrimary, true);
    assert.equal((await req('GET', '/api/data', undefined, teacher)).json.school.settings.cbtPrimary, true);
    r = await exam('Primary 4A');
    assert.equal(r.status, 200);
    assert.equal((await exam('Primary 1A')).status, 400);
    assert.equal((await exam('Nursery 1')).status, 400);
    const jss = await exam('JSS 2A');
    assert.equal(jss.status, 200); // secondary as before

    // a Primary 4 pupil sees and can start the exam
    dbm.run("INSERT INTO students(id,school_id,name,class_name,status) VALUES('PRI/26/004',1,'Kemi Ade','Primary 4A','Active')");
    dbm.run("INSERT INTO users(school_id,name,email,role,status,pw_hash,student_id,created) VALUES(1,'Kemi Ade','kemi@pupil.sch','student','Active',(SELECT pw_hash FROM users WHERE email='student@greenfield.sch'),'PRI/26/004',?)", new Date().toISOString());
    const pupil = await loginAs('kemi@pupil.sch');
    const p4 = (await req('GET', '/api/data', undefined, pupil)).json.exams.map(x => x.id);
    assert.deepEqual(p4, [r.json.id]); // their Primary 4 exam, not the JSS one
    assert.ok(!p4.includes(jss.json.id));

    // off again: Primary teachers can't set new ones
    assert.equal((await req('PUT', '/api/settings/academic', { cbtPrimary: false }, admin)).status, 200);
    assert.equal((await exam('Primary 4A')).status, 400);
    assert.deepEqual((await req('GET', '/api/data', undefined, pupil)).json.exams, []);
  });

  it('adds one subject to several classes at once, skipping classes that already have it', async () => {
    const admin = await loginAs('admin@greenfield.sch');
    let r = await req('POST', '/api/assignments', { classes: ['Primary 4A', 'Primary 1A', 'Nursery 1'], subject: 'French' }, admin);
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.added, ['Primary 4A', 'Primary 1A', 'Nursery 1']);
    assert.equal(dbm.one("SELECT COUNT(*) n FROM assignments WHERE school_id=1 AND subject='French' AND class_name IN ('Primary 4A','Primary 1A','Nursery 1')").n, 3);
    r = await req('POST', '/api/assignments', { classes: ['Primary 4A', 'Primary 1A'], subject: 'french' }, admin);
    assert.equal(r.status, 409);
    dbm.run("DELETE FROM assignments WHERE school_id=1 AND class_name='JSS 2A' AND subject='French'");
    r = await req('POST', '/api/assignments', { classes: ['Primary 4A', 'JSS 2A'], subject: 'French' }, admin);
    assert.deepEqual(r.json.added, ['JSS 2A']);
    assert.deepEqual(r.json.skipped, ['Primary 4A']);
    assert.equal((await req('POST', '/api/assignments', { classes: ['Primary 4A', 'Nowhere 9'], subject: 'Hausa' }, admin)).status, 404);
    assert.equal((await req('POST', '/api/assignments', { classes: [], subject: 'Hausa' }, admin)).status, 400);
    assert.equal(dbm.one("SELECT COUNT(*) n FROM assignments WHERE school_id=1 AND subject='Hausa'").n, 0); // nothing half-added
    // other schools' admins can't add to these classes
    assert.equal((await req('POST', '/api/assignments', { classes: ['Primary 4A'], subject: 'Hausa' }, await loginAs('admin@kingscrest.sch'))).status, 404);
  });

  it('lets the form teacher mark the class register, with parent alerts', async () => {
    const admin = await loginAs('admin@greenfield.sch');
    const teacher = await loginAs('teacher@greenfield.sch');
    const teacherId = dbm.one("SELECT id FROM users WHERE email='teacher@greenfield.sch'").id;
    dbm.run("UPDATE classes SET form_teacher_id=? WHERE school_id=1 AND name='Nursery 1'", teacherId);
    dbm.run("DELETE FROM attendance WHERE student_id IN ('NUR/26/001','NUR/26/002')");
    const before = dbm.one("SELECT COUNT(*) n FROM notifications WHERE student_id IN ('NUR/26/001','NUR/26/002')").n;

    const d = (await req('GET', '/api/data', undefined, teacher)).json;
    assert.ok(d.formClasses.includes('Nursery 1'));
    assert.ok(d.students.some(x => x.id === 'NUR/26/001')); // form class children are in the teacher's list

    const r = await req('POST', '/api/register', { cls: 'Nursery 1', marks: [{ id: 'NUR/26/001', status: 'Present' }, { id: 'NUR/26/002', status: 'Late' }, { id: 'SIS/24/001', status: 'Present' }] }, teacher);
    assert.equal(r.status, 200);
    assert.equal(r.json.Present, 1); // the child from another class is ignored
    assert.equal(r.json.Late, 1);
    assert.equal(r.json.alerts, 2);
    const a1 = dbm.one("SELECT * FROM attendance WHERE student_id='NUR/26/001' AND date=?", dbm.ymd(new Date()));
    assert.equal(a1.status, 'Present');
    assert.ok(a1.arr);
    assert.ok(dbm.one("SELECT COUNT(*) n FROM notifications WHERE student_id IN ('NUR/26/001','NUR/26/002')").n >= before + 2);

    // changing a child to Absent clears the arrival; marking Present again doesn't send a second arrival alert
    assert.equal((await req('POST', '/api/register', { cls: 'Nursery 1', marks: [{ id: 'NUR/26/002', status: 'Absent' }] }, teacher)).status, 200);
    const a2 = dbm.one("SELECT * FROM attendance WHERE student_id='NUR/26/002' AND date=?", dbm.ymd(new Date()));
    assert.equal(a2.status, 'Absent');
    assert.equal(a2.arr, null);
    const again = await req('POST', '/api/register', { cls: 'Nursery 1', marks: [{ id: 'NUR/26/001', status: 'Present' }] }, teacher);
    assert.equal(again.json.alerts, 0);

    // only the form teacher (or an admin) can mark a class
    const other = dbm.one('SELECT name FROM classes WHERE school_id=1 AND (form_teacher_id IS NULL OR form_teacher_id<>?) LIMIT 1', teacherId).name;
    assert.equal((await req('POST', '/api/register', { cls: other, marks: [{ id: 'SIS/24/001', status: 'Present' }] }, teacher)).status, 403);
    assert.equal((await req('POST', '/api/register', { cls: 'Nursery 1', marks: [] }, teacher)).status, 400);
    assert.equal((await req('POST', '/api/register', { cls: 'Nursery 1', marks: [{ id: 'NUR/26/002', status: 'Present' }] }, admin)).status, 200);
  });

  it('safe pick-up: approved people, cards, release, do-not-release and parent alerts', async () => {
    const admin = await loginAs('admin@greenfield.sch');
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    dbm.run("INSERT OR REPLACE INTO guardians(student_id,name,phone,rel) VALUES('NUR/26/001','Mrs. Ngozi Obi','08035550101','Mother'),('NUR/26/002','Mr. Bello','08035550202','Father')");
    const smsTo = phone => dbm.all("SELECT body FROM outbox WHERE channel='sms' AND to_addr=? ORDER BY id", phone).map(r => r.body);
    const before = smsTo('08035550101').length;

    // the parent opens their private link and adds an aunty (photo required)
    const sent = await req('POST', '/api/profile-links/send', { ids: ['NUR/26/001'], channel: 'none', onlyIncomplete: false }, admin);
    const token = sent.json.links[0].url.split('?p=')[1];
    let pv = await req('GET', `/api/profile-link/pickup?t=${token}`);
    assert.equal(pv.status, 200);
    assert.equal(pv.json.enabled, true);
    assert.deepEqual(pv.json.people, []);
    const noPhoto = await req('POST', '/api/profile-link/pickup', { t: token, person: { name: 'Chioma Obi', rel: 'Aunty', phone: '08036660000' } });
    assert.equal(noPhoto.status, 400);
    assert.ok(noPhoto.json.fields.pPhoto);
    pv = await req('POST', '/api/profile-link/pickup', { t: token, person: { name: 'Chioma Obi', rel: 'Aunty', phone: '0803 666 0000', photo: png } });
    assert.equal(pv.status, 200);
    assert.equal(pv.json.people.length, 1);
    assert.ok(pv.json.people[0].photo.startsWith('/uploads/pickup/'));
    assert.equal(pv.json.people[0].code, undefined); // parents never see card codes
    assert.ok(smsTo('08035550101').slice(before).some(b => b.includes('Chioma Obi (Aunty) can now pick up Ada')));

    // the same aunty also collects Tobi: one card for both children
    assert.equal((await req('POST', '/api/pickup/people', { studentId: 'NUR/26/002', name: 'Chioma Obi', rel: 'Aunty', phone: '08036660000' }, admin)).status, 200);
    const cards = (await req('GET', '/api/pickup/cards', undefined, admin)).json.cards;
    const card = cards.find(c => c.name === 'Chioma Obi');
    assert.equal(card.children.length, 2);
    assert.match(card.code, /^PU[A-Z0-9]{8}$/);

    // the school adds a do-not-release person; parents never see them
    const blk = await req('POST', '/api/pickup/people', { studentId: 'NUR/26/001', kind: 'blocked', name: 'Mr. Kola Ade' }, admin);
    assert.equal(blk.status, 200);
    assert.equal((await req('GET', `/api/profile-link/pickup?t=${token}`)).json.people.some(p => p.name === 'Mr. Kola Ade'), false);
    const view = await req('GET', `/api/pickup/student/${encodeURIComponent('NUR/26/001')}`, undefined, admin);
    assert.equal(view.json.blocked.length, 1);
    assert.equal(view.json.people.length, 1);

    // the gate sends nursery children to pick-up mode instead of a plain departure
    const today = dbm.ymd(new Date());
    dbm.run("INSERT OR REPLACE INTO attendance(student_id,school_id,date,arr,status,edited) VALUES('NUR/26/001',1,?,'07:50','Present',0),('NUR/26/002',1,?,'07:55','Present',0)", today, today);
    const waiting = (await req('GET', '/api/pickup/today', undefined, admin)).json.waiting.map(w => w.id);
    assert.ok(waiting.includes('NUR/26/001') && waiting.includes('NUR/26/002'));

    // scanning the aunty's card shows both children; releasing to a blocked person is refused
    const scan = await req('POST', '/api/pickup/scan', { code: card.code.toLowerCase() }, admin);
    assert.equal(scan.json.type, 'card');
    assert.equal(scan.json.children.length, 2);
    assert.equal((await req('POST', '/api/pickup/release', { studentId: 'NUR/26/001', personId: blk.json.person.id }, admin)).status, 403);
    assert.equal((await req('POST', '/api/pickup/release', { studentId: 'NUR/26/001', method: 'phone', name: 'mr. kola ade' }, admin)).status, 403);
    assert.equal((await req('POST', '/api/pickup/scan', { code: 'PUZZZZZZZZ' }, admin)).status, 404);

    const ada = scan.json.children.find(c => c.id === 'NUR/26/001');
    const rel = await req('POST', '/api/pickup/release', { studentId: 'NUR/26/001', personId: ada.personId, method: 'card' }, admin);
    assert.equal(rel.status, 200);
    assert.equal(dbm.one('SELECT dep FROM attendance WHERE student_id=? AND date=?', 'NUR/26/001', today).dep, rel.json.time);
    const again = await req('POST', '/api/pickup/release', { studentId: 'NUR/26/001', personId: ada.personId, method: 'card' }, admin);
    assert.equal(again.status, 409);
    await new Promise(r => setTimeout(r, 50));
    assert.ok(smsTo('08035550101').some(b => b.includes('collected') && b.includes('Chioma Obi (Aunty)')));

    // the parent approves someone new on the phone: released with a note, logged
    assert.equal((await req('POST', '/api/pickup/release', { studentId: 'NUR/26/002', method: 'phone', name: '' }, admin)).status, 400);
    // phone release: relationship and a note are required too
    assert.equal((await req('POST', '/api/pickup/release', { studentId: 'NUR/26/002', method: 'phone', name: 'Mr. Femi Bello', note: 'Mother called at 2:10pm' }, admin)).status, 400);
    assert.equal((await req('POST', '/api/pickup/release', { studentId: 'NUR/26/002', method: 'phone', name: 'Mr. Femi Bello', rel: 'Uncle' }, admin)).status, 400);
    assert.equal((await req('POST', '/api/pickup/release', { studentId: 'NUR/26/002', method: 'phone', name: 'Mr. Femi Bello', rel: 'Uncle', note: 'Mother called at 2:10pm, showed ID card' }, admin)).status, 200);
    const day = (await req('GET', '/api/pickup/today', undefined, admin)).json;
    assert.equal(day.waiting.some(w => w.id.startsWith('NUR/26/')), false);
    assert.equal(day.released.find(r => r.studentId === 'NUR/26/002').note, 'Mother called at 2:10pm, showed ID card'); // the note typed at the gate is kept

    // one-day permission counts only today; removing a person tells the parent
    const oneDay = await req('POST', '/api/profile-link/pickup', { t: token, person: { name: 'Mr. Tunde', rel: 'Uncle', phone: '08037770000', photo: png, oneDay: true } });
    assert.equal(oneDay.json.people.find(p => p.name === 'Mr. Tunde').oneDay, true);
    const tunde = oneDay.json.people.find(p => p.name === 'Mr. Tunde');
    dbm.run('UPDATE pickup_people SET valid_on=? WHERE id=?', '2020-01-01', tunde.id);
    assert.equal((await req('GET', `/api/profile-link/pickup?t=${token}`)).json.people.some(p => p.name === 'Mr. Tunde'), false);
    const chi = (await req('GET', `/api/profile-link/pickup?t=${token}`)).json.people.find(p => p.name === 'Chioma Obi');
    assert.equal((await req('POST', '/api/profile-link/pickup/remove', { t: token, id: chi.id })).status, 200);
    assert.ok(smsTo('08035550101').some(b => b.includes('Chioma Obi can no longer pick up Ada')));

    // the school can turn pick-up off for a stage; teachers can't use these routes
    assert.equal((await req('PUT', '/api/settings/pickup', { stages: ['Creche', 'KG'] }, admin)).status, 200);
    assert.equal((await req('GET', `/api/profile-link/pickup?t=${token}`)).json.enabled, false);
    assert.equal((await req('PUT', '/api/settings/pickup', { stages: ['Creche', 'Nursery', 'KG', 'Primary'] }, admin)).status, 200);
    const teacher = await loginAs('teacher@greenfield.sch');
    assert.equal((await req('GET', '/api/pickup/today', undefined, teacher)).status, 403);
  });

  it('gives each plan its own features', async () => {
    const sup = await loginAs('super@sis.app');
    const sch = dbm.one("SELECT id FROM schools WHERE name='Kings Crest College'").id;
    const admin = await loginAs('admin@kingscrest.sch');
    const stu = dbm.one("SELECT id FROM students WHERE school_id=? AND status='Active' LIMIT 1", sch);
    const cid = stu ? stu.id : (dbm.run("INSERT INTO students(id,school_id,name,class_name,status) VALUES('KCC/26/001',?,'Kemi Ade','JSS 1A','Active')", sch), 'KCC/26/001');

    // Basic: records and results only; no gate scanner, CBT, parent links or alerts
    assert.equal((await req('POST', `/api/schools/${sch}/plan`, { plan: 'Basic' }, sup)).status, 200);
    let d = (await req('GET', '/api/data', undefined, admin)).json;
    assert.deepEqual(d.features, []);
    const gate = await req('POST', '/api/gate/scan', { mode: 'Arrival', code: cid }, admin);
    assert.equal(gate.status, 403);
    assert.equal(gate.json.upgrade, 'Standard');
    assert.match(gate.json.error, /Standard plan/);
    assert.equal((await req('GET', '/api/profile-links', undefined, admin)).status, 403);
    assert.equal((await req('PUT', '/api/settings/notifications', {}, admin)).status, 403);
    assert.equal((await req('GET', '/api/pickup/today', undefined, admin)).status, 403);
    // Excel import works on every plan, including Basic
    const imp = await req('POST', '/api/students/import', { rows: [{ firstName: 'Tolu', surname: 'Basic', gender: 'F', cls: 'JSS 1A', guardianName: 'Mrs. Basic', guardianPhone: '08031119999', guardianEmail: 'basic@example.com' }] }, admin);
    assert.equal(imp.status, 200, JSON.stringify(imp.json));
    // the class register still works on Basic, but no SMS goes out
    const before = dbm.one('SELECT COUNT(*) n FROM notifications WHERE school_id=?', sch).n;
    const cls = dbm.one('SELECT class_name FROM students WHERE id=?', cid).class_name;
    dbm.run('INSERT OR IGNORE INTO classes(school_id,name) VALUES(?,?)', sch, cls);
    dbm.run('DELETE FROM attendance WHERE student_id=? AND date=?', cid, dbm.ymd(new Date()));
    const reg = await req('POST', '/api/register', { cls, marks: [{ id: cid, status: 'Present' }] }, admin);
    assert.equal(reg.status, 200, JSON.stringify(reg.json));
    assert.equal(reg.json.alerts, 0);
    assert.equal(dbm.one('SELECT COUNT(*) n FROM notifications WHERE school_id=?', sch).n, before);

    // Standard: gate, alerts and CBT unlocked; pick-up and import still Premium
    // the School Admin asking for a higher plan gets an upgrade invoice; the plan changes only when paid (here: set by the Super Admin)
    const own = await req('POST', '/api/billing/plan', { plan: 'Standard' }, admin);
    assert.equal(own.status, 200, own.text);
    assert.equal(own.json.instant, false);
    assert.equal(dbm.one('SELECT plan FROM schools WHERE id=?', sch).plan, 'Basic');
    assert.equal((await req('POST', `/api/schools/${sch}/plan`, { plan: 'Standard' }, await loginAs('super@sis.app'))).status, 200);
    assert.equal(dbm.one("SELECT COUNT(*) n FROM invoices WHERE school_id=? AND source='upgrade'", sch).n, 0); // replaced by the Super Admin's change
    d = (await req('GET', '/api/data', undefined, admin)).json;
    assert.deepEqual(d.features.sort(), ['alerts', 'cbt', 'gate', 'parentApp', 'parentLinks']);
    assert.notEqual((await req('POST', '/api/gate/scan', { mode: 'Arrival', code: 'NOPE' }, admin)).status, 403);
    assert.equal((await req('GET', '/api/pickup/today', undefined, admin)).json.upgrade, 'Premium');
    assert.equal((await req('POST', '/api/billing/plan', { plan: 'Gold' }, admin)).status, 400);
    assert.ok(dbm.one("SELECT msg FROM audit WHERE msg LIKE 'Changed Kings Crest College from the Basic plan to Standard%' ORDER BY id DESC LIMIT 1"));
    // the next invoice uses the new plan's price
    assert.equal(dbm.one('SELECT plan FROM schools WHERE id=?', sch).plan, 'Standard');
  });

  it('uses Nigerian time for school times, whatever the server clock is', () => {
    const d = new Date('2026-11-30T05:54:00Z'); // 06:54 in Lagos
    assert.equal(process.env.TZ, 'Africa/Lagos');
    assert.equal(dbm.hhmm(d), '06:54');
    assert.equal(dbm.ymd(new Date('2026-11-30T23:30:00Z')), '2026-12-01'); // already tomorrow in Lagos
  });

  it('filters the audit log by date range and keeps every page fast', async () => {
    const sup = await loginAs('super@sis.app');
    dbm.run("INSERT INTO audit(at,who,school_id,school,msg) VALUES('2025-03-10T09:00:00.000Z','Tester',NULL,'TST','Old entry for range test'),('2025-03-12T09:00:00.000Z','Tester',NULL,'TST','Newer entry for range test')");
    const inRange = await req('GET', '/api/super/audit?q=range%20test&from=2025-03-11&to=2025-03-12', undefined, sup);
    assert.equal(inRange.status, 200);
    assert.deepEqual(inRange.json.rows.map(r => r.msg), ['Newer entry for range test']);
    const both = await req('GET', '/api/super/audit?q=range%20test&from=2025-03-01&to=2025-03-31', undefined, sup);
    assert.equal(both.json.total, 2);
    assert.equal((await req('GET', '/api/super/audit?q=range%20test&from=bad&to=2025-03-31', undefined, sup)).json.total, 2); // bad dates are ignored
    const all = await req('GET', '/api/super/audit?size=all&page=1', undefined, sup);
    assert.ok(all.json.size <= 20000 && all.json.pages >= 1);
  });

  it('lets each school set its own CA and exam marks (adding to 100) and uses them on score sheets and report cards', async () => {
    const admin = await loginAs('admin@greenfield.sch');
    const teacher = await loginAs('teacher@greenfield.sch');
    const teacherId = dbm.one("SELECT id FROM users WHERE email='teacher@greenfield.sch'").id;
    const put = parts => req('PUT', '/api/settings/assessment', { parts }, admin);

    // must add up to exactly 100, names must differ, exam stays last
    const bad = await put([{ label: 'CA 1', max: 20 }, { label: 'Exam', max: 70 }]);
    assert.equal(bad.status, 400);
    assert.match(bad.json.error, /add up to 90/);
    const dup = await put([{ label: 'Test', max: 20 }, { label: 'test', max: 20 }, { label: 'Exam', max: 60 }]);
    assert.equal(dup.status, 400);
    assert.ok(dup.json.fields.as_l1);
    assert.equal((await put([1, 2, 3, 4, 5, 6, 7].map(i => ({ label: 'CA ' + i, max: 10 })).concat({ label: 'Exam', max: 30 }))).status, 400); // max 6 CA parts
    assert.equal((await req('PUT', '/api/settings/assessment', { parts: [{ label: 'CA', max: 40 }, { label: 'Exam', max: 60 }] }, teacher)).status, 403);

    // a school with three CA parts: 15 + 15 + 10 + exam 60
    const ok = await put([{ label: 'First CA', max: 15 }, { label: 'Second CA', max: 15 }, { label: 'Project', max: 10 }, { label: 'Exam', max: 60 }]);
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.json.assessment.map(c => [c.label, c.max, !!c.exam]), [['First CA', 15, false], ['Second CA', 15, false], ['Project', 10, false], ['Exam', 60, true]]);
    const keys = ok.json.assessment.map(c => c.key);
    assert.equal(new Set(keys).size, 4);
    assert.equal(keys[3], 'exam');
    const d = (await req('GET', '/api/data', undefined, admin)).json;
    assert.deepEqual(d.school.settings.assessment.map(c => c.max), [15, 15, 10, 60]);

    // a fresh class follows the new setup
    assert.equal((await req('POST', '/api/classes', { name: 'JSS 1Z' }, admin)).status, 200);
    dbm.run("INSERT INTO students(id,school_id,name,class_name,status) VALUES('Z/26/001',1,'Kemi Ade','JSS 1Z','Active'),('Z/26/002',1,'Ibe Okon','JSS 1Z','Active')");
    assert.equal((await req('PUT', '/api/assignments', { cls: 'JSS 1Z', subject: 'Mathematics', teacherId }, admin)).status, 200);
    const sheet = (await req('GET', '/api/data', undefined, teacher)).json.sheets.find(x => x.cls === 'JSS 1Z' && x.subject === 'Mathematics');
    assert.deepEqual(sheet.scheme.map(c => c.max), [15, 15, 10, 60]);
    assert.deepEqual(Object.keys(sheet.scores[0]).sort(), ['adm', 'name', ...keys].sort());

    const row = (adm, a, b, c, e) => ({ adm, [keys[0]]: a, [keys[1]]: b, [keys[2]]: c, exam: e });
    const over = await req('PUT', `/api/sheets/${sheet.id}/scores`, { rows: [row('Z/26/001', 16, 10, 8, 50)] }, teacher); // 16 > 15
    assert.equal(over.status, 400);
    assert.equal((await req('PUT', `/api/sheets/${sheet.id}/scores`, { rows: [row('Z/26/001', 14, 12, 9, 55)] }, teacher)).status, 200);
    assert.equal((await req('POST', `/api/sheets/${sheet.id}/submit`, { rows: [row('Z/26/001', 14, 12, 9, 55)] }, teacher)).status, 400); // one student missing

    // the school changes the setup again: this sheet already has marks, so it keeps the old setup
    const again = await put([{ label: 'CA', max: 40 }, { label: 'Exam', max: 60 }]);
    assert.equal(again.status, 200);
    assert.ok(again.json.kept >= 1);
    const kept = (await req('GET', '/api/data', undefined, teacher)).json.sheets.find(x => x.id === sheet.id);
    assert.deepEqual(kept.scheme.map(c => c.max), [15, 15, 10, 60]);
    assert.equal(kept.scores.find(r => r.adm === 'Z/26/001')[keys[0]], 14);

    const rows = [row('Z/26/001', 14, 12, 9, 55), row('Z/26/002', 10, 10, 5, 30)];
    assert.equal((await req('POST', `/api/sheets/${sheet.id}/submit`, { rows }, teacher)).status, 200);
    assert.equal((await req('POST', `/api/sheets/${sheet.id}/approve`, {}, admin)).status, 200);
    assert.equal((await req('POST', `/api/sheets/${sheet.id}/publish`, {}, admin)).status, 200);
    const rc = (await req('GET', `/api/reportcards?cls=${encodeURIComponent('JSS 1Z')}&term=${encodeURIComponent(sheet.term)}`, undefined, admin)).json.students;
    const kemi = rc.find(x => x.id === 'Z/26/001').rows[0];
    assert.equal(kemi.ca, 35); assert.equal(kemi.exam, 55); assert.equal(kemi.total, 90);
    assert.equal(kemi.caMax, 40); assert.equal(kemi.examMax, 60);

    // a new empty sheet follows the latest setup; older demo sheets still read their original marks
    assert.equal((await req('PUT', '/api/assignments', { cls: 'JSS 1Z', subject: 'English Language', teacherId }, admin)).status, 200);
    const all = (await req('GET', '/api/data', undefined, teacher)).json.sheets;
    assert.deepEqual(all.find(x => x.cls === 'JSS 1Z' && x.subject === 'English Language').scheme.map(c => c.label), ['CA', 'Exam']);
    const legacy = all.find(x => x.scores && x.scores.some(r => r.ca1 != null));
    assert.ok(legacy && legacy.scheme.map(c => c.key).join() === 'ca1,ca2,test,assign,exam');
    // put the original setup back for the other tests
    assert.equal((await put([{ key: 'ca1', label: 'CA 1', max: 10 }, { key: 'ca2', label: 'CA 2', max: 10 }, { key: 'test', label: 'Test', max: 20 }, { key: 'assign', label: 'Assignment', max: 10 }, { label: 'Exam', max: 50 }])).status, 200);
  });

  it('demo site extras: Nursery and Primary pupils with pick-up lists, a family card and an early-years report', async () => {
    require('./demo')(dbm);
    require('./demo')(dbm); // runs once only
    assert.equal(dbm.one("SELECT COUNT(*) n FROM students WHERE class_name IN ('Nursery 2A','Primary 3A')").n, 12);
    const admin = await loginAs('admin@greenfield.sch');
    assert.equal((await req('POST', '/api/schools/1/plan', { plan: 'Premium' }, await loginAs('super@sis.app'))).status, 200);
    const scan = await req('POST', '/api/pickup/scan', { code: 'PUGF550104' }, admin);
    assert.equal(scan.status, 200);
    assert.deepEqual(scan.json.children.map(c => c.name).sort(), ['Chidera Okafor', 'Tobi Okafor']);
    assert.ok(scan.json.person.photo);
    const kid = await req('GET', '/api/pickup/student/' + encodeURIComponent('SIS/25/201'), undefined, admin);
    assert.equal(kid.json.blocked.length, 1);
    const term = dbm.one("SELECT * FROM terms WHERE school_id=1 AND status='Active'");
    const rc = await req('GET', `/api/reportcards?cls=${encodeURIComponent('Nursery 2A')}&term=${encodeURIComponent(term.name + ', ' + term.session)}`, undefined, admin);
    assert.equal(rc.status, 200);
    assert.equal(rc.json.students.length, 6);
    assert.ok(rc.json.students[0].early || rc.json.early || rc.json.students[0].rows.some(r => r.rating));
  });

  it('Grade classes work like Primary; class arm and previous school are optional', async () => {
    const admin = await loginAs('admin@greenfield.sch');
    const photo = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/';
    const reg = await req('POST', '/api/students', {
      firstName: 'Ada', surname: 'Grade', gender: 'Female', dob: '2018-05-12',
      photo, nationality: 'Nigerian', stateOrigin: 'Lagos', lga: 'Ikeja', address: '2 Grade Road, Ikeja',
      admissionType: 'New', admissionDate: '2026-11-28', session: '2026/2027', term: 'Term 1',
      section: 'Primary', classLevel: 'Grade 6', arm: '', boarding: 'Day', prevSchool: '',
      guardian: { name: 'Mrs. Grade', rel: 'Mother', phone: '08031234577', email: 'mrs.grade@example.com', occupation: 'Trader', address: '2 Grade Road', emergName: 'Mr. Grade', emergPhone: '08031234566' },
      medical: { bloodGroup: 'O+', genotype: 'AA', allergies: 'None', conditions: 'None', specialNeeds: 'None' },
      documents: { passport: 'ada.jpg' },
      confirmation: { accurate: true, rules: true, dataConsent: true, signerName: 'Mrs. Grade' }
    }, admin);
    assert.equal(reg.status, 200, JSON.stringify(reg.json));
    assert.equal(reg.json.confirmation.cls, 'Grade 6');
    // primary subjects, primary section
    const subjects = dbm.all("SELECT subject FROM assignments WHERE school_id=1 AND class_name='Grade 6'").map(r => r.subject);
    assert.deepEqual(subjects.sort(), [...dbm.PRIMARY].sort());
    const prof = (await req('GET', '/api/students/' + encodeURIComponent(reg.json.id), undefined, admin)).json;
    assert.equal((prof.student || prof).section, 'Primary');
    assert.equal((prof.student || prof).prevSchool, '');
    // promotion: Grade 6 moves on to JSS 1
    const pv = (await req('GET', '/api/promotion', undefined, admin)).json;
    assert.match(pv.classes.find(c => c.name === 'Grade 6').target, /^JSS 1/);
    // safe pick-up treats Grade like Primary
    assert.equal((await req('POST', '/api/schools/1/plan', { plan: 'Premium' }, await loginAs('super@sis.app'))).status, 200);
    const pk = await req('GET', '/api/pickup/student/' + encodeURIComponent(reg.json.id), undefined, admin);
    assert.equal(pk.status, 200);
    assert.equal(pk.json.enabled, true);
  });

  it('exports all of a school\'s data as a ZIP, and makes backups', async () => {
    const zlib = require('node:zlib');
    const unzip = buf => {
      let e = buf.length - 22; while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
      const n = buf.readUInt16LE(e + 10), out = {}; let p = buf.readUInt32LE(e + 16);
      for (let i = 0; i < n; i++) {
        const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
        const name = buf.slice(p + 46, p + 46 + nl).toString('utf8'), start = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28), data = buf.slice(start, start + csize);
        out[name] = method === 8 ? zlib.inflateRawSync(data) : data; p += 46 + nl + xl + cl;
      }
      return out;
    };
    const get = async (url, cookie) => { const r = await fetch(baseUrl + url, { headers: { Cookie: cookie } }); return { status: r.status, type: r.headers.get('content-type'), disp: r.headers.get('content-disposition') || '', buf: Buffer.from(await r.arrayBuffer()) }; };
    const admin = await loginAs('admin@greenfield.sch'), sup = await loginAs('super@sis.app');

    const ex = await get('/api/export/school', admin);
    assert.equal(ex.status, 200);
    assert.equal(ex.type, 'application/zip');
    assert.match(ex.disp, /^attachment; filename=".*-sis-data-.*\.zip"$/);
    const files = unzip(ex.buf), book = Object.keys(files).find(f => f.endsWith('-data.xlsx'));
    assert.ok(files['README.txt'] && book);
    const inner = unzip(files[book]), wb = inner['xl/workbook.xml'].toString();
    for (const s of ['School', 'Students', 'Users', 'Attendance', 'Scores', 'Report card comments', 'Pick-up people', 'CBT results', 'Invoices']) assert.ok(wb.includes(`name="${s}"`), s);
    const studentsXml = inner['xl/worksheets/sheet1.xml'].toString();
    assert.ok(studentsXml.includes('First name *') && studentsXml.includes('Guardian phone *')); // first sheet, same columns as the Excel import
    assert.ok(wb.indexOf('name="Students"') < wb.indexOf('name="School"'));
    const all = Object.values(inner).map(b => b.toString()).join('');
    assert.ok(!/pw_hash|scrypt\$|\$scrypt/.test(all)); // no password hashes
    const other = dbm.one("SELECT name FROM students WHERE school_id<>1 LIMIT 1");
    if (other) assert.ok(!all.includes(`>${other.name}<`)); // only this school's records
    assert.ok(dbm.one("SELECT 1 FROM audit WHERE school_id=1 AND msg LIKE 'Exported all school data%'"));

    assert.equal((await get('/api/export/school', await loginAs('teacher@greenfield.sch'))).status, 403);
    assert.equal((await get('/api/super/schools/1/export', admin)).status, 403);
    assert.equal((await get('/api/super/schools/1/export', sup)).status, 200);

    // backups (Super Admin only)
    assert.equal((await req('GET', '/api/super/backups', undefined, admin)).status, 403);
    const now = await req('POST', '/api/super/backups/now', {}, sup);
    assert.equal(now.status, 200);
    assert.match(now.json.backups[0].name, /^sis-\d{4}-\d{2}-\d{2}\.db$/);
    const nightly = await get('/api/super/backups/file?name=' + now.json.backups[0].name, sup);
    assert.equal(nightly.buf.slice(0, 15).toString(), 'SQLite format 3');
    assert.equal((await get('/api/super/backups/file?name=../sis.db', sup)).status, 404);
    // only the newest 3 nightly copies are kept on the server (a weekly full copy goes to Google Drive)
    assert.equal((await req('GET', '/api/super/backups', undefined, sup)).json.keep, 3);
    const bdir = path.join(path.dirname(process.env.SIS_DB), 'backups');
    for (const d of ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04']) fs.copyFileSync(path.join(bdir, now.json.backups[0].name), path.join(bdir, `sis-${d}.db`));
    const again = await req('POST', '/api/super/backups/now', {}, sup);
    assert.equal(again.json.backups.length, 3);
    const full = await get('/api/super/backups/full', sup);
    assert.equal(full.status, 200);
    const fz = unzip(full.buf);
    assert.equal(fz['sis.db'].slice(0, 15).toString(), 'SQLite format 3');
    assert.ok(fz['README.txt']);
  });

  it('lets each school choose SMS and/or email for each parent alert', async () => {
    const admin = await loginAs('admin@greenfield.sch');
    let d = (await req('GET', '/api/data', undefined, admin)).json;
    // default: everything by SMS and email, except departure by email only
    assert.deepEqual(d.school.alertChannels.departure, { sms: false, email: true });
    assert.deepEqual(d.school.alertChannels.arrival, { sms: true, email: true });

    const channels = { ...d.school.alertChannels, arrival: { sms: false, email: true }, late: { sms: false, email: true }, absent: { sms: true, email: false } };
    const put = await req('PUT', '/api/settings/notifications', { templates: d.school.settings.templates, channels }, admin);
    assert.equal(put.status, 200);
    d = (await req('GET', '/api/data', undefined, admin)).json;
    assert.deepEqual(d.school.alertChannels.arrival, { sms: false, email: true });
    assert.deepEqual(d.school.alertChannels.absent, { sms: true, email: false });
    assert.ok(dbm.one("SELECT 1 FROM audit WHERE school_id=1 AND msg LIKE 'Updated notification settings: Arrival email%'"));

    // an arrival (on time or late) now goes by email only
    const st = dbm.one("SELECT s.id, g.phone, g.email FROM students s JOIN guardians g ON g.student_id=s.id WHERE s.school_id=1 AND s.status='Active' AND g.phone IS NOT NULL AND g.email IS NOT NULL AND NOT EXISTS (SELECT 1 FROM attendance a WHERE a.student_id=s.id AND a.date=?) LIMIT 1", dbm.ymd(new Date()));
    const before = dbm.one('SELECT COALESCE(MAX(id),0) m FROM outbox').m;
    const scan = await req('POST', '/api/gate/scan', { mode: 'Arrival', studentId: st.id, manual: { reason: 'Forgotten card' } }, admin);
    assert.equal(scan.status, 200);
    await new Promise(r => setTimeout(r, 150));
    const sent = dbm.all('SELECT channel, to_addr FROM outbox WHERE id>? AND (to_addr=? OR to_addr=?)', before, st.phone, st.email);
    assert.deepEqual(sent.map(x => x.channel), ['email']);

    // a school saved before this setting keeps its old choices (SMS switched off for everything)
    const old = dbm.one("SELECT id, settings FROM schools WHERE id<>1 AND status<>'Suspended' AND EXISTS (SELECT 1 FROM users u WHERE u.school_id=schools.id AND u.role='admin' AND u.status='Active') LIMIT 1");
    const S = JSON.parse(old.settings || '{}'); delete S.channels; S.notify = { ...(S.notify || {}), sms: false, email: true, arrival: true, late: true, departure: true, absent: true };
    dbm.run('UPDATE schools SET settings=? WHERE id=?', JSON.stringify(S), old.id);
    const oldAdmin = dbm.one("SELECT email FROM users WHERE school_id=? AND role='admin' AND status='Active' LIMIT 1", old.id);
    const od = (await req('GET', '/api/data', undefined, await loginAs(oldAdmin.email))).json;
    assert.ok(Object.values(od.school.alertChannels).every(c => !c.sms && c.email), JSON.stringify(od.school.alertChannels));
  });
  it('bank transfer: Pay now shows the bank account, the school sends a receipt, the Super Admin confirms or rejects', async () => {
    const billing = server.billing, superCookie = await loginAs('super@sis.app'), admin = await loginAs('admin@greenfield.sch');
    const today = dbm.ymd(new Date());
    dbm.run("INSERT INTO invoices(id,school_id,amount,due,status,term,created) VALUES('INV-90001',1,250000,?,'Due','Test term',?)", billing.addDays(today, 5), today);
    const png = 'data:image/png;base64,' + Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000' + '1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex').toString('base64');

    // No bank account yet: dev mode falls back to the simulator, and receipts are refused
    assert.equal((await req('PUT', '/api/billing/bank', { bankName: '', accountName: '', accountNumber: '' }, superCookie)).status, 200);
    const p0 = await req('POST', '/api/billing/invoices/INV-90001/pay', {}, admin); assert.equal(p0.json.simulate, true, p0.text);
    assert.equal((await req('POST', '/api/billing/invoices/INV-90001/receipt', { receipt: png, payer: 'Greenfield Ltd', sentOn: today }, admin)).status, 400);

    // Super Admin adds the account (10-digit number required); only the Super Admin can
    assert.equal((await req('PUT', '/api/billing/bank', { bankName: 'GTBank', accountName: 'Nexora Ltd', accountNumber: '01234' }, superCookie)).json.fields.accountNumber.length > 0, true);
    assert.equal((await req('PUT', '/api/billing/bank', { bankName: 'GTBank', accountName: 'Nexora Ltd', accountNumber: '0123456789' }, admin)).status, 403);
    assert.equal((await req('PUT', '/api/billing/bank', { bankName: 'GTBank', accountName: 'Nexora Ltd', accountNumber: '0123 456 789' }, superCookie)).status, 200);
    let d = (await req('GET', '/api/data', undefined, admin)).json;
    assert.equal(d.bank.accountNumber, '0123456789');
    assert.equal(d.devPayments, false);
    const pay = await req('POST', '/api/billing/invoices/INV-90001/pay', {}, admin);
    assert.equal(pay.json.bank.bankName, 'GTBank');
    assert.equal((await req('POST', '/api/billing/invoices/INV-90001/simulate', {}, admin)).status, 404);

    // Receipt checks: file, payer and date are required; a future date is refused; a PDF or image is accepted
    const bad = await req('POST', '/api/billing/invoices/INV-90001/receipt', { receipt: 'data:text/plain;base64,aGk=', payer: '', sentOn: billing.addDays(today, 2) }, admin);
    assert.equal(bad.status, 400);
    assert.deepEqual(Object.keys(bad.json.fields).sort(), ['payer', 'receipt', 'sentOn']);
    const outBefore = dbm.one('SELECT COALESCE(MAX(id),0) m FROM outbox').m;
    const sent = await req('POST', '/api/billing/invoices/INV-90001/receipt', { receipt: png, payer: 'Greenfield Ltd', sentOn: today, note: 'Paid from GTB' }, admin);
    assert.equal(sent.status, 200);
    assert.ok(dbm.one("SELECT 1 FROM outbox WHERE id>? AND to_addr='super@sis.app' AND subject LIKE 'Payment to confirm:%'", outBefore));
    d = (await req('GET', '/api/data', undefined, admin)).json;
    const row = d.invoices.find(i => i.id === 'INV-90001');
    assert.equal(row.checking, true);

    // The receipt is private: not on the public /uploads path, only through the signed-in route (own school or Super Admin)
    const pRow = dbm.one('SELECT receipt FROM payments WHERE reference=?', sent.json.reference);
    assert.ok(pRow.receipt.startsWith('/uploads/receipts/'));
    assert.equal((await req('GET', pRow.receipt)).status, 404);
    assert.equal((await req('GET', `/api/billing/receipts/${sent.json.reference}`, undefined, admin)).status, 200);
    assert.equal((await req('GET', `/api/billing/receipts/${sent.json.reference}`, undefined, superCookie)).headers.get('content-type'), 'image/png');
    const otherAdmin = dbm.one("SELECT email FROM users WHERE role='admin' AND status='Active' AND school_id<>1 LIMIT 1");
    if (otherAdmin) assert.equal((await req('GET', `/api/billing/receipts/${sent.json.reference}`, undefined, await loginAs(otherAdmin.email))).status, 404);

    // While the receipt waits: no reminders and no suspension for that invoice
    await req('PUT', '/api/billing/settings', { dueDays: 30, graceDays: 0, reminders: [-3, 0, 3], graceAction: 'suspend' }, superCookie);
    await billing.runDaily({ date: billing.addDays(today, 8), force: true });
    assert.equal(dbm.one('SELECT status FROM schools WHERE id=1').status, 'Active');
    assert.equal(dbm.one("SELECT COUNT(*) n FROM outbox WHERE subject LIKE '%INV-90001%' AND subject NOT LIKE 'Payment to confirm%'").n, 0);
    assert.equal(billing.schoolAlert(1, billing.addDays(today, 8)).checking, true);

    // Super Admin rejects (reason required) -> the school sees the reason and can send again
    const list = await req('GET', '/api/super/receipts', undefined, superCookie);
    assert.ok(list.json.rows.some(r => r.reference === sent.json.reference && r.payer === 'Greenfield Ltd'));
    assert.equal((await req('POST', `/api/billing/receipts/${sent.json.reference}/reject`, { reason: '' }, superCookie)).status, 400);
    assert.equal((await req('POST', `/api/billing/receipts/${sent.json.reference}/reject`, { reason: 'Not in our account yet' }, superCookie)).status, 200);
    d = (await req('GET', '/api/data', undefined, admin)).json;
    assert.equal(d.invoices.find(i => i.id === 'INV-90001').rejected, 'Not in our account yet');
    assert.equal((await req('POST', `/api/billing/receipts/${sent.json.reference}/confirm`, {}, superCookie)).status, 400);

    // Second receipt, then confirm -> invoice Paid, the school is emailed
    const again = await req('POST', '/api/billing/invoices/INV-90001/receipt', { receipt: png, payer: 'Greenfield Ltd', sentOn: today }, admin);
    assert.equal(again.status, 200);
    assert.equal((await req('POST', `/api/billing/receipts/${again.json.reference}/confirm`, {}, admin)).status, 403);
    const ok = await req('POST', `/api/billing/receipts/${again.json.reference}/confirm`, {}, superCookie);
    assert.equal(ok.status, 200);
    const inv = dbm.one("SELECT status, paid_via FROM invoices WHERE id='INV-90001'");
    assert.deepEqual([inv.status, inv.paid_via], ['Paid', 'Bank transfer']);
    assert.ok(dbm.one("SELECT 1 FROM outbox WHERE subject='Payment received: invoice INV-90001'"));
    const detail = await req('GET', '/api/invoices/INV-90001', undefined, admin);
    assert.deepEqual(detail.json.payments.map(p => p.status), ['Success', 'Rejected']);
    assert.equal(detail.json.payments[0].hasReceipt, true);
    assert.equal((await req('POST', '/api/billing/invoices/INV-90001/receipt', { receipt: png, payer: 'X', sentOn: today }, admin)).status, 400);

    // Clean up for other tests
    await req('PUT', '/api/billing/bank', { bankName: '', accountName: '', accountNumber: '' }, superCookie);
    await req('PUT', '/api/billing/settings', { dueDays: 14, graceDays: 7, reminders: [-3, 0, 3], graceAction: 'banner' }, superCookie);
  });
  it('plan upgrades: a higher plan costs the balance per student and only turns on after the payment is confirmed; cheaper plans are immediate', async () => {
    const billing = server.billing, superCookie = await loginAs('super@sis.app'), admin = await loginAs('admin@greenfield.sch');
    const today = dbm.ymd(new Date());
    assert.equal((await req('POST', '/api/schools/1/plan', { plan: 'Basic' }, superCookie)).status, 200);
    dbm.run("UPDATE schools SET status='Active', suspended_reason=NULL WHERE id=1");
    const term = dbm.one("SELECT * FROM terms WHERE school_id=1 AND status='Active' ORDER BY id LIMIT 1");
    dbm.run("DELETE FROM invoices WHERE school_id=1 AND term_id=?", term.id); // this term is not invoiced yet
    const n = dbm.one("SELECT COUNT(*) n FROM students WHERE school_id=1 AND status='Active'").n;

    // Balance per student: Basic -> Premium 1,600, Basic -> Standard 1,100, Standard -> Premium 500; the plan does not change yet
    const q = (await req('GET', '/api/billing/upgrade-quote?plan=Premium', undefined, admin)).json;
    assert.deepEqual([q.instant, q.unit, q.students, q.amount], [false, 1600, n, 1600 * n]);
    const asked = await req('POST', '/api/billing/plan', { plan: 'Premium' }, admin);
    assert.equal(asked.status, 200);
    assert.equal(asked.json.invoice.amount, 1600 * n);
    assert.equal(dbm.one('SELECT plan FROM schools WHERE id=1').plan, 'Basic');
    let d = (await req('GET', '/api/data', undefined, admin)).json;
    assert.deepEqual([d.upgrade.plan, d.upgrade.amount, d.upgrade.checking], ['Premium', 1600 * n, false]);
    assert.equal((await req('GET', `/api/invoices/${asked.json.invoice.id}`, undefined, admin)).json.lines[0].amount, 1600 * n);

    // Asking for Standard instead replaces it
    const std = await req('POST', '/api/billing/plan', { plan: 'Standard' }, admin);
    assert.equal(std.json.invoice.amount, 1100 * n);
    assert.equal(dbm.one("SELECT COUNT(*) n FROM invoices WHERE school_id=1 AND source='upgrade'").n, 1);

    // An unpaid upgrade never causes reminders, overdue or suspension
    await req('PUT', '/api/billing/settings', { dueDays: 14, graceDays: 0, reminders: [0, 3], graceAction: 'suspend' }, superCookie);
    await billing.runDaily({ date: billing.addDays(today, 20), force: true });
    assert.equal(dbm.one('SELECT status FROM invoices WHERE id=?', std.json.invoice.id).status, 'Due');
    assert.equal(dbm.one('SELECT COUNT(*) n FROM outbox WHERE subject LIKE ?', `%${std.json.invoice.id}%`).n, 0);
    dbm.run("DELETE FROM invoices WHERE school_id=1 AND term_id=? AND COALESCE(source,'')<>'upgrade'", term.id); // the daily check billed the term; undo for the next step

    // Cancel, then ask again and pay by bank transfer: confirming the receipt switches the plan
    assert.equal((await req('DELETE', '/api/billing/upgrade', undefined, admin)).status, 200);
    assert.equal((await req('GET', '/api/data', undefined, admin)).json.upgrade, null);
    const again = await req('POST', '/api/billing/plan', { plan: 'Premium' }, admin);
    await req('PUT', '/api/billing/bank', { bankName: 'GTBank', accountName: 'Nexora Ltd', accountNumber: '0123456789' }, superCookie);
    const png = 'data:image/png;base64,' + Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex').toString('base64');
    const rc = await req('POST', `/api/billing/invoices/${again.json.invoice.id}/receipt`, { receipt: png, payer: 'Greenfield Ltd', sentOn: today }, admin);
    assert.equal(rc.status, 200);
    assert.equal((await req('POST', '/api/billing/plan', { plan: 'Standard' }, admin)).status, 400); // on hold while being checked
    assert.equal(dbm.one('SELECT plan FROM schools WHERE id=1').plan, 'Basic');
    assert.equal((await req('POST', `/api/billing/receipts/${rc.json.reference}/confirm`, {}, superCookie)).status, 200);
    assert.equal(dbm.one('SELECT plan FROM schools WHERE id=1').plan, 'Premium');
    assert.ok(dbm.one("SELECT 1 FROM outbox WHERE subject='You''re now on the Premium plan'"));
    assert.equal((await req('GET', '/api/data', undefined, admin)).json.upgrade, null);

    // The term wasn't invoiced when they upgraded, so the term invoice takes the upgrade off: total paid = the Premium price
    const gen = await req('POST', '/api/invoices/generate', {}, superCookie);
    const termInv = gen.json.made.find(m => m.school === dbm.one('SELECT name FROM schools WHERE id=1').name);
    assert.ok(termInv.discounts.some(x => x.label === `Already paid with upgrade ${again.json.invoice.id}` && x.amount === 1600 * n));
    const vol = termInv.discounts.filter(x => x.pct).reduce((a, x) => a + x.amount, 0);
    assert.equal(termInv.amount + 1600 * n, 2500 * n - vol);
    // Standard -> Premium after the term is invoiced would be 500 each, on the students billed this term
    assert.equal((await req('POST', '/api/schools/1/plan', { plan: 'Standard' }, superCookie)).status, 200);
    const q2 = (await req('GET', '/api/billing/upgrade-quote?plan=Premium', undefined, admin)).json;
    assert.deepEqual([q2.unit, q2.amount], [500, 500 * q2.students]);

    // Moving down is immediate and free
    assert.equal((await req('POST', '/api/schools/1/plan', { plan: 'Premium' }, superCookie)).status, 200);
    const down = await req('POST', '/api/billing/plan', { plan: 'Standard' }, admin);
    assert.equal(down.json.instant, true);
    assert.equal(dbm.one('SELECT plan FROM schools WHERE id=1').plan, 'Standard');

    // An unpaid upgrade lapses when its term is no longer the active term
    dbm.run("INSERT INTO invoices(id,school_id,amount,due,status,term,term_id,created,source,upgrade_to) VALUES('INV-99902',1,100,?,'Due','Old upgrade',-5,?,'upgrade','Premium')", today, today);
    await billing.runDaily({ date: today, force: true });
    assert.equal(dbm.one("SELECT 1 x FROM invoices WHERE id='INV-99902'"), undefined);

    // Clean up
    await req('PUT', '/api/billing/bank', { bankName: '', accountName: '', accountNumber: '' }, superCookie);
    await req('PUT', '/api/billing/settings', { dueDays: 14, graceDays: 7, reminders: [-3, 0, 3], graceAction: 'banner' }, superCookie);
    await req('POST', '/api/schools/1/plan', { plan: 'Premium' }, superCookie);
  });
  it('card payments: hidden for invoices bigger than what is left of the card limit (Paystack Starter)', async () => {
    const superCookie = await loginAs('super@sis.app'), admin = await loginAs('admin@greenfield.sch');
    const today = dbm.ymd(new Date());
    process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit';
    try {
      await req('PUT', '/api/billing/bank', { bankName: 'GTBank', accountName: 'Nexora Ltd', accountNumber: '0123456789' }, superCookie);
      assert.equal((await req('PUT', '/api/billing/settings', { dueDays: 14, graceDays: 7, reminders: [-3, 0, 3], graceAction: 'banner', cardLimit: 1000000 }, superCookie)).status, 200);
      const before = (await req('GET', '/api/data', undefined, superCookie)).json.cardCollected;
      dbm.run("INSERT INTO invoices(id,school_id,amount,due,status,term,created) VALUES('INV-99950',1,700000,?,'Paid','Card test',?)", today, today);
      dbm.run("INSERT INTO payments(reference,invoice_id,school_id,amount,provider,status,created) VALUES('CARDTEST1','INV-99950',1,700000,'Paystack','Success',?)", today);
      let d = (await req('GET', '/api/data', undefined, admin)).json;
      assert.equal(d.cardRoom, Math.max(0, 1000000 - before - 700000));
      // an invoice bigger than what is left: card refused, bank details instead
      dbm.run("INSERT INTO invoices(id,school_id,amount,due,status,term,created) VALUES('INV-99951',1,400000,?,'Due','Card test',?)", today, today);
      const pay = await req('POST', '/api/billing/invoices/INV-99951/pay', {}, admin);
      assert.equal(pay.status, 200);
      assert.deepEqual([!!pay.json.bank, pay.json.cardOff, pay.json.url], [true, true, undefined]);
      // 0 = no limit
      await req('PUT', '/api/billing/settings', { dueDays: 14, graceDays: 7, reminders: [-3, 0, 3], graceAction: 'banner', cardLimit: 0 }, superCookie);
      d = (await req('GET', '/api/data', undefined, admin)).json;
      assert.equal(d.cardRoom, null);
    } finally {
      delete process.env.PAYSTACK_SECRET_KEY;
      await req('PUT', '/api/billing/settings', { dueDays: 14, graceDays: 7, reminders: [-3, 0, 3], graceAction: 'banner', cardLimit: 8000000 }, superCookie);
      await req('PUT', '/api/billing/bank', { bankName: '', accountName: '', accountNumber: '' }, superCookie);
      dbm.run("DELETE FROM invoices WHERE id IN ('INV-99950','INV-99951')");
    }
  });
  it('Super Admin suspends a school: School Admins can still sign in, but only Billing and Support work; others are kept out', async () => {
    const superCookie = await loginAs('super@sis.app');
    const admin = await loginAs('admin@greenfield.sch'), teacher = await loginAs('teacher@greenfield.sch');
    assert.equal((await req('POST', '/api/schools/1/status', { status: 'Suspended' }, superCookie)).status, 200);
    try {
      // the teacher is signed out and can't sign back in
      assert.equal((await req('GET', '/api/data', undefined, teacher)).status, 401);
      const tl = await req('POST', '/api/auth/login', { email: 'teacher@greenfield.sch', password: 'demo1234' });
      assert.equal(tl.status, 403);
      assert.match(tl.json.hint, /suspended/);
      // the School Admin stays signed in (and can sign in again) with Billing and Support only
      let d = await req('GET', '/api/data', undefined, admin);
      assert.equal(d.status, 200);
      assert.deepEqual([d.json.billingLocked, d.json.lockReason], [true, 'manual']);
      const again = await loginAs('admin@greenfield.sch');
      assert.equal((await req('GET', '/api/data', undefined, again)).json.billingLocked, true);
      const blocked = await req('GET', '/api/students', undefined, admin);
      assert.equal(blocked.status, 403);
      assert.match(blocked.json.error, /suspended/);
      assert.equal((await req('GET', '/api/support', undefined, admin)).status, 200);
      assert.equal((await req('POST', '/api/support', { subject: 'Why are we suspended?', body: 'Please help us restore access.' }, admin)).status < 500, true);
    } finally {
      assert.equal((await req('POST', '/api/schools/1/status', { status: 'Active' }, superCookie)).status, 200);
    }
    // reactivated: everything is open again
    assert.equal((await req('GET', '/api/students', undefined, await loginAs('admin@greenfield.sch'))).status, 200);
  });
  it('Privacy Policy and Terms of Service pages open without signing in', async () => {
    for (const u of ['/privacy', '/terms', '/terms/']) {
      const r = await fetch(baseUrl + u);
      assert.equal(r.status, 200, u);
      assert.match(r.headers.get('content-type'), /text\/html/);
    }
  });
  it('email goes through Brevo when BREVO_API_KEY and EMAIL_FROM are set; test email; downgrade email', async () => {
    const http = require('node:http');
    const got = [];
    let answer = 202;
    const fake = http.createServer((rq, rs) => { let b = ''; rq.on('data', c => { b += c; }); rq.on('end', () => { got.push({ key: rq.headers['api-key'], body: JSON.parse(b) }); rs.writeHead(answer, { 'content-type': 'application/json' }); rs.end(answer < 300 ? '{"messageId":"x"}' : '{"message":"Key not found"}'); }); });
    await new Promise(r => fake.listen(0, '127.0.0.1', r));
    const superCookie = await loginAs('super@sis.app'), admin = await loginAs('admin@greenfield.sch');
    Object.assign(process.env, { BREVO_API_KEY: 'xkeysib-test', EMAIL_FROM: 'hello@sisportal.com.ng', EMAIL_FROM_NAME: 'SIS Portal', BREVO_API_URL: `http://127.0.0.1:${fake.address().port}/v3/smtp/email` });
    try {
      const h = (await req('GET', '/api/health', undefined, superCookie)).json;
      assert.match(h.driver, /Email: Brevo/);
      assert.equal(h.emailReady, true);
      const ok = await req('POST', '/api/super/test-email', {}, superCookie);
      assert.equal(ok.status, 200);
      const m = got.at(-1);
      assert.equal(m.key, 'xkeysib-test');
      assert.deepEqual([m.body.sender.email, m.body.sender.name, m.body.to[0].email, m.body.subject], ['hello@sisportal.com.ng', 'SIS Portal', 'super@sis.app', 'SIS test email']);
      assert.ok(m.body.textContent.includes('test email from SIS') && m.body.htmlContent.includes('<br>'));
      // Brevo refuses: the error is shown and the email is marked Failed
      answer = 401;
      const bad = await req('POST', '/api/super/test-email', {}, superCookie);
      assert.equal(bad.status, 502);
      assert.match(bad.json.error, /Brevo answered HTTP 401: Key not found/);
      answer = 202;
      // moving to a cheaper plan emails the School Admins
      await req('POST', '/api/schools/1/plan', { plan: 'Premium' }, superCookie);
      const n0 = got.length;
      assert.equal((await req('POST', '/api/billing/plan', { plan: 'Standard' }, admin)).status, 200);
      await new Promise(r => setTimeout(r, 200));
      assert.ok(got.slice(n0).some(x => x.body.subject === 'Your SIS plan is now Standard' && x.body.to[0].email === 'admin@greenfield.sch'));
    } finally {
      ['BREVO_API_KEY', 'EMAIL_FROM', 'EMAIL_FROM_NAME', 'BREVO_API_URL'].forEach(k => delete process.env[k]);
      fake.close();
      await req('POST', '/api/schools/1/plan', { plan: 'Premium' }, superCookie);
    }
    // without Brevo, the test email is only printed (still "sent" to the console)
    const plain = await req('POST', '/api/super/test-email', {}, superCookie);
    assert.deepEqual([plain.status, plain.json.consoleOnly], [200, true]);
  });
  it('security: IP limits on wrong passwords and reset emails, safety headers, Super Admin sign-in alert', async () => {
    const sec = require('./security');
    process.env.SIS_RATE_LIMIT = 'on'; sec.resetLimits();
    try {
      const post = (email, password) => fetch(baseUrl + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
      // a CBT lab: 30 students each mistype once from the same network; sign-in still works
      for (let i = 0; i < 30; i++) assert.equal((await post(`student${i}@lab.ng`, 'oops1234')).status, 401);
      assert.equal((await post('admin@greenfield.sch', 'demo1234')).status, 200);
      // someone guessing one account: 10 wrong tries pauses THAT email from this network only
      for (let i = 0; i < 10; i++) assert.ok([401, 423].includes((await post('target@x.ng', 'guess' + i)).status));
      const paused = await post('target@x.ng', 'guess99');
      assert.equal(paused.status, 429);
      assert.ok(Number(paused.headers.get('retry-after')) > 0);
      assert.equal((await post('admin@greenfield.sch', 'demo1234')).status, 200);
      // someone trying many accounts: 100 wrong tries in total pauses the whole network
      for (let i = 0; i < 60; i++) await post(`spray${i}@x.ng`, 'Password1');
      assert.equal((await post('admin@greenfield.sch', 'demo1234')).status, 429);
      sec.resetLimits();
      // at most 3 reset emails an hour for one address; the answer looks the same
      const before = dbm.one("SELECT COUNT(*) n FROM outbox WHERE to_addr='teacher@greenfield.sch' AND subject LIKE '%password%'").n;
      for (let i = 0; i < 5; i++) assert.equal((await req('POST', '/api/auth/forgot', { email: 'teacher@greenfield.sch' })).status, 200);
      await new Promise(r => setTimeout(r, 100));
      assert.equal(dbm.one("SELECT COUNT(*) n FROM outbox WHERE to_addr='teacher@greenfield.sch' AND subject LIKE '%password%'").n - before, 3);
    } finally { process.env.SIS_RATE_LIMIT = 'off'; sec.resetLimits(); }
    // safety headers
    const h = await fetch(baseUrl + '/api/auth/config');
    assert.match(h.headers.get('permissions-policy'), /camera=\(self\)/);
    assert.equal(h.headers.get('x-frame-options'), 'DENY');
    assert.match(h.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    // a Super Admin sign-in is emailed to them
    await loginAs('super@sis.app');
    await new Promise(r => setTimeout(r, 100));
    assert.ok(dbm.one("SELECT 1 FROM outbox WHERE to_addr='super@sis.app' AND subject='New Super Admin sign-in to SIS'"));
  });
  it('two-step verification: set up, sign in with a code (no replays), recovery codes, turn off', async () => {
    const sec = require('./security');
    const admin = await loginAs('admin@greenfield.sch');
    const set = await req('POST', '/api/auth/2fa/setup', {}, admin);
    assert.equal(set.status, 200);
    assert.match(set.json.qr, /^data:image\/png;base64,/);
    const secret = set.json.secret.replace(/\s+/g, '');
    assert.equal((await req('POST', '/api/auth/2fa/enable', { code: '000000' }, admin)).status, 400);
    const step = sec.stepNow();
    const on = await req('POST', '/api/auth/2fa/enable', { code: sec.totpAt(secret, step) }, admin);
    assert.equal(on.status, 200);
    assert.equal(on.json.recoveryCodes.length, 8);
    assert.equal((await req('GET', '/api/auth/me', undefined, admin)).json.user.twoStep, true);
    // password alone now gives a ticket, not a session
    const first = await fetch(baseUrl + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'admin@greenfield.sch', password: 'demo1234' }) });
    const fj = await first.json();
    assert.equal(fj.needCode, true);
    assert.equal(first.headers.get('set-cookie'), null);
    // the code already used to turn it on can't be used again; the next one works
    assert.equal((await req('POST', '/api/auth/2fa/verify', { ticket: fj.ticket, code: sec.totpAt(secret, step) })).status, 401);
    const ok = await fetch(baseUrl + '/api/auth/2fa/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ticket: fj.ticket, code: sec.totpAt(secret, step + 1) }) });
    assert.equal(ok.status, 200);
    assert.match(ok.headers.get('set-cookie'), /sis_sid=/);
    // a recovery code works once
    const t2 = (await req('POST', '/api/auth/login', { email: 'admin@greenfield.sch', password: 'demo1234' })).json.ticket;
    const rc = await req('POST', '/api/auth/2fa/verify', { ticket: t2, code: on.json.recoveryCodes[0].toUpperCase() });
    assert.deepEqual([rc.status, rc.json.recoveryLeft], [200, 7]);
    const t3 = (await req('POST', '/api/auth/login', { email: 'admin@greenfield.sch', password: 'demo1234' })).json.ticket;
    assert.equal((await req('POST', '/api/auth/2fa/verify', { ticket: t3, code: on.json.recoveryCodes[0] })).status, 401);
    // 5 wrong codes end the ticket
    for (let i = 0; i < 4; i++) await req('POST', '/api/auth/2fa/verify', { ticket: t3, code: '123456' });
    assert.equal((await req('POST', '/api/auth/2fa/verify', { ticket: t3, code: '123456' })).status, 410);
    // turn off (needs the password and a code)
    const t4 = (await req('POST', '/api/auth/login', { email: 'admin@greenfield.sch', password: 'demo1234' })).json.ticket;
    const signed = await fetch(baseUrl + '/api/auth/2fa/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ticket: t4, code: on.json.recoveryCodes[1] }) });
    const cookie = signed.headers.get('set-cookie').split(';')[0];
    dbm.run("UPDATE users SET totp_last=0 WHERE email='admin@greenfield.sch'");
    assert.equal((await req('POST', '/api/auth/2fa/disable', { password: 'wrong', code: sec.totpAt(secret, sec.stepNow()) }, cookie)).status, 400);
    assert.equal((await req('POST', '/api/auth/2fa/disable', { password: 'demo1234', code: sec.totpAt(secret, sec.stepNow()) }, cookie)).status, 200);
    const plain = await req('POST', '/api/auth/login', { email: 'admin@greenfield.sch', password: 'demo1234' });
    assert.equal(plain.json.needCode, undefined);
    assert.ok(plain.json.user);
  });
  it('unlock: School Admin unlocks staff and student logins, Super Admin unlocks anyone and resets two-step', async () => {
    const sec = require('./security');
    const admin = await loginAs('admin@greenfield.sch'), superCookie = await loginAs('super@sis.app');
    const lock = async email => { for (let i = 0; i < 5; i++) await req('POST', '/api/auth/login', { email, password: 'wrong-pass1' }); };
    // a teacher locks their account; the School Admin sees it and unlocks it
    await lock('teacher@greenfield.sch');
    assert.equal((await req('POST', '/api/auth/login', { email: 'teacher@greenfield.sch', password: 'demo1234' })).status, 423);
    const t = (await req('GET', '/api/data', undefined, admin)).json.staff.find(x => x.email === 'teacher@greenfield.sch');
    assert.equal(t.locked, true);
    assert.equal((await req('POST', `/api/staff/${t.id}/unlock`, {}, admin)).status, 200);
    assert.equal((await req('POST', '/api/auth/login', { email: 'teacher@greenfield.sch', password: 'demo1234' })).status, 200);
    await new Promise(r => setTimeout(r, 100));
    assert.ok(dbm.one("SELECT 1 FROM outbox WHERE to_addr='teacher@greenfield.sch' AND subject='Your SIS account was unlocked'"));
    // a student portal login
    await lock('student@greenfield.sch');
    const su = dbm.one("SELECT student_id FROM users WHERE email='student@greenfield.sch'");
    const det = await req('GET', `/api/students/${encodeURIComponent(su.student_id)}`, undefined, admin);
    assert.equal(det.json.student.portal.locked, true);
    assert.equal((await req('POST', `/api/students/${encodeURIComponent(su.student_id)}/portal/unlock`, {}, admin)).status, 200);
    assert.equal((await req('POST', '/api/auth/login', { email: 'student@greenfield.sch', password: 'demo1234' })).status, 200);
    // a School Admin can't unlock another school's people; the Super Admin can unlock anyone
    await lock('teacher@greenfield.sch');
    const other = dbm.one("SELECT id FROM users WHERE role='teacher' AND school_id<>1 LIMIT 1");
    if (other) assert.equal((await req('POST', `/api/staff/${other.id}/unlock`, {}, admin)).status, 404);
    const list = await req('GET', '/api/super/users?q=teacher@greenfield.sch', undefined, superCookie);
    const row = list.json.rows.find(r => r.email === 'teacher@greenfield.sch');
    assert.equal(row.locked, true);
    assert.equal((await req('POST', `/api/users/${row.id}/unlock`, {}, superCookie)).status, 200);
    assert.equal((await req('POST', '/api/auth/login', { email: 'teacher@greenfield.sch', password: 'demo1234' })).status, 200);
    // Super Admin turns off two-step for a School Admin who lost their phone
    const set = await req('POST', '/api/auth/2fa/setup', {}, admin);
    const secret = set.json.secret.replace(/\s+/g, '');
    await req('POST', '/api/auth/2fa/enable', { code: sec.totpAt(secret, sec.stepNow()) }, admin);
    const arow = (await req('GET', '/api/super/users?q=admin@greenfield.sch', undefined, superCookie)).json.rows.find(r => r.email === 'admin@greenfield.sch');
    assert.equal(arow.twoStep, true);
    assert.equal((await req('POST', `/api/users/${arow.id}/2fa-reset`, {}, superCookie)).status, 200);
    assert.ok((await req('POST', '/api/auth/login', { email: 'admin@greenfield.sch', password: 'demo1234' })).json.user);
  });
  it('shows teachers which questions students flagged and lets them resolve and re-mark', async () => {
    const teacher = await loginAs('teacher@greenfield.sch'), student = await loginAs('student@greenfield.sch');
    const x = dbm.one("SELECT id FROM exams WHERE title='JSS 2 Mathematics · Term 1 CBT'");
    const score = sid => dbm.one('SELECT objective FROM attempts WHERE exam_id=? AND student_id=?', x.id, sid).objective;
    assert.equal((await req('GET', `/api/exams/${x.id}/flags`, undefined, student)).status, 403);
    const r = await req('GET', `/api/exams/${x.id}/flags`, undefined, teacher);
    assert.equal(r.status, 200);
    const prime = r.json.questions.find(q => q.text === 'Which of these is a prime number?');
    const square = r.json.questions.find(q => q.text.startsWith('The perimeter of a square'));
    assert.equal(prime.flaggedBy.length, 2); assert.equal(square.flaggedBy.length, 1);
    assert.ok(prime.picks[0] >= 1 && prime.picks[2] >= 1); // shows what students picked
    const fix = (q, b) => req('POST', `/api/exams/${x.id}/questions/${q.id}/fix`, b, teacher);
    assert.equal((await fix(prime, { action: 'answer', answers: [2] })).status, 400); // already the answer
    assert.equal((await fix(prime, { action: 'answer', answers: [] })).status, 400);
    assert.equal((await fix(prime, { action: 'nonsense' })).status, 400);
    const before7 = score('SIS/24/007'), before3 = score('SIS/24/003');
    // accept A as well as C: the student who picked A gains a mark
    const acc = await fix(prime, { action: 'answer', answers: [2, 0], note: 'Option A was printed wrongly' });
    assert.equal(acc.status, 200); assert.ok(acc.json.changed >= 1);
    assert.equal(score('SIS/24/007'), before7 + 1); assert.equal(score('SIS/24/003'), before3);
    // give everyone the mark, then undo
    assert.equal((await fix(prime, { action: 'void' })).status, 200);
    assert.equal(score('SIS/24/007'), before7 + 1);
    assert.equal((await fix(prime, { action: 'undo' })).status, 200);
    assert.equal(score('SIS/24/007'), before7);
    // change the key to B and update the bank; undo puts the bank back
    assert.equal((await fix(square, { action: 'answer', answers: [1], updateBank: true })).status, 200);
    assert.equal(dbm.one('SELECT answer FROM questions WHERE id=?', square.id).answer, 1);
    assert.equal(score('SIS/24/007'), before7 + 1); assert.equal(score('SIS/24/003'), before3 - 1);
    const again = (await req('GET', `/api/exams/${x.id}/flags`, undefined, teacher)).json.questions.find(q => q.id === square.id);
    assert.equal(again.fix.action, 'answer'); assert.deepEqual(again.fix.answers, [1]);
    assert.equal((await fix(square, { action: 'undo' })).status, 200);
    assert.equal(dbm.one('SELECT answer FROM questions WHERE id=?', square.id).answer, 2);
    assert.equal(score('SIS/24/007'), before7); assert.equal(score('SIS/24/003'), before3);
    assert.equal((await fix(square, { action: 'undo' })).status, 400); // nothing to undo
    assert.equal((await fix(square, { action: 'keep', note: 'Question is fine' })).status, 200);
  });
  it('parent app: family link, free phone alerts instead of SMS, safe pick-up and link reset', async () => {
    const http = require('node:http');
    const admin = await loginAs('admin@greenfield.sch'), student = await loginAs('student@greenfield.sch');
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    // two pupils with the same parent phone are one family
    const kids = dbm.all("SELECT id, name FROM students WHERE school_id=1 AND status='Active' AND class_name LIKE 'Nursery%' AND id NOT IN (SELECT student_id FROM pickups) ORDER BY id LIMIT 2");
    assert.equal(kids.length, 2);
    kids.forEach((k, i) => dbm.run('INSERT OR REPLACE INTO guardians(student_id,name,phone,email,rel) VALUES(?,?,?,?,?)', k.id, 'Mrs. Ada Family', i ? '+234 803 777 0001' : '08037770001', 'ada.family@example.com', 'Mother'));
    assert.equal((await req('PUT', '/api/settings/pickup', { stages: ['Creche', 'Nursery', 'KG', 'Primary'] }, admin)).status, 200);

    // a fake push service that decrypts like a phone
    const ua = crypto.createECDH('prime256v1'); ua.generateKeys(); const auth = crypto.randomBytes(16), got = [];
    const fake = http.createServer((rq, rs) => { const c = []; rq.on('data', d => c.push(d)); rq.on('end', () => { got.push({ h: rq.headers, b: Buffer.concat(c) }); rs.writeHead(201); rs.end(); }); });
    await new Promise(r => fake.listen(0, '127.0.0.1', r));
    const open = b => {
      const salt = b.subarray(0, 16), n = b[20], as = b.subarray(21, 21 + n), ct = b.subarray(21 + n), sh = ua.computeSecret(as);
      const ikm = Buffer.from(crypto.hkdfSync('sha256', sh, auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), as]), 32));
      const d = crypto.createDecipheriv('aes-128-gcm', Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16)), Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12)));
      d.setAuthTag(ct.subarray(ct.length - 16)); const pt = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
      return JSON.parse(pt.subarray(0, -1).toString());
    };
    const plan = dbm.one('SELECT plan FROM schools WHERE id=1').plan;
    const wait = async (fn, ms = 3000) => { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return true; await new Promise(r => setTimeout(r, 30)); } return false; };

    try {
      // the school sees the family and sends the link on WhatsApp
      assert.equal((await req('GET', '/api/family-links', undefined, student)).status, 403);
      const fl = await req('GET', '/api/family-links', undefined, admin);
      assert.equal(fl.status, 200);
      const fam = fl.json.families.find(f => f.phone === '08037770001');
      assert.equal(fam.children.length, 2);
      assert.equal(fam.link, null);
      const sent = await req('POST', '/api/family-links/link', { phone: fam.phone, via: 'whatsapp' }, admin);
      assert.equal(sent.status, 200);
      assert.ok(sent.json.whatsapp.startsWith('https://wa.me/2348037770001?text='));
      const t = sent.json.url.split('?f=')[1];
      assert.equal((await req('POST', '/api/family-links/link', { phone: fam.phone, via: 'copy' }, admin)).json.url, sent.json.url); // same link every time

      // the parent opens the app
      assert.equal((await req('GET', '/api/family?t=nope')).status, 404);
      const app = await req('GET', `/api/family?t=${t}`);
      assert.equal(app.status, 200);
      assert.deepEqual(app.json.children.map(c => c.id).sort(), kids.map(k => k.id).sort());
      assert.ok(app.json.push.publicKey.length > 80);
      assert.equal(app.json.children[0].pickup.enabled, true);
      const man = await req('GET', `/api/family/manifest?t=${t}`);
      assert.equal(man.json.start_url, `/?f=${t}`);
      assert.equal(man.json.name, 'Greenfield Secondary School');
      assert.ok((await req('POST', '/api/family/profile-link', { t, studentId: kids[0].id })).json.url.includes('?p='));
      assert.equal((await req('POST', '/api/family/profile-link', { t, studentId: 'SIS/24/001' })).status, 404); // not their child

      // turn on alerts (only real push services, or the fake one in tests)
      const sub = { endpoint: `http://127.0.0.1:${fake.address().port}/push/abc`, keys: { p256dh: ua.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } };
      assert.equal((await req('POST', '/api/family/push', { t, sub: Object.assign({}, sub, { endpoint: 'https://evil.example.com/x' }) })).status, 400);
      assert.equal((await req('POST', '/api/family/push', { t, sub })).status, 200);
      const test = await req('POST', '/api/family/push/test', { t });
      assert.equal(test.json.delivered, 1);
      const first = got[got.length - 1];
      assert.ok(/^vapid t=.+, k=/.test(first.h.authorization));
      assert.equal(first.h['content-encoding'], 'aes128gcm');
      assert.ok(open(first.b).body.startsWith('Alerts are on.'));
      assert.equal(open(first.b).url, `/?f=${t}`);

      // the parent sets up safe pick-up for both children; the school sees it, and no SMS goes out
      const smsCount = () => dbm.one("SELECT COUNT(*) n FROM outbox WHERE channel='sms' AND to_addr IN ('08037770001','+234 803 777 0001')").n;
      const sms0 = smsCount(), n0 = got.length;
      const add = await req('POST', '/api/family/pickup', { t, studentIds: kids.map(k => k.id), person: { name: 'Uncle Tunde', rel: 'Uncle', phone: '08039990000', photo: png } });
      assert.equal(add.status, 200);
      const tunde = add.json.pickup[kids[0].id].people.find(p => p.name === 'Uncle Tunde');
      assert.ok(tunde && add.json.pickup[kids[1].id].people.some(p => p.name === 'Uncle Tunde'));
      const seen = await req('GET', `/api/pickup/student/${encodeURIComponent(kids[1].id)}`, undefined, admin);
      assert.equal(seen.json.people.find(p => p.name === 'Uncle Tunde').addedBy, 'parent');
      assert.ok(await wait(() => got.length >= n0 + 2));
      assert.ok(open(got[got.length - 1].b).body.includes('Uncle Tunde (Uncle) can now pick up'));
      assert.equal(smsCount(), sms0);

      // home time: released to the uncle, the parent's phone gets it, the SMS is skipped
      const rel = await req('POST', '/api/pickup/release', { studentId: kids[0].id, personId: tunde.id, method: 'list' }, admin);
      assert.equal(rel.status, 200);
      assert.ok(await wait(() => (dbm.one("SELECT channels FROM notifications WHERE student_id=? AND kind='Collected' ORDER BY id DESC LIMIT 1", kids[0].id) || {}).channels?.startsWith('App')));
      assert.equal(smsCount(), sms0);
      const app2 = await req('GET', `/api/family?t=${t}`);
      assert.ok(app2.json.messages.some(m => m.kind === 'Collected' && m.body.includes('Uncle Tunde')));
      assert.equal(app2.json.children.find(c => c.id === kids[0].id).today.collected.name, 'Uncle Tunde');

      // a family cannot remove another child's pick-up person
      const other = dbm.one("SELECT id FROM pickup_people WHERE removed IS NULL AND student_id NOT IN (?,?) LIMIT 1", kids[0].id, kids[1].id);
      if (other) assert.equal((await req('POST', '/api/family/pickup/remove', { t, id: other.id })).status, 404);
      assert.equal((await req('POST', '/api/family/pickup/remove', { t, id: add.json.pickup[kids[1].id].people.find(p => p.name === 'Uncle Tunde').id })).status, 200);

      // a new calendar date reaches every family
      const n1 = got.length;
      const d = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
      assert.equal((await req('POST', '/api/events', { title: 'Inter-house sports', eventDate: d, category: 'Sports', description: 'Come and cheer.', audience: 'All' }, admin)).status, 200);
      assert.ok(await wait(() => got.slice(n1).some(g => open(g.b).body.startsWith('Inter-house sports'))));

      // lost phone: the school replaces the link; the old one and its alerts stop
      const reset = await req('POST', '/api/family-links/reset', { phone: fam.phone }, admin);
      assert.equal(reset.status, 200);
      assert.notEqual(reset.json.url, sent.json.url);
      assert.equal((await req('GET', `/api/family?t=${t}`)).status, 404);
      assert.equal(dbm.one('SELECT COUNT(*) n FROM push_subs WHERE token=?', t).n, 0);
      // a school without the parent app (Basic plan) cannot open family links
      const t2 = reset.json.url.split('?f=')[1];
      dbm.run("UPDATE schools SET plan='Basic' WHERE id=1"); // restored in finally
      assert.equal((await req('GET', `/api/family?t=${t2}`)).status, 404);
      assert.equal((await req('GET', '/api/family-links', undefined, admin)).status, 403);
    } finally {
      dbm.run('UPDATE schools SET plan=? WHERE id=1', plan);
      fake.close();
    }
  });
});
