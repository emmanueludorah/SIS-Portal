import React, { useEffect, useRef, useState } from 'react';
import { api, enc } from '../lib/api';
import { fmtDay, fmtStamp, naira, plural } from '../lib/format';
import { AlertBox, Button, Card, Chip, ConfirmModal, DataTable, EmptyBox, Field, Modal, PageHead, Skeleton, StatCard, inputCls } from '../components/ui';

/* Start an online payment. Paystack: redirect to checkout. Dev mode without Paystack: ask to simulate. */
async function startPayment(inv, { onSimulate, onToast }) {
  try {
    const r = await api('POST', `/api/billing/invoices/${enc(inv.id)}/pay`);
    if (r.url) window.location.href = r.url;
    else if (r.simulate) onSimulate(inv);
  } catch (e) {
    onToast(e.message);
  }
}

export function BillingBanner({ alert, onOpenBilling }) {
  if (!alert) return null;
  return (
    <div className="mb-4">
      <AlertBox kind={alert.level === 'bad' ? 'bad' : 'warn'} title={alert.title}>
        <div className="flex flex-wrap items-center gap-3 justify-between">
          <span>{alert.message}</span>
          {onOpenBilling ? (
            <Button size="sm" onClick={onOpenBilling}>
              Pay {naira(alert.amount)}
            </Button>
          ) : null}
        </div>
      </AlertBox>
    </div>
  );
}

export function InvoiceModal({ invoiceId, onClose, onToast }) {
  const [d, setD] = useState(null);
  const cb = useRef({ onClose, onToast });
  cb.current = { onClose, onToast };
  useEffect(() => {
    if (!invoiceId) return;
    let off = false;
    setD(null);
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
            <span><strong>Due:</strong> {fmtDay(inv.due)}</span>
            <span className="flex items-center gap-2"><strong>Status:</strong> <Chip label={inv.status} /></span>
            {inv.paid_at ? <span><strong>Paid:</strong> {fmtStamp(inv.paid_at)} ({inv.paid_via})</span> : null}
          </div>
          <DataTable heads={['Item', { label: 'Students', num: true }, { label: 'Price each', num: true }, { label: 'Amount', num: true }]}>
            {d.lines.map(l => (
              <tr key={l.label}>
                <td>{l.label}</td>
                <td className="text-center">{l.qty ?? '—'}</td>
                <td className="text-center">{l.unit ? naira(l.unit) : '—'}</td>
                <td className="text-center">{naira(l.amount)}</td>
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
              <p className="text-[13px] text-[#4B5A6D] mb-2">These students joined after last term's invoice was made, so they are billed here for that term.</p>
              <p className="text-[13px]">{d.carried.map(s => `${s.name} (${s.id})`).join(', ')}</p>
            </div>
          ) : null}
          {d.payments.length ? (
            <div>
              <strong className="block mb-2">Payment attempts</strong>
              <DataTable heads={['Reference', 'Method', 'Status', 'Date']}>
                {d.payments.map(p => (
                  <tr key={p.reference}>
                    <td className="text-[12px]">{p.reference}</td>
                    <td>{p.provider}{p.channel ? ` · ${p.channel}` : ''}</td>
                    <td><Chip label={p.status === 'Success' ? 'Paid' : p.status} /></td>
                    <td>{fmtStamp(p.paid_at || p.created)}</td>
                  </tr>
                ))}
              </DataTable>
            </div>
          ) : null}
        </div>
      )}
    </Modal>
  );
}

export function SchoolBilling({ data, onReload, onToast }) {
  const [viewId, setViewId] = useState(null);
  const [simulate, setSimulate] = useState(null);
  const [busy, setBusy] = useState(false);
  const invs = data.invoices || [];
  const unpaid = invs.filter(i => i.status !== 'Paid');
  const outstanding = unpaid.reduce((a, i) => a + i.amount, 0);
  const next = [...unpaid].sort((a, b) => (a.due < b.due ? -1 : 1))[0];
  const canPay = data.paystackEnabled || data.devPayments;
  const s = data.billingSettings || {};

  const pay = inv => startPayment(inv, { onSimulate: setSimulate, onToast });

  return (
    <>
      <PageHead title="Billing" sub={`${data.school?.name || 'Your school'} · ${data.school?.plan || ''} plan`} />

      {data.billingLocked ? (
        <AlertBox kind="bad" title="Your school's access is paused">
          An SIS invoice is unpaid past its grace period, so teachers and students cannot sign in for now. Pay the invoice below and access is restored automatically as soon as the payment is confirmed.
        </AlertBox>
      ) : (
        <BillingBanner alert={data.billingAlert} />
      )}

      <div className="grid grid-cols-3 max-md:grid-cols-1 gap-4">
        <StatCard label="Outstanding" value={naira(outstanding)} sub={plural(unpaid.length, 'unpaid invoice')} />
        <StatCard label="Next due" value={next ? fmtDay(next.due) : '—'} sub={next ? `${next.id} · ${naira(next.amount)}` : 'Nothing to pay'} />
        <StatCard label="Paid" value={naira(invs.filter(i => i.status === 'Paid').reduce((a, i) => a + i.amount, 0))} sub="All time" />
      </div>

      <Card title="Invoices">
        <DataTable
          heads={['Invoice', 'Term', { label: 'Students', num: true }, { label: 'Amount', num: true }, 'Due', 'Status', 'Actions']}
          empty={<EmptyBox title="No invoices yet" msg="Invoices appear here at the start of each term." />}
        >
          {invs.map(i => (
            <tr key={i.id}>
              <td>{i.id}</td>
              <td>{i.term}</td>
              <td className="text-center">{i.students ?? '—'}{i.carried ? <span className="block text-[11px] text-[#4B5A6D]">incl. {i.carried} late</span> : null}</td>
              <td className="text-center">{naira(i.amount)}</td>
              <td>{fmtDay(i.due)}</td>
              <td><Chip label={i.status} /></td>
              <td>
                <div className="flex gap-2">
                  {i.status !== 'Paid' ? (
                    <Button size="sm" disabled={!canPay} onClick={() => pay(i)}>Pay now</Button>
                  ) : null}
                  <Button variant="ghost" size="sm" onClick={() => setViewId(i.id)}>View</Button>
                </div>
              </td>
            </tr>
          ))}
        </DataTable>
        {!canPay && unpaid.length ? (
          <p className="text-[13px] text-[#4B5A6D]">Online payment is not available yet. Please pay by bank transfer and send proof of payment to SIS support.</p>
        ) : null}
      </Card>

      <Card title="How billing works">
        <ul className="list-disc pl-5 text-[14px] flex flex-col gap-1.5">
          <li>Your school is billed once per term: your plan price for each active student.</li>
          <li>Students added after a term's invoice is made are added to the next term's invoice as late additions.</li>
          <li>Reminders are emailed before and after the due date.</li>
          <li>
            {s.graceAction === 'suspend'
              ? `If an invoice is still unpaid ${plural(s.graceDays ?? 7, 'day')} after the due date, access for teachers and students is paused until it is paid.`
              : 'Unpaid invoices show a warning on your dashboard until they are paid.'}
          </li>
          <li>Payments are processed securely by Paystack (card, bank transfer or USSD).</li>
        </ul>
      </Card>

      <InvoiceModal invoiceId={viewId} onClose={() => setViewId(null)} onToast={onToast} />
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

export function BillingSettingsCard({ settings, paystackEnabled, onReload, onToast }) {
  const [f, setF] = useState(() => ({ ...settings, reminders: settings.reminders.join(', ') }));
  const [errs, setErrs] = useState({});
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));

  const save = async () => {
    setSaving(true);
    setErrs({});
    try {
      const reminders = String(f.reminders).split(/[,\s]+/).filter(Boolean).map(Number);
      await api('PUT', '/api/billing/settings', { dueDays: +f.dueDays, graceDays: +f.graceDays, reminders, graceAction: f.graceAction });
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
      <p className="text-[13px] text-[#4B5A6D]">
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
      {f.graceAction === 'suspend' ? (
        <p className="text-[13px] text-[#4B5A6D]">
          Suspended schools' teachers and students cannot sign in. School Admins can still sign in to pay, and access comes back automatically once the payment is confirmed.
        </p>
      ) : null}
      <p className="text-[13px]">
        Online payments: <Chip label={paystackEnabled ? 'Active' : 'Not set up'} kindOverride={paystackEnabled ? 'Active' : 'No'} />
        {!paystackEnabled ? <span className="text-[#4B5A6D]"> Set PAYSTACK_SECRET_KEY on the server to accept payments.</span> : null}
      </p>
      <div>
        <Button onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save billing settings'}</Button>
      </div>
    </Card>
  );
}
