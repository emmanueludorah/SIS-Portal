import React, { useEffect, useState } from 'react';
import { Copy, RefreshCw, Search } from 'lucide-react';
import { api } from '../lib/api';
import { fmtWhen, plural } from '../lib/format';
import { AlertBox, Button, Chip, ConfirmModal, EmptyBox, Modal, Skeleton, StatCard, inputCls } from '../components/ui';
import { WhatsAppButton } from './ParentLinksModal';

// School side of the parent app: send each family its private link (WhatsApp, copy or email) and see who has alerts on
export function ParentAppModal({ open, onClose, onToast }) {
  const [d, setD] = useState(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [resetFor, setResetFor] = useState(null);
  const [emailAsk, setEmailAsk] = useState(false);

  const load = () => api('GET', '/api/family-links').then(setD).catch(e => onToast(e.message));
  useEffect(() => { if (open) { setD(null); setQ(''); load(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const kidsText = f => f.children.map(c => `${c.firstName} (${c.cls})`).join(', ');
  const status = f => (f.devices ? ['Achieved', `Alerts on · ${plural(f.devices, 'phone')}`] : f.link?.opened ? ['Answered', 'Opened'] : f.link ? ['Needs marking', 'Sent'] : ['Withdrawn', 'Not sent']);

  // opened before the request, while the tap still counts, so phones don't block the new window
  const whatsapp = async f => {
    const win = window.open('', '_blank');
    try {
      const r = await api('POST', '/api/family-links/link', { phone: f.phone, via: 'whatsapp' });
      if (win) win.location.href = r.whatsapp; else window.location.href = r.whatsapp;
      onToast(`WhatsApp opened for ${f.name || 'the parent'}. Tap send in WhatsApp.`);
      load();
    } catch (e) { if (win) win.close(); onToast(e.message); }
  };
  const copy = async f => {
    try {
      const r = await api('POST', '/api/family-links/link', { phone: f.phone, via: 'copy' });
      try { await navigator.clipboard.writeText(r.url); onToast('Link copied. Paste it in a message to the parent.'); } catch { window.prompt('Copy this link:', r.url); }
      load();
    } catch (e) { onToast(e.message); }
  };
  const reset = async () => {
    setBusy(true);
    try {
      const r = await api('POST', '/api/family-links/reset', { phone: resetFor.phone });
      try { await navigator.clipboard.writeText(r.url); } catch { /* shown below */ }
      onToast('New link made and copied. The old link and its alerts have stopped.');
      setResetFor(null); load();
    } catch (e) { onToast(e.message); } finally { setBusy(false); }
  };
  const emailAll = async () => {
    setBusy(true);
    try {
      const r = await api('POST', '/api/family-links/email-all', { onlyNew: true });
      onToast(r.sent ? `Emailed ${plural(r.sent, 'family', 'families')}.${r.noEmail ? ` ${plural(r.noEmail, 'family', 'families')} have no email: use WhatsApp for them.` : ''}` : 'No new families with an email address.');
      setEmailAsk(false); load();
    } catch (e) { onToast(e.message); } finally { setBusy(false); }
  };

  const term = q.trim().toLowerCase();
  const list = !d ? [] : d.families.filter(f => !term || f.name.toLowerCase().includes(term) || f.phone.includes(term.replace(/\s/g, '')) || f.children.some(c => c.name.toLowerCase().includes(term) || c.cls.toLowerCase().includes(term)));
  const emailable = d ? d.families.filter(f => !f.link && f.email).length : 0;

  return (
    <Modal open={open} onClose={onClose} title="Parent app" maxWidth="max-w-240">
      {!d ? <Skeleton rows={6} /> : (
        <div className="flex flex-col gap-5">
          <p className="text-[14px] text-[#4A5C73]">
            Each family gets one private link for all their children. Parents open it on their phone, add it to the Home Screen and turn on alerts.
            Alerts on the app are free: when a parent&rsquo;s phone gets the alert, no SMS is sent. Parents can also see results and the school calendar, and set up safe pick-up.
          </p>
          <div className="grid grid-cols-3 gap-3">
            <StatCard label="Families" value={d.counts.families} />
            <StatCard label="Link sent" value={d.counts.sent} />
            <StatCard label="Alerts on" value={d.counts.installed} />
          </div>
          {d.noPhone > 0 ? (
            <AlertBox kind="warn" label={null} title={`${plural(d.noPhone, 'student')} ${d.noPhone === 1 ? 'has' : 'have'} no valid parent phone number`}>
              Their parents can&rsquo;t get the app yet. Add the number on the student&rsquo;s profile, or send a parent profile link.
            </AlertBox>
          ) : null}

          <div className="flex gap-3 flex-wrap items-center">
            <div className="relative flex-1 min-w-55">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#4A5C73]" aria-hidden="true" />
              <input className={inputCls(false)} style={{ paddingLeft: 36 }} placeholder="Search parent, child, class or phone" value={q} onChange={e => setQ(e.target.value)} aria-label="Search families" />
            </div>
            <Button variant="secondary" disabled={!emailable || busy} onClick={() => setEmailAsk(true)}>Email link to {emailable} new {emailable === 1 ? 'family' : 'families'}</Button>
          </div>

          {!list.length ? <EmptyBox title={d.families.length ? 'No family matches your search' : 'No families yet'} msg={d.families.length ? '' : 'Families appear once students have a parent phone number.'} /> : (
            <ul className="flex flex-col gap-2.5">
              {list.map(f => {
                const [kind, label] = status(f);
                return (
                  <li key={f.phone} className="border border-sis-border rounded-xl p-3 flex items-center gap-3 flex-wrap">
                    <div className="flex-1 min-w-50">
                      <div className="flex items-center gap-2 flex-wrap"><b className="text-[14px]">{f.name || 'Parent'}</b><span className="text-[12px] text-[#4A5C73]">{f.phone}</span></div>
                      <div className="text-[13px] text-[#4A5C73]">{kidsText(f)}</div>
                      <div className="mt-1 flex items-center gap-2 flex-wrap">
                        <Chip label={label} kindOverride={kind} />
                        {f.link?.lastSeen ? <span className="text-[12px] text-[#4A5C73]">Last opened {fmtWhen(f.link.lastSeen)}</span> : null}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <WhatsAppButton s={{ guardian: f.name }} ok busy={busy} onClick={() => whatsapp(f)} />
                      <Button variant="secondary" size="sm" onClick={() => copy(f)} aria-label={`Copy the app link for ${f.name || 'this parent'}`}><Copy size={15} aria-hidden="true" /> Copy</Button>
                      {f.link ? <Button variant="ghost" size="sm" onClick={() => setResetFor(f)} aria-label="Make a new link"><RefreshCw size={15} aria-hidden="true" /> New link</Button> : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      <ConfirmModal
        open={!!resetFor}
        title="Make a new link for this family?"
        msg={resetFor ? `Use this if ${resetFor.name || 'the parent'} lost their phone or the link was shared. The old link stops working and its alerts stop. Send the new link to the parent.` : ''}
        label="Make new link"
        busy={busy}
        onCancel={() => setResetFor(null)}
        onConfirm={reset}
      />
      <ConfirmModal
        open={emailAsk}
        title={`Email the app link to ${plural(emailable, 'family', 'families')}?`}
        msg="Each family gets its own private link by email. Families already sent a link are skipped."
        label="Send emails"
        busy={busy}
        onCancel={() => setEmailAsk(false)}
        onConfirm={emailAll}
      />
    </Modal>
  );
}
