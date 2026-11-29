import React, { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { fmtWhen, plural } from '../lib/format';
import { AlertBox, Button, Card, Chip, ConfirmModal, DataTable, EmptyBox, Field, Modal, PageHead, Skeleton, StatCard, inputCls } from '../components/ui';

const AUDIENCES = [['all', 'Everyone'], ['admin', 'School admins'], ['staff', 'School admins and teachers'], ['teacher', 'Teachers'], ['student', 'Students']];

// Shrink a screenshot in the browser before upload
function shrinkImage(file) {
  return new Promise((resolve, reject) => {
    if (!/^image\//.test(file.type)) return reject(new Error('Attach an image (screenshot or photo).'));
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read this file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Could not read this image.'));
      img.onload = () => {
        const scale = Math.min(1600 / img.width, 1600 / img.height, 1);
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.85));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function AttachButton({ value, onChange, onToast }) {
  const ref = useRef(null);
  return (
    <div className="flex items-center gap-3 flex-wrap">
      <input ref={ref} type="file" accept="image/*" className="hidden" onChange={async e => {
        const f = e.target.files[0];
        e.target.value = '';
        if (!f) return;
        try { onChange(await shrinkImage(f)); } catch (er) { onToast(er.message); }
      }} />
      <Button variant="secondary" size="sm" onClick={() => ref.current.click()}>{value ? 'Change screenshot' : 'Attach a screenshot'}</Button>
      {value ? (
        <span className="flex items-center gap-2">
          <img src={value} alt="Attached screenshot" className="h-10 w-14 object-cover rounded border border-sis-border" />
          <Button variant="dangerSoft" size="sm" onClick={() => onChange('')}>Remove</Button>
        </span>
      ) : <span className="text-[12px] text-[#4A5C73]">Optional</span>}
    </div>
  );
}

/* Conversation for one support message (used by school admins and the Super Admin) */
function Thread({ id, side, onClose, onChanged, onToast }) {
  const [d, setD] = useState(null);
  const [text, setText] = useState('');
  const [att, setAtt] = useState('');
  const [busy, setBusy] = useState(false);
  const endRef = useRef(null);

  const load = async () => {
    try { setD(await api('GET', `/api/support/${id}`)); } catch (e) { onToast(e.message); onClose(); }
  };
  useEffect(() => { if (id) { setD(null); setText(''); setAtt(''); load(); } }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (endRef.current) endRef.current.scrollIntoView({ block: 'end' }); }, [d]);

  const send = async () => {
    setBusy(true);
    try {
      await api('POST', `/api/support/${id}/reply`, { body: text, attachment: att || undefined });
      setText(''); setAtt('');
      await load();
      onChanged();
    } catch (e) { onToast(e.message); } finally { setBusy(false); }
  };
  const setStatus = async status => {
    setBusy(true);
    try {
      await api('POST', `/api/support/${id}/status`, { status });
      await load();
      onChanged();
      onToast(status === 'Resolved' ? 'Marked as resolved.' : 'Reopened.');
    } catch (e) { onToast(e.message); } finally { setBusy(false); }
  };

  const t = d?.ticket;
  return (
    <Modal open={!!id} onClose={onClose} title={t ? t.subject : 'Support'} maxWidth="max-w-200">
      {!d ? <Skeleton rows={4} /> : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-x-4 gap-y-1 items-center text-[13px] text-[#4A5C73]">
            <Chip label={t.status} />
            <span>{t.category}</span>
            {side === 'support' ? <span>{t.school} · {t.by} ({t.byEmail})</span> : null}
            <span>Started {fmtWhen(t.created)}</span>
          </div>
          <div className="flex flex-col gap-3 max-h-[50vh] overflow-y-auto pr-1">
            {d.messages.map(m => {
              const mine = m.side === side;
              return (
                <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[85%] rounded-2xl px-4 py-3 text-[14px] ${mine ? 'bg-sis-blue text-white rounded-br-sm' : 'bg-sis-bg border border-sis-border rounded-bl-sm'}`}>
                    <div className={`text-[11px] font-semibold mb-1 ${mine ? 'text-white/85' : 'text-[#4A5C73]'}`}>{mine ? 'You' : m.author} · {fmtWhen(m.created)}</div>
                    <div className="whitespace-pre-line wrap-break-words">{m.body}</div>
                    {m.attachment ? (
                      <a href={m.attachment} target="_blank" rel="noreferrer" className="block mt-2">
                        <img src={m.attachment} alt="Attached screenshot" className="max-h-48 rounded-lg border border-white/30" />
                      </a>
                    ) : null}
                  </div>
                </div>
              );
            })}
            <div ref={endRef} />
          </div>
          {t.status === 'Resolved' ? (
            <AlertBox kind="info" title="This conversation is resolved">{side === 'school' ? 'Write below to reopen it if you still need help.' : 'A reply reopens it.'}</AlertBox>
          ) : null}
          <Field label="Reply" id="sp-reply">
            <textarea id="sp-reply" rows={3} maxLength={5000} className={inputCls(false)} value={text} onChange={e => setText(e.target.value)} placeholder="Write your reply…" />
          </Field>
          <AttachButton value={att} onChange={setAtt} onToast={onToast} />
          <div className="flex justify-between gap-3 flex-wrap">
            <Button variant="ghost" disabled={busy} onClick={() => setStatus(t.status === 'Resolved' ? 'Open' : 'Resolved')}>
              {t.status === 'Resolved' ? 'Reopen' : 'Mark as resolved'}
            </Button>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={onClose}>Close</Button>
              <Button disabled={busy || text.trim().length < 3} onClick={send}>{busy ? 'Sending…' : 'Send reply'}</Button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

/* ---------------- School Admin ---------------- */
export function SchoolSupport({ data, openTicketId, onClearOpenTicket, onReload, onToast }) {
  const [list, setList] = useState(null);
  const [cats, setCats] = useState([]);
  const [f, setF] = useState({ category: 'Problem / bug', subject: '', body: '', attachment: '' });
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState(null);
  const recentKey = (data?.supportRecent || []).map(x => `${x.id}:${x.at}`).join(',');

  const load = async () => {
    try { const r = await api('GET', '/api/support'); setList(r.tickets); setCats(r.categories); } catch (e) { onToast(e.message); }
  };
  useEffect(() => { load(); }, [data?.supportUnread, recentKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (openTicketId) {
      setOpenId(openTicketId);
      onClearOpenTicket?.();
    }
  }, [openTicketId]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async () => {
    setBusy(true); setErrs({});
    try {
      await api('POST', '/api/support', { ...f, attachment: f.attachment || undefined });
      setF({ category: f.category, subject: '', body: '', attachment: '' });
      await Promise.all([load(), onReload ? onReload() : Promise.resolve()]);
      onToast('Message sent. The SIS team will reply here, and you will get an email.');
    } catch (e) { setErrs(e.fields || {}); onToast(e.message); } finally { setBusy(false); }
  };

  return (
    <>
      <PageHead title="Support" sub="Report a problem or ask the SIS team a question" />
      <Card title="New message">
        <div className="grid grid-cols-[220px_1fr] max-md:grid-cols-1 gap-4">
          <Field label="Type" id="sp-cat">
            <select id="sp-cat" className={inputCls(false)} value={f.category} onChange={e => setF({ ...f, category: e.target.value })}>
              {(cats.length ? cats : ['Problem / bug', 'Billing', 'Question', 'Feature request', 'Other']).map(c => <option key={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Subject" id="sp-sub" error={errs.subject}>
            <input id="sp-sub" maxLength={140} className={inputCls(errs.subject)} value={f.subject} onChange={e => setF({ ...f, subject: e.target.value })} placeholder="e.g. Report cards not printing" />
          </Field>
        </div>
        <Field label="Message" id="sp-body" error={errs.body} help="What happened, on which page, and what you expected. A screenshot helps a lot.">
          <textarea id="sp-body" rows={5} maxLength={5000} className={inputCls(errs.body)} value={f.body} onChange={e => setF({ ...f, body: e.target.value })} />
        </Field>
        <AttachButton value={f.attachment} onChange={v => setF({ ...f, attachment: v })} onToast={onToast} />
        <div><Button onClick={send} disabled={busy}>{busy ? 'Sending…' : 'Send to SIS support'}</Button></div>
      </Card>

      <Card title="Your messages">
        {!list ? <Skeleton rows={3} /> : !list.length ? (
          <EmptyBox title="No messages yet" msg="Messages you send to SIS support appear here with their replies." />
        ) : (
          <DataTable heads={['Subject', 'Type', 'Status', 'Last update', '']}>
            {list.map(t => (
              <tr key={t.id}>
                <td>
                  <span className="flex items-center gap-2">
                    {t.unread ? <span className="w-2 h-2 rounded-full bg-[#DC2626] flex-none" aria-label="New reply" /> : null}
                    <strong>{t.subject}</strong>
                  </span>
                  <div className="text-[12px] text-[#4A5C73] truncate max-w-90">{t.lastFrom === 'support' ? 'SIS Support: ' : 'You: '}{t.preview}</div>
                </td>
                <td>{t.category}</td>
                <td><Chip label={t.unread ? 'New reply' : t.status} kindOverride={t.unread ? 'Info' : undefined} /></td>
                <td>{fmtWhen(t.updated)}</td>
                <td><Button size="sm" variant="secondary" onClick={() => setOpenId(t.id)}>Open</Button></td>
              </tr>
            ))}
          </DataTable>
        )}
      </Card>
      <Thread id={openId} side="school" onClose={() => { setOpenId(null); onReload(); }} onChanged={load} onToast={onToast} />
    </>
  );
}

/* ---------------- Super Admin: support inbox ---------------- */
export function SuperSupport({ data, openTicketId, onClearOpenTicket, onReload, onToast }) {
  const [list, setList] = useState(null);
  const [inquiries, setInquiries] = useState([]);
  const [counts, setCounts] = useState(null);
  const [filter, setFilter] = useState('Open');
  const [openId, setOpenId] = useState(null);
  const recentKey = (data?.supportRecent || []).map(x => `${x.id}:${x.at}`).join(',');

  const load = async (st = filter) => {
    try {
      const apiStatus = st === 'Inquiries' ? 'All' : st;
      const r = await api('GET', `/api/support${apiStatus === 'All' ? '' : `?status=${apiStatus}`}`);
      setList(r.tickets);
      setInquiries(r.inquiries || []);
      setCounts(r.counts);
    } catch (e) { onToast(e.message); }
  };
  useEffect(() => { load(filter); }, [filter, data?.supportUnread, recentKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (openTicketId) {
      setOpenId(openTicketId);
      onClearOpenTicket?.();
    }
  }, [openTicketId]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleInquiry = async row => {
    try {
      await api('POST', `/api/contact/${row.id}/status`, { status: row.status === 'Resolved' ? 'Open' : 'Resolved' });
      await load(filter);
      onToast(row.status === 'Resolved' ? 'Inquiry reopened.' : 'Inquiry marked resolved.');
    } catch (e) { onToast(e.message); }
  };

  return (
    <>
      <PageHead title="Support" sub="Messages from School Admins and website contact inquiries" />
      {counts ? (
        <div className="grid grid-cols-4 max-md:grid-cols-2 gap-4">
          <StatCard label="Waiting for you" value={counts.open} sub="Open" />
          <StatCard label="Answered" value={counts.answered} sub="Waiting for the school" />
          <StatCard label="Resolved" value={counts.resolved} />
          <StatCard label="Contact form" value={counts.inquiries || 0} sub="Open inquiries" />
        </div>
      ) : null}
      <Card>
        <div className="flex gap-2 flex-wrap" role="tablist" aria-label="Filter messages">
          {['Open', 'Answered', 'Resolved', 'All', 'Inquiries'].map(x => (
            <Button key={x} size="sm" variant={filter === x ? 'primary' : 'secondary'} onClick={() => setFilter(x)} aria-pressed={filter === x}>
              {x === 'Inquiries' ? `Website inquiries (${inquiries.length})` : x}
            </Button>
          ))}
        </div>
        {filter === 'Inquiries' ? (
          !inquiries.length ? (
            <EmptyBox title="No contact inquiries yet" msg="Messages submitted from the public landing page Contact form appear here." />
          ) : (
            <DataTable heads={['Sender', 'School & Email', 'Message', 'Status', 'Received', '']}>
              {inquiries.map(q => (
                <tr key={q.id}>
                  <td><strong>{q.name}</strong>{q.phone ? <div className="text-[12px] text-[#4A5C73]">{q.phone}</div> : null}</td>
                  <td><div>{q.school_name || '—'}</div><div className="text-[12px] text-[#4A5C73]">{q.email}</div></td>
                  <td className="max-w-90 whitespace-pre-wrap text-[13px]">{q.message}</td>
                  <td><Chip label={q.status} /></td>
                  <td>{fmtWhen(q.created)}</td>
                  <td>
                    <Button size="sm" variant="secondary" onClick={() => toggleInquiry(q)}>
                      {q.status === 'Resolved' ? 'Reopen' : 'Resolve'}
                    </Button>
                  </td>
                </tr>
              ))}
            </DataTable>
          )
        ) : !list ? <Skeleton rows={4} /> : !list.length ? (
          <EmptyBox title={filter === 'Open' ? 'Nothing waiting for you' : 'No messages'} msg="New messages from School Admins appear here. You also get an email for each one." />
        ) : (
          <DataTable heads={['School', 'Subject', 'Type', 'Status', 'Last update', '']}>
            {list.map(t => (
              <tr key={t.id}>
                <td><strong>{t.school}</strong>{t.priority ? <span className="ml-2 align-middle text-[10px] font-extrabold uppercase tracking-[0.1em] px-1.5 py-0.5 rounded bg-sis-navy text-white">Priority</span> : null}<div className="text-[12px] text-[#4A5C73]">{t.by}</div></td>
                <td>
                  <span className="flex items-center gap-2">
                    {t.unread ? <span className="w-2 h-2 rounded-full bg-[#DC2626] flex-none" aria-label="Unread" /> : null}
                    <span className={t.unread ? 'font-bold' : ''}>{t.subject}</span>
                  </span>
                  <div className="text-[12px] text-[#4A5C73] truncate max-w-80">{t.preview}</div>
                </td>
                <td>{t.category}</td>
                <td><Chip label={t.status} /></td>
                <td>{fmtWhen(t.updated)}<div className="text-[11px] text-[#4A5C73]">{plural(t.messages, 'message')}</div></td>
                <td><Button size="sm" variant="secondary" onClick={() => setOpenId(t.id)}>Open</Button></td>
              </tr>
            ))}
          </DataTable>
        )}
      </Card>
      <Thread id={openId} side="support" onClose={() => { setOpenId(null); onReload(); }} onChanged={() => load()} onToast={onToast} />
    </>
  );
}

/* ---------------- Super Admin: app updates ---------------- */
export function SuperUpdates({ data, onReload, onToast }) {
  const [f, setF] = useState({ title: '', body: '', audience: 'all' });
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState(null);
  const label = a => (AUDIENCES.find(x => x[0] === a) || [a, a])[1];

  const post = async () => {
    setBusy(true); setErrs({});
    try {
      await api('POST', '/api/updates', f);
      setF({ title: '', body: '', audience: f.audience });
      await onReload();
      onToast(`Update posted. ${label(f.audience)} will see a new notification on the bell.`);
    } catch (e) { setErrs(e.fields || {}); onToast(e.message); } finally { setBusy(false); }
  };

  return (
    <>
      <PageHead title="App updates" sub="Tell schools what's new. Each update shows a red badge on their notification bell until they open it." />
      <Card title="Post an update">
        <div className="grid grid-cols-[1fr_260px] max-md:grid-cols-1 gap-4">
          <Field label="Title" id="up-t" error={errs.title}>
            <input id="up-t" maxLength={120} className={inputCls(errs.title)} value={f.title} onChange={e => setF({ ...f, title: e.target.value })} placeholder="e.g. New: print all report cards at once" />
          </Field>
          <Field label="Who sees it" id="up-a">
            <select id="up-a" className={inputCls(false)} value={f.audience} onChange={e => setF({ ...f, audience: e.target.value })}>
              {AUDIENCES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Field>
        </div>
        <Field label="What's new" id="up-b" error={errs.body}>
          <textarea id="up-b" rows={5} maxLength={3000} className={inputCls(errs.body)} value={f.body} onChange={e => setF({ ...f, body: e.target.value })} placeholder="Explain the update in a few short sentences." />
        </Field>
        <div><Button onClick={post} disabled={busy}>{busy ? 'Posting…' : 'Post update'}</Button></div>
      </Card>
      <Card title="Posted updates">
        {!(data.updates || []).length ? <EmptyBox title="No updates yet" msg="Updates you post appear here and on everyone's notification bell." /> : (
          <div className="flex flex-col gap-3">
            {data.updates.map(u => (
              <div key={u.id} className="border border-sis-border rounded-xl p-4 flex flex-col gap-1.5">
                <div className="flex justify-between gap-3 flex-wrap items-start">
                  <strong className="text-[15px]">{u.title}</strong>
                  <span className="flex items-center gap-2">
                    <Chip label={label(u.audience)} kindOverride="Info" />
                    <Button size="sm" variant="dangerSoft" onClick={() => setDel(u)}>Delete</Button>
                  </span>
                </div>
                <p className="text-[14px] text-[#334155] whitespace-pre-line">{u.body}</p>
                <span className="text-[12px] text-[#94A3B8]">{fmtWhen(u.created)}</span>
              </div>
            ))}
          </div>
        )}
      </Card>
      <ConfirmModal
        open={!!del}
        title="Delete this update?"
        msg={del ? `"${del.title}" will disappear from everyone's notifications.` : ''}
        label="Delete"
        tone="danger"
        busy={busy}
        onCancel={() => setDel(null)}
        onConfirm={async () => {
          setBusy(true);
          try { await api('DELETE', `/api/updates/${del.id}`); setDel(null); await onReload(); onToast('Update deleted.'); } catch (e) { onToast(e.message); } finally { setBusy(false); }
        }}
      />
    </>
  );
}
