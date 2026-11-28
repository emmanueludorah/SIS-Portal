import React, { useEffect, useMemo, useState } from 'react';
import { api, downloadCsv } from '../lib/api';
import { fmtStamp, plural } from '../lib/format';
import { AlertBox, Button, Chip, DataTable, Field, Modal, Skeleton, StatCard, Switch, inputCls } from '../components/ui';

const CHANNELS = [['sms', 'SMS'], ['email', 'Email'], ['both', 'SMS and email'], ['none', 'Just create links (to share on WhatsApp)']];
const FILTERS = ['Missing details', 'Link sent, waiting', 'Completed by parent', 'All students'];

const statusOf = s =>
  s.link?.submitted || s.completedAt ? ['Completed', 'Published'] : s.link?.opened ? ['Opened', 'Info'] : s.link ? ['Sent', 'Pending'] : ['Not sent', 'Draft'];

export function ParentLinksModal({ open, onClose, classes, onReload, onToast }) {
  const [d, setD] = useState(null);
  const [cls, setCls] = useState('');
  const [onlyIncomplete, setOnlyIncomplete] = useState(true);
  const [skipRecent, setSkipRecent] = useState(true);
  const [channel, setChannel] = useState('sms');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [filter, setFilter] = useState(FILTERS[0]);
  const [q, setQ] = useState('');
  const [openUpd, setOpenUpd] = useState(null);

  const load = async () => {
    try { setD(await api('GET', '/api/profile-links')); } catch (e) { onToast(e.message); }
  };
  useEffect(() => { if (open) { setResult(null); load(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const recentCut = Date.now() - 7 * 86400000;
  const targets = useMemo(() => (d ? d.students.filter(s =>
    (!cls || s.cls === cls) && (!onlyIncomplete || !s.complete) &&
    !(skipRecent && s.link && !s.link.submitted && Date.parse(s.link.created) > recentCut)) : []), [d, cls, onlyIncomplete, skipRecent]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(() => {
    if (!d) return [];
    const term = q.trim().toLowerCase();
    return d.students.filter(s =>
      (filter === 'All students' || (filter === 'Missing details' ? !s.complete : filter === 'Completed by parent' ? !!(s.completedAt || s.link?.submitted) : s.link && !s.link.submitted)) &&
      (!term || s.name.toLowerCase().includes(term) || s.id.toLowerCase().includes(term) || s.cls.toLowerCase().includes(term)));
  }, [d, filter, q]);

  const send = async (body, label) => {
    setBusy(true);
    try {
      const r = await api('POST', '/api/profile-links/send', body);
      setResult(r);
      await load();
      await onReload();
      onToast(label || `${plural(r.created, 'link')} created${r.sms ? `, ${r.sms} SMS` : ''}${r.email ? `, ${r.email} email${r.email === 1 ? '' : 's'}` : ''}.`);
      return r;
    } catch (e) {
      onToast(e.message);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const copyLink = async s => {
    const r = await send({ ids: [s.id], channel: 'none', onlyIncomplete: false }, 'New link created and copied. The previous link for this student no longer works.');
    if (r && r.links[0]) {
      try { await navigator.clipboard.writeText(r.links[0].url); } catch { window.prompt('Copy this link:', r.links[0].url); }
    }
  };

  const linksCsv = r => downloadCsv('parent-profile-links.csv', [['Admission No', 'Student', 'Class', 'Parent', 'Parent phone', 'Link']].concat(r.links.map(l => [l.id, l.name, l.cls, l.guardian, l.phone, l.url])));

  return (
    <Modal open={open} onClose={onClose} title="Parent profile links" maxWidth="max-w-240">
      {!d ? <Skeleton rows={6} /> : (
        <div className="flex flex-col gap-5">
          <p className="text-[14px] text-[#4B5A6D]">
            Each parent gets a private link. They open it on their phone, see their child&rsquo;s name and class already filled in, and add the photo and missing details. Links work for {d.linkDays} days.
          </p>
          <div className="grid grid-cols-4 max-md:grid-cols-2 gap-3">
            <StatCard label="Active students" value={d.counts.total} />
            <StatCard label="Missing details" value={d.counts.incomplete} />
            <StatCard label="Links waiting" value={d.counts.sent} sub="Sent, not completed" />
            <StatCard label="Completed by parents" value={d.counts.byParents} />
          </div>

          <div className="border border-sis-border rounded-xl p-4 flex flex-col gap-4">
            <strong className="text-sis-navy">Send links</strong>
            <div className="grid grid-cols-2 max-md:grid-cols-1 gap-4">
              <Field label="Class" id="pl-cls">
                <select id="pl-cls" className={inputCls(false)} value={cls} onChange={e => setCls(e.target.value)}>
                  <option value="">All classes</option>
                  {classes.map(c => <option key={c}>{c}</option>)}
                </select>
              </Field>
              <Field label="Send by" id="pl-ch">
                <select id="pl-ch" className={inputCls(false)} value={channel} onChange={e => setChannel(e.target.value)}>
                  {CHANNELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </Field>
            </div>
            <div className="flex flex-col gap-2.5">
              <Switch label="Only students with missing details" checked={onlyIncomplete} onChange={setOnlyIncomplete} />
              <Switch label="Skip parents who got a link in the last 7 days" checked={skipRecent} onChange={setSkipRecent} />
            </div>
            <div className="flex items-center gap-3 flex-wrap">
              <Button disabled={busy || !targets.length} onClick={() => send({ cls, onlyIncomplete, skipRecentDays: skipRecent ? 7 : 0, channel })}>
                {busy ? 'Sending…' : targets.length ? `${channel === 'none' ? 'Create' : 'Send'} ${plural(targets.length, 'link')}` : 'Nobody to send to'}
              </Button>
              {channel === 'none' ? <span className="text-[13px] text-[#4B5A6D]">You&rsquo;ll get a spreadsheet of links to paste into WhatsApp.</span> : null}
            </div>
            {result ? (
              <AlertBox kind={result.skipped.length ? 'warn' : 'ok'} title={`${plural(result.created, 'link')} created`}>
                <div className="flex flex-col gap-2">
                  <span>
                    {result.sms ? `${result.sms} sent by SMS. ` : ''}{result.email ? `${result.email} sent by email. ` : ''}
                    {result.skipped.length ? `${plural(result.skipped.length, 'student')} skipped${result.skipped.length <= 5 ? ': ' + result.skipped.map(x => `${x.name} (${x.reason.toLowerCase()})`).join('; ') : ' (mostly missing or invalid parent phone numbers)'}.` : ''}
                  </span>
                  {result.links.length ? <div><Button size="sm" variant="secondary" onClick={() => linksCsv(result)}>Download links (CSV) for WhatsApp</Button></div> : null}
                </div>
              </AlertBox>
            ) : null}
          </div>

          <div className="flex flex-col gap-3">
            <div className="flex gap-3 flex-wrap items-end">
              <Field label="Show" id="pl-f">
                <select id="pl-f" className={inputCls(false)} value={filter} onChange={e => setFilter(e.target.value)}>
                  {FILTERS.map(x => <option key={x}>{x}</option>)}
                </select>
              </Field>
              <Field label="Search" id="pl-q">
                <input id="pl-q" className={inputCls(false)} placeholder="Name, admission no or class" value={q} onChange={e => setQ(e.target.value)} />
              </Field>
            </div>
            <div className="max-h-90 overflow-y-auto">
              <DataTable heads={['Student', 'Class', 'Missing', 'Link', '']}>
                {shown.slice(0, 200).map(s => {
                  const [label, kind] = statusOf(s);
                  return (
                    <tr key={s.id}>
                      <td><strong>{s.name}</strong><div className="text-[12px] text-[#4B5A6D]">{s.guardian || 'No parent name'} · {s.phone || 'no phone'}</div></td>
                      <td>{s.cls}</td>
                      <td className="text-[12px] max-w-60">{s.missing.length ? s.missing.join(', ') : <span className="text-[#166534]">Complete</span>}</td>
                      <td>
                        <Chip label={label} kindOverride={kind} />
                        {s.link ? <div className="text-[11px] text-[#4B5A6D] mt-1">{fmtStamp(s.link.submitted || s.link.opened || s.link.created)}{s.link.via ? ` · ${s.link.via}` : ''}</div> : null}
                      </td>
                      <td><Button size="sm" variant="ghost" disabled={busy} onClick={() => copyLink(s)}>Copy link</Button></td>
                    </tr>
                  );
                })}
              </DataTable>
            </div>
            {shown.length > 200 ? <p className="text-[12px] text-[#4B5A6D]">Showing 200 of {shown.length}. Use search or choose a class to narrow down.</p> : null}
          </div>

          {d.updates.length ? (
            <div className="flex flex-col gap-2">
              <strong className="text-sis-navy">Recent updates from parents</strong>
              {d.updates.map(u => (
                <div key={u.id} className="border border-sis-border rounded-xl p-3 text-[13px]">
                  <div className="flex justify-between gap-3 flex-wrap">
                    <span><strong>{u.name}</strong> · {u.cls} · {plural(u.changes.length, 'change')}</span>
                    <span className="flex items-center gap-2 text-[#4B5A6D]">
                      {fmtStamp(u.at)}
                      <Button size="sm" variant="ghost" onClick={() => setOpenUpd(openUpd === u.id ? null : u.id)}>{openUpd === u.id ? 'Hide' : 'Details'}</Button>
                    </span>
                  </div>
                  {u.note ? <div className="mt-2 bg-[#FFF7E6] border border-[#F5D9A8] rounded-lg px-3 py-2"><strong>Note from parent:</strong> {u.note}</div> : null}
                  {openUpd === u.id ? (
                    <ul className="mt-2 flex flex-col gap-1">
                      {u.changes.map(c => (
                        <li key={c.field}><span className="text-[#4B5A6D]">{c.field}:</span> {c.from ? <><s className="text-[#94A3B8]">{c.from}</s> → </> : null}<strong>{c.to || '(empty)'}</strong></li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      )}
    </Modal>
  );
}
