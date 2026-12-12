import React, { useCallback, useEffect, useState } from 'react';
import { Bell, BellRing, CalendarDays, Check, ChevronRight, Download, GraduationCap, Home, PlusSquare, Share, ShieldCheck, X } from 'lucide-react';
import { api } from '../lib/api';
import { fmtDay, fmtHM, fmtWhen, initials, ordinal } from '../lib/format';
import { AlertBox, Button, Chip, EmptyBox } from '../components/ui';
import { ReportCardSheet, SchoolLogo, downloadReportCardHtml, reportTheme } from '../components/ReportCardSheet';
import { PickupSection } from './ParentProfilePage';

/* The parent app: opened from the family's private link (/?f=...), installed to the Home Screen,
   with free alerts (push notifications) instead of SMS. */

// Android offers "Install app" once, early; keep the offer until the parent taps the button
let installOffer = null;
const installListeners = new Set();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installOffer = e; installListeners.forEach(f => f(e)); });
}

const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const keyBytes = b64 => { const p = '='.repeat((4 - (b64.length % 4)) % 4); const s = atob((b64 + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(s, c => c.charCodeAt(0)); };

function setHeadLink(rel, href) {
  let el = document.querySelector(`link[rel="${rel}"]`);
  if (!el) { el = document.createElement('link'); el.rel = rel; document.head.appendChild(el); }
  el.href = href;
}
function setMeta(name, content) {
  let el = document.querySelector(`meta[name="${name}"]`);
  if (!el) { el = document.createElement('meta'); el.name = name; document.head.appendChild(el); }
  el.content = content;
}

// Install + turn on alerts, with steps for iPhone and Android
function AlertsSetup({ token, d, onToast }) {
  const [state, setState] = useState('checking'); // checking | on | off | denied | unsupported | ios-install
  const [busy, setBusy] = useState(false);
  const [offer, setOffer] = useState(installOffer);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const f = e => setOffer(e); installListeners.add(f);
    return () => installListeners.delete(f);
  }, []);

  useEffect(() => {
    (async () => {
      if (isIos() && !isStandalone()) return setState('ios-install');
      if (!pushSupported()) return setState('unsupported');
      if (Notification.permission === 'denied') return setState('denied');
      try {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        if (sub && Notification.permission === 'granted') {
          await api('POST', '/api/family/push', { t: token, sub: sub.toJSON() }); // make sure this link has it (e.g. after a new link)
          return setState('on');
        }
      } catch { /* fall through */ }
      setState('off');
    })();
  }, [token]);

  const turnOn = async () => {
    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { setState(perm === 'denied' ? 'denied' : 'off'); return; }
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      const key = keyBytes(d.push.publicKey);
      if (sub) {
        try { await api('POST', '/api/family/push', { t: token, sub: sub.toJSON() }); } catch { await sub.unsubscribe(); sub = null; }
      }
      if (!sub) {
        sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
        await api('POST', '/api/family/push', { t: token, sub: sub.toJSON() });
      }
      setState('on');
      await api('POST', '/api/family/push/test', { t: token });
      onToast('Alerts are on. We sent a test message to this phone.');
    } catch (e) {
      onToast(e.message || 'Alerts could not be turned on. Please try again.');
    } finally {
      setBusy(false);
    }
  };
  const install = async () => {
    if (!offer) return;
    offer.prompt();
    try { await offer.userChoice; } catch { /* ignore */ }
    installOffer = null; setOffer(null);
  };
  const test = async () => {
    setBusy(true);
    try { const r = await api('POST', '/api/family/push/test', { t: token }); onToast(r.delivered ? 'Test message sent. Check your notifications.' : 'This phone did not get it. Tap "Turn on alerts" again.'); }
    catch (e) { onToast(e.message); } finally { setBusy(false); }
  };

  if (state === 'checking' || hidden) return null;
  if (state === 'on') {
    return (
      <div className="flex items-center gap-3 bg-[#ECFDF5] border border-[#10B981]/40 rounded-2xl px-4 py-3">
        <BellRing size={20} className="text-[#047857] flex-none" aria-hidden="true" />
        <div className="flex-1 text-[13px] text-[#065F46]"><b>Alerts are on</b> on this phone.</div>
        <Button variant="ghost" size="sm" disabled={busy} onClick={test}>Test</Button>
        <button type="button" aria-label="Hide" className="text-[#065F46] p-1" onClick={() => setHidden(true)}><X size={16} /></button>
      </div>
    );
  }
  const first = d.children.map(c => c.firstName);
  const who = first.length > 1 ? `${first.slice(0, -1).join(', ')} and ${first[first.length - 1]}` : first[0];
  return (
    <section className="bg-white border-2 border-sis-blue/40 rounded-2xl p-4 flex flex-col gap-3 shadow-sm" aria-labelledby="setup-h">
      <div className="flex items-start gap-3">
        <span className="w-10 h-10 rounded-full bg-sis-tint text-sis-blue flex items-center justify-center flex-none"><Bell size={20} aria-hidden="true" /></span>
        <div>
          <h2 id="setup-h" className="text-[16px] font-bold text-sis-navy">Get free alerts on this phone</h2>
          <p className="text-[13px] text-[#4A5C73]">Know the moment {who} {first.length > 1 ? 'arrive' : 'arrives'}, {first.length > 1 ? 'leave' : 'leaves'} or {first.length > 1 ? 'are' : 'is'} collected. No SMS, no cost.</p>
        </div>
      </div>

      {state === 'ios-install' ? (
        <ol className="flex flex-col gap-2.5 text-[14px]">
          <li className="flex items-center gap-2.5"><span className="w-6 h-6 rounded-full bg-sis-blue text-white text-[12px] font-bold flex items-center justify-center flex-none">1</span><span>Open this link in <b>Safari</b> and tap <Share size={16} className="inline -mt-1" aria-label="Share" /> <b>Share</b> at the bottom.</span></li>
          <li className="flex items-center gap-2.5"><span className="w-6 h-6 rounded-full bg-sis-blue text-white text-[12px] font-bold flex items-center justify-center flex-none">2</span><span>Scroll down and tap <PlusSquare size={16} className="inline -mt-1" aria-hidden="true" /> <b>Add to Home Screen</b>, then <b>Add</b>.</span></li>
          <li className="flex items-center gap-2.5"><span className="w-6 h-6 rounded-full bg-sis-blue text-white text-[12px] font-bold flex items-center justify-center flex-none">3</span><span>Open <b>{d.school.short || d.school.name}</b> from your Home Screen and tap <b>Turn on alerts</b>.</span></li>
        </ol>
      ) : state === 'unsupported' ? (
        <AlertBox kind="warn" label={null} title="This browser can't show alerts">Open this link in <b>Chrome</b> on Android or <b>Safari</b> on iPhone.</AlertBox>
      ) : state === 'denied' ? (
        <AlertBox kind="warn" label={null} title="Alerts are blocked on this phone">
          Open your phone&rsquo;s <b>Settings → Notifications</b> (or the browser&rsquo;s site settings), allow notifications for this app, then come back and tap <b>Turn on alerts</b>.
        </AlertBox>
      ) : null}

      {state !== 'ios-install' && state !== 'unsupported' ? (
        <div className="flex gap-2.5 flex-wrap">
          <Button disabled={busy} onClick={turnOn}><BellRing size={16} aria-hidden="true" /> {busy ? 'Turning on…' : 'Turn on alerts'}</Button>
          {offer && !isStandalone() ? <Button variant="secondary" onClick={install}><Download size={16} aria-hidden="true" /> Install app</Button> : null}
        </div>
      ) : null}
      {!isIos() && !offer && !isStandalone() && state !== 'unsupported' ? (
        <p className="text-[12px] text-[#4A5C73]">To keep it on your Home Screen: tap the browser menu <b>⋮</b> then <b>Add to Home screen</b> (or <b>Install app</b>).</p>
      ) : null}
    </section>
  );
}

function Avatar({ c, size = 44 }) {
  return c.photo
    ? <img src={c.photo} alt="" className="rounded-full object-cover border border-sis-border flex-none" style={{ width: size, height: size }} />
    : <span className="rounded-full bg-sis-tint text-sis-navy font-bold flex items-center justify-center flex-none text-[13px]" style={{ width: size, height: size }}>{initials(c.name)}</span>;
}

function TodayCard({ c }) {
  const t = c.today;
  let tone = 'neutral', title = 'Not at school yet today', sub = 'You will get an alert when the gate scans the ID card.';
  if (t.schoolDay === false) { title = 'No school today'; sub = 'Alerts start again on the next school day.'; }
  if (t.collected) { tone = 'ok'; title = `Collected by ${t.collected.name}`; sub = `${t.collected.rel ? t.collected.rel + ' · ' : ''}${fmtWhen(t.collected.at)}`; }
  else if (t.dep) { tone = 'ok'; title = `Left school at ${fmtHM(t.dep)}`; sub = t.arr ? `Arrived at ${fmtHM(t.arr)}` : ''; }
  else if (t.arr) { tone = t.status === 'Late' ? 'warn' : 'ok'; title = `${t.status === 'Late' ? 'Arrived late' : 'Arrived'} at ${fmtHM(t.arr)}`; sub = 'In school now'; }
  else if (t.status === 'Absent') { tone = 'bad'; title = 'Marked absent today'; sub = 'Call the school if this is wrong.'; }
  const bar = { ok: 'bg-[#10B981]', warn: 'bg-[#F59E0B]', bad: 'bg-[#DC2626]', neutral: 'bg-[#C5CDD6]' }[tone];
  return (
    <section className="bg-white border border-sis-border rounded-2xl overflow-hidden">
      <div className={`h-1.5 ${bar}`} aria-hidden="true" />
      <div className="p-4 flex items-center gap-3.5">
        <Avatar c={c} size={52} />
        <div className="min-w-0">
          <div className="text-[12px] text-[#4A5C73]">{c.firstName} · {c.cls} · Today</div>
          <div className="text-[17px] font-bold text-sis-navy leading-6">{title}</div>
          {sub ? <div className="text-[13px] text-[#4A5C73]">{sub}</div> : null}
        </div>
      </div>
    </section>
  );
}

function DaysCard({ c }) {
  if (!c.days.length) return null;
  return (
    <section className="bg-white border border-sis-border rounded-2xl p-4 flex flex-col gap-2">
      <h2 className="text-[15px] font-bold text-sis-navy">Last school days</h2>
      <ul className="divide-y divide-sis-border">
        {c.days.map(x => (
          <li key={x.date} className="py-2 flex justify-between items-center gap-3 text-[13px]">
            <span className="font-medium">{fmtDay(x.date)}</span>
            <span className="text-[#4A5C73] text-right">
              {x.arr ? `In ${fmtHM(x.arr)}` : ''}{x.arr && x.dep ? ' · ' : ''}{x.dep ? `Out ${fmtHM(x.dep)}` : ''}
              {!x.arr && !x.dep ? <Chip label={x.status || 'Absent'} /> : x.status === 'Late' ? <span className="ml-1.5"><Chip label="Late" /></span> : null}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ParentApp({ token }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState('home');
  const [cid, setCid] = useState(null);
  const [toast, setToast] = useState('');
  const [report, setReport] = useState(null);
  const [opening, setOpening] = useState(false);

  const load = useCallback(() => api('GET', `/api/family?t=${encodeURIComponent(token)}`).then(r => { setD(r); setErr(''); }).catch(e => setErr(e.message || 'This link could not be opened.')), [token]);

  useEffect(() => {
    load();
    // install as this family's app: the school's name and logo
    setHeadLink('manifest', `/api/family/manifest?t=${encodeURIComponent(token)}`);
    setMeta('apple-mobile-web-app-capable', 'yes');
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
    const onShow = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [token, load]);

  useEffect(() => {
    if (!d) return;
    document.title = d.school.name;
    setMeta('apple-mobile-web-app-title', (d.school.short || d.school.name).slice(0, 14));
    setHeadLink('apple-touch-icon', d.school.appIcon || d.school.logo || '/apple-touch-icon.png'); // always the school's current logo
    if (!cid || !d.children.some(c => c.id === cid)) setCid(d.children[0].id);
  }, [d]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 4500); return () => clearTimeout(t); }, [toast]);

  if (err && !d) {
    return (
      <div className="min-h-screen bg-sis-bg flex items-center justify-center p-6">
        <div className="max-w-100 w-full"><AlertBox kind="bad" title="This link can't be opened">{err}</AlertBox></div>
      </div>
    );
  }
  if (!d) return <div className="min-h-screen bg-sis-bg flex items-center justify-center text-[#4A5C73]">Loading…</div>;

  const c = d.children.find(x => x.id === cid) || d.children[0];
  const theme = reportTheme(d.school);
  const anyPickup = d.children.some(x => x.pickup.enabled);
  const tabs = [['home', 'Home', Home], ['alerts', 'Messages', Bell], ['results', 'Results', GraduationCap], ...(anyPickup ? [['pickup', 'Pick-up', ShieldCheck]] : []), ['calendar', 'Calendar', CalendarDays]];
  const nameOf = id => (d.children.find(x => x.id === id) || {}).firstName;

  const pickupSource = {
    view: c.pickup,
    add: async (person, also) => { const r = await api('POST', '/api/family/pickup', { t: token, studentIds: [c.id, ...also], person }); setD(x => ({ ...x, children: x.children.map(k => ({ ...k, pickup: r.pickup[k.id] || k.pickup })) })); return r.pickup[c.id]; },
    remove: async person => { const r = await api('POST', '/api/family/pickup/remove', { t: token, id: person.id }); setD(x => ({ ...x, children: x.children.map(k => ({ ...k, pickup: r.pickup[k.id] || k.pickup })) })); return r.pickup[c.id]; }
  };
  const openProfile = async () => {
    setOpening(true);
    try { const r = await api('POST', '/api/family/profile-link', { t: token, studentId: c.id }); window.location.href = r.url; }
    catch (e) { setToast(e.message); setOpening(false); }
  };

  return (
    <div className="min-h-screen bg-sis-bg pb-[calc(76px+env(safe-area-inset-bottom))]">
      <header className="bg-white border-b border-sis-border sticky top-0 z-20" style={{ borderTop: `4px solid ${theme.main}` }}>
        <div className="max-w-160 mx-auto px-4 py-3 flex items-center gap-3">
          <SchoolLogo school={d.school} theme={theme} />
          <div className="min-w-0 flex-1">
            <div className="text-[16px] font-extrabold text-sis-navy leading-5 truncate">{d.school.name}</div>
            <div className="text-[12px] text-[#4A5C73] truncate">Parent app · {d.parent.name}</div>
          </div>
        </div>
        {d.children.length > 1 ? (
          <div className="max-w-160 mx-auto px-4 pb-3 flex gap-2 overflow-x-auto" role="tablist" aria-label="Children">
            {d.children.map(x => (
              <button key={x.id} type="button" role="tab" aria-selected={x.id === c.id} onClick={() => setCid(x.id)}
                className={`flex items-center gap-2 pl-1 pr-3.5 py-1 rounded-full border text-[14px] whitespace-nowrap ${x.id === c.id ? 'bg-sis-navy text-white border-sis-navy' : 'bg-white border-sis-border text-sis-navy'}`}>
                <Avatar c={x} size={28} /> {x.firstName}
              </button>
            ))}
          </div>
        ) : null}
      </header>

      <main className="max-w-160 mx-auto px-4 py-4 flex flex-col gap-4">
        {tab === 'home' ? (
          <>
            <AlertsSetup token={token} d={d} onToast={setToast} />
            <TodayCard c={c} />
            {c.results[0] ? (
              <button type="button" onClick={() => setTab('results')} className="bg-white border border-sis-border rounded-2xl p-4 flex items-center gap-3 text-left">
                <GraduationCap size={22} className="text-sis-blue flex-none" aria-hidden="true" />
                <span className="flex-1 min-w-0"><b className="block text-[15px] text-sis-navy">{c.results[0].term} results</b>
                  <span className="text-[13px] text-[#4A5C73]">{c.results[0].early ? `${c.results[0].counts.Achieved} of ${c.results[0].subjects} achieved` : `Average ${c.results[0].avg}% · ${ordinal(c.results[0].pos)} of ${c.results[0].of}`}</span></span>
                <ChevronRight size={18} className="text-[#4A5C73]" aria-hidden="true" />
              </button>
            ) : null}
            <DaysCard c={c} />
            {d.profileLinks ? <Button variant="secondary" disabled={opening} onClick={openProfile}>{opening ? 'Opening…' : `Update ${c.firstName}'s photo and details`}</Button> : null}
          </>
        ) : null}

        {tab === 'alerts' ? (
          <section className="bg-white border border-sis-border rounded-2xl p-4 flex flex-col gap-1">
            <h2 className="text-[15px] font-bold text-sis-navy mb-1">Messages from the school</h2>
            {d.messages.length ? (
              <ul className="divide-y divide-sis-border">
                {d.messages.map(m => (
                  <li key={m.id} className="py-3 flex flex-col gap-0.5">
                    <span className="text-[12px] text-[#4A5C73]">{m.studentId ? `${nameOf(m.studentId)} · ` : ''}{m.kind} · {fmtWhen(m.at)}</span>
                    <span className="text-[14px]">{m.body}</span>
                  </li>
                ))}
              </ul>
            ) : <EmptyBox title="No messages yet" msg="Alerts about arrivals, pick-up, results and school dates will show here." />}
          </section>
        ) : null}

        {tab === 'results' ? (
          <section className="bg-white border border-sis-border rounded-2xl p-4 flex flex-col gap-3">
            <h2 className="text-[15px] font-bold text-sis-navy">{c.firstName}&rsquo;s results</h2>
            {c.results.length ? c.results.map(r => (
              <div key={r.term} className="flex justify-between items-center gap-3 border border-sis-border rounded-xl p-3">
                <div className="min-w-0">
                  <b className="block text-[14px]">{r.term}</b>
                  <span className="text-[12px] text-[#4A5C73]">{r.cls} · {r.early ? `${r.counts.Achieved} of ${r.subjects} achieved` : `Average ${r.avg}% · ${ordinal(r.pos)} of ${r.of}`}</span>
                </div>
                <Button size="sm" onClick={() => setReport(r)}>View</Button>
              </div>
            )) : <EmptyBox title="No results yet" msg="Report cards show here once the school publishes them. You will get an alert." />}
          </section>
        ) : null}

        {tab === 'pickup' ? (
          c.pickup.enabled ? (
            <PickupSection key={c.id} first={c.firstName} source={pickupSource}
              siblings={d.children.filter(x => x.id !== c.id && x.pickup.enabled).map(x => ({ id: x.id, firstName: x.firstName }))} />
          ) : <AlertBox kind="info" label={null} title={`Safe pick-up isn't used for ${c.cls}`}>The school only uses safe pick-up for younger classes.</AlertBox>
        ) : null}

        {tab === 'calendar' ? (
          <section className="bg-white border border-sis-border rounded-2xl p-4 flex flex-col gap-1">
            <h2 className="text-[15px] font-bold text-sis-navy mb-1">Coming up at school</h2>
            {d.events.length ? (
              <ul className="divide-y divide-sis-border">
                {d.events.map(e => (
                  <li key={e.id} className="py-3 flex gap-3">
                    <span className="w-12 flex-none text-center rounded-lg bg-sis-tint py-1">
                      <span className="block text-[11px] uppercase text-[#4A5C73]">{new Date(e.eventDate + 'T12:00:00').toLocaleDateString('en-GB', { month: 'short' })}</span>
                      <span className="block text-[18px] font-extrabold text-sis-navy leading-5">{e.eventDate.slice(8)}</span>
                    </span>
                    <span className="min-w-0">
                      <b className="block text-[14px]">{e.title}</b>
                      <span className="block text-[12px] text-[#4A5C73]">{[e.category, e.startTime ? fmtHM(e.startTime) : '', e.location].filter(Boolean).join(' · ')}</span>
                      {e.description ? <span className="block text-[13px] mt-0.5">{e.description}</span> : null}
                    </span>
                  </li>
                ))}
              </ul>
            ) : <EmptyBox title="Nothing coming up" msg="School dates show here as soon as the school adds them." />}
          </section>
        ) : null}
      </main>

      <nav className="fixed bottom-0 inset-x-0 bg-white border-t border-sis-border z-20 pb-[env(safe-area-inset-bottom)]" aria-label="Parent app">
        <div className="max-w-160 mx-auto flex">
          {tabs.map(([k, label, Icon]) => (
            <button key={k} type="button" onClick={() => { setTab(k); window.scrollTo(0, 0); }} aria-current={tab === k ? 'page' : undefined}
              className={`flex-1 flex flex-col items-center gap-0.5 pt-2.5 pb-2 text-[11px] font-semibold ${tab === k ? 'text-sis-blue' : 'text-[#4A5C73]'}`}>
              <Icon size={21} aria-hidden="true" strokeWidth={tab === k ? 2.4 : 1.8} />
              {label}
            </button>
          ))}
        </div>
      </nav>

      {toast ? (
        <div role="status" className="fixed top-3 inset-x-3 z-50 max-w-120 mx-auto bg-white border border-sis-border rounded-xl shadow-lg px-4 py-3 flex items-center gap-2.5 text-[14px]">
          <Check size={18} className="text-[#047857] flex-none" aria-hidden="true" /> {toast}
        </div>
      ) : null}

      {report ? (
        <div className="fixed inset-0 z-40 bg-white overflow-y-auto" role="dialog" aria-label={`${report.term} report card`}>
          <div className="sticky top-0 bg-white border-b border-sis-border px-4 py-2.5 flex justify-between items-center gap-2 no-print">
            <Button variant="secondary" size="sm" onClick={() => setReport(null)}><X size={16} aria-hidden="true" /> Close</Button>
            <Button size="sm" onClick={() => downloadReportCardHtml({ school: d.school, student: c.student, cls: report.cls || c.cls, term: report.term, report })}><Download size={16} aria-hidden="true" /> Download</Button>
          </div>
          <div className="p-3"><ReportCardSheet school={d.school} student={c.student} cls={report.cls || c.cls} term={report.term} report={report} /></div>
        </div>
      ) : null}
    </div>
  );
}
