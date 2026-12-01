import React, { useEffect, useState } from 'react';
import { Copy, Check, FileText, Upload } from 'lucide-react';
import { api, enc, ApiError } from '../lib/api';
import { fmtDay, fmtStamp, naira } from '../lib/format';
import { AlertBox, Button, Card, DataTable, EmptyBox, Field, Modal, Skeleton, inputCls } from './ui';

/*
 * Bank transfer payments.
 *   School Admin: Pay now -> SIS bank details -> upload the transfer receipt.
 *   Super Admin: payments to confirm -> open the receipt -> confirm (invoice Paid) or reject with a reason.
 */

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// Photos are shrunk on the phone (max 1600px) so they upload quickly; PDFs are sent as they are (max 3 MB)
function readReceipt(file) {
  return new Promise((resolve, reject) => {
    if (!file) return reject(new Error('Choose a file.'));
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    if (!isPdf && !/^image\//.test(file.type)) return reject(new Error('Use a photo, screenshot or PDF.'));
    if (isPdf && file.size > 3 * 1024 * 1024) return reject(new Error('This PDF is over 3 MB. Take a screenshot of it instead.'));
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read this file.'));
    reader.onload = () => {
      if (isPdf) return resolve({ data: String(reader.result).replace(/^data:[^;]*;/, 'data:application/pdf;'), name: file.name, pdf: true });
      const img = new Image();
      img.onerror = () => reject(new Error('This photo could not be opened. Try a screenshot instead.'));
      img.onload = () => {
        const scale = Math.min(1600 / img.width, 1600 / img.height, 1);
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * scale));
        c.height = Math.max(1, Math.round(img.height * scale));
        const g = c.getContext('2d');
        g.fillStyle = '#fff';
        g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);
        resolve({ data: c.toDataURL('image/jpeg', 0.85), name: file.name, pdf: false });
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function CopyRow({ label, value, big }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); } catch { window.prompt(`Copy the ${label.toLowerCase()}:`, value); }
    setDone(true);
    setTimeout(() => setDone(false), 1500);
  };
  return (
    <div className="flex items-center justify-between gap-3 py-2.5 border-b border-sis-border last:border-0">
      <div className="min-w-0">
        <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#4A5C73]">{label}</div>
        <div className={`${big ? 'text-[22px] tracking-[0.06em]' : 'text-[15px]'} font-bold text-sis-navy break-words`}>{value}</div>
      </div>
      <button type="button" onClick={copy} aria-label={`Copy ${label.toLowerCase()}`}
        className="flex-none inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-sis-border text-[13px] font-semibold text-sis-navy hover:bg-sis-tint cursor-pointer">
        {done ? <Check size={15} className="text-sis-blue" /> : <Copy size={15} />}{done ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

/* School Admin: bank details, then send the receipt */
export function BankPayModal({ inv, bank, paystackEnabled, cardRoom, onPayOnline, onClose, onSent, onToast }) {
  const [step, setStep] = useState(1);
  const [f, setF] = useState({ payer: '', sentOn: todayIso(), note: '' });
  const [file, setFile] = useState(null);
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (inv) { setStep(1); setFile(null); setErrs({}); setF({ payer: '', sentOn: todayIso(), note: '' }); } }, [inv]);
  if (!inv || !bank) return null;

  const pick = async e => {
    const fl = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!fl) return;
    try { setFile(await readReceipt(fl)); setErrs(x => ({ ...x, receipt: '' })); }
    catch (err) { setErrs(x => ({ ...x, receipt: err.message })); }
  };
  const send = async () => {
    const e = {};
    if (!file) e.receipt = 'Upload the receipt.';
    if (!f.payer.trim()) e.payer = 'Enter the name on the account that sent the money.';
    if (!f.sentOn) e.sentOn = 'Choose the day you made the transfer.';
    setErrs(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      await api('POST', `/api/billing/invoices/${enc(inv.id)}/receipt`, { receipt: file.data, payer: f.payer.trim(), sentOn: f.sentOn, note: f.note.trim() });
      onSent(inv);
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrs(err.fields);
      onToast(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={!!inv} onClose={busy ? () => {} : onClose} title={step === 1 ? `Pay invoice ${inv.id}` : 'Send your receipt'} maxWidth="max-w-130">
      {step === 1 ? (
        <div className="flex flex-col gap-4">
          <div className="rounded-xl bg-sis-tint px-4 py-3 flex items-end justify-between gap-3">
            <div>
              <div className="text-[12px] font-semibold text-[#4A5C73]">Amount to pay</div>
              <div className="text-[28px] font-extrabold text-sis-navy leading-8">{naira(inv.amount)}</div>
            </div>
            <div className="text-right text-[12px] text-[#4A5C73]">{inv.term}<br />Due {fmtDay(inv.due)}</div>
          </div>
          <div>
            <p className="text-[14px] text-[#0B2545] mb-1">Transfer the exact amount to this account:</p>
            <div className="rounded-xl border border-sis-border px-4">
              <CopyRow label="Account number" value={bank.accountNumber} big />
              <CopyRow label="Bank" value={bank.bankName} />
              <CopyRow label="Account name" value={bank.accountName} />
              <CopyRow label="Transfer note (narration)" value={inv.id} />
            </div>
          </div>
          {bank.instructions ? <p className="text-[13px] text-[#4A5C73] whitespace-pre-line">{bank.instructions}</p> : null}
          <p className="text-[13px] text-[#4A5C73]">Put <b>{inv.id}</b> in the transfer note so we can match your payment quickly.</p>
          <div className="flex flex-wrap gap-2 justify-end">
            <Button onClick={() => setStep(2)}>I&rsquo;ve made the transfer</Button>
          </div>
          {/* card only when Paystack is on and this invoice fits in what is left of the card limit */}
          {paystackEnabled && (cardRoom == null || inv.amount <= cardRoom) ? (
            <div className="rounded-xl border border-sis-border px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[14px] font-bold text-sis-navy">Prefer to pay by card?</div>
                <div className="text-[12px] text-[#4A5C73]">Visa, Mastercard or Verve, secured by Paystack. Confirmed instantly, no receipt needed.</div>
              </div>
              <Button variant="secondary" onClick={() => onPayOnline(inv)}>Pay with card</Button>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <Field label="Receipt" id="rc-file" error={errs.receipt} help="A screenshot or photo from your bank app, or a PDF.">
            <label htmlFor="rc-file" className={`flex items-center gap-3 rounded-xl border-2 border-dashed px-4 py-4 cursor-pointer ${errs.receipt ? 'border-[#B91C1C]' : 'border-sis-border hover:border-sis-blue'}`}>
              {file && !file.pdf ? <img src={file.data} alt="" className="w-14 h-14 rounded-lg object-cover flex-none" />
                : file ? <FileText size={28} className="text-sis-blue flex-none" /> : <Upload size={24} className="text-sis-blue flex-none" />}
              <span className="text-[14px] font-semibold text-sis-navy min-w-0 break-words">{file ? file.name : 'Choose or take a photo of the receipt'}</span>
              {file ? <span className="ml-auto text-[12px] text-sis-blue font-semibold flex-none">Change</span> : null}
            </label>
            <input id="rc-file" type="file" accept="image/*,application/pdf" className="sr-only" onChange={pick} />
          </Field>
          <Field label="Name on the account that sent the money" id="rc-payer" error={errs.payer}>
            <input id="rc-payer" className={inputCls(errs.payer)} value={f.payer} maxLength={100} onChange={e => setF({ ...f, payer: e.target.value })} placeholder="e.g. Greenfield Schools Ltd" />
          </Field>
          <Field label="Transfer date" id="rc-date" error={errs.sentOn}>
            <input id="rc-date" type="date" max={todayIso()} className={inputCls(errs.sentOn)} value={f.sentOn} onChange={e => setF({ ...f, sentOn: e.target.value })} />
          </Field>
          <Field label="Note (optional)" id="rc-note" error={errs.note}>
            <textarea id="rc-note" rows={2} className={inputCls(errs.note)} value={f.note} maxLength={300} onChange={e => setF({ ...f, note: e.target.value })} placeholder="Anything we should know, e.g. paid in two transfers" />
          </Field>
          <div className="flex flex-wrap gap-2 justify-between">
            <Button variant="ghost" disabled={busy} onClick={() => setStep(1)}>Back to bank details</Button>
            <Button disabled={busy} onClick={send}>{busy ? 'Sending…' : 'Send receipt'}</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

/* Shows a stored receipt (only signed-in staff can open it) */
export function ReceiptView({ reference }) {
  const [st, setSt] = useState({ url: '', pdf: false, error: '' });
  useEffect(() => {
    if (!reference) return undefined;
    let off = false, href = '';
    setSt({ url: '', pdf: false, error: '' });
    fetch(`/api/billing/receipts/${enc(reference)}`, { credentials: 'same-origin' })
      .then(async r => {
        if (!r.ok) throw new Error('Could not open the receipt.');
        const b = await r.blob();
        href = URL.createObjectURL(b);
        if (!off) setSt({ url: href, pdf: b.type === 'application/pdf', error: '' });
      })
      .catch(e => { if (!off) setSt({ url: '', pdf: false, error: e.message }); });
    return () => { off = true; if (href) URL.revokeObjectURL(href); };
  }, [reference]);
  if (st.error) return <p className="text-[13px] text-[#B91C1C]">{st.error}</p>;
  if (!st.url) return <Skeleton rows={3} />;
  return st.pdf ? (
    <a href={st.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 h-11 px-4 rounded-xl border border-sis-border text-[14px] font-semibold text-sis-navy hover:bg-sis-tint w-fit">
      <FileText size={18} className="text-sis-blue" />Open the PDF receipt
    </a>
  ) : (
    <a href={st.url} target="_blank" rel="noreferrer" title="Open full size">
      <img src={st.url} alt="Transfer receipt" className="w-full max-h-[55vh] object-contain rounded-xl border border-sis-border bg-[#F6F8FA]" />
    </a>
  );
}

/* Super Admin: receipts waiting to be checked */
export function PaymentsToConfirmCard({ refreshKey, onReload, onToast }) {
  const [rows, setRows] = useState(null);
  const [open, setOpen] = useState(null);
  const [reject, setReject] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const load = async () => {
    try { setRows((await api('GET', '/api/super/receipts')).rows); } catch (e) { onToast(e.message); setRows([]); }
  };
  useEffect(() => { load(); }, [refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => { if (!busy) { setOpen(null); setReject(false); setReason(''); } };
  const act = async kind => {
    if (kind === 'reject' && !reason.trim()) return onToast('Enter a reason so the school knows what to fix.');
    setBusy(true);
    try {
      if (kind === 'confirm') {
        const r = await api('POST', `/api/billing/receipts/${enc(open.reference)}/confirm`);
        onToast(`${r.invoiceId} is paid. ${r.school} is ${r.status === 'Active' ? 'active' : r.status.toLowerCase()} and has been emailed.`);
      } else {
        await api('POST', `/api/billing/receipts/${enc(open.reference)}/reject`, { reason: reason.trim() });
        onToast(`Receipt rejected. ${open.school} has been emailed the reason.`);
      }
      setOpen(null); setReject(false); setReason('');
      await onReload();
      await load();
    } catch (e) {
      onToast(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title={rows && rows.length ? `Payments to confirm (${rows.length})` : 'Payments to confirm'}>
      {!rows ? <Skeleton rows={2} /> : !rows.length ? (
        <EmptyBox title="Nothing to confirm" msg="When a school sends a transfer receipt, it appears here and you get an email." />
      ) : (
        <DataTable heads={['School', 'Invoice', { label: 'Amount', num: true }, 'Sent from', 'Transfer date', 'Actions']}
          empty={<EmptyBox title="Nothing to confirm" msg="When a school sends a transfer receipt, it appears here and you get an email." />}>
          {rows.map(r => (
            <tr key={r.reference}>
              <td>{r.school}</td>
              <td>{r.invoice_id}<span className="block text-[11px] text-[#4A5C73]">{r.term}</span></td>
              <td className="text-center">{naira(r.due_amount)}</td>
              <td>{r.payer}</td>
              <td>{fmtDay(r.sent_on)}<span className="block text-[11px] text-[#4A5C73]">Sent {fmtStamp(r.created)}</span></td>
              <td><Button size="sm" onClick={() => setOpen(r)}>Check</Button></td>
            </tr>
          ))}
        </DataTable>
      )}
      <Modal open={!!open} onClose={close} title={open ? `${open.school} · ${open.invoice_id}` : ''} maxWidth="max-w-150">
        {open ? (
          <div className="flex flex-col gap-4">
            <ReceiptView reference={open.reference} />
            <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-x-6 gap-y-1 text-[14px]">
              <span><strong>Amount due:</strong> {naira(open.due_amount)}</span>
              <span><strong>Term:</strong> {open.term}</span>
              <span><strong>Sent from:</strong> {open.payer}</span>
              <span><strong>Transfer date:</strong> {fmtDay(open.sent_on)}</span>
              {open.note ? <span className="col-span-2 max-sm:col-span-1"><strong>Note:</strong> {open.note}</span> : null}
            </div>
            <AlertBox kind="warn" label="Check first" title="Is the money in your bank account?">
              Open your bank app and find {naira(open.due_amount)} from {open.payer} before you confirm. Screenshots can be faked.
            </AlertBox>
            {reject ? (
              <Field label="Why are you rejecting it? The school will see this." id="rj-reason">
                <textarea id="rj-reason" rows={3} className={inputCls(false)} value={reason} maxLength={300} autoFocus
                  onChange={e => setReason(e.target.value)} placeholder="e.g. We have not received this transfer yet. Please check with your bank." />
              </Field>
            ) : null}
            <div className="flex flex-wrap gap-2 justify-end">
              {reject ? (
                <>
                  <Button variant="ghost" disabled={busy} onClick={() => setReject(false)}>Back</Button>
                  <Button variant="danger" disabled={busy} onClick={() => act('reject')}>{busy ? 'Sending…' : 'Reject and tell the school'}</Button>
                </>
              ) : (
                <>
                  <Button variant="secondary" disabled={busy} onClick={() => setReject(true)}>Reject</Button>
                  <Button disabled={busy} onClick={() => act('confirm')}>{busy ? 'Confirming…' : 'Money received: confirm'}</Button>
                </>
              )}
            </div>
          </div>
        ) : null}
      </Modal>
    </Card>
  );
}

/* Super Admin: the account schools pay into */
export function BankAccountCard({ bank, onReload, onToast }) {
  const [f, setF] = useState(() => ({ bankName: '', accountName: '', accountNumber: '', instructions: '', ...(bank || {}) }));
  const [errs, setErrs] = useState({});
  const [saving, setSaving] = useState(false);
  const ready = bank && bank.bankName && bank.accountName && bank.accountNumber;
  const save = async () => {
    setSaving(true); setErrs({});
    try {
      await api('PUT', '/api/billing/bank', f);
      await onReload();
      onToast(f.accountNumber ? 'Bank account saved. Schools see it when they click Pay now.' : 'Bank account removed.');
    } catch (e) {
      setErrs(e.fields || {});
      onToast(e.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Card title="Bank account for school payments">
      {!ready ? (
        <AlertBox kind="warn" title="Add your bank account">
          Schools can&rsquo;t pay until this is filled in. They see these details when they click Pay now.
        </AlertBox>
      ) : null}
      <div className="grid grid-cols-3 max-md:grid-cols-1 gap-4">
        <Field label="Bank" id="bk-name" error={errs.bankName}>
          <input id="bk-name" className={inputCls(errs.bankName)} value={f.bankName} maxLength={60} onChange={e => setF({ ...f, bankName: e.target.value })} placeholder="e.g. GTBank" />
        </Field>
        <Field label="Account name" id="bk-acct" error={errs.accountName}>
          <input id="bk-acct" className={inputCls(errs.accountName)} value={f.accountName} maxLength={100} onChange={e => setF({ ...f, accountName: e.target.value })} />
        </Field>
        <Field label="Account number" id="bk-num" error={errs.accountNumber}>
          <input id="bk-num" inputMode="numeric" className={inputCls(errs.accountNumber)} value={f.accountNumber} maxLength={10}
            onChange={e => setF({ ...f, accountNumber: e.target.value.replace(/\D/g, '') })} placeholder="10 digits" />
        </Field>
      </div>
      <Field label="Extra instructions (optional)" id="bk-ins" help="Shown under the bank details, e.g. who to call if a transfer fails.">
        <textarea id="bk-ins" rows={2} className={inputCls(false)} value={f.instructions} maxLength={300} onChange={e => setF({ ...f, instructions: e.target.value })} />
      </Field>
      <div><Button onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save bank account'}</Button></div>
    </Card>
  );
}

export const receiptStatus = p => (p.provider !== 'Bank transfer' ? null
  : p.status === 'Pending' ? 'Checking' : p.status === 'Success' ? 'Paid' : p.status);

