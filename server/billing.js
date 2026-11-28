'use strict';
/*
 * SaaS billing for schools: term invoices, late-student carry-forward, automatic overdue status,
 * reminder emails, grace period with automatic suspension or warning banner, and Paystack payments.
 *
 * How a term is billed
 *   - Each school (not Trial, not Suspended) gets ONE invoice per term: plan price x active students.
 *   - Every billed student is stored as an invoice item, so we always know who was billed for which term.
 *   - Students who became Active in a term AFTER that term's invoice was generated are added to the
 *     NEXT term's invoice as "Late additions from <previous term>".
 */
const crypto = require('node:crypto');

const DEFAULT_SETTINGS = {
  dueDays: 14,              // days from invoice date to due date
  graceDays: 7,             // days after the due date before the grace action applies
  reminders: [-3, 0, 3],    // reminder emails, in days relative to the due date (negative = before)
  graceAction: 'banner'     // 'banner' = keep warning the school, 'suspend' = suspend access until paid
};

module.exports = function createBilling(ctx) {
  const { route, fail, one, all, run, tx, nowIso, today, ymd, str, school, activeTerm, termLabel, PLANS, sendMessage, audit, PUBLIC_URL, DEV_MODE } = ctx;
  const paystackKey = () => process.env.PAYSTACK_SECRET_KEY || '';
  const PAYSTACK_API = 'https://api.paystack.co';

  /* ---------- helpers ---------- */
  const parseYmd = d => String(d).split('-').map(Number);
  const addDays = (d, n) => { const [y, m, dd] = parseYmd(d); return ymd(new Date(y, m - 1, dd + n)); };
  const daysFromTo = (a, b) => { const [y1, m1, d1] = parseYmd(a), [y2, m2, d2] = parseYmd(b); return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000); };
  const naira = n => '₦' + Number(n || 0).toLocaleString('en-NG');
  const priceOf = s => (PLANS.find(p => p[0] === s.plan) || PLANS[1])[1];
  const nextInvoiceId = () => 'INV-' + (Math.max(1051, ...all('SELECT id FROM invoices').map(r => +String(r.id).slice(4) || 0)) + 1);
  const adminEmails = sid => all("SELECT email FROM users WHERE school_id=? AND role='admin' AND status='Active' ORDER BY id", sid).map(r => r.email);
  const unpaidOf = sid => all("SELECT * FROM invoices WHERE school_id=? AND status IN ('Due','Overdue') ORDER BY due, id", sid);

  function getSettings() {
    const r = one("SELECT value FROM platform_settings WHERE key='billing'");
    let v = {}; try { v = JSON.parse(r ? r.value : '{}'); } catch { v = {}; }
    return Object.assign({}, DEFAULT_SETTINGS, v);
  }
  function cleanSettings(body) {
    const e = {};
    const dueDays = Math.round(+body.dueDays), graceDays = Math.round(+body.graceDays);
    if (!(dueDays >= 1 && dueDays <= 90)) e.dueDays = 'Choose between 1 and 90 days.';
    if (!(graceDays >= 0 && graceDays <= 60)) e.graceDays = 'Choose between 0 and 60 days.';
    const reminders = [...new Set((Array.isArray(body.reminders) ? body.reminders : []).map(n => Math.round(+n)))].filter(n => Number.isFinite(n)).sort((a, b) => a - b);
    if (reminders.length > 6 || reminders.some(n => n < -30 || n > 60)) e.reminders = 'Use up to 6 reminders, between 30 days before and 60 days after the due date.';
    const graceAction = body.graceAction === 'suspend' ? 'suspend' : 'banner';
    if (Object.keys(e).length) fail(400, 'Please fix the highlighted fields.', { fields: e });
    return { dueDays, graceDays, reminders, graceAction };
  }

  /* ---------- invoices ---------- */
  function buildInvoice(s, dueDays) {
    const term = activeTerm(s.id);
    if (!term) return { skip: 'No active term' };
    if (one('SELECT id FROM invoices WHERE school_id=? AND term_id=?', s.id, term.id)) return { skip: 'Already invoiced for ' + termLabel(term) };
    const unit = priceOf(s);
    const current = all("SELECT id, name FROM students WHERE school_id=? AND status='Active' ORDER BY id", s.id);
    // Late additions: students who became Active during the previous term after its invoice was made.
    // Only applies when the previous invoice recorded its students (invoices made by this billing engine).
    const prev = one('SELECT * FROM terms WHERE school_id=? AND id<? ORDER BY id DESC LIMIT 1', s.id, term.id);
    let carry = [];
    if (prev) {
      const prevInv = one('SELECT id FROM invoices WHERE school_id=? AND term_id=?', s.id, prev.id);
      if (prevInv && one('SELECT 1 FROM invoice_items WHERE invoice_id=? LIMIT 1', prevInv.id)) {
        carry = all(`SELECT st.id, st.name FROM students st WHERE st.school_id=? AND st.billing_term_id=? AND st.status<>'Draft'
          AND NOT EXISTS (SELECT 1 FROM invoice_items ii JOIN invoices i ON i.id=ii.invoice_id WHERE i.school_id=? AND ii.term_id=? AND ii.student_id=st.id)
          ORDER BY st.id`, s.id, prev.id, s.id, prev.id);
      }
    }
    if (!current.length && !carry.length) return { skip: 'No active students' };
    const id = nextInvoiceId(), due = addDays(today(), dueDays), count = current.length + carry.length, amount = unit * count;
    tx(() => {
      run("INSERT INTO invoices(id,school_id,amount,due,status,term,term_id,created,students) VALUES(?,?,?,?,'Due',?,?,?,?)", id, s.id, amount, due, termLabel(term), term.id, nowIso(), count);
      current.forEach(x => run("INSERT INTO invoice_items(invoice_id,term_id,student_id,student_name,kind,unit,amount) VALUES(?,?,?,?,'term',?,?)", id, term.id, x.id, x.name, unit, unit));
      carry.forEach(x => run("INSERT INTO invoice_items(invoice_id,term_id,student_id,student_name,kind,unit,amount) VALUES(?,?,?,?,'carry',?,?)", id, prev.id, x.id, x.name, unit, unit));
    });
    return { id, amount, students: current.length, carried: carry.length, due, term: termLabel(term) };
  }

  function invoiceDetail(inv) {
    const items = all('SELECT student_id id, student_name name, kind, unit, amount, term_id FROM invoice_items WHERE invoice_id=? ORDER BY kind DESC, student_id', inv.id);
    const term = items.filter(i => i.kind === 'term'), carry = items.filter(i => i.kind === 'carry');
    const prevTerm = carry.length ? one('SELECT * FROM terms WHERE id=?', carry[0].term_id) : null;
    const unit = items.length ? items[0].unit : null;
    const lines = items.length ? [
      term.length ? { label: `Active students, ${inv.term}`, qty: term.length, unit, amount: term.length * unit } : null,
      carry.length ? { label: `Late additions from ${termLabel(prevTerm) || 'last term'}`, qty: carry.length, unit, amount: carry.length * unit } : null
    ].filter(Boolean) : [{ label: `Active students, ${inv.term}`, qty: inv.students || null, unit: inv.students ? Math.round(inv.amount / inv.students) : null, amount: inv.amount }];
    return {
      invoice: inv, lines, students: term.map(i => ({ id: i.id, name: i.name })), carried: carry.map(i => ({ id: i.id, name: i.name })),
      payments: all('SELECT reference, amount, provider, status, created, paid_at, channel FROM payments WHERE invoice_id=? ORDER BY created DESC', inv.id)
    };
  }

  const listRows = rows => rows.map(i => Object.assign(i, { carried: one("SELECT COUNT(*) n FROM invoice_items WHERE invoice_id=? AND kind='carry'", i.id).n }));

  function ownInvoice(user, id) {
    const inv = one('SELECT * FROM invoices WHERE id=?', decodeURIComponent(String(id)));
    if (!inv || (user.role !== 'super' && inv.school_id !== user.school_id)) fail(404, 'Invoice not found.');
    return inv;
  }

  /* ---------- grace period, banner, suspension ---------- */
  function pastGrace(sid, date = today(), cfg = getSettings()) {
    return unpaidOf(sid).some(i => date > addDays(i.due, cfg.graceDays));
  }

  function schoolAlert(sid, date = today()) {
    const cfg = getSettings(), inv = unpaidOf(sid)[0];
    if (!inv) return null;
    const amt = naira(inv.amount), graceEnd = addDays(inv.due, cfg.graceDays), base = { invoiceId: inv.id, amount: inv.amount, due: inv.due };
    if (date <= inv.due) {
      const left = daysFromTo(date, inv.due);
      if (left > 3) return null;
      return Object.assign(base, { level: 'warn', title: left === 0 ? `Invoice ${inv.id} is due today` : `Invoice ${inv.id} is due in ${left} day${left === 1 ? '' : 's'}`,
        message: `Please pay ${amt} for ${inv.term} to keep your school running without interruption.` });
    }
    const late = daysFromTo(inv.due, date);
    if (date <= graceEnd) {
      return Object.assign(base, { level: 'bad', suspendOn: cfg.graceAction === 'suspend' ? addDays(graceEnd, 1) : null,
        title: `Invoice ${inv.id} is overdue by ${late} day${late === 1 ? '' : 's'}`,
        message: cfg.graceAction === 'suspend' ? `Pay ${amt} by ${graceEnd} to avoid suspension of your school's access.` : `Please pay ${amt} for ${inv.term} as soon as possible.` });
    }
    return Object.assign(base, { level: 'bad', title: `Payment for ${inv.id} is past due`,
      message: `${amt} for ${inv.term} was due on ${inv.due}. Please pay now to avoid interruption.` });
  }

  function suspendForBilling(s, inv) {
    run("UPDATE schools SET status='Suspended', suspended_reason='billing' WHERE id=?", s.id);
    run('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE school_id=?)', s.id);
    audit(null, `Suspended ${s.name} automatically: invoice ${inv.id} unpaid after grace period`, null);
    const body = `Hello,\n\nInvoice ${inv.id} for ${s.name} (${naira(inv.amount)}, ${inv.term}) was due on ${inv.due} and is still unpaid, so your school's SIS access has been paused.\n\nSchool Admins can still sign in and pay on the Billing page. Access is restored automatically as soon as the payment is confirmed:\n${PUBLIC_URL}/#billing`;
    return adminEmails(s.id).map(to => sendMessage('email', to, `SIS access paused: invoice ${inv.id} unpaid`, body));
  }

  function restoreIfSettled(sid, user) {
    const s = school(sid);
    if (s && s.status === 'Suspended' && s.suspended_reason === 'billing' && !pastGrace(sid)) {
      run("UPDATE schools SET status='Active', suspended_reason=NULL WHERE id=?", sid);
      audit(user || null, `Restored access for ${s.name} after payment`, null);
      return true;
    }
    return false;
  }

  function markPaid(inv, via, ref, user) {
    const cur = one('SELECT * FROM invoices WHERE id=?', inv.id);
    if (!cur || cur.status === 'Paid') return false;
    run("UPDATE invoices SET status='Paid', paid_at=?, paid_via=? WHERE id=?", nowIso(), via, cur.id);
    audit(user || null, `Invoice ${cur.id} marked as paid (${via}${ref ? ', ref ' + ref : ''})`, cur.school_id);
    restoreIfSettled(cur.school_id, user);
    return true;
  }

  /* ---------- reminders ---------- */
  // rel = days from the due date to the day the reminder is sent (negative = before the due date)
  function reminderText(inv, s, offset, cfg) {
    const amt = naira(inv.amount), link = `${PUBLIC_URL}/#billing`;
    let subject, lead;
    if (offset < 0) { subject = `Invoice ${inv.id} is due in ${-offset} day${offset === -1 ? '' : 's'}`; lead = `This is a friendly reminder that invoice ${inv.id} is due on ${inv.due}.`; }
    else if (offset === 0) { subject = `Invoice ${inv.id} is due today`; lead = `Invoice ${inv.id} is due today (${inv.due}).`; }
    else {
      subject = `Invoice ${inv.id} is overdue`;
      const graceEnd = addDays(inv.due, cfg.graceDays);
      lead = `Invoice ${inv.id} was due on ${inv.due} and is now ${offset} day${offset === 1 ? '' : 's'} overdue.` +
        (cfg.graceAction === 'suspend' && offset <= cfg.graceDays ? ` To avoid suspension of your school's access, please pay by ${graceEnd}.` : '');
    }
    return { subject, body: `Hello,\n\n${lead}\n\nSchool: ${s.name}\nTerm: ${inv.term}\nAmount: ${amt}\n\nPay online on the Billing page:\n${link}\n\nThank you.` };
  }
  function sendReminder(inv, offset) {
    const s = school(inv.school_id), msg = reminderText(inv, s, offset, getSettings()), to = adminEmails(inv.school_id);
    return { to, sends: to.map(addr => sendMessage('email', addr, msg.subject, msg.body)) };
  }

  /* ---------- daily automation ---------- */
  async function runDaily({ date = today(), force = false } = {}) {
    if (!force) {
      if (one("SELECT 1 FROM daily_jobs WHERE school_id=0 AND date=? AND job='billing'", date)) return null;
      run("INSERT INTO daily_jobs(school_id,date,job) VALUES(0,?,'billing')", date);
    }
    const cfg = getSettings(), sends = [], summary = { date, overdue: 0, reminders: 0, suspended: 0 };

    // 1. Automatic "Overdue" the day after the due date
    summary.overdue = Number(run("UPDATE invoices SET status='Overdue' WHERE status='Due' AND due<?", date).changes);

    // 2. Reminders (each one is sent once; a missed day is caught up within 2 days, older ones are skipped)
    all("SELECT * FROM invoices WHERE status IN ('Due','Overdue')").forEach(inv => {
      const s = school(inv.school_id); if (!s) return;
      const reached = cfg.reminders.filter(o => addDays(inv.due, o) <= date);
      if (!reached.length) return;
      const latest = reached[reached.length - 1];
      reached.slice(0, -1).forEach(o => run('INSERT OR IGNORE INTO invoice_reminders(invoice_id,offset_days,sent,skipped) VALUES(?,?,?,1)', inv.id, o, nowIso()));
      if (one('SELECT 1 FROM invoice_reminders WHERE invoice_id=? AND offset_days=?', inv.id, latest)) return;
      const fresh = daysFromTo(addDays(inv.due, latest), date) <= 2;
      run('INSERT INTO invoice_reminders(invoice_id,offset_days,sent,skipped) VALUES(?,?,?,?)', inv.id, latest, nowIso(), fresh ? 0 : 1);
      if (fresh && s.status !== 'Suspended') { const r = sendReminder(inv, daysFromTo(inv.due, date)); sends.push(...r.sends); if (r.to.length) summary.reminders++; }
    });

    // 3. Grace period over: suspend (if chosen). With 'banner', the warning banner keeps showing instead.
    if (cfg.graceAction === 'suspend') {
      all("SELECT * FROM schools WHERE status<>'Suspended'").forEach(s => {
        const inv = unpaidOf(s.id).find(i => date > addDays(i.due, cfg.graceDays));
        if (inv) { sends.push(...suspendForBilling(s, inv)); summary.suspended++; }
      });
    }
    await Promise.all(sends);
    if (summary.overdue || summary.reminders || summary.suspended) {
      audit(null, `Billing check ${date}: ${summary.overdue} marked overdue, ${summary.reminders} reminder(s) sent, ${summary.suspended} school(s) suspended`, null);
    }
    return summary;
  }

  /* ---------- Paystack ---------- */
  async function paystack(method, path, body) {
    const r = await fetch(PAYSTACK_API + path, {
      method, headers: { Authorization: 'Bearer ' + paystackKey(), 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.status) throw new Error(j.message || 'Paystack answered HTTP ' + r.status);
    return j.data;
  }
  // Settle a payment once Paystack confirms it. Safe to call more than once (verify + webhook).
  function settle(payment, data, user) {
    if (data.status !== 'success') return false;
    if (Number(data.amount) !== payment.amount * 100 || String(data.currency || 'NGN').toUpperCase() !== 'NGN') {
      run("UPDATE payments SET status='Mismatch', error=? WHERE reference=?", `Paid ${data.amount} ${data.currency}, expected ${payment.amount * 100} NGN`, payment.reference);
      audit(null, `Paystack amount mismatch on ${payment.reference} (invoice ${payment.invoice_id})`, payment.school_id);
      return false;
    }
    if (payment.status !== 'Success') run("UPDATE payments SET status='Success', paid_at=?, channel=? WHERE reference=?", data.paid_at || nowIso(), str(data.channel, 40) || null, payment.reference);
    markPaid({ id: payment.invoice_id }, 'Paystack', payment.reference, user);
    return true;
  }
  // Raw-body webhook from Paystack. Signature = HMAC-SHA512 of the raw body with the secret key.
  function handleWebhook(rawBody, headers) {
    if (!paystackKey()) return 404;
    const sig = String(headers['x-paystack-signature'] || '');
    const expected = crypto.createHmac('sha512', paystackKey()).update(rawBody).digest('hex');
    if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return 401;
    let evt; try { evt = JSON.parse(rawBody.toString('utf8')); } catch { return 400; }
    if (evt.event === 'charge.success' && evt.data && evt.data.reference) {
      const p = one('SELECT * FROM payments WHERE reference=?', String(evt.data.reference));
      if (p) settle(p, evt.data, null);
    }
    return 200;
  }

  /* ---------- data for the dashboards ---------- */
  const superBundle = () => ({
    invoices: listRows(all('SELECT i.*, s.name school FROM invoices i JOIN schools s ON s.id=i.school_id ORDER BY i.id DESC')),
    billingSettings: getSettings(),
    paystackEnabled: !!paystackKey()
  });
  const adminBundle = sid => ({
    invoices: listRows(all('SELECT * FROM invoices WHERE school_id=? ORDER BY id DESC', sid)),
    billingAlert: schoolAlert(sid),
    billingSettings: (({ graceDays, graceAction }) => ({ graceDays, graceAction }))(getSettings()),
    paystackEnabled: !!paystackKey(),
    devPayments: DEV_MODE && !paystackKey()
  });

  /* ---------- routes ---------- */
  const SUPER = ['super'];
  route('POST', '/api/invoices/generate', SUPER, ({ user }) => {
    const cfg = getSettings(), made = [], skipped = [];
    all("SELECT * FROM schools WHERE status NOT IN ('Suspended','Trial') ORDER BY id").forEach(s => {
      const r = buildInvoice(s, cfg.dueDays);
      if (r.skip) skipped.push({ school: s.name, reason: r.skip }); else made.push(Object.assign({ school: s.name }, r));
    });
    if (made.length) audit(user, `Generated ${made.length} invoice${made.length > 1 ? 's' : ''} (${naira(made.reduce((a, r) => a + r.amount, 0))}, ${made.reduce((a, r) => a + r.carried, 0)} late addition(s) carried forward)`, null);
    return { ok: true, n: made.length, made, skipped };
  });
  route('GET', '/api/invoices/:id', ['super', 'admin'], ({ user, params }) => invoiceDetail(ownInvoice(user, params.id)));
  route('POST', '/api/invoices/:id/remind', SUPER, async ({ user, params }) => {
    const inv = ownInvoice(user, params.id);
    if (inv.status === 'Paid') fail(400, 'This invoice is already paid.');
    const { to, sends } = sendReminder(inv, daysFromTo(inv.due, today()));
    await Promise.all(sends);
    audit(user, 'Sent payment reminder for ' + inv.id, null);
    return { ok: true, to: to[0] || null };
  });
  route('POST', '/api/invoices/:id/paid', SUPER, ({ user, params }) => {
    const inv = ownInvoice(user, params.id);
    if (!markPaid(inv, 'Manual', null, user)) fail(400, 'This invoice is already paid.');
    return { ok: true };
  });
  route('PUT', '/api/billing/settings', SUPER, ({ user, body }) => {
    const v = cleanSettings(body);
    run("INSERT INTO platform_settings(key,value) VALUES('billing',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(v));
    audit(user, `Updated billing settings: due in ${v.dueDays} days, grace ${v.graceDays} days, reminders at ${v.reminders.join(', ') || 'none'}, after grace: ${v.graceAction}`, null);
    return { ok: true, settings: v };
  });
  route('POST', '/api/billing/run', SUPER, async () => ({ ok: true, summary: await runDaily({ force: true }) }));

  // School Admin: pay an invoice online
  route('POST', '/api/billing/invoices/:id/pay', ['admin'], async ({ user, params }) => {
    const inv = ownInvoice(user, params.id);
    if (inv.status === 'Paid') fail(400, 'This invoice is already paid.');
    if (!paystackKey()) {
      if (DEV_MODE) return { simulate: true };
      fail(503, 'Online payment is not set up yet. Please pay by bank transfer and contact SIS support.');
    }
    const reference = `SIS-${inv.id}-${crypto.randomBytes(6).toString('hex')}`;
    run("INSERT INTO payments(reference,invoice_id,school_id,amount,provider,status,created) VALUES(?,?,?,?,'Paystack','Pending',?)", reference, inv.id, inv.school_id, inv.amount, nowIso());
    try {
      const data = await paystack('POST', '/transaction/initialize', {
        email: user.email, amount: inv.amount * 100, currency: 'NGN', reference,
        callback_url: `${PUBLIC_URL}/?paystack=1`,
        metadata: { invoice_id: inv.id, school_id: inv.school_id, custom_fields: [{ display_name: 'Invoice', variable_name: 'invoice', value: inv.id }] }
      });
      return { ok: true, url: data.authorization_url, reference };
    } catch (e) {
      run("UPDATE payments SET status='Failed', error=? WHERE reference=?", String(e.message || e), reference);
      fail(502, 'Could not start the payment: ' + (e.message || 'Paystack is unavailable') + '. Please try again.');
    }
  });
  // School Admin: confirm a payment after returning from Paystack checkout
  route('POST', '/api/billing/verify', ['admin'], async ({ user, body }) => {
    const p = one('SELECT * FROM payments WHERE reference=? AND school_id=?', str(body.reference, 120), user.school_id) || fail(404, 'Payment not found.');
    if (p.status === 'Success') return { ok: true, paid: true, invoiceId: p.invoice_id };
    if (!paystackKey()) fail(503, 'Online payment is not set up on this server.');
    let data;
    try { data = await paystack('GET', '/transaction/verify/' + encodeURIComponent(p.reference)); }
    catch (e) { fail(502, 'Could not confirm the payment with Paystack yet. Please refresh in a minute.'); }
    if (settle(p, data, user)) return { ok: true, paid: true, invoiceId: p.invoice_id };
    if (['failed', 'abandoned', 'reversed'].includes(data.status)) run('UPDATE payments SET status=? WHERE reference=?', data.status[0].toUpperCase() + data.status.slice(1), p.reference);
    return { ok: true, paid: false, status: data.status, invoiceId: p.invoice_id };
  });
  // Dev mode only (no Paystack key): simulate a successful payment so the whole flow can be tried locally
  route('POST', '/api/billing/invoices/:id/simulate', ['admin'], ({ user, params }) => {
    if (!DEV_MODE || paystackKey()) fail(404, 'Not found.');
    const inv = ownInvoice(user, params.id);
    if (inv.status === 'Paid') fail(400, 'This invoice is already paid.');
    const reference = `DEV-${inv.id}-${crypto.randomBytes(4).toString('hex')}`;
    run("INSERT INTO payments(reference,invoice_id,school_id,amount,provider,status,created,paid_at,channel) VALUES(?,?,?,?,'Simulated','Success',?,?,'dev')", reference, inv.id, inv.school_id, inv.amount, nowIso(), nowIso());
    markPaid(inv, 'Simulated (dev mode)', reference, user);
    return { ok: true, paid: true, invoiceId: inv.id };
  });

  return { runDaily, handleWebhook, superBundle, adminBundle, schoolAlert, getSettings, buildInvoice, markPaid, addDays, DEFAULT_SETTINGS };
};
