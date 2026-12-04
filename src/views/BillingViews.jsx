import React, { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { PLAN_LIST } from '../lib/plans';
import { api, enc } from '../lib/api';
import { fmtDay, fmtStamp, naira, plural } from '../lib/format';
import { AlertBox, Button, Card, Chip, ConfirmModal, DataTable, EmptyBox, Field, Modal, PageHead, Skeleton, StatCard, inputCls } from '../components/ui';
import { BankPayModal, ReceiptView, receiptStatus } from '../components/BankPayment';

/* Start a payment. Paystack (only when a key is set): redirect to checkout. Bank transfer: show the bank details.
   Dev mode with neither: ask to simulate. */
async function startPayment(inv, { onSimulate, onBank, onToast }) {
  try {
    const r = await api('POST', `/api/billing/invoices/${enc(inv.id)}/pay`);
    if (r.url) window.location.href = r.url;
    else if (r.bank && onBank) onBank(inv, r.bank);
    else if (r.simulate) onSimulate(inv);
  } catch (e) {
    onToast(e.message);
  }
}

// Whole days from today (local time) to an ISO date (YYYY-MM-DD)
function daysUntil(iso) {
  if (!iso) return null;
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  const now = new Date();
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
}

/* Big promo-style banner for payment reminders and the free trial.
   States: trial (info / warn), payment due soon (warn), overdue (bad). */
// Choose Basic, Standard or Premium.
// Free trial (or trial ended): pick the plan to pay for; it turns on once the payment is confirmed.
// Active school, higher plan: pay the balance (new price - current price) per student first; it turns on once the payment is confirmed.
// Active school, cheaper plan: straight away (the next invoice uses the lower price).
function PlanCard({ data, onReload, onToast, onPay }) {
  const cur = data.school?.plan || 'Standard';
  const students = data.pricing?.students || 0;
  const trialMode = !!data.trial || data.lockReason === 'trial';
  const session = data.pricing?.cycle === 'session';
  const up = data.upgrade;
  const [pick, setPick] = useState(null);
  const [quote, setQuote] = useState(null);
  const [busy, setBusy] = useState(false);
  const rank = n => PLAN_LIST.findIndex(p => p.name === n);
  const firstBill = name => { const c = data.pricing?.plans?.[name]; return c ? (session ? c.perSession : c.perTerm) : 0; };
  const losing = pick && !trialMode && rank(pick.name) < rank(cur)
    ? PLAN_LIST.slice(rank(pick.name) + 1, rank(cur) + 1).flatMap(p => p.features.filter(f => !f.startsWith('Everything')))
    : [];
  const choose = async p => {
    setQuote(null);
    if (!trialMode && rank(p.name) > rank(cur)) {
      try { setQuote(await api('GET', `/api/billing/upgrade-quote?plan=${enc(p.name)}`)); }
      catch (e) { onToast(e.message); return; }
    }
    setPick(p);
  };
  const go = async () => {
    setBusy(true);
    try {
      if (trialMode) {
        const r = await api('POST', '/api/billing/activate', { plan: pick.name });
        setPick(null);
        await onReload();
        onPay(r.invoice);
        return;
      }
      const r = await api('POST', '/api/billing/plan', { plan: pick.name });
      setPick(null);
      await onReload();
      if (r.instant === false && r.invoice) {
        onToast(`Upgrade invoice ${r.invoice.id} created. Pay it to switch to ${pick.name}.`);
        onPay(r.invoice);
      } else onToast(`You're now on the ${pick.name} plan.`);
    } catch (e) { onToast(e.message); } finally { setBusy(false); }
  };
  const cancelUpgrade = async () => {
    setBusy(true);
    try { await api('DELETE', '/api/billing/upgrade'); await onReload(); onToast('Upgrade cancelled. You stay on your current plan.'); }
    catch (e) { onToast(e.message); } finally { setBusy(false); }
  };
  const paidUpgrade = quote && !quote.instant && !quote.trial;
  let msg = '', label = '';
  if (pick && trialMode) {
    msg = students
      ? `Pay ${naira(firstBill(pick.name))} for ${students.toLocaleString('en-NG')} students (${session ? 'whole session' : 'this term'}). Your school starts on ${pick.name} as soon as we confirm your payment.`
      : 'Add or import your students first. Your price is based on the number of active students.';
    label = `Pay for ${pick.name}`;
  } else if (pick && losing.length) {
    msg = `These will stop working straight away: ${losing.join(', ')}. Your data is kept, and comes back if you upgrade again.`;
    label = `Move to ${pick.name}`;
  } else if (pick && paidUpgrade) {
    msg = `You pay the balance between ${quote.from} and ${pick.name}: ${naira(quote.unit)} × ${quote.students.toLocaleString('en-NG')} students = ${naira(quote.lines[0].amount)}${quote.extra ? `, plus ${naira(quote.amount - quote.lines[0].amount)} for later terms you already paid for at the ${quote.from} price` : ''}. ${pick.name} turns on once we confirm your payment. Until then you stay on ${quote.from}.`;
    label = `Get upgrade invoice (${naira(quote.amount)})`;
  } else if (pick) {
    msg = `${pick.name} costs ${naira(pick.price)} per student per term. The change applies straight away and your next invoice uses the new price.`;
    label = `Move to ${pick.name}`;
  }
  return (
    <Card title={trialMode ? 'Choose your plan' : 'Your plan'}>
      {up ? (
        up.checking ? (
          <AlertBox kind="info" label={up.activation ? 'Payment' : 'Upgrade'} title={`We're checking your payment for ${up.plan}`}>
            {up.plan} turns on as soon as we confirm your transfer for {up.id} ({naira(up.amount)}). We&rsquo;ll email you.
          </AlertBox>
        ) : (
          <AlertBox kind="warn" label={up.activation ? 'Payment' : 'Upgrade'} title={up.activation ? `You chose ${up.plan}: waiting for payment` : `Your move to ${up.plan} is waiting for payment`}>
            Pay {naira(up.amount)} (invoice {up.id}) and {up.plan} turns on once we confirm it.{up.activation ? '' : ` Until then you stay on ${cur}.`}
            <span className="flex flex-wrap gap-2 mt-3">
              <Button size="sm" onClick={() => onPay({ id: up.id, amount: up.amount, term: up.term, due: up.due })}>Pay {naira(up.amount)}</Button>
              {up.activation ? null : <Button size="sm" variant="ghost" disabled={busy} onClick={cancelUpgrade}>Cancel upgrade</Button>}
            </span>
          </AlertBox>
        )
      ) : trialMode ? (
        <p className="text-[14px] text-[#0B2545]">
          {data.lockReason === 'trial' ? 'Your free trial has ended. ' : 'Ready to continue after your free trial? '}
          Choose a plan and pay for it. Your school switches to that plan as soon as we confirm your payment.
        </p>
      ) : null}
      <div className="grid grid-cols-3 max-lg:grid-cols-1 gap-4">
        {(trialMode ? PLAN_LIST : [...PLAN_LIST].sort((a, b) => (b.name === cur) - (a.name === cur))).map(p => { // your current plan first
          const on = !trialMode && p.name === cur, higher = rank(p.name) > rank(cur), waiting = up && up.plan === p.name;
          return (
            <div key={p.name} className={`rounded-xl border p-4 flex flex-col gap-3 ${on || waiting ? 'border-sis-blue bg-sis-tint ring-1 ring-sis-blue' : 'border-sis-border bg-white'}`}>
              <div className="flex items-center justify-between gap-2">
                <b className="text-[16px] text-sis-navy">{p.name}</b>
                {on ? <span className="text-[11px] font-extrabold uppercase tracking-[0.1em] text-sis-blue-hover">Your plan</span> : p.popular ? <span className="text-[11px] font-bold text-[#4A5C73]">Most popular</span> : null}
              </div>
              <div>
                <span className="text-[24px] font-extrabold text-sis-navy">{naira(p.price)}</span>
                <span className="text-[12px] text-[#4A5C73]"> per student per term</span>
                {students ? (
                  <div className="text-[12px] text-[#4A5C73]">
                    {trialMode ? `${naira(firstBill(p.name))} ${session ? 'for the session' : 'a term'} for your ${students.toLocaleString('en-NG')} students` : `About ${naira(p.price * students)} a term for ${students.toLocaleString('en-NG')} students, before discounts`}
                  </div>
                ) : null}
              </div>
              <ul className="flex flex-col gap-1.5 flex-1">
                {p.features.map(f => <li key={f} className="flex gap-2 text-[13px] text-[#0B2545]"><Check size={15} className="mt-0.5 flex-none text-sis-blue" />{f}</li>)}
              </ul>
              {on ? null : waiting ? (
                <span className="text-[13px] font-semibold text-[#92400E]">{up.checking ? 'Checking your payment' : 'Waiting for payment'}</span>
              ) : (
                <Button variant={trialMode || higher ? 'primary' : 'secondary'} disabled={up && up.checking} onClick={() => choose(p)}>
                  {trialMode ? `Pay for ${p.name}` : higher ? `Upgrade to ${p.name}` : `Move to ${p.name}`}
                </Button>
              )}
            </div>
          );
        })}
      </div>
      <p className="text-[12px] text-[#4A5C73] mt-3">
        {trialMode
          ? 'Nothing is charged until you choose a plan. After the free trial, access stops until a plan is paid for and confirmed.'
          : `To upgrade, you pay the balance between your plan and the new one for each student (e.g. Standard to Premium: ₦500 each). The new plan turns on once your payment is confirmed. Moving to a cheaper plan applies straight away; your next invoice uses its price.`}
      </p>
      <ConfirmModal
        open={!!pick}
        title={pick ? (trialMode ? `Pay for ${pick.name}?` : `${rank(pick.name) > rank(cur) ? 'Upgrade' : 'Move'} to ${pick.name}?`) : ''}
        msg={msg}
        label={label}
        tone={losing.length ? 'danger' : 'primary'}
        busy={busy || (trialMode && !students)}
        onCancel={() => { setPick(null); setQuote(null); }}
        onConfirm={go}
      />
    </Card>
  );
}

export function BillingBanner({ alert, onOpenBilling }) {
  if (!alert) return null;
  const overdue = alert.level === 'bad';
  const trial = !!alert.trial;
  const calm = alert.level === 'info';
  const left = daysUntil(alert.due);

  let eyebrow, headline;
  if (alert.checking) {
    eyebrow = 'Receipt received';
    headline = alert.title;
  } else if (trial) {
    eyebrow = 'Free trial';
    headline = alert.title;
  } else if (overdue) {
    const late = left === null ? null : -left;
    eyebrow = late > 0 ? `Overdue · ${plural(late, 'day')}` : 'Payment overdue';
    headline = 'Your SIS payment is overdue!';
  } else {
    eyebrow = left > 0 ? `Due in ${plural(left, 'day')}` : 'Due today';
    headline = left > 0 ? `Your SIS payment is due in ${plural(left, 'day')}!` : 'Your SIS payment is due today!';
  }
  const buttonLabel = alert.action || `Pay ${naira(alert.amount)} now`;
  const dueDay = alert.due ? new Date(`${String(alert.due).slice(0, 10)}T00:00:00`) : null;

  return (
    <section
      role={overdue ? 'alert' : 'status'}
      aria-label={`${eyebrow}: ${headline}`}
      className="no-print relative overflow-hidden rounded-3xl mb-5 text-white bg-linear-to-br from-sis-navy via-[#0F3157] to-[#124A6B] shadow-[0_24px_50px_-24px_rgba(11,37,69,0.6)] sis-banner-in"
    >
      {/* background chevrons and glows */}
      <svg aria-hidden="true" className="absolute inset-0 w-full h-full" preserveAspectRatio="none" viewBox="0 0 800 220">
        <path d="M330 -20 L450 110 L330 240 L400 240 L520 110 L400 -20 Z" fill="white" opacity="0.045" />
        <path d="M440 -20 L560 110 L440 240 L510 240 L630 110 L510 -20 Z" fill="white" opacity="0.035" />
        <path d="M550 -20 L670 110 L550 240 L620 240 L740 110 L620 -20 Z" fill="white" opacity="0.025" />
      </svg>
      <div aria-hidden="true" className={`absolute -right-16 -top-24 w-80 h-80 rounded-full blur-3xl ${overdue ? 'bg-sis-danger/35' : calm ? 'bg-sis-blue/30' : 'bg-[#F59E0B]/25'}`} />
      <div aria-hidden="true" className="absolute -left-20 -bottom-28 w-72 h-72 rounded-full bg-sis-azure/15 blur-3xl" />

      <div className="relative grid grid-cols-[1fr_auto] max-md:grid-cols-1 items-center gap-6 px-8 py-7 max-sm:px-5 max-sm:py-6">
        <div className="flex flex-col items-start gap-3 min-w-0">
          <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-[0.12em] ${overdue ? 'bg-sis-danger text-white' : calm ? 'bg-white/12 text-sis-accent' : 'bg-[#FDE68A] text-[#7A4A00]'}`}>
            <span className="relative flex w-2 h-2">
              <span className={`absolute inset-0 rounded-full lp-ping ${overdue ? 'bg-white' : calm ? 'bg-sis-accent' : 'bg-[#B45309]'}`} />
              <span className={`relative w-2 h-2 rounded-full ${overdue ? 'bg-white' : calm ? 'bg-sis-accent' : 'bg-[#B45309]'}`} />
            </span>
            {eyebrow}
          </span>
          <h2 className="text-[32px] max-md:text-[26px] max-sm:text-[22px] leading-[1.15] font-extrabold tracking-[-0.02em] text-white max-w-150 text-balance">
            {headline}
          </h2>
          <p className="text-[15px] max-sm:text-[14px] leading-6 text-white/80 max-w-140">{alert.message}</p>
          <div className="flex flex-wrap items-center gap-3 mt-2">
            {onOpenBilling && !alert.checking ? (
              <button
                type="button"
                onClick={onOpenBilling}
                className={`inline-flex items-center gap-2 h-12 px-6 rounded-xl text-[15px] font-bold text-white transition-all hover:-translate-y-0.5 active:translate-y-0 cursor-pointer ${calm ? 'bg-sis-blue hover:bg-sis-blue-hover shadow-[0_10px_24px_-8px_rgba(15,157,168,0.9)]' : 'bg-sis-danger hover:bg-sis-danger-hover shadow-[0_10px_24px_-8px_rgba(220,38,38,0.9)]'}`}
              >
                {buttonLabel}
                <svg aria-hidden="true" viewBox="0 0 20 20" className="w-4 h-4" fill="currentColor"><path d="M11.3 4.3a1 1 0 0 1 1.4 0l5 5a1 1 0 0 1 0 1.4l-5 5a1 1 0 0 1-1.4-1.4l3.3-3.3H3a1 1 0 1 1 0-2h11.6l-3.3-3.3a1 1 0 0 1 0-1.4z" /></svg>
              </button>
            ) : null}
            {!trial && !alert.checking && alert.due ? (
              <span className="text-[13px] text-white/70">
                Due date: <b className={overdue ? 'text-[#FCA5A5]' : 'text-white'}>{fmtDay(alert.due)}</b>
              </span>
            ) : null}
          </div>
        </div>

        {/* illustration: floating invoice with calendar badge */}
        <div aria-hidden="true" className="relative w-80 h-48 max-md:hidden mr-2">
          <div className="absolute right-2 top-4 w-60 rounded-2xl bg-white/10 border border-white/15 h-40 rotate-[8deg]" />
          <div className="absolute right-6 top-2 w-60 rounded-2xl bg-white text-sis-navy p-4 shadow-[0_24px_40px_-16px_rgba(0,0,0,0.5)] -rotate-[4deg] lp-float" style={{ '--fdur': '6s' }}>
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-bold">{trial ? 'SIS Standard' : alert.invoiceId || 'Invoice'}</span>
              <span className={`text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full ${overdue ? 'bg-[#FEE2E2] text-[#B91C1C]' : trial ? 'bg-sis-tint text-[#0C858E]' : 'bg-[#FEF3C7] text-[#92400E]'}`}>
                {trial ? 'Trial' : alert.checking ? 'Checking' : overdue ? 'Overdue' : 'Due'}
              </span>
            </div>
            <div className="mt-3 flex flex-col gap-1.5">
              <span className="h-2 w-40 rounded bg-[#E6EDF3]" />
              <span className="h-2 w-28 rounded bg-[#E6EDF3]" />
              <span className="h-2 w-34 rounded bg-[#E6EDF3]" />
            </div>
            <div className="mt-4 pt-3 border-t border-[#E6EDF3] flex items-end justify-between">
              <span className="text-[10px] uppercase tracking-wider text-[#6B7C90] font-semibold">{trial ? 'Access' : 'Amount'}</span>
              <span className="text-[20px] font-extrabold tracking-tight">{trial ? 'Free' : naira(alert.amount)}</span>
            </div>
          </div>
          {dueDay && !trial && !alert.checking ? (
            <div className="absolute -left-4 bottom-0 w-20 rounded-xl bg-white text-center overflow-hidden shadow-[0_16px_30px_-12px_rgba(0,0,0,0.55)] rotate-[-8deg] lp-float" style={{ '--fdur': '5s', '--fd': '-2s' }}>
              <div className={`text-[10px] font-bold uppercase tracking-widest text-white py-1 ${overdue ? 'bg-sis-danger' : 'bg-[#D97706]'}`}>
                {dueDay.toLocaleDateString('en-GB', { month: 'short' })}
              </div>
              <div className="text-[28px] font-extrabold text-sis-navy leading-9">{dueDay.getDate()}</div>
              <div className="text-[9px] font-semibold text-[#6B7C90] pb-1.5">{dueDay.toLocaleDateString('en-GB', { weekday: 'short' })}</div>
            </div>
          ) : null}
          <span className="absolute right-0 bottom-6 w-3 h-3 rounded-full bg-sis-accent lp-float" style={{ '--fd': '-1s' }} />
          <span className="absolute left-14 top-0 w-2 h-2 rounded-full bg-white/70 lp-float" style={{ '--fd': '-3s' }} />
        </div>
      </div>
    </section>
  );
}

export function InvoiceModal({ invoiceId, onClose, onToast }) {
  const [d, setD] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const cb = useRef({ onClose, onToast });
  cb.current = { onClose, onToast };
  useEffect(() => {
    if (!invoiceId) return;
    let off = false;
    setD(null);
    setReceipt(null);
    api('GET', `/api/invoices/${enc(invoiceId)}`)
      .then(r => { if (!off) setD(r); })
      .catch(e => { if (!off) { cb.current.onToast(e.message); cb.current.onClose(); } });
    return () => { off = true; };
  }, [invoiceId]);

  const inv = d?.invoice;
  return (
    <Modal open={!!invoiceId} onClose={onClose} title={`Invoice ${invoiceId || ''}`} maxWidth="max-w-160">
      {!d ? (
        <Skeleton rows={4} />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-[14px]">
            <span><strong>Term:</strong> {inv.term}</span>
            <span className={inv.status !== 'Paid' ? 'text-sis-danger font-semibold' : ''}><strong>Due:</strong> {fmtDay(inv.due)}</span>
            <span className="flex items-center gap-2"><strong>Status:</strong> <Chip label={inv.status} /></span>
            {inv.paid_at ? <span><strong>Paid:</strong> {fmtStamp(inv.paid_at)} ({inv.paid_via})</span> : null}
          </div>
          <DataTable heads={['Item', { label: 'Students', num: true }, { label: 'Price each', num: true }, { label: 'Amount', num: true }]}>
            {d.lines.map(l => (
              <tr key={l.label}>
                <td>{l.label}</td>
                <td className="text-center">{l.qty ?? '—'}</td>
                <td className="text-center">{l.unit ? naira(l.unit) : '—'}</td>
                <td className={`text-center ${l.amount < 0 ? 'text-[#166534]' : ''}`}>{l.amount < 0 ? `−${naira(-l.amount)}` : naira(l.amount)}</td>
              </tr>
            ))}
            <tr>
              <td><strong>Total</strong></td>
              <td />
              <td />
              <td className="text-center"><strong>{naira(inv.amount)}</strong></td>
            </tr>
          </DataTable>
          {d.carried.length ? (
            <div>
              <strong className="block mb-1">Late additions carried forward ({d.carried.length})</strong>
              <p className="text-[13px] text-[#4A5C73] mb-2">These students joined after last term's invoice was made, so they are billed here for that term.</p>
              <p className="text-[13px]">{d.carried.map(s => `${s.name} (${s.id})`).join(', ')}</p>
            </div>
          ) : null}
          {d.payments.length ? (
            <div>
              <strong className="block mb-2">Payments</strong>
              <DataTable heads={['Method', 'Status', 'Date', '']}>
                {d.payments.map(p => (
                  <tr key={p.reference}>
                    <td>
                      {p.provider}{p.channel && p.provider !== 'Bank transfer' ? ` · ${p.channel}` : ''}
                      {p.payer ? <span className="block text-[11px] text-[#4A5C73]">From {p.payer}{p.sent_on ? `, ${fmtDay(p.sent_on)}` : ''}</span> : null}
                      {p.reason ? <span className="block text-[12px] text-[#B91C1C]">Not accepted: {p.reason}</span> : null}
                    </td>
                    <td><Chip label={receiptStatus(p) || (p.status === 'Success' ? 'Paid' : p.status)} kindOverride={p.status === 'Pending' ? 'Pending' : p.status === 'Rejected' ? 'Overdue' : undefined} /></td>
                    <td>{fmtStamp(p.paid_at || p.created)}</td>
                    <td>{p.hasReceipt ? <Button variant="ghost" size="sm" onClick={() => setReceipt(p.reference)}>Receipt</Button> : null}</td>
                  </tr>
                ))}
              </DataTable>
              {receipt ? <div className="mt-3"><ReceiptView reference={receipt} /></div> : null}
            </div>
          ) : null}
        </div>
      )}
    </Modal>
  );
}

export function SchoolBilling({ data, onReload, onToast, onOpenSupport }) {
  const [viewId, setViewId] = useState(null);
  const [simulate, setSimulate] = useState(null);
  const [bankInv, setBankInv] = useState(null);
  const [busy, setBusy] = useState(false);
  const invs = data.invoices || [];
  const unpaid = invs.filter(i => i.status !== 'Paid');
  const outstanding = unpaid.reduce((a, i) => a + i.amount, 0);
  const next = [...unpaid].sort((a, b) => (a.due < b.due ? -1 : 1))[0];
  const canPay = data.paystackEnabled || !!data.bank || data.devPayments;
  const s = data.billingSettings || {};

  // Bank transfer first when it is set up; Paystack checkout is offered inside it (or used alone) only when a key is set
  const pay = inv => (data.bank ? setBankInv(inv) : startPayment(inv, { onSimulate: setSimulate, onBank: inv2 => setBankInv(inv2), onToast }));
  const payOnline = inv => { setBankInv(null); startPayment(inv, { onSimulate: setSimulate, onToast }); };

  return (
    <>
      <PageHead title="Billing" sub={`${data.school?.name || 'Your school'} · ${data.school?.plan || ''} plan`} />

      {data.billingLocked ? (
        data.lockReason === 'trial' ? (
          <AlertBox kind="bad" label="Action needed" title="Your free trial has ended">
            Teachers and students cannot sign in until you pay for a plan. All your data is safe. Choose Basic, Standard or Premium below and pay. Your school becomes active on that plan as soon as we confirm your payment.
          </AlertBox>
        ) : data.lockReason === 'manual' ? (
          <AlertBox kind="bad" label="Account suspended" title="Your school's account has been suspended">
            Teachers, students and gate scanners can&rsquo;t sign in for now, and only Billing and Support are open to you. All your data is safe.
            Please message SIS on the <button type="button" onClick={() => onOpenSupport && onOpenSupport()} className="underline font-semibold cursor-pointer">Support</button> page to find out why and how to restore access.
          </AlertBox>
        ) : (
          <AlertBox kind="bad" label="Action needed" title="Your school's access is paused">
            An SIS invoice is unpaid past its grace period, so teachers and students cannot sign in for now. Pay the invoice below and access is restored automatically as soon as the payment is confirmed.
          </AlertBox>
        )
      ) : data.trial ? (
        <TrialCard trial={data.trial} pricing={data.pricing} hasInvoice={unpaid.length > 0} />
      ) : (
        <BillingBanner alert={data.billingAlert} />
      )}

      <div className="grid grid-cols-3 max-md:grid-cols-1 gap-4">
        <StatCard label="Outstanding" tone={outstanding > 0 ? 'danger' : undefined} value={naira(outstanding)} sub={plural(unpaid.length, 'unpaid invoice')} />
        <StatCard label="Next due" tone={next ? 'danger' : undefined} value={next ? fmtDay(next.due) : '—'} sub={next ? `${next.id} · ${naira(next.amount)}` : 'Nothing to pay'} />
        <StatCard label="Paid" value={naira(invs.filter(i => i.status === 'Paid').reduce((a, i) => a + i.amount, 0))} sub="All time" />
      </div>

      {data.billingLocked && data.lockReason !== 'trial' ? null : <div id="plans"><PlanCard data={data} onReload={onReload} onToast={onToast} onPay={pay} /></div>}
      {data.pricing ? <PricingCard pricing={data.pricing} onReload={onReload} onToast={onToast} /> : null}

      <Card title="Invoices">
        <DataTable
          heads={['Invoice', 'Term', { label: 'Students', num: true }, { label: 'Amount', num: true }, 'Due', 'Status', 'Actions']}
          empty={<EmptyBox title="No invoices yet" msg="Invoices appear here at the start of each term." />}
        >
          {invs.map(i => (
            <tr key={i.id}>
              <td>{i.id}</td>
              <td>{i.term}</td>
              <td className="text-center">{i.students ?? '—'}{i.carried ? <span className="block text-[11px] text-[#4A5C73]">incl. {i.carried} late</span> : null}</td>
              <td className="text-center">{naira(i.amount)}</td>
              <td className={i.status !== 'Paid' ? 'text-sis-danger font-semibold' : ''}>{fmtDay(i.due)}</td>
              <td>
                {i.checking ? <Chip label="Checking payment" kindOverride="Pending" /> : <Chip label={i.status} />}
                {i.rejected ? <span className="block text-[12px] text-[#B91C1C] mt-1 max-w-56">Receipt not accepted: {i.rejected}</span> : null}
              </td>
              <td>
                <div className="flex gap-2">
                  {i.status !== 'Paid' && !i.checking ? (
                    <Button size="sm" variant="danger" disabled={!canPay} onClick={() => pay(i)}>{i.rejected ? 'Pay again' : 'Pay now'}</Button>
                  ) : null}
                  <Button variant="ghost" size="sm" onClick={() => setViewId(i.id)}>View</Button>
                </div>
              </td>
            </tr>
          ))}
        </DataTable>
        {!canPay && unpaid.length ? (
          <p className="text-[13px] text-[#4A5C73]">Payment details are not set up yet. Please contact SIS support to pay.</p>
        ) : null}
        {invs.some(i => i.checking) ? (
          <p className="text-[13px] text-[#4A5C73]">We&rsquo;re checking your transfer. You&rsquo;ll get an email once it&rsquo;s confirmed, and your school won&rsquo;t be paused while you wait.</p>
        ) : null}
      </Card>

      <Card title="How billing works">
        <ul className="list-disc pl-5 text-[14px] flex flex-col gap-1.5">
          <li>Your school pays your plan price for each active student, once per term or once per session (with a discount).</li>
          <li>Your invoice is made automatically when your school moves to a new term, and emailed to School Admins.</li>
          <li>Larger schools get a volume discount automatically.</li>
          <li>Students added after a term's invoice is made are added to the next term's invoice as late additions.</li>
          <li>Reminders are emailed before and after the due date.</li>
          <li>
            {s.graceAction === 'suspend'
              ? `If an invoice is still unpaid ${plural(s.graceDays ?? 7, 'day')} after the due date, access for teachers and students is paused until it is paid.`
              : 'Unpaid invoices show a warning on your dashboard until they are paid.'}
          </li>
          <li>
            {data.bank
              ? `Pay by bank transfer: click Pay now, transfer to the account shown, then upload your receipt. We confirm it and email you.${data.paystackEnabled ? ' You can also pay by card.' : ''}`
              : data.paystackEnabled ? 'Payments are processed securely by Paystack (card, bank transfer or USSD).' : 'Contact SIS support for payment details.'}
          </li>
        </ul>
      </Card>

      <InvoiceModal invoiceId={viewId} onClose={() => setViewId(null)} onToast={onToast} />
      <BankPayModal
        inv={bankInv}
        bank={data.bank}
        paystackEnabled={data.paystackEnabled}
        cardRoom={data.cardRoom}
        onPayOnline={payOnline}
        onClose={() => setBankInv(null)}
        onToast={onToast}
        onSent={async inv => {
          setBankInv(null);
          await onReload();
          onToast(`Receipt sent for ${inv.id}. We'll email you once the payment is confirmed.`);
        }}
      />
      <ConfirmModal
        open={!!simulate}
        title="Simulate payment (dev mode)"
        msg={simulate ? `Paystack is not configured on this server. Mark ${simulate.id} (${naira(simulate.amount)}) as paid with a simulated payment? This is only possible in dev mode.` : ''}
        label="Simulate payment"
        busy={busy}
        onCancel={() => setSimulate(null)}
        onConfirm={async () => {
          setBusy(true);
          try {
            await api('POST', `/api/billing/invoices/${enc(simulate.id)}/simulate`);
            setSimulate(null);
            await onReload();
            onToast(`${simulate.id} paid (simulated).`);
          } catch (e) {
            onToast(e.message);
          } finally {
            setBusy(false);
          }
        }}
      />
    </>
  );
}

const describeOffset = n => (n < 0 ? `${-n} day${n === -1 ? '' : 's'} before` : n === 0 ? 'on the due date' : `${n} day${n === 1 ? '' : 's'} after`);

export function BillingSettingsCard({ settings, paystackEnabled, cardCollected, onReload, onToast }) {
  const [f, setF] = useState(() => ({ ...settings, reminders: settings.reminders.join(', '), volumeTiers: (settings.volumeTiers || []).map(t => [String(t[0]), String(t[1])]) }));
  const [errs, setErrs] = useState({});
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));

  const save = async () => {
    setSaving(true);
    setErrs({});
    try {
      const reminders = String(f.reminders).split(/[,\s]+/).filter(Boolean).map(Number);
      await api('PUT', '/api/billing/settings', {
        dueDays: +f.dueDays, graceDays: +f.graceDays, reminders, graceAction: f.graceAction,
        volumeTiers: f.volumeTiers.filter(t => t[0] !== '' && t[1] !== '').map(t => [+t[0], +t[1]]), yearlyDiscount: +f.yearlyDiscount, trialDays: +f.trialDays, cardLimit: f.cardLimit === '' ? '' : +f.cardLimit
      });
      await onReload();
      onToast('Billing settings saved.');
    } catch (e) {
      setErrs(e.fields || {});
      onToast(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card
      title="Billing automation"
      action={
        <Button
          variant="ghost"
          size="sm"
          disabled={running}
          onClick={async () => {
            setRunning(true);
            try {
              const r = await api('POST', '/api/billing/run');
              await onReload();
              const sm = r.summary;
              onToast(`Checked: ${sm.overdue} marked overdue, ${sm.reminders} reminder(s) sent, ${sm.suspended} suspended.`);
            } catch (e) {
              onToast(e.message);
            } finally {
              setRunning(false);
            }
          }}
        >
          Run checks now
        </Button>
      }
    >
      <p className="text-[13px] text-[#4A5C73]">
        These checks run automatically once a day. Invoices become Overdue the day after the due date.
      </p>
      <div className="grid grid-cols-2 max-md:grid-cols-1 gap-4">
        <Field label="Payment due after (days)" id="b-due" error={errs.dueDays} help="For example 14 or 30. Applies to new invoices.">
          <input id="b-due" type="number" min="1" max="90" className={inputCls(errs.dueDays)} value={f.dueDays} onChange={e => set('dueDays', e.target.value)} />
        </Field>
        <Field label="Grace period after due date (days)" id="b-grace" error={errs.graceDays}>
          <input id="b-grace" type="number" min="0" max="60" className={inputCls(errs.graceDays)} value={f.graceDays} onChange={e => set('graceDays', e.target.value)} />
        </Field>
        <Field
          label="Reminder emails (days from due date)"
          id="b-rem"
          error={errs.reminders}
          help={`Negative = before. Now: ${settings.reminders.map(describeOffset).join(', ') || 'no reminders'}.`}
        >
          <input id="b-rem" className={inputCls(errs.reminders)} value={f.reminders} onChange={e => set('reminders', e.target.value)} placeholder="-3, 0, 3" />
        </Field>
        <Field label="When the grace period ends" id="b-act">
          <select id="b-act" className={inputCls(false)} value={f.graceAction} onChange={e => set('graceAction', e.target.value)}>
            <option value="banner">Keep showing a warning banner</option>
            <option value="suspend">Suspend the school until paid</option>
          </select>
        </Field>
      </div>
      <div className="border-t border-sis-border pt-4 flex flex-col gap-3">
        <strong className="text-sis-navy text-[14px]">Discounts</strong>
        <p className="text-[13px] text-[#4A5C73]">Volume discount: the whole invoice gets the % of the highest tier the school reaches.</p>
        {f.volumeTiers.map((t, i) => (
          <div key={i} className="flex items-center gap-2 text-[14px]">
            <span>From</span>
            <div className="w-28"><input aria-label="Students" type="number" min="1" className={inputCls(errs.volumeTiers)} value={t[0]} onChange={e => set('volumeTiers', f.volumeTiers.map((x, j) => (j === i ? [e.target.value, x[1]] : x)))} /></div>
            <span>students:</span>
            <div className="w-20"><input aria-label="Discount percent" type="number" min="0" max="50" className={inputCls(errs.volumeTiers)} value={t[1]} onChange={e => set('volumeTiers', f.volumeTiers.map((x, j) => (j === i ? [x[0], e.target.value] : x)))} /></div>
            <span>% off</span>
            <Button variant="dangerSoft" size="sm" onClick={() => set('volumeTiers', f.volumeTiers.filter((_, j) => j !== i))}>Remove</Button>
          </div>
        ))}
        {errs.volumeTiers ? <p className="text-[13px] text-[#B91C1C]">{errs.volumeTiers}</p> : null}
        {f.volumeTiers.length < 6 ? <div><Button variant="secondary" size="sm" onClick={() => set('volumeTiers', [...f.volumeTiers, ['', '']])}>Add tier</Button></div> : null}
        <div className="grid grid-cols-2 max-md:grid-cols-1 gap-4">
          <Field label="Free trial for new schools (days)" id="b-trial" error={errs.trialDays} help="Access pauses automatically when it ends, until the first payment">
            <input id="b-trial" type="number" min="1" max="90" className={inputCls(errs.trialDays)} value={f.trialDays} onChange={e => set('trialDays', e.target.value)} />
          </Field>
          <Field label="Discount for paying per session (%)" id="b-yr" error={errs.yearlyDiscount} help="Schools choose this on their Billing page">
            <input id="b-yr" type="number" min="0" max="50" className={inputCls(errs.yearlyDiscount)} value={f.yearlyDiscount} onChange={e => set('yearlyDiscount', e.target.value)} />
          </Field>
        </div>
      </div>
      {f.graceAction === 'suspend' ? (
        <p className="text-[13px] text-[#4A5C73]">
          Suspended schools' teachers and students cannot sign in. School Admins can still sign in to pay, and access comes back automatically once the payment is confirmed.
        </p>
      ) : null}
      {paystackEnabled ? (
        <Field label="Card payment limit (₦)" id="b-card" error={errs.cardLimit}
          help={`Card is hidden for any invoice bigger than what's left of this limit; those schools pay by bank transfer. Paystack Starter accounts stop at ₦8,000,000 in total. Set 0 once you're a Registered Business (no limit). Collected by card so far: ₦${Number(cardCollected || 0).toLocaleString('en-NG')}.`}>
          <input id="b-card" type="number" min="0" className={inputCls(errs.cardLimit)} value={f.cardLimit ?? 8000000} onChange={e => set('cardLimit', e.target.value)} />
        </Field>
      ) : null}
      <p className="text-[13px]">
        Card payments (Paystack): <Chip label={paystackEnabled ? 'On' : 'Off'} kindOverride={paystackEnabled ? 'Active' : 'No'} />
        <span className="text-[#4A5C73]">{paystackEnabled ? ' Schools can pay by card or by bank transfer.' : ' Schools pay by bank transfer and upload a receipt. To add card payments later, set PAYSTACK_SECRET_KEY on the server.'}</span>
      </p>
      <div>
        <Button onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save billing settings'}</Button>
      </div>
    </Card>
  );
}

/* School Admin: current price, volume discount, and the choice between paying per term or per session */
function PricingCard({ pricing: p, onReload, onToast }) {
  const [busy, setBusy] = useState(false);
  const choose = async cycle => {
    if (cycle === p.cycle) return;
    setBusy(true);
    try {
      await api('PUT', '/api/billing/cycle', { cycle });
      await onReload();
      onToast(cycle === 'session' ? 'You will be billed once per session from your next invoice.' : 'You will be billed once per term from your next invoice.');
    } catch (e) {
      onToast(e.message);
    } finally {
      setBusy(false);
    }
  };
  const Option = ({ cycle, title, price, sub, badge }) => (
    <button
      type="button"
      disabled={busy}
      onClick={() => choose(cycle)}
      aria-pressed={p.cycle === cycle}
      className={`text-left rounded-xl border-2 p-4 flex flex-col gap-1 transition ${p.cycle === cycle ? 'border-sis-blue bg-sis-tint/50' : 'border-sis-border bg-white hover:border-[#8FD3D9]'}`}
    >
      <span className="flex items-center justify-between gap-2">
        <strong className="text-[14px] text-sis-navy">{title}</strong>
        {p.cycle === cycle ? <Chip label="Current" kindOverride="Active" /> : badge ? <Chip label={badge} kindOverride="Ready" /> : null}
      </span>
      <span className="text-[22px] font-extrabold text-[#0B2545]">{naira(price)}</span>
      <span className="text-[12px] text-[#4A5C73]">{sub}</span>
    </button>
  );
  return (
    <Card title="Your price">
      <p className="text-[14px]">
        <strong>{p.plan}</strong> plan · {naira(p.unit)} per student per term · <strong>{p.students.toLocaleString('en-NG')}</strong> active students
        {p.volumePct ? <> · <span className="text-[#166534] font-semibold">{p.volumePct}% volume discount</span></> : null}
      </p>
      <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-3">
        <Option cycle="term" title="Pay per term" price={p.perTerm} sub="Billed at the start of every term" />
        <Option
          cycle="session"
          title="Pay per session"
          price={p.perSession}
          sub={p.terms > 1 ? `${p.terms} terms in one payment · save ${naira(p.saving)}` : 'Only one term left this session; the discount applies from next session'}
          badge={p.yearlyDiscount && p.terms > 1 ? `Save ${p.yearlyDiscount}%` : null}
        />
      </div>
      <p className="text-[12px] text-[#4A5C73]">
        A change applies from your next invoice.
        {p.nextTier ? ` Reach ${p.nextTier.students.toLocaleString('en-NG')} active students for a ${p.nextTier.pct}% volume discount.` : ''}
      </p>
    </Card>
  );
}

/* School Admin during the free trial: countdown and early activation */
function TrialCard({ trial, pricing, hasInvoice }) {
  const left = trial.daysLeft;
  const pct = Math.max(0, Math.min(100, Math.round(((trial.days - left) / trial.days) * 100)));
  const activate = () => { const el = document.getElementById('plans'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  return (
    <Card title="Free trial">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[28px] font-extrabold text-sis-navy leading-8">{left === 0 ? 'Ends today' : `${left} day${left === 1 ? '' : 's'} left`}</div>
          <div className="text-[13px] text-[#4A5C73] mt-1">Your {trial.days}-day free trial ends on {fmtDay(trial.endsOn)}.</div>
        </div>
        {hasInvoice ? (
          <span className="text-[13px] text-[#4A5C73]">Pay the invoice below to activate your school.</span>
        ) : (
          <Button onClick={activate}>Choose a plan</Button>
        )}
      </div>
      <div className="h-2 rounded-full bg-sis-tint overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Trial used">
        <div className={`h-full ${left <= 7 ? 'bg-[#D97706]' : 'bg-sis-blue'}`} style={{ width: `${pct}%` }} />
      </div>
      <p className="text-[13px] text-[#4A5C73]">
        When the trial ends, access stops for teachers and students until you pay for a plan{pricing?.students ? ` (from ${naira(Math.min(...Object.values(pricing.plans || {}).map(c => (pricing.cycle === 'session' ? c.perSession : c.perTerm))))} for ${pricing.students} students)` : ''}. Your data is kept safe. Choose and pay any time before then to continue without interruption.
      </p>
    </Card>
  );
}
