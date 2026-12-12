import React, { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { fmtDay, initials } from '../lib/format';
import { AlertBox, Button, Field, inputCls } from '../components/ui';
import { SchoolLogo, reportTheme } from '../components/ReportCardSheet';
import { shrinkPhoto } from '../lib/photo';
import { SisMark } from '../components/SisLogo';

const STATES = ['Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa', 'Benue', 'Borno', 'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti', 'Enugu',
  'FCT (Abuja)', 'Gombe', 'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi', 'Kogi', 'Kwara', 'Lagos', 'Nasarawa', 'Niger', 'Ogun', 'Ondo', 'Osun', 'Oyo',
  'Plateau', 'Rivers', 'Sokoto', 'Taraba', 'Yobe', 'Zamfara', 'Not Nigerian'];
const BLOOD = [['O+', 'O+'], ['O-', 'O-'], ['A+', 'A+'], ['A-', 'A-'], ['B+', 'B+'], ['B-', 'B-'], ['AB+', 'AB+'], ['AB-', 'AB-'], ['Unknown', "I don't know"]];
const GENO = [['AA', 'AA'], ['AS', 'AS'], ['AC', 'AC'], ['SS', 'SS'], ['SC', 'SC'], ['Unknown', "I don't know"]];
const RELS = ['Mother', 'Father', 'Guardian', 'Relative'];

function Section({ n, title, sub, children }) {
  return (
    <section className="bg-white border border-sis-border rounded-2xl p-5 max-sm:p-4 flex flex-col gap-4">
      <div>
        <h2 className="text-[16px] font-bold text-sis-navy flex items-center gap-2.5">
          <span className="w-6 h-6 rounded-full bg-sis-blue text-white text-[12px] flex items-center justify-center flex-none">{n}</span>
          {title}
        </h2>
        {sub ? <p className="text-[13px] text-[#4A5C73] mt-1">{sub}</p> : null}
      </div>
      {children}
    </section>
  );
}

// Who can collect the child from school. Saves straight away (separate from the profile form).
// Used by the profile link (token) and by the parent app (source: { view, add(person, alsoIds), remove(person) } returning the new view).
export function PickupSection({ token, first, source, siblings = [] }) {
  const [p, setP] = useState(source ? source.view : null);
  const [also, setAlso] = useState([]);
  const [adding, setAdding] = useState(false);
  const [v, setV] = useState({ name: '', rel: '', phone: '', photo: '', oneDay: false });
  const [errs, setErrs] = useState({});
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(null);
  const camRef = useRef(null);
  const galRef = useRef(null);
  useEffect(() => {
    if (source) { setP(source.view); return; }
    api('GET', `/api/profile-link/pickup?t=${encodeURIComponent(token)}`).then(setP).catch(() => setP(false));
  }, [token, source?.view]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!p || !p.enabled) return null;

  const KEY = { name: 'pName', rel: 'pRel', phone: 'pPhone', photo: 'pPhoto' };
  const set = (k, x) => { setErrs(e => ({ ...e, [KEY[k]]: null })); setV(o => ({ ...o, [k]: x })); };
  const pick = async file => { if (!file) return; try { set('photo', await shrinkPhoto(file)); } catch (e) { setErrs(er => ({ ...er, pPhoto: e.message })); } };
  const add = async () => {
    setBusy(true); setMsg('');
    try {
      const r = source ? await source.add(v, also) : await api('POST', '/api/profile-link/pickup', { t: token, person: v });
      setP(r); setAdding(false);
      const names = [first, ...siblings.filter(x => also.includes(x.id)).map(x => x.firstName)];
      setMsg(`${v.name} can now collect ${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : first}${v.oneDay ? ' today' : ''}. We sent you a message to confirm.`);
      setAlso([]);
      setV({ name: '', rel: '', phone: '', photo: '', oneDay: false });
    } catch (e) { setErrs(e.fields || {}); if (!e.fields) setMsg(e.message); } finally { setBusy(false); }
  };
  const remove = async person => {
    setBusy(true); setMsg('');
    try { setP(source ? await source.remove(person) : await api('POST', '/api/profile-link/pickup/remove', { t: token, id: person.id })); setMsg(`${person.name} has been removed.`); } catch (e) { setMsg(e.message); } finally { setBusy(false); setRemoving(null); }
  };
  const permanent = p.people.filter(x => !x.oneDay).length;

  return (
    <section className="bg-white border border-sis-border rounded-2xl p-5 max-sm:p-4 flex flex-col gap-4" id="pickup">
      <div>
        <h2 className="text-[16px] font-bold text-sis-navy">Who can pick up {first}?</h2>
        <p className="text-[13px] text-[#4A5C73] mt-1">The school will only release {first} to people on this list, after checking their face against the photo. You get a message every time {first} is collected. This saves straight away.</p>
      </div>
      {p.people.length ? (
        <div className="flex flex-col gap-2.5">
          {p.people.map(x => (
            <div key={x.id} className="flex items-center gap-3 border border-sis-border rounded-xl p-2.5">
              {x.photo ? <img src={x.photo} alt={x.name} className="w-14 h-16 rounded-lg object-cover border border-sis-border flex-none" /> : <div className="w-14 h-16 rounded-lg bg-sis-tint text-[#0B2545] font-bold flex items-center justify-center flex-none">{initials(x.name)}</div>}
              <div className="flex-1 min-w-0 text-[14px]">
                <b className="block text-[#0B2545] truncate">{x.name}</b>
                <span className="text-[12px] text-[#4A5C73]">{x.rel} · {x.phone}</span>
                {x.oneDay ? <span className="block text-[12px] font-semibold text-[#8A5300]">Today only</span> : null}
              </div>
              {removing === x.id ? (
                <div className="flex flex-col gap-1.5">
                  <Button variant="danger" size="sm" disabled={busy} onClick={() => remove(x)}>Remove</Button>
                  <Button variant="secondary" size="sm" onClick={() => setRemoving(null)}>Keep</Button>
                </div>
              ) : <Button variant="dangerSoft" size="sm" onClick={() => setRemoving(x.id)}>Remove</Button>}
            </div>
          ))}
        </div>
      ) : <AlertBox kind="warn" label={null} title="Nobody is on the list yet">Add yourself and anyone else who collects {first}, like a driver or grandparent.</AlertBox>}
      {msg ? <p className="text-[13px] text-[#166534]" role="status">{msg}</p> : null}

      {adding ? (
        <div className="border border-sis-border rounded-xl p-4 flex flex-col gap-4 bg-sis-zebra">
          <Field label="Their full name" id="pk-n" error={errs.pName}><input id="pk-n" className={inputCls(errs.pName)} aria-invalid={!!errs.pName} value={v.name} onChange={e => set('name', e.target.value)} /></Field>
          <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-4">
            <Field label={`Relationship to ${first}`} id="pk-r" error={errs.pRel}>
              <select id="pk-r" className={inputCls(errs.pRel)} aria-invalid={!!errs.pRel} value={v.rel} onChange={e => set('rel', e.target.value)}>
                <option value="">Choose…</option>{p.rels.map(r => <option key={r}>{r}</option>)}
              </select>
            </Field>
            <Field label="Their phone number" id="pk-p" error={errs.pPhone}><input id="pk-p" type="tel" inputMode="tel" className={inputCls(errs.pPhone)} aria-invalid={!!errs.pPhone} placeholder="08031234567" value={v.phone} onChange={e => set('phone', e.target.value)} /></Field>
          </div>
          <div className="flex items-center gap-4 flex-wrap" data-err={errs.pPhoto ? '1' : '0'}>
            {v.photo ? <img src={v.photo} alt="" className="w-20 h-24 rounded-xl object-cover border border-sis-border" /> : <div className="w-20 h-24 rounded-xl border-2 border-dashed border-[#C5CDD6] flex items-center justify-center text-[12px] text-[#4A5C73] text-center px-2">Face photo</div>}
            <div className="flex flex-col gap-2">
              <input ref={camRef} type="file" accept="image/*" capture="user" className="hidden" onChange={e => pick(e.target.files[0])} />
              <input ref={galRef} type="file" accept="image/*" className="hidden" onChange={e => pick(e.target.files[0])} />
              <Button size="sm" onClick={() => camRef.current.click()}>Take a photo</Button>
              <Button variant="secondary" size="sm" onClick={() => galRef.current.click()}>Choose from gallery</Button>
            </div>
          </div>
          {errs.pPhoto ? <p className="text-[13px] text-[#B91C1C]" role="alert">{errs.pPhoto}</p> : null}
          <label className="flex items-start gap-3 text-[14px] cursor-pointer">
            <input type="checkbox" className="mt-0.5 w-5 h-5 accent-sis-blue flex-none" checked={v.oneDay} onChange={e => set('oneDay', e.target.checked)} />
            <span>Just for today <span className="block text-[12px] text-[#4A5C73]">e.g. an uncle collecting {first} once. They are removed automatically tomorrow.</span></span>
          </label>
          {siblings.length ? (
            <div className="flex flex-col gap-2">
              {siblings.map(x => (
                <label key={x.id} className="flex items-center gap-3 text-[14px] cursor-pointer">
                  <input type="checkbox" className="w-5 h-5 accent-sis-blue flex-none" checked={also.includes(x.id)} onChange={e => setAlso(a => (e.target.checked ? [...a, x.id] : a.filter(y => y !== x.id)))} />
                  Also allow them to pick up {x.firstName}
                </label>
              ))}
            </div>
          ) : null}
          <div className="flex gap-2.5">
            <Button disabled={busy} onClick={add}>{busy ? 'Saving…' : 'Add person'}</Button>
            <Button variant="secondary" onClick={() => { setAdding(false); setErrs({}); }}>Cancel</Button>
          </div>
        </div>
      ) : (
        <Button variant="secondary" onClick={() => { setAdding(true); setMsg(''); }}>+ Add a person who can pick up {first}</Button>
      )}
      {permanent >= p.max ? <p className="text-[12px] text-[#4A5C73]">You can have up to {p.max} regular pick-up people. Remove someone to add another (today-only people don&rsquo;t count).</p> : null}
    </section>
  );
}

export function ParentProfilePage({ token }) {
  const [d, setD] = useState(null);
  const [f, setF] = useState(null);
  const [loadErr, setLoadErr] = useState('');
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [photoErr, setPhotoErr] = useState('');
  const camRef = useRef(null);
  const galRef = useRef(null);

  useEffect(() => {
    document.title = 'Complete school profile';
    api('GET', `/api/profile-link?t=${encodeURIComponent(token)}`)
      .then(r => {
        setD(r);
        const s = r.student, g = r.guardian;
        setF({
          photo: s.photo, gender: s.gender, dob: s.dob, nationality: s.nationality, stateOrigin: s.stateOrigin, lga: s.lga, address: s.address,
          medical: { ...s.medical }, guardian: { ...g }, note: '', consent: false
        });
      })
      .catch(e => setLoadErr(e.message || 'This link could not be opened.'));
  }, [token]);

  // clear a field's error as soon as the parent changes it
  const G_ERR = { name: 'gName', rel: 'gRel', phone: 'gPhone', altPhone: 'gAltPhone', email: 'gEmail', emergName: 'emergName', emergPhone: 'emergPhone' };
  const clearErr = k => setErrs(e => { if (!e[k]) return e; const n = { ...e }; delete n[k]; return n; });
  const set = (k, v) => { clearErr(k); setF(x => ({ ...x, [k]: v })); };
  const setG = (k, v) => { clearErr(G_ERR[k] || k); setF(x => ({ ...x, guardian: { ...x.guardian, [k]: v } })); };
  const setM = (k, v) => { clearErr(k); setF(x => ({ ...x, medical: { ...x.medical, [k]: v } })); };

  const pickPhoto = async file => {
    if (!file) return;
    setPhotoErr('');
    try { set('photo', await shrinkPhoto(file)); } catch (e) { setPhotoErr(e.message); }
  };

  const submit = async e => {
    e.preventDefault();
    setBusy(true);
    setErrs({});
    try {
      await api('POST', '/api/profile-link', { t: token, ...f });
      setDone(true);
      window.scrollTo(0, 0);
    } catch (er) {
      setErrs(er.fields || {});
      if (!er.fields) setLoadErr(er.message);
      setTimeout(() => { const el = document.querySelector('[aria-invalid="true"], [data-err="1"]'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 50);
    } finally {
      setBusy(false);
    }
  };

  const theme = reportTheme(d?.school); // the school's colours, same as its report cards
  const wrap = children => (
    <div className="min-h-screen bg-sis-bg">
      <header style={{ background: theme.head, color: theme.headText }}>
        <div className="max-w-160 mx-auto px-5 py-5 flex items-center gap-3.5">
          <SchoolLogo school={d?.school} theme={theme} />
          <div className="min-w-0">
            <div className="text-[17px] font-extrabold leading-6" style={{ color: theme.headText }}>{d?.school?.name || 'School profile'}</div>
            {d?.school?.motto ? <div className="text-[12px] italic" style={{ color: theme.headSoft }}>&ldquo;{d.school.motto}&rdquo;</div> : null}
          </div>
        </div>
      </header>
      <main className="max-w-160 mx-auto px-4 py-6 flex flex-col gap-4">{children}</main>
    </div>
  );

  if (loadErr && !d) {
    return wrap(<AlertBox kind="bad" title="This link can't be opened">{loadErr}</AlertBox>);
  }
  if (!d || !f) return wrap(<p className="text-[14px] text-[#4A5C73]">Loading…</p>);

  const s = d.student;
  if (done) {
    return wrap(<>
      <section className="bg-white border border-sis-border rounded-2xl p-6 text-center flex flex-col gap-3 items-center">
        <div className="w-14 h-14 rounded-full bg-[#DCFCE7] text-[#166534] text-[28px] flex items-center justify-center">✓</div>
        <h1 className="text-[20px] font-bold text-sis-navy">Thank you!</h1>
        <p className="text-[14px]">{s.firstName}&rsquo;s profile has been sent to {d.school.name}.</p>
        <p className="text-[13px] text-[#4A5C73]">Made a mistake? Open this same link again before {fmtDay(d.expires.slice(0, 10))} to correct it.</p>
      </section>
      <PickupSection token={token} first={s.firstName} />
    </>);
  }

  const err = k => errs[k] || null;
  return wrap(<>
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <section className="bg-white border border-sis-border rounded-2xl p-5 max-sm:p-4">
        <h1 className="text-[20px] font-bold text-sis-navy">Complete {s.firstName}&rsquo;s school profile</h1>
        <p className="text-[14px] text-[#4A5C73] mt-1">It takes about 3 minutes. This private link is only for {s.firstName}.</p>
        <div className="mt-4 bg-sis-zebra border border-sis-border rounded-xl p-3.5 flex items-center gap-3">
          <div className="w-11 h-11 rounded-lg bg-sis-tint text-[#0B2545] font-bold flex items-center justify-center flex-none">{initials(s.name)}</div>
          <div className="min-w-0 text-[14px]">
            <div className="font-bold text-[#0B2545]">{s.name}</div>
            <div className="text-[12px] text-[#4A5C73]">Class {s.cls} · Admission No {s.id}</div>
          </div>
        </div>
        {d.submitted ? <p className="text-[13px] text-[#166534] mt-3">You already sent this profile. You can update it and send again.</p> : null}
        <p className="text-[12px] text-[#4A5C73] mt-3">Name or class wrong? Tell the school in the note at the bottom.</p>
      </section>

      <Section n="1" title="Photo" sub="A clear photo of your child's face, like a passport photo. Plain background is best.">
        <div className="flex items-center gap-4 flex-wrap" data-err={err('photo') ? '1' : '0'}>
          {f.photo ? (
            <img src={f.photo} alt={`${s.firstName}'s photo`} className="w-24 h-28 rounded-xl object-cover border border-sis-border" />
          ) : (
            <div className="w-24 h-28 rounded-xl border-2 border-dashed border-[#C5CDD6] flex items-center justify-center text-[12px] text-[#4A5C73] text-center px-2">No photo yet</div>
          )}
          <div className="flex flex-col gap-2">
            <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={e => pickPhoto(e.target.files[0])} />
            <input ref={galRef} type="file" accept="image/*" className="hidden" onChange={e => pickPhoto(e.target.files[0])} />
            <Button onClick={() => camRef.current.click()}>Take a photo</Button>
            <Button variant="secondary" onClick={() => galRef.current.click()}>Choose from gallery</Button>
          </div>
        </div>
        {err('photo') || photoErr ? <p className="text-[13px] text-[#B91C1C]" role="alert">{err('photo') || photoErr}</p> : null}
      </Section>

      <Section n="2" title={`About ${s.firstName}`}>
        <Field label="Gender" id="pp-g" error={err('gender')}>
          <div className="flex gap-2" role="radiogroup" aria-label="Gender">
            {['Male', 'Female'].map(g => (
              <button key={g} type="button" role="radio" aria-checked={f.gender === g} onClick={() => set('gender', g)}
                className={`flex-1 h-11 rounded-lg border text-[14px] font-semibold ${f.gender === g ? 'bg-sis-blue text-white border-sis-blue' : 'bg-white border-sis-border text-[#0B2545]'}`}>
                {g}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Date of birth" id="pp-dob" error={err('dob')}>
          <input id="pp-dob" type="date" className={inputCls(err('dob'))} aria-invalid={!!err('dob')} value={f.dob} max={new Date().toISOString().slice(0, 10)} onChange={e => set('dob', e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-4">
          <Field label="State of origin" id="pp-st" error={err('stateOrigin')}>
            <select id="pp-st" className={inputCls(err('stateOrigin'))} aria-invalid={!!err('stateOrigin')} value={f.stateOrigin} onChange={e => set('stateOrigin', e.target.value)}>
              <option value="">Choose…</option>
              {STATES.concat(f.stateOrigin && !STATES.includes(f.stateOrigin) ? [f.stateOrigin] : []).map(x => <option key={x}>{x}</option>)}
            </select>
          </Field>
          <Field label="LGA (optional)" id="pp-lga">
            <input id="pp-lga" className={inputCls(false)} value={f.lga} onChange={e => set('lga', e.target.value)} />
          </Field>
        </div>
        <Field label="Home address" id="pp-addr" error={err('address')}>
          <textarea id="pp-addr" rows={2} className={inputCls(err('address'))} aria-invalid={!!err('address')} value={f.address} onChange={e => set('address', e.target.value)} />
        </Field>
      </Section>

      <Section n="3" title="Health" sub="Helps the school care for your child in an emergency.">
        <div className="grid grid-cols-2 gap-4">
          <Field label="Blood group" id="pp-bg" error={err('bloodGroup')}>
            <select id="pp-bg" className={inputCls(err('bloodGroup'))} aria-invalid={!!err('bloodGroup')} value={f.medical.bloodGroup} onChange={e => setM('bloodGroup', e.target.value)}>
              <option value="">Choose…</option>
              {BLOOD.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Field>
          <Field label="Genotype" id="pp-ge" error={err('genotype')}>
            <select id="pp-ge" className={inputCls(err('genotype'))} aria-invalid={!!err('genotype')} value={f.medical.genotype} onChange={e => setM('genotype', e.target.value)}>
              <option value="">Choose…</option>
              {GENO.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Allergies (optional)" id="pp-al"><input id="pp-al" className={inputCls(false)} placeholder="e.g. groundnuts, penicillin, or None" value={f.medical.allergies} onChange={e => setM('allergies', e.target.value)} /></Field>
        <Field label="Medical conditions (optional)" id="pp-mc"><input id="pp-mc" className={inputCls(false)} placeholder="e.g. asthma, or None" value={f.medical.conditions} onChange={e => setM('conditions', e.target.value)} /></Field>
        <Field label="Special needs (optional)" id="pp-sn"><input id="pp-sn" className={inputCls(false)} placeholder="Anything the school should know" value={f.medical.specialNeeds} onChange={e => setM('specialNeeds', e.target.value)} /></Field>
      </Section>

      <Section n="4" title="Parent or guardian">
        <Field label="Your full name" id="pp-gn" error={err('gName')}>
          <input id="pp-gn" className={inputCls(err('gName'))} aria-invalid={!!err('gName')} value={f.guardian.name} onChange={e => setG('name', e.target.value)} />
        </Field>
        <Field label={`Relationship to ${s.firstName}`} id="pp-gr" error={err('gRel')}>
          <select id="pp-gr" className={inputCls(err('gRel'))} aria-invalid={!!err('gRel')} value={f.guardian.rel} onChange={e => setG('rel', e.target.value)}>
            <option value="">Choose…</option>
            {RELS.map(r => <option key={r}>{r}</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-4">
          <Field label="Phone number" id="pp-gp" error={err('gPhone')} help="The school sends attendance alerts to this number">
            <input id="pp-gp" type="tel" inputMode="tel" className={inputCls(err('gPhone'))} aria-invalid={!!err('gPhone')} value={f.guardian.phone} onChange={e => setG('phone', e.target.value)} placeholder="08031234567" />
          </Field>
          <Field label="Other phone (optional)" id="pp-ga" error={err('gAltPhone')}>
            <input id="pp-ga" type="tel" inputMode="tel" className={inputCls(err('gAltPhone'))} value={f.guardian.altPhone} onChange={e => setG('altPhone', e.target.value)} />
          </Field>
          <Field label="Email" id="pp-ge2" error={err('gEmail')}>
            <input id="pp-ge2" type="email" inputMode="email" className={inputCls(err('gEmail'))} value={f.guardian.email} onChange={e => setG('email', e.target.value)} />
          </Field>
          <Field label="Occupation (optional)" id="pp-go">
            <input id="pp-go" className={inputCls(false)} value={f.guardian.occupation} onChange={e => setG('occupation', e.target.value)} />
          </Field>
        </div>
        <div className="border-t border-sis-border pt-4 grid grid-cols-2 max-sm:grid-cols-1 gap-4">
          <Field label="Emergency contact name" id="pp-en" error={err('emergName')} help="Someone we can call if we can't reach you">
            <input id="pp-en" className={inputCls(err('emergName'))} aria-invalid={!!err('emergName')} value={f.guardian.emergName} onChange={e => setG('emergName', e.target.value)} />
          </Field>
          <Field label="Emergency contact phone" id="pp-ep" error={err('emergPhone')}>
            <input id="pp-ep" type="tel" inputMode="tel" className={inputCls(err('emergPhone'))} aria-invalid={!!err('emergPhone')} value={f.guardian.emergPhone} onChange={e => setG('emergPhone', e.target.value)} />
          </Field>
        </div>
      </Section>

      <section className="bg-white border border-sis-border rounded-2xl p-5 max-sm:p-4 flex flex-col gap-4">
        <Field label="Note to the school (optional)" id="pp-note" help="e.g. a spelling correction in your child's name">
          <textarea id="pp-note" rows={2} maxLength={500} className={inputCls(false)} value={f.note} onChange={e => set('note', e.target.value)} />
        </Field>
        <label className="flex items-start gap-3 text-[14px] cursor-pointer" data-err={err('consent') ? '1' : '0'}>
          <input type="checkbox" className="mt-1 w-5 h-5 accent-sis-blue flex-none" checked={f.consent} onChange={e => set('consent', e.target.checked)} />
          <span>I confirm these details are correct, and I agree to {d.school.name} keeping them in its school records.</span>
        </label>
        {err('consent') ? <p className="text-[13px] text-[#B91C1C]" role="alert">{err('consent')}</p> : null}
        {Object.keys(errs).length ? <AlertBox kind="bad" title="Please check the highlighted fields">Some answers are missing or need fixing.</AlertBox> : null}
        {loadErr ? <AlertBox kind="bad" title="Could not send">{loadErr}</AlertBox> : null}
        <Button type="submit" disabled={busy} className="h-12 text-[15px]">{busy ? 'Sending…' : `Send ${s.firstName}'s profile`}</Button>
      </section>
    </form>
    <PickupSection token={token} first={s.firstName} />
    <p className="text-[12px] text-center text-[#4A5C73] pb-4 flex items-center justify-center gap-1.5 flex-wrap"><SisMark size={14} /> Powered by SIS · Your details are only shared with {d.school.name}.</p>
  </>);
}
