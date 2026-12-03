'use strict';
/*
 * SIS help bot: ready-made answers to common School Admin questions.
 * No AI and no outside service: it matches words in the message against the answers below.
 * It replies once, straight after a school starts a conversation, and the SIS team still sees every message.
 * To add an answer: add an entry with an id, a title, the words people use (keys) and the steps.
 */

const ANSWERS = [
  {
    id: 'staff-invite', title: 'A teacher did not get the invite email',
    keys: ['invite', 'invitation', 'activation', 'activate', 'teacher email', 'staff email', 'did not receive', 'didnt receive', 'not received', 'no email', 'new teacher', 'add teacher', 'add staff'],
    answer: '1. Go to Staff.\n2. Find the teacher and tap "Resend invite".\n3. Ask them to check their spam or promotions folder too.\n4. Make sure the email address is spelt correctly. If it is wrong, deactivate that account and invite them again with the right email.\nTo add a new teacher, tap "Invite staff" on the Staff page.'
  },
  {
    id: 'staff-password', title: 'A teacher forgot their password or is locked out',
    keys: ['teacher password', 'staff password', 'forgot password', 'forgotten password', 'reset password', 'password reset', 'locked', 'lock', 'locked out', 'cannot login', 'cant login', 'cannot log in', 'can\'t log in', 'cannot sign in', 'cant sign in', 'wrong password'],
    answer: '1. On the sign-in page they tap "Forgot your password?" and enter their email. A reset link arrives (valid for 30 minutes).\n2. After 5 wrong passwords an account locks for 15 minutes. You can unlock it straight away: Staff → find the person → "Unlock".\n3. A whole network is paused only after many wrong tries, and that lifts on its own within 15 minutes.'
  },
  {
    id: 'student-portal', title: 'A student cannot sign in to the student portal',
    keys: ['student', 'pupil', 'student login', 'student password', 'student portal', 'student account', 'portal', 'pupil login'],
    answer: '1. Go to Students and open the student\'s profile.\n2. In the portal section, tap "Resend invite" (if they never activated) or "Send password reset".\n3. If it says "Locked", tap "Unlock".\nThe link goes to the email saved for the student\'s portal login.'
  },
  {
    id: 'add-students', title: 'Adding students (one by one or from Excel)',
    keys: ['add student', 'add students', 'register student', 'new student', 'import', 'excel', 'upload students', 'bulk', 'spreadsheet', 'csv', 'admission'],
    answer: '1. Go to Students.\n2. To add one student, tap "Register student" and fill in the form.\n3. To add many, tap "Import from Excel", download the template, fill it in and upload it. SIS shows any rows with problems before saving.\nEach student needs a class and a guardian name and phone number.'
  },
  {
    id: 'pay-invoice', title: 'How to pay an invoice',
    keys: ['pay', 'payment', 'paid', 'invoice', 'bank transfer', 'transfer', 'account number', 'account details', 'receipt', 'how to pay', 'make payment', 'bill', 'fees'],
    answer: '1. Go to Billing and tap "Pay now" on the invoice.\n2. Transfer the exact amount to the bank account shown, using the invoice number as the narration.\n3. Upload your transfer receipt (photo or PDF) on the same screen.\n4. The SIS team confirms it, usually within one working day, and you get an email. Card payment appears there too when it is available.'
  },
  {
    id: 'payment-pending', title: 'I paid but my school still shows unpaid',
    keys: ['still unpaid', 'not confirmed', 'payment pending', 'pending', 'already paid', 'i have paid', 'paid but', 'not reflecting', 'not reflected', 'rejected', 'confirm my payment', 'confirm payment'],
    answer: '1. Check Billing: if the invoice says "Checking payment", the SIS team has your receipt and will confirm it soon.\n2. If you did not upload the receipt, tap "Pay now" on the invoice and upload it.\n3. If it says "Receipt not accepted", the reason is shown under it. Tap "Pay again" and upload the right receipt.\nIf it has been more than one working day, reply here with the invoice number and we will check.'
  },
  {
    id: 'plans', title: 'Changing your plan (upgrade or downgrade)',
    keys: ['upgrade', 'downgrade', 'plan', 'premium', 'standard', 'basic', 'change plan', 'switch plan', 'package', 'trial', 'free trial'],
    answer: '1. Go to Billing and look at "Your plan".\n2. To upgrade, choose the plan. You pay only the difference for the rest of the term, and the new plan starts once the SIS team confirms the payment.\n3. A downgrade takes effect straight away.\nAfter the free trial, choose and pay for a plan to keep using SIS.'
  },
  {
    id: 'suspended', title: 'My school is locked or suspended',
    keys: ['suspended', 'locked school', 'school locked', 'access', 'blocked', 'only billing', 'cannot access', 'restricted', 'deactivated school'],
    answer: 'When a school is locked, School Admins can still sign in, but only Billing and Support work.\n1. Go to Billing and pay the open invoice (or upload the receipt).\n2. Everything opens again as soon as the SIS team confirms the payment.\nIf you think this is a mistake, reply here.'
  },
  {
    id: 'results-publish', title: 'Students cannot see their results',
    keys: ['results', 'result', 'publish', 'published', 'cannot see results', 'scores', 'approve', 'approval', 'score sheet', 'not showing'],
    answer: '1. Teachers enter scores and tap "Submit".\n2. Go to Results → Approval queue. Tap "Approve", then "Publish".\n3. Students and parents only see results after they are published, and published results cannot be unpublished.\nIf a teacher made a mistake, tap "Return" instead of approving, so they can fix it.'
  },
  {
    id: 'report-cards', title: 'Printing report cards',
    keys: ['report card', 'report cards', 'print', 'printing', 'pdf', 'report sheet', 'terminal report', 'comment', 'comments', 'principal comment'],
    answer: '1. Go to Results → Report cards.\n2. Choose the term and the class.\n3. Add the teacher\'s and principal\'s comments (SIS suggests some).\n4. Tap "Print all report cards", or "Print / Save PDF" for one student.\nOnly published results appear on report cards. Creche, Nursery and KG report cards can be turned on or off in Results → Grading setup.'
  },
  {
    id: 'grading', title: 'Changing CA and exam scores or grade boundaries',
    keys: ['grading', 'grade', 'grades', 'ca', 'continuous assessment', 'exam score', 'score setup', 'boundaries', 'out of', 'percentage'],
    answer: '1. Go to Results → Grading setup.\n2. In the score setup, set the parts (CA 1, CA 2, Test, Exam…) and their marks. They must add up to 100.\n3. Below that, change the grade boundaries (A, B, C…).\nScore sheets that already have marks keep their old setup.'
  },
  {
    id: 'cbt', title: 'Setting up CBT exams',
    keys: ['cbt', 'computer based', 'online exam', 'exam', 'test', 'question bank', 'questions', 'quiz'],
    answer: '1. Teachers go to CBT → Question bank to add questions, then CBT → Exams to set an exam for their class.\n2. Students take it from their own portal at the set time.\n3. CBT is for JSS and SS classes. To allow Primary 2–6 as well, go to Results → Grading setup and turn on "CBT for Primary 2–6".\nCBT is on the Standard and Premium plans.'
  },
  {
    id: 'subjects', title: 'Adding a subject or changing a subject teacher',
    keys: ['subject', 'subjects', 'add subject', 'subject teacher', 'assign teacher', 'assign subject', 'class teacher', 'form teacher'],
    answer: '1. Go to Classes & subjects → Subject teachers and choose the class.\n2. Tap "Add subject". Pick one from the list or type your own.\n3. To add it to many classes at once, tap "Also add to other classes".\n4. To change who teaches a subject, tap "Reassign" next to it and choose the teacher.'
  },
  {
    id: 'id-cards', title: 'ID cards and the gate scanner',
    keys: ['id card', 'id cards', 'card', 'qr', 'gate', 'scanner', 'scan', 'camera', 'lost card', 'replace card'],
    answer: '1. Go to ID cards to print cards for a class or one student.\n2. For a lost card, open the student\'s profile → ID card and deactivate it. The old card is rejected at the gate straight away, and you can print a new one.\n3. At the gate, open Gate scanner and allow the camera. Scan each card on arrival and departure.\nIf the camera does not open, check that the browser has permission to use it.'
  },
  {
    id: 'alerts', title: 'Parents are not getting SMS or email alerts',
    keys: ['sms', 'text message', 'alert', 'alerts', 'parents', 'not getting', 'not receiving', 'notification', 'notifications', 'parent not receiving', 'parents not', 'guardian', 'message parents', 'whatsapp'],
    answer: '1. Go to Notifications to see each alert and whether it was delivered or failed (with the reason).\n2. Check the guardian\'s phone number and email on the student\'s profile.\n3. Go to Settings → Notifications to choose which alerts go by SMS and which by email.\nParent alerts are on the Standard and Premium plans.'
  },
  {
    id: 'new-term', title: 'Starting a new term or session',
    keys: ['new term', 'next term', 'term', 'session', 'academic session', 'close term', 'end of term', 'start term', 'promotion', 'promote', 'next class'],
    answer: '1. Go to Settings → Academic session and tap "Close term" when the term ends, then start the next term there.\n2. At the end of the session, go to Promotion to move students to their next class (SIS recommends who moves up, and you can change it).\n3. The invoice for the new term is made automatically when the term starts.'
  },
  {
    id: 'parent-links', title: 'Parent links and safe pick-up',
    keys: ['parent link', 'parent links', 'parent profile', 'pick up', 'pickup', 'pick-up', 'collect', 'collected', 'release'],
    answer: '1. Go to Students → Parent links to send each parent a private link to their child\'s profile.\n2. With that link, parents add the people allowed to collect their child.\n3. At home time, open Safe pick-up, scan the adult\'s pick-up card or the child\'s ID card, check the photo and tap "Release". The parent gets an SMS.'
  },
  {
    id: 'export', title: 'Downloading all your school\'s data',
    keys: ['export', 'download data', 'backup', 'download all', 'all our data'],
    answer: '1. Go to Settings → Your data.\n2. Tap "Export all school data".\nYou get one ZIP with an Excel workbook (students, staff, classes, attendance, scores and more) and your students\' photos.'
  },
  {
    id: 'two-step', title: 'Two-step verification and a lost phone',
    keys: ['two-step', 'two step', '2fa', 'authenticator', 'verification code', 'otp', 'lost phone', 'new phone', 'recovery code', 'recovery codes', 'backup code'],
    answer: '1. Turn it on in Settings → Account security, using an authenticator app (Google Authenticator, Microsoft Authenticator…).\n2. If you lose your phone, sign in with one of your recovery codes instead of the 6-digit code.\n3. If you have no phone and no recovery codes, reply here. The SIS team can turn two-step off for you after checking it is you.'
  },
  {
    id: 'school-profile', title: 'Changing the school logo, name or report card colours',
    keys: ['logo', 'school name', 'colour', 'color', 'colours', 'colors', 'motto', 'address', 'school profile', 'branding'],
    answer: '1. Go to Settings → School profile.\n2. Change the name, motto, address or contact details and save.\n3. Upload your logo there too. SIS can pick your report card colours from the logo, or you can choose them yourself.'
  }
];

const STOP = new Set('a an the i we my our is are was were be to of for in on at it this that and or but with how do does can could please hello hi good morning afternoon evening sir ma madam help me us not no yes have has had from you your'.split(' '));
const norm = s => ' ' + String(s || '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9\s-]/g, ' ').replace(/\s+/g, ' ').trim() + ' ';

// Score each answer against the message: whole phrases count 3, words 2, word starts 1.5 ("invoices" matches "invoice")
function match(text, limit = 2) {
  const t = norm(text);
  const words = new Set(t.trim().split(' ').filter(w => w && !STOP.has(w)));
  const scored = ANSWERS.map(a => {
    let score = 0;
    a.keys.forEach(k => {
      const key = norm(k).trim().replace(/'/g, '');
      if (key.includes(' ')) { if (t.includes(' ' + key + ' ')) score += 3; return; }
      if (words.has(key)) score += 2;
      else if (key.length >= 4 && [...words].some(w => w.startsWith(key))) score += 1.5; // invoices, printing, students…
    });
    return { a, score };
  }).filter(x => x.score >= 2).sort((x, y) => y.score - x.score);
  if (!scored.length) return [];
  const best = scored[0].score;
  return scored.filter(x => x.score >= Math.max(2, best * 0.75)).slice(0, limit).map(x => x.a);
}

const BOT_NAME = 'SIS Help Bot';
function replyFor(text) {
  const found = match(text);
  if (!found.length) {
    return { found, body: 'Thanks for your message. A person from the SIS team will reply here soon, and you will get an email when they do.' };
  }
  const parts = found.map(a => `${a.title}\n${a.answer}`);
  return {
    found,
    body: `Hi! I\'m the SIS help bot. While you wait for the team, this might help:\n\n${parts.join('\n\n')}\n\nIf this solves it, tap "Yes, that solved it". If not, just reply here and a person from the SIS team will help you.`
  };
}

module.exports = { ANSWERS, match, replyFor, BOT_NAME };
