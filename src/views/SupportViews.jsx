import React, { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { fmtTime, fmtWhen, initials, plural } from '../lib/format';
import { ArrowLeft, Bot, CheckCheck, CheckCircle2, ChevronDown, Lightbulb, MessageSquarePlus, Paperclip, RotateCcw, Search, SendHorizontal, ThumbsUp, X } from 'lucide-react';
import { SisTile } from '../components/SisLogo';
import { Button, Card, Chip, ConfirmModal, EmptyBox, Field, PageHead, Skeleton, inputCls } from '../components/ui';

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

const CATS = ['Problem / bug', 'Billing', 'Question', 'Feature request', 'Other'];
const STATUS_DOT = { Open: 'bg-[#F59E0B]', Answered: 'bg-sis-blue', Resolved: 'bg-[#94A3B8]' };
const isTouch = () => typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
function dayLabel(iso) {
  const d = new Date(iso), now = new Date(), y = new Date(); y.setDate(now.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}
function shortWhen(iso) {
  const d = new Date(iso), now = new Date();
  if (d.toDateString() === now.toDateString()) return fmtTime(d);
  if (now - d < 6 * 864e5) return d.toLocaleDateString('en-NG', { weekday: 'short' });
  return d.toLocaleDateString('en-NG', { day: 'numeric', month: 'short' });
}

function Avatar({ support, bot, name, size = 36 }) {
  if (bot) return <span className="rounded-full bg-[#E8F1FB] text-[#1D6FB8] flex items-center justify-center flex-none" style={{ width: size, height: size }} title="SIS Help Bot"><Bot size={Math.round(size * 0.56)} aria-hidden="true" /></span>;
  if (support) return <SisTile size={size} tile="navy" radius={Math.round(size * 0.32)} title="SIS Support" />;
  return (
    <span className="rounded-full bg-sis-tint text-sis-navy font-bold flex items-center justify-center flex-none" style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }} aria-hidden="true">
      {initials(name || '?')}
    </span>
  );
}

// WhatsApp-style ticks on your own messages: grey = sent, blue = a person on the other side has opened it
function Ticks({ read, size = 14 }) {
  return <CheckCheck size={size} className={read ? 'text-[#1D9BF0]' : 'text-[#9AA7B6]'} aria-label={read ? 'Read' : 'Sent, not read yet'} role="img" />;
}

// Message box with screenshot button; Enter sends on a computer, Shift+Enter for a new line
function Composer({ value, onChange, att, onAtt, onSend, busy, placeholder, minLen = 3, onToast, autoFocus }) {
  const fileRef = useRef(null), taRef = useRef(null);
  useEffect(() => {
    const t = taRef.current; if (!t) return;
    t.style.height = 'auto'; t.style.height = `${Math.min(t.scrollHeight, 160)}px`;
  }, [value]);
  const ready = value.trim().length >= minLen && !busy;
  return (
    <div className="border-t border-sis-border bg-white p-3 max-sm:p-2.5">
      {att ? (
        <div className="mb-2 inline-flex items-center gap-2 rounded-xl border border-sis-border bg-sis-zebra p-1.5 pr-2.5">
          <img src={att} alt="Screenshot to send" className="h-12 w-16 object-cover rounded-lg" />
          <span className="text-[12px] text-[#4A5C73]">Screenshot attached</span>
          <button type="button" onClick={() => onAtt('')} className="ml-1 w-7 h-7 rounded-full hover:bg-white text-[#4A5C73] flex items-center justify-center" aria-label="Remove screenshot"><X size={15} /></button>
        </div>
      ) : null}
      <div className="flex items-end gap-2 rounded-2xl border border-sis-border bg-sis-zebra focus-within:border-sis-blue focus-within:ring-3 focus-within:ring-sis-blue/15 transition-shadow px-2 py-1.5">
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={async e => {
          const f = e.target.files[0]; e.target.value = ''; if (!f) return;
          try { onAtt(await shrinkImage(f)); } catch (er) { onToast(er.message); }
        }} />
        <button type="button" onClick={() => fileRef.current.click()} className="w-10 h-10 rounded-xl text-[#4A5C73] hover:bg-white hover:text-sis-navy flex items-center justify-center flex-none" aria-label="Attach a screenshot"><Paperclip size={19} /></button>
        <textarea
          ref={taRef} rows={1} maxLength={5000} value={value} autoFocus={autoFocus}
          onChange={e => onChange(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !isTouch()) { e.preventDefault(); if (ready) onSend(); } }}
          placeholder={placeholder} aria-label="Message"
          className="flex-1 resize-none bg-transparent border-0 outline-none py-2.5 text-[15px] leading-5.5 text-[#0B2545] placeholder:text-[#8796A8] max-h-40"
        />
        <button type="button" onClick={onSend} disabled={!ready} aria-label="Send"
          className={`w-10 h-10 rounded-xl flex items-center justify-center flex-none transition-all ${ready ? 'bg-sis-blue text-white hover:bg-sis-blue-hover shadow-[0_2px_6px_-3px_rgba(15,157,168,0.4)]' : 'bg-[#E1E7EF] text-[#8796A8]'}`}>
          {busy ? <span className="w-4 h-4 rounded-full border-2 border-white/50 border-t-white animate-spin" /> : <SendHorizontal size={18} />}
        </button>
      </div>
      <div className="mt-1.5 px-1 text-[11px] text-[#8796A8] max-sm:hidden">Enter to send · Shift + Enter for a new line</div>
    </div>
  );
}

/* One conversation, chat style (school admins and the SIS team) */
function ChatPane({ id, side, onBack, onChanged, onToast }) {
  const [d, setD] = useState(null);
  const [text, setText] = useState('');
  const [att, setAtt] = useState('');
  const [busy, setBusy] = useState(false);
  const scrollRef = useRef(null);
  const lastCount = useRef(0);

  const load = async (quiet = false) => {
    try {
      const r = await api('GET', `/api/support/${id}`);
      setD(r);
      if (r.messages.length !== lastCount.current) { lastCount.current = r.messages.length; if (quiet) onChanged(); }
    } catch (e) { if (!quiet) { onToast(e.message); onBack(); } }
  };
  useEffect(() => {
    setD(null); setText(''); setAtt(''); lastCount.current = 0; load();
    const t = setInterval(() => load(true), 15000); // new replies show up without refreshing
    return () => clearInterval(t);
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const el = scrollRef.current; if (el) el.scrollTop = el.scrollHeight; }, [d?.messages?.length]);

  const send = async () => {
    setBusy(true);
    try {
      await api('POST', `/api/support/${id}/reply`, { body: text, attachment: att || undefined });
      setText(''); setAtt(''); await load(); onChanged();
    } catch (e) { onToast(e.message); } finally { setBusy(false); }
  };
  const solved = async () => {
    setBusy(true);
    try {
      await api('POST', `/api/support/${id}/solved`, {});
      await load(); onChanged();
      onToast('Glad that helped! Marked as solved.');
    } catch (e) { onToast(e.message); } finally { setBusy(false); }
  };
  const setStatus = async status => {
    setBusy(true);
    try {
      await api('POST', `/api/support/${id}/status`, { status });
      await load(); onChanged();
      onToast(status === 'Resolved' ? 'Marked as resolved.' : 'Conversation reopened.');
    } catch (e) { onToast(e.message); } finally { setBusy(false); }
  };

  const t = d?.ticket;
  const msgs = d?.messages || [];
  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex items-center gap-3 px-4 py-3 border-b border-sis-border bg-white">
        <button type="button" onClick={onBack} className="lg:hidden w-10 h-10 -ml-2 rounded-xl hover:bg-sis-bg flex items-center justify-center flex-none" aria-label="Back to conversations"><ArrowLeft size={20} /></button>
        {t ? <Avatar support={side === 'school'} name={t.school} size={40} /> : <span className="w-10 h-10 rounded-full bg-sis-bg" />}
        <div className="min-w-0 flex-1">
          <div className="font-bold text-[15px] text-sis-navy truncate">{t ? t.subject : 'Loading…'}</div>
          {t ? (
            <div className="text-[12px] text-[#4A5C73] truncate flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full flex-none ${STATUS_DOT[t.status] || 'bg-[#94A3B8]'}`} aria-hidden="true" />
              {t.status === 'Open' ? (side === 'school' ? 'Waiting for SIS' : 'Waiting for you') : t.status === 'Answered' ? (side === 'school' ? 'SIS replied' : 'Waiting for the school') : 'Resolved'}
              <span aria-hidden="true">·</span>{t.category}
              {side === 'support' ? <><span aria-hidden="true">·</span>{t.school} · {t.by}</> : null}
              {t.priority && side === 'support' ? <span className="ml-1 text-[10px] font-extrabold uppercase tracking-[0.1em] px-1.5 py-0.5 rounded bg-sis-navy text-white">Priority</span> : null}
            </div>
          ) : null}
        </div>
        {t ? (
          <Button size="sm" variant={t.status === 'Resolved' ? 'secondary' : 'ghost'} disabled={busy} onClick={() => setStatus(t.status === 'Resolved' ? 'Open' : 'Resolved')}>
            {t.status === 'Resolved' ? <><RotateCcw size={15} /> Reopen</> : <><CheckCircle2 size={15} /> Resolve</>}
          </Button>
        ) : null}
      </div>

      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto px-4 max-sm:px-3 py-5 bg-[#F6F9FB]" style={{ backgroundImage: 'radial-gradient(rgba(11,37,69,0.045) 1px, transparent 1px)', backgroundSize: '18px 18px' }} aria-live="polite">
        {!d ? <Skeleton rows={4} /> : (
          <div className="flex flex-col gap-1 max-w-190 mx-auto">
            {side === 'support' && t.byEmail ? (
              <div className="self-center mb-3 text-[12px] text-[#4A5C73] bg-white border border-sis-border rounded-full px-3 py-1">{t.by} · {t.byEmail} · started {fmtWhen(t.created)}</div>
            ) : null}
            {msgs.map((m, i) => {
              const prev = msgs[i - 1], next = msgs[i + 1];
              // the bot speaks for SIS: on the school's screen it sits with SIS (left); on the SIS screen it sits on our side (right)
              const right = m.side === side || (m.bot && side === 'support'), own = m.side === side;
              const newDay = !prev || !sameDay(prev.created, m.created);
              const first = newDay || !prev || prev.side !== m.side;
              const last = !next || next.side !== m.side || !sameDay(next.created, m.created);
              const support = m.side === 'support';
              return (
                <React.Fragment key={m.id}>
                  {newDay ? <div className="self-center my-3 text-[11px] font-bold uppercase tracking-[0.1em] text-[#8796A8] bg-white/80 backdrop-blur border border-sis-border rounded-full px-3 py-1">{dayLabel(m.created)}</div> : null}
                  <div className={`flex items-end gap-2 ${right ? 'flex-row-reverse' : ''} ${first ? 'mt-2' : ''}`}>
                    <div className="w-8 flex-none">{(!own && last) ? <Avatar support={support} bot={m.bot} name={m.author} size={32} /> : null}</div>
                    <div className={`flex flex-col max-w-[78%] max-sm:max-w-[85%] ${right ? 'items-end' : 'items-start'}`}>
                      {first && !own ? (
                        <span className={`text-[12px] font-semibold text-[#4A5C73] mb-1 ${right ? 'mr-1' : 'ml-1'} flex items-center gap-1.5`}>
                          {m.bot ? <>SIS Help Bot <span className="text-[10px] font-bold uppercase tracking-[0.08em] px-1.5 py-px rounded bg-[#E8F1FB] text-[#1D6FB8]">Automatic</span></>
                            : support ? (side === 'school' ? 'SIS Support' : m.author) : m.author}
                        </span>
                      ) : null}
                      <div className={`sis-bubble-in px-3.5 py-2.5 text-[14.5px] leading-5.5 whitespace-pre-line wrap-break-word shadow-[0_1px_2px_rgba(11,37,69,0.06)] ${own
                        ? `bg-sis-blue text-white rounded-2xl ${last ? 'rounded-br-md' : ''}`
                        : m.bot
                          ? `bg-[#F3F8FD] text-[#0B2545] border border-[#CFE3F5] rounded-2xl ${last ? (right ? 'rounded-br-md' : 'rounded-bl-md') : ''}`
                          : `bg-white text-[#0B2545] border border-sis-border rounded-2xl ${last ? 'rounded-bl-md' : ''}`}`}>
                        {m.body}
                        {m.attachment ? (
                          <a href={m.attachment} target="_blank" rel="noreferrer" className="block mt-2 -mx-1 -mb-1">
                            <img src={m.attachment} alt="Attached screenshot" className="max-h-60 w-full object-cover rounded-xl" onLoad={() => { const el = scrollRef.current; if (el) el.scrollTop = el.scrollHeight; }} />
                          </a>
                        ) : null}
                      </div>
                      {m.canSolve ? (
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <Button size="sm" onClick={solved} disabled={busy}><ThumbsUp size={15} aria-hidden="true" /> Yes, that solved it</Button>
                          <span className="text-[12px] text-[#4A5C73]">Not solved? Just reply below.</span>
                        </div>
                      ) : null}
                      {last ? <span className={`text-[11px] text-[#8796A8] mt-1 ${right ? 'mr-1' : 'ml-1'} flex items-center gap-1`}>{fmtTime(new Date(m.created))}{own ? <Ticks read={m.read} /> : null}</span> : null}
                    </div>
                  </div>
                </React.Fragment>
              );
            })}
            {t.status === 'Resolved' ? (
              <div className="self-center mt-4 flex items-center gap-2 text-[12px] text-[#4A5C73] bg-white border border-sis-border rounded-full px-3.5 py-1.5">
                <CheckCircle2 size={14} className="text-sis-blue" /> Resolved{side === 'school' ? ' · write below to reopen it' : ' · a reply reopens it'}
              </div>
            ) : null}
          </div>
        )}
      </div>

      <Composer value={text} onChange={setText} att={att} onAtt={setAtt} onSend={send} busy={busy} onToast={onToast}
        placeholder={t && t.status === 'Resolved' ? 'Write to reopen this conversation…' : side === 'school' ? 'Message SIS Support…' : `Reply to ${t ? t.school : 'the school'}…`} />
    </div>
  );
}

// One row in the conversation list
function ConvItem({ t, active, side, onClick }) {
  return (
    <button type="button" onClick={onClick} aria-current={active ? 'true' : undefined}
      className={`w-full text-left flex gap-3 px-4 py-3 border-b border-sis-border/70 transition-colors relative ${active ? 'bg-sis-tint' : 'hover:bg-sis-zebra'}`}>
      {active ? <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r bg-sis-blue" aria-hidden="true" /> : null}
      <span className="relative">
        <Avatar support={side === 'school'} name={t.school} size={42} />
        <span className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-white ${STATUS_DOT[t.status] || 'bg-[#94A3B8]'}`} aria-label={t.status} />
      </span>
      <span className="flex-1 min-w-0">
        <span className="flex items-baseline gap-2">
          <span className={`truncate text-[14px] ${t.unread ? 'font-extrabold text-sis-navy' : 'font-semibold text-[#0B2545]'}`}>{side === 'support' ? t.school : t.subject}</span>
          <span className={`ml-auto text-[11px] flex-none ${t.unread ? 'text-sis-blue font-bold' : 'text-[#8796A8]'}`}>{shortWhen(t.updated)}</span>
        </span>
        {side === 'support' ? <span className="block truncate text-[13px] text-[#0B2545]">{t.subject}</span> : null}
        <span className="flex items-center gap-2 mt-0.5">
          <span className={`truncate text-[13px] flex items-center gap-1 min-w-0 ${t.unread ? 'text-[#0B2545] font-semibold' : 'text-[#4A5C73]'}`}>
            {t.lastFrom === side ? <span className="flex-none flex"><Ticks read={t.lastRead} size={15} /></span> : null}
            <span className="truncate">{t.lastFrom === side ? 'You: ' : ''}{t.preview}</span>
          </span>
          {t.unread ? <span className="ml-auto w-2.5 h-2.5 rounded-full bg-sis-blue flex-none" aria-label="Unread" /> : null}
        </span>
        {t.priority && side === 'support' ? <span className="inline-block mt-1 text-[10px] font-extrabold uppercase tracking-[0.1em] px-1.5 py-0.5 rounded bg-sis-navy text-white">Priority</span> : null}
      </span>
    </button>
  );
}

// While a School Admin writes a new message, show ready-made answers that match it (from the help bot)
function QuickAnswers({ text }) {
  const [answers, setAnswers] = useState([]);
  const [open, setOpen] = useState('');
  useEffect(() => {
    const q = text.trim();
    if (q.length < 6) { setAnswers([]); return undefined; }
    const t = setTimeout(() => {
      api('GET', `/api/support/suggest?q=${encodeURIComponent(q.slice(0, 600))}`).then(r => setAnswers(r.answers || [])).catch(() => setAnswers([]));
    }, 450);
    return () => clearTimeout(t);
  }, [text]);
  if (!answers.length) return null;
  return (
    <div className="rounded-xl border border-[#CFE3F5] bg-[#F3F8FD] p-3 flex flex-col gap-2" aria-live="polite">
      <div className="flex items-center gap-2 text-[13px] font-bold text-[#1D6FB8]"><Lightbulb size={16} aria-hidden="true" /> These might answer your question</div>
      {answers.map(a => (
        <div key={a.id} className="bg-white rounded-lg border border-[#DCE8F3]">
          <button type="button" onClick={() => setOpen(o => (o === a.id ? '' : a.id))} aria-expanded={open === a.id}
            className="w-full text-left flex items-center gap-2 px-3 py-2.5 text-[14px] font-semibold text-sis-navy">
            <span className="flex-1">{a.title}</span>
            <ChevronDown size={16} className={`flex-none transition-transform ${open === a.id ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
          {open === a.id ? <div className="px-3 pb-3 text-[13.5px] leading-5.5 text-[#0B2545] whitespace-pre-line">{a.answer}</div> : null}
        </div>
      ))}
      <p className="text-[12px] text-[#4A5C73] m-0">Still need help? Send your message and the SIS team will reply.</p>
    </div>
  );
}

// Two-pane inbox: conversations on the left, the open chat on the right (one pane on phones)
function Inbox({ listTop, list, empty, right, showRight }) {
  return (
    <div className={`grid grid-cols-[360px_minmax(0,1fr)] max-lg:grid-cols-1 bg-white border border-sis-border rounded-2xl overflow-hidden shadow-[0_1px_3px_rgba(11,37,69,0.05)] h-[calc(100dvh-210px)] min-h-140 ${showRight ? 'max-lg:h-[calc(100dvh-112px)] max-lg:min-h-100 max-lg:-mx-1' : 'max-lg:h-[calc(100dvh-230px)] max-lg:min-h-100'}`}>
      <aside className={`flex flex-col min-h-0 border-r border-sis-border ${showRight ? 'max-lg:hidden' : ''}`}>
        {listTop}
        <div className="flex-1 min-h-0 overflow-y-auto">{list && list.length ? list : empty}</div>
      </aside>
      <section className={`min-h-0 flex flex-col ${showRight ? '' : 'max-lg:hidden'}`}>{right}</section>
    </div>
  );
}

function SearchBox({ value, onChange, placeholder }) {
  return (
    <div className="relative">
      <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8796A8]" />
      <input type="search" value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder}
        className="w-full h-10 rounded-xl bg-sis-bg border border-transparent focus:border-sis-blue focus:bg-white outline-none pl-9 pr-3 text-[14px]" />
    </div>
  );
}

/* ---------------- School Admin ---------------- */
export function SchoolSupport({ data, openTicketId, onClearOpenTicket, onReload, onToast }) {
  const [list, setList] = useState(null);
  const [cats, setCats] = useState([]);
  const [openId, setOpenId] = useState(null);
  const [composing, setComposing] = useState(false);
  const [q, setQ] = useState('');
  const [f, setF] = useState({ category: 'Problem / bug', subject: '', body: '', attachment: '' });
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  const recentKey = (data?.supportRecent || []).map(x => `${x.id}:${x.at}`).join(',');
  const first = String(data?.me?.name || '').replace(/^(Mr|Mrs|Ms|Miss|Dr)\.?\s+/i, '').split(' ')[0];

  const load = async () => {
    try { const r = await api('GET', '/api/support'); setList(r.tickets); setCats(r.categories); } catch (e) { onToast(e.message); }
  };
  useEffect(() => { load(); }, [data?.supportUnread, recentKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (openTicketId) { setOpenId(openTicketId); setComposing(false); onClearOpenTicket?.(); } }, [openTicketId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (list && !list.length) setComposing(true); }, [list]);

  const start = async () => {
    setBusy(true); setErrs({});
    try {
      const r = await api('POST', '/api/support', { ...f, attachment: f.attachment || undefined });
      setF({ category: f.category, subject: '', body: '', attachment: '' });
      await Promise.all([load(), onReload ? onReload() : Promise.resolve()]);
      setComposing(false); setOpenId(r.id);
      onToast('Message sent. The SIS team will reply here, and you will get an email.');
    } catch (e) { setErrs(e.fields || {}); onToast(e.message); } finally { setBusy(false); }
  };

  const shown = (list || []).filter(t => !q.trim() || `${t.subject} ${t.preview} ${t.category}`.toLowerCase().includes(q.trim().toLowerCase()));
  const newChat = (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex items-center gap-3 px-4 py-3 border-b border-sis-border">
        <button type="button" onClick={() => setComposing(false)} className={`lg:hidden w-10 h-10 -ml-2 rounded-xl hover:bg-sis-bg flex items-center justify-center ${list && list.length ? '' : 'hidden'}`} aria-label="Back to conversations"><ArrowLeft size={20} /></button>
        <Avatar support size={40} />
        <div className="min-w-0"><div className="font-bold text-[15px] text-sis-navy">New conversation</div><div className="text-[12px] text-[#4A5C73] flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-sis-blue" aria-hidden="true" />SIS Support team</div></div>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto px-4 max-sm:px-3 py-5 bg-[#F6F9FB]" style={{ backgroundImage: 'radial-gradient(rgba(11,37,69,0.045) 1px, transparent 1px)', backgroundSize: '18px 18px' }}>
        <div className="max-w-190 mx-auto flex flex-col gap-4">
          <div className="flex items-end gap-2">
            <Avatar support size={32} />
            <div className="sis-bubble-in bg-white border border-sis-border rounded-2xl rounded-bl-md px-4 py-3 text-[14.5px] leading-5.5 max-w-[85%] shadow-[0_1px_2px_rgba(11,37,69,0.06)]">
              <b className="block mb-0.5">Hi{first ? ` ${first}` : ''},</b>
              How can we help? Tell us what happened and on which page. A screenshot helps a lot. You&rsquo;ll get an email when we reply.
            </div>
          </div>
          <div className="bg-white border border-sis-border rounded-2xl p-4 flex flex-col gap-4">
            <div>
              <div className="text-[13px] font-semibold text-[#4A5C73] mb-2">What is it about?</div>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Type">
                {(cats.length ? cats : CATS).map(c => (
                  <button key={c} type="button" role="radio" aria-checked={f.category === c} onClick={() => setF({ ...f, category: c })}
                    className={`h-9 px-3.5 rounded-full border text-[13px] font-semibold transition-colors ${f.category === c ? 'bg-sis-navy text-white border-sis-navy' : 'bg-white text-[#0B2545] border-sis-border hover:border-sis-blue'}`}>{c}</button>
                ))}
              </div>
            </div>
            <Field label="Subject" id="sp-sub" error={errs.subject}>
              <input id="sp-sub" maxLength={140} className={inputCls(errs.subject)} value={f.subject} onChange={e => setF({ ...f, subject: e.target.value })} placeholder="e.g. Report cards not printing" />
            </Field>
            {errs.body ? <p className="text-[13px] text-[#B91C1C] -mt-2" role="alert">{errs.body}</p> : null}
            <QuickAnswers text={`${f.subject} ${f.body}`} />
          </div>
        </div>
      </div>
      <Composer value={f.body} onChange={v => setF({ ...f, body: v })} att={f.attachment} onAtt={v => setF({ ...f, attachment: v })} onSend={start} busy={busy} onToast={onToast}
        placeholder="Describe the problem or question…" minLen={3} />
    </div>
  );
  const welcome = (
    <div className="flex-1 flex flex-col items-center justify-center text-center gap-3 p-8 bg-[#F6F9FB]">
      <SisTile size={64} tile="navy" radius={20} />
      <div className="text-[20px] font-bold text-sis-navy">Chat with SIS Support</div>
      <p className="text-[14px] text-[#4A5C73] max-w-90 m-0">Pick a conversation on the left, or start a new one. Replies come here and to your email.</p>
      <Button onClick={() => setComposing(true)}><MessageSquarePlus size={17} /> New conversation</Button>
    </div>
  );

  return (
    <>
      <div className={composing || openId ? 'max-lg:hidden' : ''}>
        <PageHead title="Support" sub="Chat with the SIS team about problems, billing or questions"
          actions={<Button onClick={() => { setComposing(true); setOpenId(null); }}><MessageSquarePlus size={17} /> New conversation</Button>} />
      </div>
      <Inbox
        showRight={composing || !!openId}
        listTop={<div className="p-3 border-b border-sis-border flex flex-col gap-2"><div className="flex items-center justify-between px-1"><b className="text-[15px] text-sis-navy">Conversations</b><span className="text-[12px] text-[#8796A8]">{list ? plural(list.length, 'chat') : ''}</span></div><SearchBox value={q} onChange={setQ} placeholder="Search your messages" /></div>}
        list={!list ? null : shown.map(t => <ConvItem key={t.id} t={t} side="school" active={!composing && openId === t.id} onClick={() => { setComposing(false); setOpenId(t.id); }} />)}
        empty={!list ? <div className="p-4"><Skeleton rows={4} /></div> : <div className="p-6 text-center text-[13px] text-[#4A5C73]">{q ? 'No conversations match your search.' : 'No conversations yet. Start one on the right.'}</div>}
        right={composing ? newChat : openId ? <ChatPane id={openId} side="school" onBack={() => { setOpenId(null); onReload(); }} onChanged={load} onToast={onToast} /> : welcome}
      />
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
  const [inqId, setInqId] = useState(null);
  const [q, setQ] = useState('');
  const recentKey = (data?.supportRecent || []).map(x => `${x.id}:${x.at}`).join(',');

  const load = async (st = filter) => {
    try {
      const apiStatus = st === 'Inquiries' ? 'All' : st;
      const r = await api('GET', `/api/support${apiStatus === 'All' ? '' : `?status=${apiStatus}`}`);
      setList(r.tickets); setInquiries(r.inquiries || []); setCounts(r.counts);
    } catch (e) { onToast(e.message); }
  };
  useEffect(() => { load(filter); }, [filter, data?.supportUnread, recentKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (openTicketId) { setOpenId(openTicketId); onClearOpenTicket?.(); } }, [openTicketId]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleInquiry = async row => {
    try {
      await api('POST', `/api/contact/${row.id}/status`, { status: row.status === 'Resolved' ? 'Open' : 'Resolved' });
      await load(filter);
      onToast(row.status === 'Resolved' ? 'Inquiry reopened.' : 'Inquiry marked resolved.');
    } catch (e) { onToast(e.message); }
  };

  const needle = q.trim().toLowerCase();
  const isInq = filter === 'Inquiries';
  const shown = (list || []).filter(t => !needle || `${t.school} ${t.subject} ${t.preview} ${t.by}`.toLowerCase().includes(needle));
  const shownInq = inquiries.filter(x => !needle || `${x.name} ${x.school_name} ${x.email} ${x.message}`.toLowerCase().includes(needle));
  const inq = inquiries.find(x => x.id === inqId);
  const FILTERS = [['Open', counts?.open], ['Answered', counts?.answered], ['Resolved', counts?.resolved], ['All', null], ['Inquiries', counts?.inquiries]];

  const inquiryPane = inq ? (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex items-center gap-3 px-4 py-3 border-b border-sis-border">
        <button type="button" onClick={() => setInqId(null)} className="lg:hidden w-10 h-10 -ml-2 rounded-xl hover:bg-sis-bg flex items-center justify-center" aria-label="Back"><ArrowLeft size={20} /></button>
        <Avatar name={inq.name} size={40} />
        <div className="min-w-0 flex-1"><div className="font-bold text-[15px] text-sis-navy truncate">{inq.name}</div><div className="text-[12px] text-[#4A5C73] truncate">Website contact form · {inq.school_name || 'No school given'}</div></div>
        <Button size="sm" variant={inq.status === 'Resolved' ? 'secondary' : 'ghost'} onClick={() => toggleInquiry(inq)}>{inq.status === 'Resolved' ? <><RotateCcw size={15} /> Reopen</> : <><CheckCircle2 size={15} /> Resolve</>}</Button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-5 bg-[#F6F9FB]">
        <div className="max-w-190 mx-auto flex flex-col gap-3">
          <div className="self-center text-[11px] font-bold uppercase tracking-[0.1em] text-[#8796A8] bg-white border border-sis-border rounded-full px-3 py-1">{dayLabel(inq.created)}</div>
          <div className="flex items-end gap-2">
            <Avatar name={inq.name} size={32} />
            <div className="bg-white border border-sis-border rounded-2xl rounded-bl-md px-4 py-3 text-[14.5px] leading-5.5 whitespace-pre-wrap max-w-[85%]">{inq.message}</div>
          </div>
          <div className="mt-2 bg-white border border-sis-border rounded-2xl p-4 grid grid-cols-2 max-sm:grid-cols-1 gap-3 text-[13px]">
            <div><div className="text-[#8796A8] text-[12px]">Email</div><b className="break-all">{inq.email}</b></div>
            <div><div className="text-[#8796A8] text-[12px]">Phone</div><b>{inq.phone || '—'}</b></div>
            <div><div className="text-[#8796A8] text-[12px]">School</div><b>{inq.school_name || '—'}</b></div>
            <div><div className="text-[#8796A8] text-[12px]">Received</div><b>{fmtWhen(inq.created)}</b></div>
          </div>
          <p className="text-[12px] text-[#4A5C73] text-center m-0">Reply by email or phone. These people don&rsquo;t have an SIS account yet.</p>
        </div>
      </div>
    </div>
  ) : null;

  const empty = (
    <div className="flex-1 flex flex-col items-center justify-center text-center gap-3 p-8 bg-[#F6F9FB]">
      <SisTile size={64} tile="navy" radius={20} />
      <div className="text-[20px] font-bold text-sis-navy">{filter === 'Open' && counts && !counts.open ? 'Inbox zero' : 'Support inbox'}</div>
      <p className="text-[14px] text-[#4A5C73] max-w-90 m-0">{filter === 'Open' && counts && !counts.open ? 'Nothing is waiting for you. New messages from schools appear here, and you get an email for each one.' : 'Pick a conversation to read and reply. Premium schools are marked Priority and listed first.'}</p>
      {counts && counts.botSolved ? <p className="text-[13px] text-[#1D6FB8] m-0 flex items-center gap-1.5"><Bot size={15} aria-hidden="true" /> The help bot has solved {plural(counts.botSolved, 'conversation')} for schools.</p> : null}
    </div>
  );

  return (
    <>
      <div className={(isInq ? inq : openId) ? 'max-lg:hidden' : ''}><PageHead title="Support" sub="Chats with School Admins, and website contact inquiries" /></div>
      <Inbox
        showRight={isInq ? !!inq : !!openId}
        listTop={(
          <div className="p-3 border-b border-sis-border flex flex-col gap-2.5">
            <SearchBox value={q} onChange={setQ} placeholder={isInq ? 'Search inquiries' : 'Search schools and messages'} />
            <div className="flex gap-1.5 flex-wrap" role="tablist" aria-label="Filter conversations">
              {FILTERS.map(([x, n]) => (
                <button key={x} type="button" role="tab" aria-selected={filter === x} onClick={() => { setFilter(x); setOpenId(null); setInqId(null); }}
                  className={`h-8 px-3 rounded-full text-[12.5px] font-semibold whitespace-nowrap flex items-center gap-1.5 border transition-colors ${filter === x ? 'bg-sis-navy text-white border-sis-navy' : 'bg-white text-[#0B2545] border-sis-border hover:border-sis-blue'}`}>
                  {x === 'Inquiries' ? 'Website' : x}
                  {n ? <span className={`min-w-5 h-5 px-1.5 rounded-full text-[11px] flex items-center justify-center ${filter === x ? 'bg-white/20' : x === 'Open' ? 'bg-[#F59E0B] text-white' : 'bg-sis-bg text-[#4A5C73]'}`}>{n}</span> : null}
                </button>
              ))}
            </div>
          </div>
        )}
        list={isInq
          ? shownInq.map(x => (
            <button key={x.id} type="button" onClick={() => setInqId(x.id)} aria-current={inqId === x.id ? 'true' : undefined}
              className={`w-full text-left flex gap-3 px-4 py-3 border-b border-sis-border/70 relative ${inqId === x.id ? 'bg-sis-tint' : 'hover:bg-sis-zebra'}`}>
              {inqId === x.id ? <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r bg-sis-blue" aria-hidden="true" /> : null}
              <span className="relative"><Avatar name={x.name} size={42} /><span className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-white ${x.status === 'Resolved' ? 'bg-[#94A3B8]' : 'bg-[#F59E0B]'}`} /></span>
              <span className="flex-1 min-w-0">
                <span className="flex items-baseline gap-2"><span className="truncate text-[14px] font-semibold text-[#0B2545]">{x.name}</span><span className="ml-auto text-[11px] text-[#8796A8] flex-none">{shortWhen(x.created)}</span></span>
                <span className="block truncate text-[13px] text-[#0B2545]">{x.school_name || x.email}</span>
                <span className="block truncate text-[13px] text-[#4A5C73]">{x.message}</span>
              </span>
            </button>
          ))
          : (list ? shown.map(t => <ConvItem key={t.id} t={t} side="support" active={openId === t.id} onClick={() => setOpenId(t.id)} />) : null)}
        empty={!list ? <div className="p-4"><Skeleton rows={4} /></div> : <div className="p-6 text-center text-[13px] text-[#4A5C73]">{needle ? 'Nothing matches your search.' : isInq ? 'No website inquiries yet.' : filter === 'Open' ? 'Nothing waiting for you.' : 'No conversations here.'}</div>}
        right={isInq ? (inquiryPane || empty) : openId ? <ChatPane id={openId} side="support" onBack={() => { setOpenId(null); onReload(); }} onChanged={() => load()} onToast={onToast} /> : empty}
      />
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
