'use strict';
/*
 * Support channel: School Admins send messages/reports to the platform (Super Admin) and get replies.
 * App updates: the Super Admin posts "What's new" announcements that light up everyone's notification bell.
 */

const CATEGORIES = ['Problem / bug', 'Billing', 'Question', 'Feature request', 'Other'];
const AUDIENCES = { all: 'Everyone', admin: 'School admins', staff: 'School admins and teachers', teacher: 'Teachers', student: 'Students' };

const { featuresOf } = require('./db');
const helpbot = require('./helpbot');

module.exports = function createSupport(ctx) {
  const { route, fail, one, all, run, tx, nowIso, str, school, audit, sendMessage, PUBLIC_URL, storage } = ctx;

  run(`CREATE TABLE IF NOT EXISTS support_tickets(id INTEGER PRIMARY KEY, school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE, created_by INTEGER,
    subject TEXT NOT NULL, category TEXT NOT NULL, status TEXT NOT NULL, created TEXT NOT NULL, updated TEXT NOT NULL, last_from TEXT NOT NULL,
    school_read TEXT, support_read TEXT)`);
  run(`CREATE TABLE IF NOT EXISTS support_messages(id INTEGER PRIMARY KEY, ticket_id INTEGER NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
    user_id INTEGER, author TEXT, side TEXT NOT NULL, body TEXT NOT NULL, attachment TEXT, created TEXT NOT NULL)`);
  run('CREATE INDEX IF NOT EXISTS ix_support_school ON support_tickets(school_id, updated)');
  run(`CREATE TABLE IF NOT EXISTS app_updates(id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, audience TEXT NOT NULL, created TEXT NOT NULL, created_by INTEGER)`);
  run(`CREATE TABLE IF NOT EXISTS contact_inquiries(id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL, school_name TEXT, phone TEXT, message TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Open', created TEXT NOT NULL)`);
  if (!all('PRAGMA table_info(users)').some(c => c.name === 'updates_seen_at')) run('ALTER TABLE users ADD COLUMN updates_seen_at TEXT');
  // help bot messages (side 'bot'): which answers it gave, or that the school said it solved the problem
  if (!all('PRAGMA table_info(support_messages)').some(c => c.name === 'bot')) run('ALTER TABLE support_messages ADD COLUMN bot TEXT');

  const ROLE_AUDIENCES = { admin: ['all', 'admin', 'staff'], teacher: ['all', 'staff', 'teacher'], student: ['all', 'student'], super: Object.keys(AUDIENCES) };
  const isUnread = (t, side) => side === 'school' ? t.last_from === 'support' && (!t.school_read || t.school_read < t.updated) : t.last_from === 'school' && (!t.support_read || t.support_read < t.updated);
  const superEmails = () => all("SELECT email FROM users WHERE role='super' AND status='Active'").map(r => r.email);

  /* ---------------- app updates ---------------- */
  function updatesFor(u) {
    const aud = ROLE_AUDIENCES[u.role];
    if (!aud) return { updates: [], updatesUnread: 0 };
    const ph = aud.map(() => '?').join(',');
    const list = all(`SELECT id, title, body, audience, created FROM app_updates WHERE audience IN (${ph}) ORDER BY id DESC LIMIT 20`, ...aud);
    const seen = (one('SELECT updates_seen_at FROM users WHERE id=?', u.id) || {}).updates_seen_at || '';
    // a brand-new account only sees updates from its first day on, as unread
    const created = (one('SELECT created FROM users WHERE id=?', u.id) || {}).created || '';
    const since = seen || created;
    return { updates: list.map(x => Object.assign(x, { unread: u.role !== 'super' && x.created > since })), updatesUnread: u.role === 'super' ? 0 : list.filter(x => x.created > since).length };
  }

  route('POST', '/api/updates/seen', ['super', 'admin', 'teacher', 'student'], ({ user }) => {
    run('UPDATE users SET updates_seen_at=? WHERE id=?', nowIso(), user.id);
    return { ok: true };
  });
  route('POST', '/api/updates', ['super'], ({ user, body }) => {
    const title = str(body.title, 120), text = str(body.body, 3000), audience = AUDIENCES[body.audience] ? body.audience : 'all', e = {};
    if (title.length < 3) e.title = 'Write a short title.';
    if (text.length < 5) e.body = 'Write what is new.';
    if (Object.keys(e).length) fail(400, 'Please fix the highlighted fields.', { fields: e });
    const id = Number(run('INSERT INTO app_updates(title,body,audience,created,created_by) VALUES(?,?,?,?,?)', title, text, audience, nowIso(), user.id).lastInsertRowid);
    audit(user, `Posted app update "${title}" for ${AUDIENCES[audience].toLowerCase()}`, null);
    return { ok: true, id };
  });
  route('DELETE', '/api/updates/:id', ['super'], ({ user, params }) => {
    const u = one('SELECT * FROM app_updates WHERE id=?', +params.id) || fail(404, 'Update not found.');
    run('DELETE FROM app_updates WHERE id=?', u.id);
    audit(user, `Deleted app update "${u.title}"`, null);
    return { ok: true };
  });

  /* ---------------- support tickets ---------------- */
  function ticketRow(t, side) {
    const s = school(t.school_id), by = t.created_by ? one('SELECT name, email FROM users WHERE id=?', t.created_by) : null;
    const lastMsg = one("SELECT body, side, created FROM support_messages WHERE ticket_id=? AND side<>'bot' ORDER BY id DESC LIMIT 1", t.id);
    return {
      id: t.id, subject: t.subject, category: t.category, status: t.status, created: t.created, updated: t.updated, lastFrom: t.last_from,
      school: s ? s.name : '—', schoolId: t.school_id, by: by ? by.name : '—', byEmail: by ? by.email : '',
      priority: !!s && featuresOf(s.plan).includes('priority'),
      unread: isUnread(t, side), preview: lastMsg ? lastMsg.body.slice(0, 140) : '',
      lastRead: !!lastMsg && readByOther(t, lastMsg), // blue ticks in the list
      messages: one('SELECT COUNT(*) n FROM support_messages WHERE ticket_id=?', t.id).n
    };
  }
  const sideOf = u => (u.role === 'super' ? 'support' : 'school');
  // Read receipts: a school message is read once someone from SIS opens the conversation after it was sent, and the other way round.
  // The help bot never counts as reading.
  const readByOther = (t, m) => {
    const at = m.side === 'school' ? t.support_read : m.side === 'support' ? t.school_read : null;
    return !!at && at >= m.created;
  };
  function ownTicket(u, id) {
    const t = one('SELECT * FROM support_tickets WHERE id=?', +id);
    if (!t || (u.role !== 'super' && t.school_id !== u.school_id)) fail(404, 'Message not found.');
    return t;
  }
  function cleanMessage(body) {
    const text = str(body.body, 5000);
    if (text.length < 3) fail(400, 'Please write your message.', { fields: { body: 'Please write your message.' } });
    const attachment = body.attachment ? storage.accept(body.attachment, 'support', '', { strict: true }) : '';
    return { text, attachment };
  }

  // Summary for the bell and the nav badge
  function supportFor(u) {
    if (u.role === 'admin') {
      const ts = all('SELECT * FROM support_tickets WHERE school_id=? ORDER BY updated DESC LIMIT 50', u.school_id);
      const unread = ts.filter(t => isUnread(t, 'school'));
      return { supportUnread: unread.length, supportRecent: unread.slice(0, 5).map(t => ({ id: t.id, title: `Support replied: ${t.subject}`, at: t.updated })) };
    }
    if (u.role === 'super') {
      const ts = all("SELECT * FROM support_tickets WHERE status<>'Resolved' ORDER BY updated DESC LIMIT 200");
      const unread = ts.filter(t => isUnread(t, 'support'));
      return { supportUnread: unread.length, supportRecent: unread.slice(0, 5).map(t => ({ id: t.id, title: `${(school(t.school_id) || {}).name || 'A school'}: ${t.subject}`, at: t.updated })) };
    }
    return { supportUnread: 0, supportRecent: [] };
  }

  route('GET', '/api/support', ['admin', 'super'], ({ user, query }) => {
    const side = sideOf(user), status = ['Open', 'Answered', 'Resolved'].includes(query.status) ? query.status : null;
    const where = [], args = [];
    if (user.role === 'admin') { where.push('school_id=?'); args.push(user.school_id); }
    if (status) { where.push('status=?'); args.push(status); }
    const tickets = all(`SELECT * FROM support_tickets ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY updated DESC LIMIT 300`, ...args).map(t => ticketRow(t, side));
    // Premium schools' open tickets come first for the support team
    if (user.role === 'super') tickets.sort((a, b) => (b.priority && b.status !== 'Resolved') - (a.priority && a.status !== 'Resolved'));
    const counts = user.role === 'super'
      ? {
          open: one("SELECT COUNT(*) n FROM support_tickets WHERE status='Open'").n,
          answered: one("SELECT COUNT(*) n FROM support_tickets WHERE status='Answered'").n,
          resolved: one("SELECT COUNT(*) n FROM support_tickets WHERE status='Resolved'").n,
          inquiries: one("SELECT COUNT(*) n FROM contact_inquiries WHERE status='Open'").n,
          botSolved: one("SELECT COUNT(DISTINCT ticket_id) n FROM support_messages WHERE side='bot' AND bot LIKE '%\"solved\":true%'").n
        }
      : null;
    const inquiries = user.role === 'super'
      ? all('SELECT * FROM contact_inquiries ORDER BY id DESC LIMIT 200')
      : undefined;
    return { tickets, counts, categories: CATEGORIES, inquiries };
  });

  route('POST', '/api/public/contact', null, async ({ body }) => {
    const name = str(body.name, 120), email = str(body.email, 160).toLowerCase(), schoolName = str(body.schoolName, 140), phone = str(body.phone, 40), message = str(body.message, 4000);
    const e = {};
    if (name.length < 2) e.name = 'Enter your name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) e.email = 'Enter a valid email address.';
    if (message.length < 5) e.message = 'Write a short message.';
    if (Object.keys(e).length) fail(400, 'Please fix the highlighted fields.', { fields: e });
    const now = nowIso();
    const id = Number(run("INSERT INTO contact_inquiries(name,email,school_name,phone,message,status,created) VALUES(?,?,?,?,?,'Open',?)", name, email, schoolName || null, phone || null, message, now).lastInsertRowid);
    await Promise.all(superEmails().map(to => sendMessage('email', to, `Website contact inquiry from ${name}`, `${name} (${email}${schoolName ? `, ${schoolName}` : ''}${phone ? `, ${phone}` : ''}) sent a contact message:\n\n${message}\n\nOpen Support in SIS: ${PUBLIC_URL}/#support`)));
    return { ok: true, id };
  });

  route('POST', '/api/contact/:id/status', ['super'], ({ user, params, body }) => {
    const row = one('SELECT * FROM contact_inquiries WHERE id=?', +params.id) || fail(404, 'Inquiry not found.');
    const status = body.status === 'Resolved' ? 'Resolved' : 'Open';
    run('UPDATE contact_inquiries SET status=? WHERE id=?', status, row.id);
    audit(user, `Marked website contact inquiry #${row.id} as ${status.toLowerCase()}`, null);
    return { ok: true, status };
  });

  route('POST', '/api/support', ['admin'], async ({ user, body }) => {
    const subject = str(body.subject, 140), category = CATEGORIES.includes(body.category) ? body.category : 'Other';
    if (subject.length < 3) fail(400, 'Add a short subject.', { fields: { subject: 'Add a short subject.' } });
    const { text, attachment } = cleanMessage(body);
    const now = nowIso(), bot = helpbot.replyFor(`${subject}\n${text}`);
    const id = tx(() => {
      const tid = Number(run("INSERT INTO support_tickets(school_id,created_by,subject,category,status,created,updated,last_from,school_read) VALUES(?,?,?,?,'Open',?,?,'school',?)",
        user.school_id, user.id, subject, category, now, now, now).lastInsertRowid);
      run("INSERT INTO support_messages(ticket_id,user_id,author,side,body,attachment,created) VALUES(?,?,?,'school',?,?,?)", tid, user.id, user.name, text, attachment || null, now);
      // the help bot answers straight away (the SIS team still sees the message as new)
      run("INSERT INTO support_messages(ticket_id,user_id,author,side,body,created,bot) VALUES(?,NULL,?,'bot',?,?,?)", tid, helpbot.BOT_NAME, bot.body, now, JSON.stringify({ found: bot.found.map(a => a.id) }));
      return tid;
    });
    const s = school(user.school_id);
    audit(user, `Sent a support message: "${subject}" (${category})`);
    const botLine = bot.found.length ? `\n\nThe help bot suggested: ${bot.found.map(a => a.title).join('; ')}.` : '';
    await Promise.all(superEmails().map(to => sendMessage('email', to, `New support message from ${s.name}: ${subject}`,
      `${user.name} (${user.email}) at ${s.name} wrote:\n\nCategory: ${category}\nSubject: ${subject}\n\n${text}${botLine}\n\nReply in SIS: ${PUBLIC_URL}/#support`)));
    return { ok: true, id };
  });

  // Quick answers while a School Admin types a new message
  route('GET', '/api/support/suggest', ['admin'], ({ query }) => ({
    answers: helpbot.match(str(query.q, 600), 3).map(a => ({ id: a.id, title: a.title, answer: a.answer }))
  }));

  route('GET', '/api/support/:id', ['admin', 'super'], ({ user, params }) => {
    const t = ownTicket(user, params.id), side = sideOf(user);
    run(`UPDATE support_tickets SET ${side === 'school' ? 'school_read' : 'support_read'}=? WHERE id=?`, nowIso(), t.id);
    const fresh = one('SELECT * FROM support_tickets WHERE id=?', t.id);
    const rows = all('SELECT id, author, side, body, attachment, created, bot FROM support_messages WHERE ticket_id=? ORDER BY id', t.id);
    const humanReplied = rows.some(m => m.side === 'support');
    const messages = rows.map(m => {
      const meta = m.bot ? JSON.parse(m.bot) : null;
      const out = { id: m.id, author: m.side === 'support' && user.role !== 'super' ? 'SIS Support' : m.author, side: m.side, body: m.body, attachment: m.attachment, created: m.created };
      if (m.side === 'bot') {
        out.bot = true;
        // "Yes, that solved it" shows on the bot's answer until someone from SIS replies or the chat is resolved
        out.canSolve = side === 'school' && !!(meta && meta.found && meta.found.length) && !humanReplied && fresh.status !== 'Resolved';
      } else out.read = readByOther(fresh, m);
      return out;
    });
    return { ticket: ticketRow(fresh, side), messages };
  });

  route('POST', '/api/support/:id/reply', ['admin', 'super'], async ({ user, params, body }) => {
    const t = ownTicket(user, params.id), side = sideOf(user);
    const { text, attachment } = cleanMessage(body);
    const now = nowIso(), status = side === 'support' ? 'Answered' : 'Open';
    tx(() => {
      run('INSERT INTO support_messages(ticket_id,user_id,author,side,body,attachment,created) VALUES(?,?,?,?,?,?,?)', t.id, user.id, user.name, side, text, attachment || null, now);
      run(`UPDATE support_tickets SET status=?, updated=?, last_from=?, ${side === 'school' ? 'school_read' : 'support_read'}=? WHERE id=?`, status, now, side, now, t.id);
    });
    if (side === 'support') {
      const by = t.created_by ? one('SELECT email, name FROM users WHERE id=?', t.created_by) : null;
      if (by) await sendMessage('email', by.email, `SIS Support replied: ${t.subject}`, `Hello ${by.name},\n\nSIS Support replied to your message "${t.subject}":\n\n${text}\n\nOpen it in SIS: ${PUBLIC_URL}/#support`);
      audit(user, `Replied to support message #${t.id} from ${(school(t.school_id) || {}).name}`, null);
    } else {
      const s = school(t.school_id);
      await Promise.all(superEmails().map(to => sendMessage('email', to, `New reply from ${s.name}: ${t.subject}`, `${user.name} wrote:\n\n${text}\n\nReply in SIS: ${PUBLIC_URL}/#support`)));
    }
    return { ok: true };
  });

  // The school says the help bot's answer solved it
  route('POST', '/api/support/:id/solved', ['admin'], ({ user, params }) => {
    const t = ownTicket(user, params.id);
    if (t.status === 'Resolved') fail(400, 'This conversation is already resolved.');
    if (!one("SELECT 1 FROM support_messages WHERE ticket_id=? AND side='bot' AND bot LIKE '%\"found\":[\"%'", t.id)) fail(400, 'There is no help bot answer here.');
    const now = nowIso();
    tx(() => {
      run("INSERT INTO support_messages(ticket_id,user_id,author,side,body,created,bot) VALUES(?,NULL,?,'bot',?,?,?)", t.id, helpbot.BOT_NAME,
        'Great, glad that helped! I have marked this conversation as solved. If you need anything else, just write here and it reopens for the SIS team.', now, JSON.stringify({ solved: true }));
      run("UPDATE support_tickets SET status='Resolved', school_read=? WHERE id=?", now, t.id);
    });
    audit(user, `Solved with the help bot: "${t.subject}"`);
    return { ok: true, status: 'Resolved' };
  });
  route('POST', '/api/support/:id/status', ['admin', 'super'], ({ user, params, body }) => {
    const t = ownTicket(user, params.id);
    const status = body.status === 'Resolved' ? 'Resolved' : body.status === 'Open' ? 'Open' : fail(400, 'Choose Open or Resolved.');
    run('UPDATE support_tickets SET status=? WHERE id=?', status, t.id);
    audit(user, `Marked support message #${t.id} as ${status.toLowerCase()}`, user.role === 'super' ? null : undefined);
    return { ok: true, status };
  });

  return { updatesFor, supportFor, CATEGORIES, AUDIENCES };
};
