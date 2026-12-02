'use strict';
/*
 * SaaS billing for schools: term invoices, late-student carry-forward, automatic overdue status,
 * reminder emails, grace period with automatic suspension or warning banner, and payments.
 *
 * How schools pay
 *   - Bank transfer (default): Pay now shows the SIS bank account. The school uploads its transfer receipt,
 *     the Super Admin checks the bank and confirms (invoice Paid, school active) or rejects with a reason.
 *     While a receipt waits, the school is not suspended and gets no reminders for that invoice.
 *   - Paystack (optional): only used when PAYSTACK_SECRET_KEY is set; otherwise it stays hidden.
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
  graceAction: 'banner',    // 'banner' = keep warning the school, 'suspend' = suspend access until paid
  volumeTiers: [[500, 5], [1000, 10], [2000, 15]], // [students on the invoice, % off]
  yearlyDiscount: 10,       // % off for schools that pay for the whole session at once
  trialDays: 30,            // free trial length for new schools
  cardLimit: 8000000        // most SIS can collect by card through Paystack in total (Starter account limit); 0 = no limit
};

module.exports = function createBilling(ctx) {
  const { route, fail, one, all, run, tx, nowIso, today, ymd, str, school, activeTerm, termLabel, PLANS, sendMessage, audit, PUBLIC_URL, DEV_MODE, storage, setPlan } = ctx;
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
  // Unpaid invoices that count for reminders, banners and suspension. Upgrade invoices don't: if one isn't paid, the school just stays on its plan.
  const unpaidOf = sid => all("SELECT * FROM invoices WHERE school_id=? AND status IN ('Due','Overdue') AND COALESCE(source,'')<>'upgrade' ORDER BY due, id", sid);
  const superEmails = () => all("SELECT email FROM users WHERE role='super' AND status='Active' ORDER BY id").map(r => r.email);
  // A bank transfer receipt the Super Admin has not checked yet
  const pendingReceipt = invId => one("SELECT * FROM payments WHERE invoice_id=? AND provider='Bank transfer' AND status='Pending' ORDER BY created DESC LIMIT 1", invId);
  const lastRejected = invId => one("SELECT reason, reviewed_at FROM payments WHERE invoice_id=? AND provider='Bank transfer' ORDER BY created DESC LIMIT 1", invId);

  /* ---------- card limit ----------
   * A Paystack Starter account stops taking payments after a lifetime total (₦8m in Nigeria). Card is offered only
   * when the invoice fits in what is left; bigger invoices are paid by bank transfer. cardLimit 0 = no limit.
   */
  const cardCollected = () => one("SELECT COALESCE(SUM(amount),0) n FROM payments WHERE provider='Paystack' AND status='Success'").n;
  const cardRoom = () => { const lim = getSettings().cardLimit; return lim ? Math.max(0, lim - cardCollected()) : null; }; // null = no limit
  const cardAllowed = amount => !!paystackKey() && (cardRoom() === null || amount <= cardRoom());

  /* ---------- bank account shown to schools ---------- */
  function getBank() {
    const r = one("SELECT value FROM platform_settings WHERE key='bank'");
    let v = {}; try { v = JSON.parse(r ? r.value : '{}'); } catch { v = {}; }
    return { bankName: v.bankName || '', accountName: v.accountName || '', accountNumber: v.accountNumber || '', instructions: v.instructions || '' };
  }
  const bankReady = () => { const b = getBank(); return !!(b.bankName && b.accountName && b.accountNumber); };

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
    const cur = getSettings();
    const volumeTiers = body.volumeTiers === undefined ? cur.volumeTiers
      : (Array.isArray(body.volumeTiers) ? body.volumeTiers : []).map(t => [Math.round(+t[0]), Math.round(+t[1] * 10) / 10]).filter(t => t[0] > 0).sort((a, b) => a[0] - b[0]);
    if (volumeTiers.length > 6 || volumeTiers.some(t => !(t[0] >= 1 && t[0] <= 100000 && t[1] >= 0 && t[1] <= 50)) || new Set(volumeTiers.map(t => t[0])).size !== volumeTiers.length)
      e.volumeTiers = 'Use up to 6 tiers with different student numbers and discounts from 0% to 50%.';
    const yearlyDiscount = body.yearlyDiscount === undefined ? cur.yearlyDiscount : Math.round(+body.yearlyDiscount * 10) / 10;
    if (!(yearlyDiscount >= 0 && yearlyDiscount <= 50)) e.yearlyDiscount = 'Choose between 0% and 50%.';
    const trialDays = body.trialDays === undefined ? cur.trialDays : Math.round(+body.trialDays);
    if (!(trialDays >= 1 && trialDays <= 90)) e.trialDays = 'Choose between 1 and 90 days.';
    const cardLimit = body.cardLimit === undefined || body.cardLimit === '' ? cur.cardLimit : Math.round(+body.cardLimit);
    if (!(cardLimit >= 0 && cardLimit <= 10000000000)) e.cardLimit = 'Enter an amount in naira, or 0 for no limit.';
    if (Object.keys(e).length) fail(400, 'Please fix the highlighted fields.', { fields: e });
    return { dueDays, graceDays, reminders, graceAction, volumeTiers, yearlyDiscount, trialDays, cardLimit };
  }

  /* ---------- invoices ---------- */
  // Volume discount for the number of students on an invoice: the highest tier reached
  const volumePct = (n, cfg = getSettings()) => cfg.volumeTiers.reduce((p, [min, pct]) => (n >= min ? pct : p), 0);
  const sessionTermsFrom = term => all("SELECT * FROM terms WHERE school_id=? AND session=? AND id>=? AND status<>'Closed' ORDER BY id", term.school_id, term.session, term.id);
  const termIsBilled = (sid, termId) => !!one("SELECT 1 FROM invoice_items ii JOIN invoices i ON i.id=ii.invoice_id WHERE i.school_id=? AND ii.term_id=? AND ii.kind='term' LIMIT 1", sid, termId)
    || !!one("SELECT 1 FROM invoices WHERE school_id=? AND term_id=? AND COALESCE(source,'')<>'upgrade'", sid, termId);
  const coversLabel = terms => terms.length === 1 ? termLabel(terms[0]) : `${terms[0].name}–${terms[terms.length - 1].name.replace(/^Term\s*/i, '')}, ${terms[0].session}`;

  /*
   * One invoice for a school:
   *   term cycle    -> active students x price, for the current term
   *   session cycle -> active students x price x remaining terms of the session, minus the yearly discount
   *   + late additions: students who became active in an earlier, already-billed term after its invoice (1 term each)
   *   - volume discount by the number of students on the invoice
   */
  function buildInvoice(s, cfg, { date = today(), source = null } = {}) {
    const term = activeTerm(s.id);
    if (!term) return { skip: 'No active term' };
    if (termIsBilled(s.id, term.id)) return { skip: 'Already invoiced for ' + termLabel(term) };
    const cycle = s.billing_cycle === 'session' ? 'session' : 'term';
    const covered = cycle === 'session' ? sessionTermsFrom(term).filter(t => t.id === term.id || !termIsBilled(s.id, t.id)) : [term];
    const unit = priceOf(s);
    const current = all("SELECT id, name FROM students WHERE school_id=? AND status='Active' ORDER BY id", s.id);
    const carry = all(`SELECT st.id, st.name, st.billing_term_id FROM students st WHERE st.school_id=? AND st.status<>'Draft' AND st.billing_term_id IS NOT NULL AND st.billing_term_id<?
        AND EXISTS (SELECT 1 FROM invoice_items ii JOIN invoices i ON i.id=ii.invoice_id WHERE i.school_id=st.school_id AND ii.term_id=st.billing_term_id AND ii.kind='term')
        AND NOT EXISTS (SELECT 1 FROM invoice_items ii JOIN invoices i ON i.id=ii.invoice_id WHERE i.school_id=st.school_id AND ii.term_id=st.billing_term_id AND ii.student_id=st.id)
        ORDER BY st.id`, s.id, term.id);
    if (!current.length && !carry.length) return { skip: 'No active students' };

    const count = new Set(current.map(x => x.id).concat(carry.map(x => x.id))).size;
    const base = unit * current.length * covered.length, gross = base + unit * carry.length;
    const discounts = [];
    const vPct = volumePct(count, cfg);
    if (vPct) discounts.push({ label: `Volume discount (${vPct}% for ${count.toLocaleString('en-NG')} students)`, pct: vPct, amount: Math.round(gross * vPct / 100) });
    if (cycle === 'session' && covered.length > 1 && cfg.yearlyDiscount) discounts.push({ label: `Pay-per-session discount (${cfg.yearlyDiscount}%)`, pct: cfg.yearlyDiscount, amount: Math.round(base * cfg.yearlyDiscount / 100) });
    // An upgrade paid before this term was invoiced already covered part of the new price: take it off
    all("SELECT id, amount FROM invoices WHERE school_id=? AND source='upgrade' AND status='Paid' AND term_id=?", s.id, term.id)
      .forEach(u => discounts.push({ label: `Already paid with upgrade ${u.id}`, pct: null, amount: u.amount }));
    const amount = Math.max(0, gross - discounts.reduce((a, d) => a + d.amount, 0));

    const id = nextInvoiceId(), due = addDays(date, cfg.dueDays), label = coversLabel(covered);
    tx(() => {
      run("INSERT INTO invoices(id,school_id,amount,due,status,term,term_id,created,students,cycle,gross,discounts,covers,source) VALUES(?,?,?,?,'Due',?,?,?,?,?,?,?,?,?)",
        id, s.id, amount, due, label, term.id, nowIso(), count, cycle, gross, JSON.stringify(discounts), JSON.stringify(covered.map(termLabel)), source);
      covered.forEach(t => current.forEach(x => run("INSERT INTO invoice_items(invoice_id,term_id,student_id,student_name,kind,unit,amount) VALUES(?,?,?,?,'term',?,?)", id, t.id, x.id, x.name, unit, unit)));
      carry.forEach(x => run("INSERT INTO invoice_items(invoice_id,term_id,student_id,student_name,kind,unit,amount) VALUES(?,?,?,?,'carry',?,?)", id, x.billing_term_id, x.id, x.name, unit, unit));
    });
    return { id, amount, gross, discounts, students: current.length, carried: carry.length, terms: covered.length, cycle, due, term: label };
  }

  function invoiceDetail(inv) {
    const items = all('SELECT student_id id, student_name name, kind, unit, amount, term_id FROM invoice_items WHERE invoice_id=? ORDER BY kind DESC, student_id', inv.id);
    const term = items.filter(i => i.kind === 'term'), carry = items.filter(i => i.kind === 'carry');
    const unit = items.length ? items[0].unit : null;
    const termIds = [...new Set(term.map(i => i.term_id))];
    const students = [...new Map(term.map(i => [i.id, { id: i.id, name: i.name }])).values()];
    let lines;
    if (inv.source === 'upgrade') {
      try { lines = JSON.parse(inv.upgrade_lines || '[]'); } catch { lines = []; }
      if (!lines.length) lines = [{ label: inv.term, qty: null, unit: null, amount: inv.amount }];
    } else if (!items.length) {
      lines = [{ label: `Active students, ${inv.term}`, qty: inv.students || null, unit: inv.students ? Math.round(inv.amount / inv.students) : null, amount: inv.amount }];
    } else {
      lines = [];
      if (students.length) lines.push(termIds.length > 1
        ? { label: `Active students × ${termIds.length} terms (${inv.term})`, qty: students.length, unit: unit * termIds.length, amount: students.length * unit * termIds.length }
        : { label: `Active students, ${inv.term}`, qty: students.length, unit, amount: students.length * unit });
      [...new Set(carry.map(i => i.term_id))].forEach(tid => {
        const n = carry.filter(i => i.term_id === tid).length, t = one('SELECT * FROM terms WHERE id=?', tid);
        lines.push({ label: `Late additions from ${t ? termLabel(t) : 'an earlier term'}`, qty: n, unit, amount: n * unit });
      });
      JSON.parse(inv.discounts || '[]').forEach(d => lines.push({ label: d.label, qty: null, unit: null, amount: -d.amount }));
    }
    return {
      invoice: inv, lines, students, carried: carry.map(i => ({ id: i.id, name: i.name })),
      payments: all('SELECT reference, amount, provider, status, created, paid_at, channel, payer, sent_on, note, reason, reviewed_at, receipt IS NOT NULL hasReceipt FROM payments WHERE invoice_id=? ORDER BY created DESC', inv.id)
        .map(p => Object.assign(p, { hasReceipt: !!p.hasReceipt }))
    };
  }

  const listRows = rows => rows.map(i => {
    const p = i.status === 'Paid' ? null : pendingReceipt(i.id), r = i.status === 'Paid' || p ? null : lastRejected(i.id);
    return Object.assign(i, {
      carried: one("SELECT COUNT(*) n FROM invoice_items WHERE invoice_id=? AND kind='carry'", i.id).n,
      checking: !!p, rejected: r && r.reason ? r.reason : null
    });
  });

  // What a school would pay now, per term and per session (shown on the school's Billing page)
  function pricing(sid) {
    const s = school(sid), cfg = getSettings(), unit = priceOf(s), n = one("SELECT COUNT(*) n FROM students WHERE school_id=? AND status='Active'", sid).n;
    const t = activeTerm(sid), terms = t ? sessionTermsFrom(t).length : 3, v = volumePct(n, cfg);
    const cost = u => {
      const perTerm = Math.round(u * n * (1 - v / 100)), gross = u * n * terms;
      return { perTerm, perSession: gross - Math.round(gross * v / 100) - (terms > 1 ? Math.round(gross * cfg.yearlyDiscount / 100) : 0) };
    };
    const { perTerm, perSession } = cost(unit);
    const next = cfg.volumeTiers.find(([min]) => min > n);
    return {
      cycle: s.billing_cycle === 'session' ? 'session' : 'term', plan: s.plan, unit, students: n, volumePct: v, yearlyDiscount: cfg.yearlyDiscount,
      terms, perTerm, perSession, saving: perTerm * terms - perSession, volumeTiers: cfg.volumeTiers, nextTier: next ? { students: next[0], pct: next[1] } : null,
      plans: Object.fromEntries(PLANS.map(p => [p[0], cost(p[1])])) // what the first invoice would be on each plan (free trial)
    };
  }

  function ownInvoice(user, id) {
    const inv = one('SELECT * FROM invoices WHERE id=?', decodeURIComponent(String(id)));
    if (!inv || (user.role !== 'super' && inv.school_id !== user.school_id)) fail(404, 'Invoice not found.');
    return inv;
  }

  /* ---------- grace period, banner, suspension ---------- */
  function pastGrace(sid, date = today(), cfg = getSettings()) {
    return unpaidOf(sid).some(i => date > addDays(i.due, cfg.graceDays) && !pendingReceipt(i.id));
  }

  /* ---------- free trial ---------- */
  const trialEndFor = (date = today()) => addDays(date, getSettings().trialDays);
  const niceDate = d => new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  function trialInfo(s, date = today()) {
    if (!s || s.status !== 'Trial' || !s.trial_ends) return null;
    return { endsOn: s.trial_ends, daysLeft: Math.max(0, daysFromTo(date, s.trial_ends)), days: getSettings().trialDays };
  }
  const trialNoticeSent = (sid, kind) => !!one('SELECT 1 FROM trial_notices WHERE school_id=? AND kind=?', sid, kind);
  const markTrialNotice = (sid, kind) => run('INSERT OR IGNORE INTO trial_notices(school_id,kind,sent) VALUES(?,?,?)', sid, kind, nowIso());
  function trialEmail(s, kind, left, inv) {
    const link = `${PUBLIC_URL}/#billing`, p = pricing(s.id);
    const price = p.students ? `\n\nYour price: ${naira(p.perTerm)} per term for ${p.students} student${p.students === 1 ? '' : 's'} (${s.plan} plan), or ${naira(p.perSession)} per session.` : '';
    if (kind === 'end') return [`Your SIS free trial has ended`, `Hello,\n\nThe free trial for ${s.name} has ended, so access for teachers and students has stopped.${inv ? `\n\nYour invoice ${inv.id} for ${naira(inv.amount)} is waiting for payment.` : '\n\nTo continue, sign in, choose Basic, Standard or Premium on the Billing page and pay for it.'}\n\nYour school becomes active on the plan you paid for as soon as we confirm your payment:\n${link}\n\nAll your data is safe.`];
    return [`Your SIS free trial ends in ${left} day${left === 1 ? '' : 's'}`, `Hello,\n\nThe free trial for ${s.name} ends on ${niceDate(s.trial_ends)}. After that, access pauses until the first payment is made.${price}\n\nYou can activate now on the Billing page so nothing is interrupted:\n${link}`];
  }
  // Called daily: reminders 7 days and 1 day before the end; on the last day, make the first invoice and pause access
  function runTrials(date, cfg, sends, summary) {
    run("UPDATE schools SET trial_ends=? WHERE status='Trial' AND (trial_ends IS NULL OR trial_ends='')", addDays(date, cfg.trialDays)); // older schools
    all("SELECT * FROM schools WHERE status='Trial' AND trial_ends IS NOT NULL").forEach(s => {
      const left = daysFromTo(date, s.trial_ends), to = adminEmails(s.id);
      if (left <= 0) {
        if (unpaidOf(s.id).some(i => pendingReceipt(i.id))) return; // paid by transfer, waiting for the Super Admin to confirm
        // Nothing is free after the trial: access stops and the school chooses a plan to pay for on its Billing page
        const inv = unpaidOf(s.id)[0] || null;
        run("UPDATE schools SET status='Suspended', suspended_reason='trial' WHERE id=?", s.id);
        run('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE school_id=?)', s.id);
        audit(null, `Free trial ended for ${s.name}: access paused until the school pays for a plan${inv ? ` (invoice ${inv.id}, ${naira(inv.amount)}, is waiting)` : ''}`, null);
        const [subject, body] = trialEmail(s, 'end', 0, inv);
        to.forEach(a => sends.push(sendMessage('email', a, subject, body)));
        markTrialNotice(s.id, 'end');
        summary.trialsEnded++;
      } else {
        const kind = left === 1 ? '1' : left <= 7 && left > 1 ? '7' : null;
        if (kind && !trialNoticeSent(s.id, kind)) {
          const [subject, body] = trialEmail(s, kind, left);
          to.forEach(a => sends.push(sendMessage('email', a, subject, body)));
          markTrialNotice(s.id, kind);
          summary.trialReminders++;
        }
      }
    });
  }

  function schoolAlert(sid, date = today()) {
    const sc = school(sid), tr = trialInfo(sc, date);
    if (tr) {
      const left = tr.daysLeft;
      return { level: left <= 7 ? 'warn' : 'info', trial: true, action: 'Activate now', amount: null,
        title: left === 0 ? 'Your free trial ends today' : `Free trial: ${left} day${left === 1 ? '' : 's'} left`,
        message: `Your free trial ends on ${niceDate(tr.endsOn)}. After that, access pauses until your first payment. Activate now to avoid any interruption.` };
    }
    const cfg = getSettings(), unpaid = unpaidOf(sid), inv = unpaid.find(i => !pendingReceipt(i.id));
    if (!inv) {
      const waiting = unpaid[0];
      return waiting ? { level: 'info', checking: true, invoiceId: waiting.id, amount: waiting.amount, due: waiting.due,
        title: `We're checking your payment for ${waiting.id}`,
        message: 'Thank you. Your receipt was received and SIS is confirming the transfer. You will get an email as soon as it is confirmed.' } : null;
    }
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
    // a trial school (still on trial, or paused because the trial ended) becomes Active once it has paid
    if (s && (s.status === 'Trial' || (s.status === 'Suspended' && s.suspended_reason === 'trial')) && !unpaidOf(sid).length) {
      run("UPDATE schools SET status='Active', suspended_reason=NULL WHERE id=?", sid);
      audit(user || null, `${s.name} is now Active after paying${s.status === 'Trial' ? ' during its free trial' : ' (free trial had ended)'}`, null);
      return true;
    }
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
    if ((cur.source === 'upgrade' || cur.source === 'trial') && cur.upgrade_to) applyUpgrade(cur, user);
    restoreIfSettled(cur.school_id, user);
    return true;
  }

  /* ---------- automatic term invoices ----------
   * When an active (paying) school's current term has no invoice yet, SIS makes it and emails the School Admins.
   * Runs when the school moves to a new term, and in the daily billing check (catches anything missed).
   */
  function autoInvoice(sid, user = null, date = today()) {
    const s = school(sid);
    if (!s || s.status !== 'Active') return null; // trial schools pay through "Choose your plan"; suspended schools are skipped
    const r = buildInvoice(s, getSettings(), { date, source: 'auto' });
    if (r.skip) return null;
    audit(user, `Invoice ${r.id} made automatically for ${s.name}, ${r.term} (${naira(r.amount)}, due ${r.due})`, null);
    const body = `Hello,\n\nYour SIS invoice for ${r.term} is ready.\n\nInvoice: ${r.id}\nStudents: ${r.students}${r.carried ? ` (+${r.carried} late addition${r.carried === 1 ? '' : 's'} from last term)` : ''}\nAmount: ${naira(r.amount)}\nDue: ${niceDate(r.due)}\n\nPay on the Billing page (click Pay now to see the bank details):\n${PUBLIC_URL}/#billing`;
    sendMessageSafe(adminEmails(sid), `Your SIS invoice for ${r.term}: ${naira(r.amount)}`, body);
    return r;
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
    return { subject, body: `Hello,\n\n${lead}\n\nSchool: ${s.name}\nTerm: ${inv.term}\nAmount: ${amt}\n\nPay on the Billing page (bank details are shown when you click Pay now):\n${link}\n\nThank you.` };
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
    const cfg = getSettings(), sends = [], summary = { date, overdue: 0, reminders: 0, suspended: 0, trialReminders: 0, trialsEnded: 0 };

    // 0. Free trials: reminders, and stop access on the last day
    runTrials(date, cfg, sends, summary);

    // 0b. Term invoices: every active school whose current term has no invoice yet gets one
    summary.invoiced = all("SELECT id FROM schools WHERE status='Active' ORDER BY id").reduce((n, x) => n + (autoInvoice(x.id, null, date) ? 1 : 0), 0);

    // 1. Automatic "Overdue" the day after the due date
    summary.overdue = Number(run("UPDATE invoices SET status='Overdue' WHERE status='Due' AND due<? AND COALESCE(source,'')<>'upgrade'", date).changes);
    // An upgrade nobody paid for lapses when its term is over (the school simply stays on its plan)
    all("SELECT * FROM invoices WHERE source='upgrade' AND status<>'Paid'").forEach(inv => {
      const t = activeTerm(inv.school_id);
      if (inv.term_id && (!t || t.id !== inv.term_id) && !pendingReceipt(inv.id)) { run('DELETE FROM invoices WHERE id=?', inv.id); summary.upgradesLapsed = (summary.upgradesLapsed || 0) + 1; }
    });

    // 2. Reminders (each one is sent once; a missed day is caught up within 2 days, older ones are skipped)
    all("SELECT * FROM invoices WHERE status IN ('Due','Overdue') AND COALESCE(source,'')<>'upgrade'").forEach(inv => {
      const s = school(inv.school_id); if (!s || pendingReceipt(inv.id)) return;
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
        const inv = unpaidOf(s.id).find(i => date > addDays(i.due, cfg.graceDays) && !pendingReceipt(i.id));
        if (inv) { sends.push(...suspendForBilling(s, inv)); summary.suspended++; }
      });
    }
    await Promise.all(sends);
    if (summary.overdue || summary.reminders || summary.suspended || summary.trialsEnded || summary.invoiced) {
      audit(null, `Billing check ${date}: ${summary.invoiced} invoice(s) made, ${summary.overdue} marked overdue, ${summary.reminders} reminder(s) sent, ${summary.suspended} school(s) suspended, ${summary.trialsEnded} trial(s) ended`, null);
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
  // Money totals for the Super Admin (worked out by the database, not by loading every invoice)
  const billingTotals = () => {
    const t = one(`SELECT COUNT(*) n, COALESCE(SUM(amount),0) billed,
        COALESCE(SUM(CASE WHEN status<>'Paid' THEN amount END),0) outstanding, SUM(status<>'Paid') unpaid,
        SUM(status='Overdue') overdue, COALESCE(SUM(CASE WHEN status='Paid' THEN amount END),0) collected FROM invoices`);
    return { n: t.n || 0, billed: t.billed, outstanding: t.outstanding, unpaid: t.unpaid || 0, overdue: t.overdue || 0, collected: t.collected };
  };
  const superBundle = () => ({
    billingTotals: billingTotals(),
    billingSettings: getSettings(),
    paystackEnabled: !!paystackKey(),
    cardCollected: cardCollected(),
    bank: getBank(),
    pendingReceipts: one("SELECT COUNT(*) n FROM payments WHERE provider='Bank transfer' AND status='Pending'").n
  });
  // Invoices in pages: ?q= (invoice, school or term) &status= &page= &size= (size=all for CSV export)
  function invoicePage(f = {}) {
    const w = ['1=1'], args = [];
    if (f.status && f.status !== 'All') { if (f.status === 'Unpaid') w.push("i.status<>'Paid'"); else { w.push('i.status=?'); args.push(f.status); } }
    const q = String(f.q || '').trim().slice(0, 80).replace(/[%_\\]/g, '');
    if (q) { w.push('(i.id LIKE ? OR s.name LIKE ? OR i.term LIKE ?)'); args.push(`%${q}%`, `%${q}%`, `%${q}%`); }
    const from = `FROM invoices i JOIN schools s ON s.id=i.school_id WHERE ${w.join(' AND ')}`;
    const total = one(`SELECT COUNT(*) n ${from}`, ...args).n;
    const size = f.size === 'all' ? 20000 : Math.min(200, Math.max(1, Math.floor(+f.size) || 50));
    const pages = Math.max(1, Math.ceil(total / size)), page = Math.min(pages, Math.max(1, Math.floor(+f.page) || 1));
    const rows = listRows(all(`SELECT i.*, s.name school ${from} ORDER BY i.id DESC LIMIT ? OFFSET ?`, ...args, size, (page - 1) * size));
    return { rows, total, page, pages, size, totals: billingTotals() };
  }
  const adminBundle = sid => ({
    invoices: listRows(all('SELECT * FROM invoices WHERE school_id=? ORDER BY id DESC', sid)),
    billingAlert: schoolAlert(sid),
    billingSettings: (({ graceDays, graceAction }) => ({ graceDays, graceAction }))(getSettings()),
    paystackEnabled: !!paystackKey(),
    cardRoom: paystackKey() ? cardRoom() : 0, // how much an invoice can be to pay by card (null = any amount)
    bank: bankReady() ? getBank() : null,
    devPayments: DEV_MODE && !paystackKey() && !bankReady(),
    pricing: pricing(sid),
    upgrade: upgradeInfo(sid),
    trial: trialInfo(school(sid)),
    lockReason: school(sid).status === 'Suspended' ? school(sid).suspended_reason : null
  });

  /* ---------- routes ---------- */
  const SUPER = ['super'];
  route('POST', '/api/invoices/generate', SUPER, ({ user }) => {
    const cfg = getSettings(), made = [], skipped = [];
    all("SELECT * FROM schools WHERE status NOT IN ('Suspended','Trial') ORDER BY id").forEach(s => {
      const r = buildInvoice(s, cfg);
      if (r.skip) skipped.push({ school: s.name, reason: r.skip }); else made.push(Object.assign({ school: s.name }, r));
    });
    if (made.length) audit(user, `Generated ${made.length} invoice${made.length > 1 ? 's' : ''} (${naira(made.reduce((a, r) => a + r.amount, 0))}, ${made.reduce((a, r) => a + r.carried, 0)} late addition(s) carried forward)`, null);
    return { ok: true, n: made.length, made, skipped };
  });
  route('GET', '/api/super/invoices', SUPER, ({ query }) => invoicePage(query));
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
    audit(user, `Updated billing settings: due in ${v.dueDays} days, grace ${v.graceDays} days, reminders at ${v.reminders.join(', ') || 'none'}, after grace: ${v.graceAction}, volume tiers ${v.volumeTiers.map(t => `${t[0]}+: ${t[1]}%`).join(', ') || 'none'}, yearly discount ${v.yearlyDiscount}%`, null);
    return { ok: true, settings: v };
  });
  // A school chooses to be billed per term or per session (applies from its next invoice)
  route('PUT', '/api/billing/cycle', ['admin', 'super'], ({ user, body }) => {
    const cycle = body.cycle === 'session' ? 'session' : body.cycle === 'term' ? 'term' : fail(400, 'Choose term or session.');
    const sid = user.role === 'super' ? Number(body.schoolId) : user.school_id;
    if (!school(sid)) fail(404, 'School not found.');
    run('UPDATE schools SET billing_cycle=? WHERE id=?', cycle, sid);
    audit(user, `Billing changed to ${cycle === 'session' ? 'once per session' : 'once per term'} for ${school(sid).name}`, sid);
    return { ok: true, cycle, pricing: pricing(sid) };
  });
  // Trial school pays before the trial ends: make its first invoice now
  // Free trial (or trial ended): choose the plan to pay for. The school turns Active on that plan once the payment is confirmed.
  route('POST', '/api/billing/activate', ['admin'], ({ user, body }) => {
    const s = school(user.school_id);
    if (s.status !== 'Trial' && !(s.status === 'Suspended' && s.suspended_reason === 'trial')) fail(400, 'Your school is already active.');
    const plan = body.plan === undefined ? s.plan : str(body.plan, 20);
    if (!PLANS.some(p => p[0] === plan)) fail(400, 'Choose Basic, Standard or Premium.');
    const open = all("SELECT * FROM invoices WHERE school_id=? AND source='trial' AND status<>'Paid' ORDER BY id DESC", s.id);
    const checking = open.find(i => pendingReceipt(i.id));
    if (checking) fail(400, `We're checking your payment for ${checking.id}. You can change your choice once it's confirmed or rejected.`);
    const same = open.find(i => (i.upgrade_to || s.plan) === plan);
    if (same && open.length === 1) return { ok: true, invoiceId: same.id, amount: same.amount, plan, invoice: { id: same.id, amount: same.amount, term: same.term, due: same.due } };
    if (!one("SELECT COUNT(*) n FROM students WHERE school_id=? AND status='Active'", s.id).n) fail(400, 'Add or import your students first. Your price is based on the number of active students.');
    if (!activeTerm(s.id)) fail(400, 'Set your current term first, then choose your plan.');
    open.forEach(i => run('DELETE FROM invoices WHERE id=?', i.id)); // a new choice replaces an unpaid one
    const r = buildInvoice(Object.assign({}, s, { plan }), getSettings(), { source: 'trial' });
    if (r.skip) fail(400, r.skip + '.');
    run('UPDATE invoices SET upgrade_to=? WHERE id=?', plan, r.id);
    audit(user, `Chose the ${plan} plan to activate after the free trial: invoice ${r.id} (${naira(r.amount)})`);
    return { ok: true, invoiceId: r.id, amount: r.amount, plan, invoice: { id: r.id, amount: r.amount, term: `${r.term}`, due: r.due } };
  });
  // Super Admin: give a school more trial days (also reopens a school paused because its trial ended)
  route('POST', '/api/schools/:id/trial', SUPER, ({ user, params, body }) => {
    const s = school(+params.id) || fail(404, 'School not found.');
    const days = Math.round(+body.days);
    if (!(days >= 1 && days <= 90)) fail(400, 'Choose between 1 and 90 days.');
    if (!(s.status === 'Trial' || (s.status === 'Suspended' && s.suspended_reason === 'trial'))) fail(400, 'Only schools on a free trial can get more trial days.');
    const from = s.trial_ends && s.trial_ends > today() ? s.trial_ends : today(), ends = addDays(from, days);
    tx(() => {
      run("UPDATE schools SET status='Trial', suspended_reason=NULL, trial_ends=? WHERE id=?", ends, s.id);
      run("DELETE FROM invoices WHERE school_id=? AND source='trial' AND status<>'Paid'", s.id); // the trial-end invoice is no longer due
      run("DELETE FROM trial_notices WHERE school_id=?", s.id);
    });
    audit(user, `Extended free trial for ${s.name} by ${days} days (now ends ${ends})`, null);
    return { ok: true, trialEnds: ends };
  });
  route('POST', '/api/billing/run', SUPER, async () => ({ ok: true, summary: await runDaily({ force: true }) }));



  /* ---------- plan changes by the School Admin ----------
   * Free trial (or trial ended): the school picks a plan and pays its full price (see /api/billing/activate).
   * Moving DOWN: straight away; the next invoice uses the lower price.
   * Moving UP: an upgrade invoice for the balance (new price - current price) per student. The new plan turns on
   * only when that invoice is paid (receipt confirmed by the Super Admin). Nothing is free.
   */
  const priceFor = plan => (PLANS.find(p => p[0] === plan) || [])[1] || 0;
  const pendingUpgrade = sid => one("SELECT * FROM invoices WHERE school_id=? AND source='upgrade' AND status<>'Paid' ORDER BY id DESC LIMIT 1", sid);
  const pendingChoice = sid => one("SELECT * FROM invoices WHERE school_id=? AND source IN ('upgrade','trial') AND upgrade_to IS NOT NULL AND status<>'Paid' ORDER BY id DESC LIMIT 1", sid);
  // Upgrade price = the balance: (new plan price - current plan price) x students, for this term,
  // plus the same balance for later terms already paid at the old price on a session invoice.
  function upgradeQuote(s, plan) {
    const from = s.plan, diff = priceFor(plan) - priceFor(from);
    if (!PLANS.some(p => p[0] === plan)) fail(400, 'Choose Basic, Standard or Premium.');
    if (s.status === 'Trial' || (s.status === 'Suspended' && s.suspended_reason === 'trial')) return { trial: true, plan, from };
    if (diff <= 0) return { instant: true, reason: 'cheaper', plan, from };
    const term = activeTerm(s.id);
    const billed = term ? all(`SELECT ii.term_id, COUNT(DISTINCT ii.student_id) c FROM invoice_items ii JOIN invoices i ON i.id=ii.invoice_id
      WHERE i.school_id=? AND COALESCE(i.source,'')<>'upgrade' AND ii.kind IN ('term','carry') AND ii.term_id>=? GROUP BY ii.term_id ORDER BY ii.term_id`, s.id, term.id) : [];
    const now = term && billed.find(b => b.term_id === term.id);
    // students on this term's invoice; if the term isn't invoiced yet, the active students (the payment is taken off that invoice later)
    const n = now ? now.c : one("SELECT COUNT(*) n FROM students WHERE school_id=? AND status='Active'", s.id).n;
    if (!n) fail(400, 'Add or import your students first. The upgrade price is based on the number of students.');
    const lines = [{ label: `${from} → ${plan}${term ? `, ${termLabel(term)}` : ''} (₦${diff.toLocaleString('en-NG')} balance per student)`, qty: n, unit: diff, amount: diff * n }];
    billed.filter(b => b.term_id !== term.id).forEach(b => {
      const t = one('SELECT * FROM terms WHERE id=?', b.term_id);
      lines.push({ label: `${from} → ${plan}, ${t ? termLabel(t) : 'later term'} (already paid on your session invoice)`, qty: b.c, unit: diff, amount: diff * b.c });
    });
    const amount = lines.reduce((x, l) => x + l.amount, 0);
    return { instant: false, plan, from, amount, lines, unit: diff, diff, students: n, term: term ? termLabel(term) : '', termId: term ? term.id : null, extra: lines.length > 1 };
  }
  // A paid upgrade or first (trial) invoice switches the school to the plan it paid for
  function applyUpgrade(inv, user) {
    const s = school(inv.school_id);
    if (inv.upgrade_to !== s.plan) setPlan(s, inv.upgrade_to, user || null);
    sendMessageSafe(adminEmails(s.id), `You're now on the ${inv.upgrade_to} plan`,
      `Hello,\n\nWe've confirmed your payment for invoice ${inv.id}. ${s.name} is now on the ${inv.upgrade_to} plan${inv.source === 'trial' ? ' and everyone can sign in again' : ' and the new features are on'}.\n\n${PUBLIC_URL}/#billing`);
  }
  // "Your plan has changed" email (moving down, or a change made by the Super Admin)
  function planChangedEmail(sid, from, to, bySis) {
    const s = school(sid), cheaper = priceFor(to) < priceFor(from);
    sendMessageSafe(adminEmails(sid), `Your SIS plan is now ${to}`,
      `Hello,\n\n${s.name} has moved from the ${from} plan to the ${to} plan${bySis ? ' (changed by SIS)' : ''}.\n\n${cheaper ? `Features that aren't part of ${to} are now switched off. Your data is kept, and comes back if you upgrade again. Your next invoice uses the ${to} price (₦${priceFor(to).toLocaleString('en-NG')} per student per term).` : `The ${to} features are on now.`}\n\nSee your plan on the Billing page:\n${PUBLIC_URL}/#billing`);
  }
  const sendMessageSafe = (to, subject, body) => { to.forEach(a => Promise.resolve(sendMessage('email', a, subject, body)).catch(() => {})); };
  // Remove an upgrade still waiting for payment (not one whose receipt is being checked)
  function dropUpgradeRequest(sid, user) {
    const inv = pendingUpgrade(sid);
    if (!inv || pendingReceipt(inv.id)) return false;
    run('DELETE FROM invoices WHERE id=?', inv.id);
    audit(user || null, `Cancelled upgrade request ${inv.id} (${inv.upgrade_to})`, sid);
    return true;
  }
  const upgradeInfo = sid => {
    const inv = pendingChoice(sid);
    return inv ? { id: inv.id, plan: inv.upgrade_to, amount: inv.amount, term: inv.term, due: inv.due, checking: !!pendingReceipt(inv.id), activation: inv.source === 'trial' } : null;
  };

  route('GET', '/api/billing/upgrade-quote', ['admin'], ({ user, query }) => upgradeQuote(school(user.school_id), str(query.plan, 20)));
  route('POST', '/api/billing/plan', ['admin'], ({ user, body }) => {
    const s = school(user.school_id), plan = str(body.plan, 20), waiting = pendingUpgrade(s.id);
    if (waiting && pendingReceipt(waiting.id)) fail(400, `We're checking your payment for the ${waiting.upgrade_to} upgrade (${waiting.id}). You can change plans again once it's confirmed.`);
    const q = upgradeQuote(s, plan);
    if (q.trial) fail(400, 'During the free trial, choose a plan to pay for on your Billing page. It turns on once your payment is confirmed.');
    if (q.instant) {
      if (waiting) dropUpgradeRequest(s.id, user);
      const before = s.plan, r = setPlan(s, plan, user);
      if (school(s.id).plan !== before) planChangedEmail(s.id, before, plan, false);
      return Object.assign(r, { instant: true });
    }
    if (waiting) run('DELETE FROM invoices WHERE id=?', waiting.id); // a new upgrade choice replaces the old one
    const id = nextInvoiceId(), due = addDays(today(), getSettings().dueDays);
    run(`INSERT INTO invoices(id,school_id,amount,due,status,term,term_id,created,students,source,upgrade_to,upgrade_lines)
      VALUES(?,?,?,?,'Due',?,?,?,?,'upgrade',?,?)`, id, s.id, q.amount, due, `Upgrade to ${plan}${q.term ? ', ' + q.term : ''}`, q.termId, nowIso(), q.students, plan, JSON.stringify(q.lines));
    audit(user, `Requested upgrade from ${s.plan} to ${plan}: invoice ${id} (${naira(q.amount)}). The plan changes when it is paid.`);
    return { ok: true, instant: false, plan: s.plan, invoice: { id, amount: q.amount, due, term: `Upgrade to ${plan}${q.term ? ', ' + q.term : ''}` } };
  });
  route('DELETE', '/api/billing/upgrade', ['admin'], ({ user }) => {
    const inv = pendingUpgrade(user.school_id) || fail(404, 'There is no upgrade waiting for payment.');
    if (pendingReceipt(inv.id)) fail(400, "We're already checking your payment for this upgrade.");
    dropUpgradeRequest(user.school_id, user);
    return { ok: true };
  });

  /* ---------- bank transfer with receipt ---------- */
  const fmtDate = d => (/^\d{4}-\d{2}-\d{2}$/.test(d || '') ? niceDate(d) : d || '');
  // Super Admin: the account schools pay into
  route('PUT', '/api/billing/bank', SUPER, ({ user, body }) => {
    const e = {}, v = {
      bankName: str(body.bankName, 60), accountName: str(body.accountName, 100),
      accountNumber: String(body.accountNumber || '').replace(/\s+/g, ''), instructions: str(body.instructions, 300)
    };
    const any = v.bankName || v.accountName || v.accountNumber;
    if (any) {
      if (!v.bankName) e.bankName = 'Enter the bank name.';
      if (!v.accountName) e.accountName = 'Enter the account name.';
      if (!/^\d{10}$/.test(v.accountNumber)) e.accountNumber = 'Enter the 10-digit account number.';
    }
    if (Object.keys(e).length) fail(400, 'Please fix the highlighted fields.', { fields: e });
    run("INSERT INTO platform_settings(key,value) VALUES('bank',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(v));
    audit(user, any ? `Updated bank account for school payments: ${v.bankName}, ${v.accountName}, ending ${v.accountNumber.slice(-4)}` : 'Removed the bank account for school payments', null);
    return { ok: true, bank: getBank() };
  });

  // School Admin: send the transfer receipt for an invoice
  route('POST', '/api/billing/invoices/:id/receipt', ['admin'], async ({ user, params, body }) => {
    const inv = ownInvoice(user, params.id);
    if (inv.status === 'Paid') fail(400, 'This invoice is already paid.');
    if (!bankReady()) fail(400, 'Bank transfer is not set up yet. Please contact SIS support.');
    const e = {}, payer = str(body.payer, 100), sentOn = str(body.sentOn, 10), note = str(body.note, 300);
    if (!payer) e.payer = 'Enter the name on the account that sent the money.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(sentOn) || sentOn > today()) e.sentOn = 'Choose the day you made the transfer.';
    const file = typeof body.receipt === 'string' && body.receipt.startsWith('data:') ? storage.saveDataUrl(body.receipt, 'receipts') : null;
    if (!file) e.receipt = 'Upload a photo, screenshot or PDF of the receipt (under 3 MB).';
    if (Object.keys(e).length) fail(400, 'Please fix the highlighted fields.', { fields: e });
    const old = pendingReceipt(inv.id);
    const reference = `BANK-${inv.id}-${crypto.randomBytes(4).toString('hex')}`, s = school(inv.school_id);
    tx(() => {
      if (old) run("UPDATE payments SET status='Replaced' WHERE reference=?", old.reference); // a newer receipt replaces one still waiting
      run("INSERT INTO payments(reference,invoice_id,school_id,amount,provider,status,created,receipt,payer,sent_on,note) VALUES(?,?,?,?,'Bank transfer','Pending',?,?,?,?,?)",
        reference, inv.id, inv.school_id, inv.amount, nowIso(), file, payer, sentOn, note || null);
    });
    audit(user, `Sent a bank transfer receipt for invoice ${inv.id} (${naira(inv.amount)}, from ${payer}, ${sentOn})`);
    const msg = `Hello,\n\n${s.name} has sent a bank transfer receipt.\n\nInvoice: ${inv.id} (${inv.term})\nAmount due: ${naira(inv.amount)}\nSent from: ${payer}\nTransfer date: ${fmtDate(sentOn)}${note ? `\nNote: ${note}` : ''}\n\nCheck that the money is in your bank account, then confirm or reject it on the Billing page:\n${PUBLIC_URL}/#billing`;
    await Promise.all(superEmails().map(to => sendMessage('email', to, `Payment to confirm: ${s.name}, ${naira(inv.amount)}`, msg)));
    return { ok: true, reference };
  });

  // Super Admin (any school) or School Admin (own school): open a receipt
  route('GET', '/api/billing/receipts/:ref', ['super', 'admin'], ({ user, params }) => {
    const p = one('SELECT * FROM payments WHERE reference=?', decodeURIComponent(String(params.ref)));
    if (!p || !p.receipt || (user.role !== 'super' && p.school_id !== user.school_id)) fail(404, 'Receipt not found.');
    const file = storage.receiptFile(p.receipt) || fail(404, 'Receipt not found.');
    const ext = file.split('.').pop();
    return { __download: { path: file, name: `receipt-${p.invoice_id}.${ext}`, type: storage.MIME[ext] } };
  });

  // Super Admin: receipts waiting to be checked
  route('GET', '/api/super/receipts', SUPER, () => ({
    rows: all(`SELECT p.reference, p.invoice_id, p.school_id, p.amount, p.payer, p.sent_on, p.note, p.created, s.name school, i.term, i.amount due_amount, i.status invoice_status
      FROM payments p JOIN schools s ON s.id=p.school_id JOIN invoices i ON i.id=p.invoice_id
      WHERE p.provider='Bank transfer' AND p.status='Pending' ORDER BY p.created`)
  }));
  const pendingByRef = ref => {
    const p = one('SELECT * FROM payments WHERE reference=?', decodeURIComponent(String(ref)));
    if (!p || p.provider !== 'Bank transfer') fail(404, 'Receipt not found.');
    if (p.status !== 'Pending') fail(400, p.status === 'Success' ? 'This payment is already confirmed.' : 'This receipt was already handled.');
    return p;
  };
  // Super Admin: the money is in the bank. Invoice becomes Paid and the school is (re)activated.
  route('POST', '/api/billing/receipts/:ref/confirm', SUPER, async ({ user, params }) => {
    const p = pendingByRef(params.ref), inv = one('SELECT * FROM invoices WHERE id=?', p.invoice_id), s = school(p.school_id);
    run("UPDATE payments SET status='Success', paid_at=?, channel='transfer', reviewed_by=?, reviewed_at=? WHERE reference=?", nowIso(), user.email, nowIso(), p.reference);
    if (inv.status !== 'Paid') markPaid(inv, 'Bank transfer', p.reference, user);
    const active = school(p.school_id).status === 'Active' ? '\n\nYour school is active and everyone can sign in as usual.' : '';
    const body = `Hello,\n\nWe have received your payment of ${naira(inv.amount)} for invoice ${inv.id} (${inv.term}). Thank you.${active}\n\nYou can see the paid invoice on the Billing page:\n${PUBLIC_URL}/#billing`;
    if (!inv.upgrade_to) await Promise.all(adminEmails(p.school_id).map(to => sendMessage('email', to, `Payment received: invoice ${inv.id}`, body))); // upgrades get their own "now on plan" email
    return { ok: true, school: s.name, invoiceId: inv.id, status: school(p.school_id).status };
  });
  // Super Admin: the money did not arrive (or the receipt is wrong). The school sees the reason and can send another.
  route('POST', '/api/billing/receipts/:ref/reject', SUPER, async ({ user, params, body }) => {
    const p = pendingByRef(params.ref), reason = str(body.reason, 300);
    if (!reason) fail(400, 'Tell the school why, so they can fix it.', { fields: { reason: 'Enter a reason.' } });
    const inv = one('SELECT * FROM invoices WHERE id=?', p.invoice_id), s = school(p.school_id);
    run("UPDATE payments SET status='Rejected', reason=?, reviewed_by=?, reviewed_at=? WHERE reference=?", reason, user.email, nowIso(), p.reference);
    audit(user, `Rejected bank transfer receipt for invoice ${inv.id} from ${s.name}: ${reason}`, p.school_id);
    const msg = `Hello,\n\nWe could not confirm your bank transfer for invoice ${inv.id} (${naira(inv.amount)}).\n\nReason: ${reason}\n\nPlease check and send the receipt again from the Billing page, or reply through SIS support if you need help:\n${PUBLIC_URL}/#billing`;
    await Promise.all(adminEmails(p.school_id).map(to => sendMessage('email', to, `Payment not confirmed: invoice ${inv.id}`, msg)));
    return { ok: true };
  });

  // School Admin: pay an invoice (bank details, or Paystack checkout when a key is set)
  route('POST', '/api/billing/invoices/:id/pay', ['admin'], async ({ user, params }) => {
    const inv = ownInvoice(user, params.id);
    if (inv.status === 'Paid') fail(400, 'This invoice is already paid.');
    if (paystackKey() && !cardAllowed(inv.amount)) {
      if (bankReady()) return { bank: getBank(), cardOff: true };
      fail(400, 'This invoice is too large to pay by card. Please pay by bank transfer; contact SIS support for the account details.');
    }
    if (!paystackKey()) {
      if (bankReady()) return { bank: getBank() };
      if (DEV_MODE) return { simulate: true };
      fail(503, 'Payment details are not set up yet. Please contact SIS support.');
    }
    const reference = `SIS-${inv.id}-${crypto.randomBytes(6).toString('hex')}`;
    run("INSERT INTO payments(reference,invoice_id,school_id,amount,provider,status,created) VALUES(?,?,?,?,'Paystack','Pending',?)", reference, inv.id, inv.school_id, inv.amount, nowIso());
    try {
      const data = await paystack('POST', '/transaction/initialize', {
        email: user.email, amount: inv.amount * 100, currency: 'NGN', reference,
        channels: ['card'], // card only on Paystack; bank transfers go to the SIS account with a receipt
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
    if (!DEV_MODE || paystackKey() || bankReady()) fail(404, 'Not found.');
    const inv = ownInvoice(user, params.id);
    if (inv.status === 'Paid') fail(400, 'This invoice is already paid.');
    const reference = `DEV-${inv.id}-${crypto.randomBytes(4).toString('hex')}`;
    run("INSERT INTO payments(reference,invoice_id,school_id,amount,provider,status,created,paid_at,channel) VALUES(?,?,?,?,'Simulated','Success',?,?,'dev')", reference, inv.id, inv.school_id, inv.amount, nowIso(), nowIso());
    markPaid(inv, 'Simulated (dev mode)', reference, user);
    return { ok: true, paid: true, invoiceId: inv.id };
  });

  return { runDaily, autoInvoice, dropUpgradeRequest, planChangedEmail, upgradeQuote, handleWebhook, superBundle, adminBundle, schoolAlert, getSettings, buildInvoice, markPaid, addDays, pricing, volumePct, trialEndFor, DEFAULT_SETTINGS };
};
