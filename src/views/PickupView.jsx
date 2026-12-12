import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, Phone, Printer, Search, ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import { api } from '../lib/api';
import { fmtHM, fmtWhen, initials } from '../lib/format';
import { shrinkPhoto } from '../lib/photo';
import { AlertBox, AlertIcon, Button, Card, Chip, ConfirmModal, EmptyBox, Field, Modal, PageHead, QrCode, Tabs, inputCls } from '../components/ui';

const RELS = ['Mother', 'Father', 'Guardian', 'Grandparent', 'Aunty', 'Uncle', 'Sibling', 'Driver', 'Nanny', 'Neighbour', 'Other'];
const STAGES = ['Creche', 'Nursery', 'KG', 'Primary', 'JSS', 'SS'];
const timeOf = iso => fmtHM(new Date(iso).toTimeString().slice(0, 5));
// "Mr. Emeka Obi" → "Mr. Emeka": keep a title with the first name so buttons read naturally
const shortName = n => { const w = String(n || '').trim().split(/\s+/); return /^(mr|mrs|ms|miss|dr|chief|prof|pastor|alhaji|alhaja|engr|barr)\.?$/i.test(w[0]) && w[1] ? `${w[0]} ${w[1]}` : w[0]; };

// A face photo, or initials when there is none
export function Face({ src, name, className = 'w-14 h-16', text = 'text-[14px]' }) {
  return src
    ? <img src={src} alt={name} className={`${className} rounded-lg object-cover border border-sis-border flex-none bg-white`} />
    : <div className={`${className} ${text} rounded-lg bg-sis-tint text-[#0B2545] font-bold flex items-center justify-center flex-none`}>{initials(name)}</div>;
}

// Add an approved or do-not-release person (school side)
function AddPersonModal({ open, student, onClose, onSaved, onToast }) {
  const blank = { kind: 'approved', name: '', rel: '', phone: '', photo: '', oneDay: false };
  const [v, setV] = useState(blank);
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  useEffect(() => { if (open) { setV(blank); setErrs({}); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!student) return null;
  const set = (k, x) => { setErrs(e => ({ ...e, [{ name: 'pName', rel: 'pRel', phone: 'pPhone', photo: 'pPhoto' }[k]]: null })); setV(p => ({ ...p, [k]: x })); };
  const blocked = v.kind === 'blocked';
  const save = async () => {
    setBusy(true);
    try {
      await api('POST', '/api/pickup/people', { studentId: student.id, ...v });
      onToast(blocked ? `${v.name} added to the do-not-release list.` : `${v.name} can now collect ${student.firstName}. The parent was told by SMS.`);
      onSaved();
    } catch (e) { setErrs(e.fields || {}); if (!e.fields) onToast(e.message); } finally { setBusy(false); }
  };
  return (
    <Modal open={open} onClose={onClose} title={`Pick-up list for ${student.firstName}`}>
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Type">
          {[['approved', 'Can collect'], ['blocked', 'Do not release']].map(([k, l]) => (
            <button key={k} type="button" role="radio" aria-checked={v.kind === k} onClick={() => set('kind', k)}
              className={`h-11 rounded-lg border text-[14px] font-semibold ${v.kind === k ? (k === 'blocked' ? 'bg-sis-danger text-white border-sis-danger' : 'bg-sis-blue text-white border-sis-blue') : 'bg-white border-sis-border text-[#0B2545]'}`}>{l}</button>
          ))}
        </div>
        {blocked ? <AlertBox kind="bad" label="School only" title="Only the school sees this list.">Parents never see it. Use it for court orders or anyone the parent says must never collect {student.firstName}.</AlertBox> : null}
        <Field label="Full name" id="ap-n" error={errs.pName}><input id="ap-n" className={inputCls(errs.pName)} value={v.name} onChange={e => set('name', e.target.value)} /></Field>
        <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-4">
          <Field label={blocked ? 'Relationship (optional)' : 'Relationship'} id="ap-r" error={errs.pRel}>
            <select id="ap-r" className={inputCls(errs.pRel)} value={v.rel} onChange={e => set('rel', e.target.value)}>
              <option value="">Choose…</option>{RELS.map(r => <option key={r}>{r}</option>)}
            </select>
          </Field>
          <Field label={blocked ? 'Phone (optional)' : 'Phone number'} id="ap-p" error={errs.pPhone}>
            <input id="ap-p" type="tel" inputMode="tel" className={inputCls(errs.pPhone)} value={v.phone} placeholder="08031234567" onChange={e => set('phone', e.target.value)} />
          </Field>
        </div>
        <div className="flex items-center gap-3">
          <Face src={v.photo} name={v.name || '?'} />
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={async e => { try { if (e.target.files[0]) set('photo', await shrinkPhoto(e.target.files[0])); } catch (er) { onToast(er.message); } }} />
          <Button variant="secondary" size="sm" onClick={() => fileRef.current.click()}>{v.photo ? 'Change photo' : 'Add photo'}</Button>
          {errs.pPhoto ? <span className="text-[13px] text-[#B91C1C]">{errs.pPhoto}</span> : null}
        </div>
        {!blocked ? (
          <label className="flex items-center gap-2.5 text-[14px] cursor-pointer">
            <input type="checkbox" className="w-5 h-5 accent-sis-blue" checked={v.oneDay} onChange={e => set('oneDay', e.target.checked)} /> Just for today
          </label>
        ) : null}
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant={blocked ? 'danger' : 'primary'} disabled={busy} onClick={save}>{busy ? 'Saving…' : blocked ? 'Add to do-not-release' : 'Add person'}</Button>
        </div>
      </div>
    </Modal>
  );
}

// Released after the parent said yes on the phone
function PhoneModal({ open, child, onClose, onRelease }) {
  const [v, setV] = useState({ name: '', rel: '', note: '' });
  const [errs, setErrs] = useState({});
  useEffect(() => { if (open) { setV({ name: '', rel: '', note: '' }); setErrs({}); } }, [open]);
  if (!child) return null;
  const set = (k, val) => { setErrs(e => ({ ...e, [k]: '' })); setV(x => ({ ...x, [k]: val })); };
  // all three are required: the release is logged and the parent is told who collected their child
  const release = () => {
    const e = {};
    if (v.name.trim().length < 2) e.name = 'Enter their full name.';
    if (!v.rel) e.rel = 'Choose how they are related to the child.';
    if (v.note.trim().length < 5) e.note = 'Add a short note, e.g. when the parent called and what ID they showed.';
    setErrs(e);
    if (!Object.keys(e).length) onRelease({ method: 'phone', ...v });
  };
  return (
    <Modal open={open} onClose={onClose} title="Parent approved on the phone">
      <div className="flex flex-col gap-4">
        <AlertBox kind="warn" label="Before you release" title={`Call the parent first${child.guardian?.phone ? ` on ${child.guardian.phone}` : ''}.`}>
          Only release {child.firstName} if the parent says yes and describes the person in front of you. This is logged with your name.
        </AlertBox>
        <Field label="Name of the person collecting" id="pm-n" error={errs.name}><input id="pm-n" className={inputCls(errs.name)} value={v.name} onChange={e => set('name', e.target.value)} /></Field>
        <Field label="Relationship" id="pm-r" error={errs.rel}>
          <select id="pm-r" className={inputCls(errs.rel)} value={v.rel} onChange={e => set('rel', e.target.value)}><option value="">Choose…</option>{RELS.map(r => <option key={r}>{r}</option>)}</select>
        </Field>
        <Field label="Note" id="pm-x" error={errs.note} help={errs.note ? '' : 'e.g. Mother called at 2:10pm, showed their ID card'}><input id="pm-x" className={inputCls(errs.note)} value={v.note} onChange={e => set('note', e.target.value)} /></Field>
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={release}>Release {child.firstName}</Button>
        </div>
      </div>
    </Modal>
  );
}

// One child: who may collect them, who must not, and the release buttons
function ChildPanel({ v, onRelease, onAdd, onRemove, onPhone }) {
  const c = v.child, first = c.firstName;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3.5">
        <Face src={c.photo} name={c.name} className="w-16 h-19" text="text-[16px]" />
        <div className="min-w-0">
          <div className="text-[20px] font-bold text-sis-navy leading-6">{c.name}</div>
          <div className="text-[13px] text-[#4A5C73]">{c.cls} · {c.id}</div>
          <div className="text-[12px] text-[#4A5C73] mt-0.5">{c.arrived ? `Arrived ${fmtHM(c.arrived)}` : 'No arrival recorded today'}</div>
        </div>
      </div>
      {v.collected ? (
        <AlertBox kind="ok" title={`Already collected by ${v.collected.name}${v.collected.rel ? ` (${v.collected.rel})` : ''} at ${timeOf(v.collected.at)}.`}>
          {v.collected.staff ? `Released by ${v.collected.staff}.` : null} If someone else is asking for {first}, call the parent now.
        </AlertBox>
      ) : null}
      {!v.enabled ? <AlertBox kind="info" title="Safe pick-up is off for this class.">You can still release {first} here and the parent will be told.</AlertBox> : null}
      {v.blocked.length ? (
        <div role="alert" className="border border-[#F7A8A3] rounded-xl bg-[#FEF3F2] px-4 py-3.5 max-sm:px-3.5 flex flex-col gap-3">
          <div className="flex items-start gap-3.5">
            <span className="w-9 h-9 rounded-[10px] flex items-center justify-center flex-none bg-[#DC2626] text-[#DC2626]"><AlertIcon kind="bad" /></span>
            <div className="min-w-0 pt-px">
              <div className="text-[11px] font-extrabold uppercase tracking-[0.12em] leading-4 text-[#A61B1B]">Do not release</div>
              <strong className="block font-bold leading-5 mt-0.5 text-[#A61B1B]">Never release {first} to {v.blocked.length > 1 ? 'these people' : 'this person'}</strong>
              <div className="text-[14px] leading-5.5 text-[#0B2545] mt-1">If they ask for {first}, call the parent and the School Admin straight away.</div>
            </div>
          </div>
          {v.blocked.map(p => (
            <div key={p.id} className="flex items-center gap-3 bg-white border border-[#F7A8A3] rounded-lg p-2 sm:ml-12.5">
              <Face src={p.photo} name={p.name} className="w-12 h-14" />
              <div className="flex-1 min-w-0"><b className="text-[#A61B1B]">{p.name}</b><div className="text-[12px] text-[#4A5C73]">{[p.rel, p.phone].filter(Boolean).join(' · ')}</div></div>
              <Button variant="ghost" size="sm" aria-label={`Remove ${p.name}`} onClick={() => onRemove(p)}><Trash2 size={15} /></Button>
            </div>
          ))}
        </div>
      ) : null}
      <div>
        <div className="text-[13px] font-bold text-[#4A5C73] mb-2">Can collect {first} · check the face matches the photo</div>
        {v.people.length ? (
          <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-3">
            {v.people.map(p => (
              <div key={p.id} className="border border-sis-border rounded-xl p-3 flex gap-3 bg-white">
                <Face src={p.photo} name={p.name} className="w-24 h-28" text="text-[20px]" />
                <div className="flex-1 min-w-0 flex flex-col gap-1">
                  <b className="text-[15px] text-[#0B2545] leading-5">{p.name}</b>
                  <span className="text-[13px] text-[#4A5C73]">{p.rel}{p.phone ? ` · ${p.phone}` : ''}</span>
                  {p.oneDay || p.addedBy === 'parent' ? (
                    <span className="flex gap-1.5 flex-wrap">
                      {p.oneDay ? <Chip label="Today only" kindOverride="Pending" /> : null}
                      {p.addedBy === 'parent' ? <Chip label="Added by parent" kindOverride="Answered" /> : null}
                    </span>
                  ) : null}
                  <div className="mt-auto flex items-center gap-1.5 pt-1">
                    <Button size="sm" disabled={!!v.collected} onClick={() => onRelease({ personId: p.id, method: 'list', who: p })}>Release to {shortName(p.name)}</Button>
                    <Button variant="ghost" size="sm" aria-label={`Remove ${p.name}`} onClick={() => onRemove(p)}><Trash2 size={15} /></Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <AlertBox kind="warn" label="No pick-up people" title="Nobody is on the list yet.">Ask the parent to add people in the parent app or their profile link, or call them and use “Approved on the phone”.</AlertBox>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {v.guardian.phone ? <a href={`tel:${v.guardian.phone}`} className="inline-flex items-center gap-2 rounded-lg border border-[#CBD7E1] bg-white px-4 py-2.5 text-[14px] font-semibold text-sis-navy hover:bg-sis-tint"><Phone size={16} /> Call {v.guardian.name || 'parent'}</a> : null}
        <Button variant="secondary" disabled={!!v.collected} onClick={onPhone}>Approved on the phone</Button>
        <Button variant="ghost" onClick={onAdd}><UserPlus size={16} /> Add to list</Button>
      </div>
    </div>
  );
}

// Printable pick-up card for one approved person
function PickupCard({ card, school }) {
  return (
    <div className="w-65 border border-[#C5CDD6] rounded-xl overflow-hidden bg-white flex flex-col flex-none break-inside-avoid">
      <div className="bg-sis-navy text-white px-3 py-2.5 flex items-center justify-between gap-2 text-[13px]">
        <b className="truncate">{school.name}</b><span className="text-[11px] font-bold tracking-wider text-[#9FE3E8] flex-none">PICK-UP CARD</span>
      </div>
      <div className="flex gap-3 px-3 pt-3">
        <Face src={card.photo} name={card.name} className="w-19 h-23" />
        <div className="min-w-0">
          <strong className="block truncate">{card.name}</strong>
          <div className="text-[12px] text-[#4A5C73]">{card.rel}</div>
          <div className="text-[12px] mt-1 font-semibold">Collects:</div>
          {card.children.map(c => <div key={c.id} className="text-[12px] truncate">{c.name} · {c.cls}</div>)}
        </div>
      </div>
      <div className="flex flex-col gap-1 p-3 text-[#0B2545]">
        <QrCode text={card.code} />
        <span className="text-[12px] text-center tracking-[1px]">{card.code}</span>
      </div>
    </div>
  );
}

export function PickupView({ data, onToast }) {
  const [tab, setTab] = useState('release');
  const [code, setCode] = useState('');
  const [q, setQ] = useState('');
  const [found, setFound] = useState([]);
  const [view, setView] = useState(null); // child view | card view
  const [day, setDay] = useState(null);
  const [cards, setCards] = useState(null);
  const [stages, setStages] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [addFor, setAddFor] = useState(null);
  const [phoneFor, setPhoneFor] = useState(null);
  const [camOn, setCamOn] = useState(false);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const inputRef = useRef(null);
  const lastRef = useRef(null); // how to refresh the open panel: { scan: code } | { id }

  const [changes, setChanges] = useState(null);
  const loadDay = useCallback(() => {
    api('GET', '/api/pickup/parent-changes').then(r => setChanges(r.changes)).catch(() => setChanges([]));
    return api('GET', '/api/pickup/today').then(r => { setDay(r); setStages(s => s || r.stages); }).catch(e => onToast(e.message));
  }, [onToast]);
  useEffect(() => { loadDay(); const t = setInterval(loadDay, 30000); return () => clearInterval(t); }, [loadDay]);
  useEffect(() => { if (tab === 'cards') api('GET', '/api/pickup/cards').then(r => setCards(r.cards)).catch(e => onToast(e.message)); }, [tab, onToast]);

  const open = async how => {
    lastRef.current = how;
    try {
      const r = how.scan ? await api('POST', '/api/pickup/scan', { code: how.scan }) : await api('GET', `/api/pickup/student/${encodeURIComponent(how.id)}`);
      setView(r);
      setFound([]); setQ('');
    } catch (e) { setView({ type: 'error', msg: e.message }); }
  };
  const refresh = () => (lastRef.current ? open(lastRef.current) : null);

  // child search (by name or admission number)
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setFound([]); return undefined; }
    let off = false;
    const t = setTimeout(() => api('GET', `/api/students/search?q=${encodeURIComponent(term)}`).then(r => { if (!off) setFound(r.rows.slice(0, 8)); }).catch(() => {}), 250);
    return () => { off = true; clearTimeout(t); };
  }, [q]);

  // camera scanning (phones with BarcodeDetector), else a USB scanner types into the box
  const stopCam = () => { setCamOn(false); if (streamRef.current) { streamRef.current.getTracks().forEach(t => t.stop()); streamRef.current = null; } };
  useEffect(() => () => stopCam(), []);
  useEffect(() => {
    if (!camOn || !videoRef.current || !streamRef.current) return undefined;
    const v = videoRef.current; v.srcObject = streamRef.current; v.play().catch(() => {});
    if (!('BarcodeDetector' in window)) return undefined;
    const det = new window.BarcodeDetector({ formats: ['qr_code'] });
    let last = '';
    const id = setInterval(async () => {
      if (v.readyState < 2) return;
      try { const c = await det.detect(v); const raw = c[0]?.rawValue; if (raw && raw !== last) { last = raw; open({ scan: raw }); } } catch { /* keep trying */ }
    }, 500);
    return () => clearInterval(id);
  }, [camOn]); // eslint-disable-line react-hooks/exhaustive-deps
  const startCam = async () => {
    if (!navigator.mediaDevices?.getUserMedia) { onToast('Camera is not available in this browser. Type the code instead.'); return; }
    try {
      streamRef.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      setCamOn(true);
      if (!('BarcodeDetector' in window)) onToast('Camera on. This browser cannot read QR codes, so type the code or use a USB scanner.', 'info');
    } catch (e) { onToast('Could not open camera: ' + (e.message || 'permission denied')); stopCam(); }
  };

  const release = (child, opts) => {
    const who = opts.who ? `${opts.who.name}${opts.who.rel ? ` (${opts.who.rel})` : ''}` : opts.name;
    const run = async () => {
      setBusy(true);
      try {
        const r = await api('POST', '/api/pickup/release', { studentId: child.id, personId: opts.personId, method: opts.method, name: opts.name, rel: opts.rel, note: opts.note });
        onToast(`${child.firstName} released to ${r.name} at ${fmtHM(r.time)}.${r.notified ? ' The parent was told by SMS.' : ''}`);
        setConfirm(null); setPhoneFor(null);
        refresh(); loadDay();
      } catch (e) { onToast(e.message); setConfirm(null); refresh(); } finally { setBusy(false); }
    };
    if (opts.method === 'phone') return run();
    setConfirm({ title: `Release ${child.firstName}?`, msg: `Release ${child.name} to ${who}. Only confirm if their face matches the photo.`, label: `Release to ${shortName(opts.who ? opts.who.name : who)}`, run });
    return null;
  };
  const remove = p => setConfirm({
    title: p.kind === 'blocked' ? 'Remove from do-not-release?' : `Remove ${p.name}?`,
    msg: p.kind === 'blocked' ? `${p.name} will no longer be flagged at pick-up.` : `${p.name} will no longer be able to collect this child. The parent will get an SMS.`,
    label: 'Remove', tone: 'danger',
    run: async () => { setBusy(true); try { await api('DELETE', `/api/pickup/people/${p.id}`); setConfirm(null); refresh(); } catch (e) { onToast(e.message); } finally { setBusy(false); } }
  });

  const saveStages = async () => {
    setBusy(true);
    try { await api('PUT', '/api/settings/pickup', { stages }); onToast('Pick-up settings saved.'); loadDay(); } catch (e) { onToast(e.message); } finally { setBusy(false); }
  };

  const child = view && view.type === 'child' ? Object.assign({}, view.child, { guardian: view.guardian }) : null;
  const waiting = day?.waiting || [], released = day?.released || [];

  return (
    <div className="flex flex-col gap-5">
      <div className="no-print"><PageHead title="Safe pick-up" sub="Check who is collecting each child before they leave. Parents get an alert in the parent app (or an SMS) the moment their child is released." /></div>
      <div className="no-print"><Tabs items={[['release', 'Release children'], ['cards', 'Pick-up cards'], ['settings', 'Settings']]} active={tab} onChange={setTab} /></div>

      {tab === 'release' ? (
        <div className="grid grid-cols-[minmax(0,1fr)_340px] max-lg:grid-cols-1 gap-5 items-start">
          <div className="flex flex-col gap-4">
            <Card title="Scan a card or find a child">
              <div className="flex flex-col gap-3">
                <form className="flex gap-2" onSubmit={e => { e.preventDefault(); if (code.trim()) { open({ scan: code.trim() }); setCode(''); } }}>
                  <input ref={inputRef} className={inputCls(false)} value={code} onChange={e => setCode(e.target.value)} placeholder="Scan a pick-up card or the child's ID card" aria-label="Card code" />
                  <Button type="submit">Check</Button>
                  <Button variant="secondary" aria-label={camOn ? 'Turn camera off' : 'Use camera'} onClick={camOn ? stopCam : startCam}>{camOn ? <CameraOff size={17} /> : <Camera size={17} />}</Button>
                </form>
                {camOn ? <video ref={videoRef} muted playsInline className="w-full max-h-64 rounded-xl bg-black object-cover" /> : null}
                <div className="relative">
                  <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#6F7C8D]" />
                  <input className={`${inputCls(false)} pl-9`} value={q} onChange={e => setQ(e.target.value)} placeholder="No card? Search the child's name" aria-label="Search child" />
                  {found.length ? (
                    <div className="absolute z-10 inset-x-0 top-full mt-1 bg-white border border-sis-border rounded-lg shadow-lg overflow-hidden">
                      {found.map(s => (
                        <button key={s.id} type="button" className="w-full text-left px-3 py-2.5 hover:bg-sis-tint text-[14px] flex justify-between gap-2" onClick={() => open({ id: s.id })}>
                          <span className="truncate font-semibold text-[#0B2545]">{s.name}</span><span className="text-[12px] text-[#4A5C73] flex-none">{s.cls}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
            </Card>

            {!view ? (
              <EmptyBox title="Ready" msg="Scan the pick-up card the adult is holding, or scan or search for the child." />
            ) : view.type === 'error' ? (
              <AlertBox kind="bad" label="Do not release" title="Do not release yet">{view.msg}</AlertBox>
            ) : view.type === 'card' ? (
              <Card title="Pick-up card">
                <div className="flex flex-col gap-4">
                  <div className="flex items-center gap-4">
                    <Face src={view.person.photo} name={view.person.name} className="w-28 h-32" text="text-[22px]" />
                    <div><div className="text-[20px] font-bold text-sis-navy">{view.person.name}</div><div className="text-[14px] text-[#4A5C73]">{view.person.rel} · {view.person.phone}</div>
                      <p className="text-[13px] mt-2 flex items-center gap-1.5 text-[#0A6B5F] font-semibold"><ShieldCheck size={16} /> Check their face matches this photo</p></div>
                  </div>
                  <div className="flex flex-col gap-2.5">
                    {view.children.map(c => (
                      <div key={c.id} className={`border rounded-xl p-3 flex items-center gap-3 ${c.blocked ? 'border-[#F7A8A3] bg-[#FEF3F2]' : 'border-sis-border'}`}>
                        <Face src={c.photo} name={c.name} />
                        <div className="flex-1 min-w-0">
                          <b className="text-[#0B2545]">{c.name}</b><div className="text-[12px] text-[#4A5C73]">{c.cls}{c.arrived ? ` · arrived ${fmtHM(c.arrived)}` : ' · not in school today'}</div>
                          {c.collected ? <div className="text-[12px] text-[#166534] font-semibold">Collected by {c.collected.name} at {timeOf(c.collected.at)}</div> : null}
                          {c.blocked ? <div className="flex items-center gap-1.5 mt-1"><span className="w-5 h-5 rounded-md flex items-center justify-center bg-[#DC2626] text-[#DC2626]"><AlertIcon kind="bad" size={13} /></span><span className="text-[11px] font-extrabold uppercase tracking-[0.1em] text-[#A61B1B]">Do not release</span><span className="text-[12px] text-[#0B2545]">· call the parent and the School Admin</span></div> : null}
                        </div>
                        {c.collected || c.blocked ? null : <Button size="sm" onClick={() => release(c, { personId: c.personId, method: 'card', who: view.person })}>Release</Button>}
                      </div>
                    ))}
                  </div>
                </div>
              </Card>
            ) : (
              <Card title="Who is collecting?">
                <ChildPanel v={view} onRelease={o => release(child, o)} onRemove={remove} onAdd={() => setAddFor(child)} onPhone={() => setPhoneFor(child)} />
              </Card>
            )}
          </div>

          <div className="flex flex-col gap-4">
            <Card title={`Waiting · ${waiting.length}`}>
              {waiting.length ? (
                <div className="flex flex-col gap-1 max-h-90 overflow-y-auto -mx-1">
                  {waiting.map(w => (
                    <button key={w.id} type="button" onClick={() => open({ id: w.id })} className="flex items-center gap-2.5 text-left px-1 py-1.5 rounded-lg hover:bg-sis-tint">
                      <Face src={w.photo} name={w.name} className="w-9 h-9" text="text-[12px]" />
                      <span className="flex-1 min-w-0"><b className="block truncate text-[14px] text-[#0B2545]">{w.name}</b><span className="text-[12px] text-[#4A5C73]">{w.cls}</span></span>
                    </button>
                  ))}
                </div>
              ) : <p className="text-[13px] text-[#4A5C73]">{day ? 'No children waiting. Everyone who arrived has been collected.' : 'Loading…'}</p>}
            </Card>
            <Card title={`Collected today · ${released.length}`}>
              {released.length ? (
                <div className="flex flex-col gap-2.5 max-h-90 overflow-y-auto">
                  {released.map(r => (
                    <div key={r.id} className="text-[13px] leading-5">
                      <b className="text-[#0B2545]">{r.child}</b> <span className="text-[#4A5C73]">· {timeOf(r.at)}</span>
                      <div className="text-[#4A5C73]">by {r.name}{r.rel ? ` (${r.rel})` : ''}{r.method === 'phone' ? ' · approved on phone' : ''}</div>
                    </div>
                  ))}
                </div>
              ) : <p className="text-[13px] text-[#4A5C73]">Nobody collected yet today.</p>}
            </Card>
            <Card title="Set up by parents">
              {changes?.length ? (
                <div className="flex flex-col gap-2.5 max-h-90 overflow-y-auto">
                  {changes.map(x => (
                    <button key={x.id} type="button" onClick={() => open({ id: x.studentId })} className="flex items-center gap-2.5 text-left text-[13px] leading-5 rounded-lg hover:bg-sis-tint px-1 py-1 -mx-1">
                      <Face src={x.photo} name={x.name} className="w-9 h-10" text="text-[11px]" />
                      <span className="min-w-0 flex-1">
                        <b className={x.removed ? 'text-[#4A5C73] line-through' : 'text-[#0B2545]'}>{x.name}</b> <span className="text-[#4A5C73]">· {x.rel}{x.oneDay ? ' · today only' : ''}</span>
                        <span className="block text-[#4A5C73]">{x.removed ? 'Removed from' : 'Can collect'} {x.child} ({x.cls}) · {fmtWhen(x.at)}</span>
                      </span>
                    </button>
                  ))}
                </div>
              ) : <p className="text-[13px] text-[#4A5C73]">{changes ? 'When parents add people in the parent app, they show here and on each child’s list.' : 'Loading…'}</p>}
            </Card>
          </div>
        </div>
      ) : tab === 'cards' ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3 no-print">
            <p className="text-[14px] text-[#4A5C73] max-w-150">One card per approved adult, covering all their children. Give it to them to show at home time. Removing someone from a child&rsquo;s list stops their card working for that child straight away.</p>
            <Button disabled={!cards?.length} onClick={() => window.print()}><Printer size={16} /> Print cards</Button>
          </div>
          {!cards ? <p className="text-[14px] text-[#4A5C73]">Loading…</p> : cards.length ? (
            <div className="flex flex-wrap gap-4">{cards.map(c => <PickupCard key={c.code} card={c} school={data.school} />)}</div>
          ) : <EmptyBox title="No pick-up cards yet" msg="Cards appear here when parents add pick-up people in the parent app or their profile link, or when you add them on the Release tab." />}
        </div>
      ) : (
        <Card title="Which classes use safe pick-up?">
          <div className="flex flex-col gap-4">
            <p className="text-[14px] text-[#4A5C73]">For these classes the Gate scanner won&rsquo;t record departures. Staff must use this page and release each child to an approved adult.</p>
            <div className="grid grid-cols-3 max-sm:grid-cols-2 gap-2.5">
              {STAGES.map(st => {
                const on = (stages || []).includes(st);
                return (
                  <label key={st} className={`flex items-center gap-2.5 border rounded-lg px-3 h-11 cursor-pointer text-[14px] font-semibold ${on ? 'border-sis-blue bg-sis-tint text-sis-navy' : 'border-sis-border text-[#4A5C73]'}`}>
                    <input type="checkbox" className="w-4.5 h-4.5 accent-sis-blue" checked={on} onChange={e => setStages(s => (e.target.checked ? [...(s || []), st] : (s || []).filter(x => x !== st)))} />{st === 'Primary' ? 'Primary / Grade' : st}
                  </label>
                );
              })}
            </div>
            <div><Button disabled={busy || !stages} onClick={saveStages}>Save</Button></div>
          </div>
        </Card>
      )}

      <AddPersonModal open={!!addFor} student={addFor} onClose={() => setAddFor(null)} onSaved={() => { setAddFor(null); refresh(); }} onToast={onToast} />
      <PhoneModal open={!!phoneFor} child={phoneFor} onClose={() => setPhoneFor(null)} onRelease={o => release(phoneFor, o)} />
      <ConfirmModal open={!!confirm} {...(confirm || {})} busy={busy} onCancel={() => setConfirm(null)} onConfirm={confirm?.run} />
    </div>
  );
}

// Small summary on the student profile
export function PickupPeopleCard({ studentId, onOpen }) {
  const [v, setV] = useState(null);
  useEffect(() => { api('GET', `/api/pickup/student/${encodeURIComponent(studentId)}`).then(setV).catch(() => setV(false)); }, [studentId]);
  if (!v) return null;
  return (
    <Card title="Pick-up people" action={onOpen ? <Button variant="ghost" size="sm" onClick={onOpen}>Open pick-up</Button> : null}>
      {v.people.length || v.blocked.length ? (
        <div className="flex flex-col gap-2.5">
          {v.people.map(p => (
            <div key={p.id} className="flex items-center gap-2.5 text-[13px]"><Face src={p.photo} name={p.name} className="w-9 h-10" text="text-[11px]" />
              <span className="min-w-0"><b className="text-[#0B2545]">{p.name}</b> <span className="text-[#4A5C73]">· {p.rel}{p.oneDay ? ' · today only' : ''}{p.addedBy === 'parent' ? ' · added by parent' : ''}</span><span className="block text-[#4A5C73]">{p.phone}</span></span></div>
          ))}
          {v.blocked.map(p => <div key={p.id} className="text-[13px] text-sis-danger font-semibold">Do not release to {p.name}</div>)}
        </div>
      ) : <p className="text-[13px] text-[#4A5C73]">{v.enabled ? 'No pick-up people yet. The parent can add them in the parent app or their profile link.' : 'Safe pick-up is off for this class.'}</p>}
      {v.collected ? <p className="text-[12px] text-[#166534] mt-2">Collected today by {v.collected.name} at {timeOf(v.collected.at)}</p> : null}
    </Card>
  );
}

