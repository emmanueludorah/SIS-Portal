import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownRight, ArrowRight, Award, Bell, BookOpen, Building2, Check, Clock, CreditCard, FileText,
  Baby, GraduationCap, LifeBuoy, Mail, MapPin, Menu, MonitorCheck, Phone, QrCode, ShieldCheck, Smartphone, Sparkles, Users, X, Zap
} from 'lucide-react';
import { api } from '../lib/api';
import { TERM_NAMES, isEmail, naira, pwChecklist, sessionNow, termNow } from '../lib/format';
import { AlertBox, Field, Modal, PasswordRules, inputCls } from '../components/ui';
import { coloursFromImage } from '../components/ReportCardSheet';
import { PLAN_LIST } from '../lib/plans';
import { SisMark, SisTile } from '../components/SisLogo';
import { GoogleSignInButton, readGoogleCredential } from '../components/GoogleSignIn';

/* ------------------------------------------------------------------ data */
const NAV_ITEMS = [['platform', 'Platform'], ['roles', 'Roles'], ['pricing', 'Pricing'], ['about', 'Why SIS'], ['contact', 'Contact']];

const KEYWORDS = ['Attendance', 'Results', 'Report cards', 'Early years', 'Safe pick-up', 'CBT exams', 'ID cards', 'Parent links', 'Promotion', 'Billing'];

const MODULES = [
  { key: 'gate', icon: QrCode, name: 'Gate & attendance', tag: 'Check in', title: 'Attendance',
    desc: 'QR ID cards are scanned at the gate. Parents get an SMS the moment their child arrives, is late or leaves.',
    point: 'Know who is in school, in real time.', tint: '#E8F1F2' },
  { key: 'results', icon: Award, name: 'Results & report cards', tag: 'Assess', title: 'Report cards',
    desc: 'Teachers enter CA and exam scores. Class position, averages and cumulative results are worked out for you. Print a whole class in one click.',
    point: 'Days of calculation, done in seconds.', tint: '#EDF2F7' },
  { key: 'early', icon: Baby, name: 'Early years', tag: 'Nurture', title: 'Early years',
    desc: 'Creche, Nursery and KG get skill-rating report cards (Emerging, Developing, Achieved), a class register for teachers, and safe pick-up: staff check a photo before releasing each child, and the parent gets an SMS.',
    point: 'Little ones, looked after properly.', tint: '#E8F1F2' },
  { key: 'cbt', icon: MonitorCheck, name: 'CBT exams', tag: 'Practice', title: 'CBT exams',
    desc: 'Question banks, timed exams, autosave and tab-switch warnings. Objective questions mark themselves.',
    point: 'Exams without the paper chase.', tint: '#E8F1F2' },
  { key: 'parents', icon: Users, name: 'Parent links', tag: 'Connect', title: 'Parent links',
    desc: 'Send each parent a private link. They add the photo and details from their phone, so your staff never type a profile.',
    point: 'Your school live in 24 hours.', tint: '#EDF2F7' },
  { key: 'promotion', icon: GraduationCap, name: 'Promotion', tag: 'Grow', title: 'Promotion',
    desc: 'Close the session in one go: promote, repeat or graduate whole classes, then start the new session.',
    point: 'A new session in minutes, not weeks.', tint: '#E8F1F2' },
  { key: 'billing', icon: CreditCard, name: 'Billing & payments', tag: 'Operate', title: 'Billing',
    desc: 'Simple per-student pricing, volume discounts and simple bank transfer payments. Invoices and reminders run themselves.',
    point: 'Pay online. Stay active.', tint: '#EDF2F7' }
];

const ROLES = [
  { icon: Building2, title: 'Proprietors & admins', points: ['Live attendance and results', 'Billing, invoices and payments', 'Promotion and student records'] },
  { icon: BookOpen, title: 'Teachers', points: ['Score entry in minutes', 'CBT tests and question banks', 'Class register and report comments'] },
  { icon: GraduationCap, title: 'Students', points: ['Results and report cards', 'Live CBT exams', 'Digital ID card'] },
  { icon: Bell, title: 'Parents', points: ['Arrival, late and absence alerts', 'Choose who can pick up their child', "Complete their child's profile by phone"] }
];

const PLANS_DATA = PLAN_LIST; // shared with the Billing page (src/lib/plans.js)

const SETUP = [
  { t: 'Send us your Excel list', s: 'Students imported in one upload' },
  { t: 'Parent links go out', s: 'By SMS or WhatsApp' },
  { t: 'Teachers start', s: 'Attendance and scores' },
  { t: 'First report cards', s: 'Printed in one click' }
];

/* ------------------------------------------------------------------ helpers */
function resizeLogo(file, cb) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(200 / img.width, 200 / img.height, 1);
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * scale));
      c.height = Math.max(1, Math.round(img.height * scale));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      cb(c.toDataURL('image/png'));
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
}

const reduced = () => typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Adds "is-in" to every [data-reveal] element inside the page once it scrolls into view
function useReveal(rootRef) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    const els = root.querySelectorAll('[data-reveal]');
    if (reduced() || !('IntersectionObserver' in window)) { els.forEach(el => el.classList.add('is-in')); return undefined; }
    const io = new IntersectionObserver(entries => entries.forEach(en => {
      if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); }
    }), { threshold: 0.18, rootMargin: '0px 0px -40px 0px' });
    els.forEach(el => io.observe(el));
    return () => io.disconnect();
  }, [rootRef]);
}

function useInView(threshold = 0.35) {
  const ref = useRef(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    if (reduced() || !('IntersectionObserver' in window)) { setSeen(true); return undefined; }
    const io = new IntersectionObserver(([en]) => { if (en.isIntersecting) { setSeen(true); io.disconnect(); } }, { threshold });
    io.observe(el);
    return () => io.disconnect();
  }, [threshold]);
  return [ref, seen];
}

function CountUp({ to, run, dur = 1600, format = n => n.toLocaleString('en-NG') }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!run) return undefined;
    if (reduced()) { setN(to); return undefined; }
    let raf, start;
    const step = t => {
      if (!start) start = t;
      const p = Math.min(1, (t - start) / dur);
      setN(Math.round(to * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [to, run, dur]);
  return <>{format(n)}</>;
}

// Words that fade from light grey to ink one after another when the heading scrolls in
function Words({ text, className = '' }) {
  return (
    <span className={className}>
      {text.split(' ').map((w, i) => (
        <React.Fragment key={i}>
          <span className="lp-word" style={{ '--i': i }}>{w}</span>{' '}
        </React.Fragment>
      ))}
    </span>
  );
}

// Card that tilts toward the cursor in 3D, with a soft glare
function Tilt({ children, className = '', max = 8, style }) {
  const ref = useRef(null);
  const move = e => {
    const el = ref.current;
    if (!el || reduced()) return;
    const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    el.style.setProperty('--ry', `${(x - 0.5) * max * 2}deg`);
    el.style.setProperty('--rx', `${(0.5 - y) * max * 2}deg`);
    el.style.setProperty('--gx', `${x * 100}%`);
    el.style.setProperty('--gy', `${y * 100}%`);
  };
  const leave = () => { const el = ref.current; if (el) { el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg'); } };
  return (
    <div ref={ref} onMouseMove={move} onMouseLeave={leave} className={`lp-tilt ${className}`} style={style}>
      {children}
      <span className="lp-glare" aria-hidden="true" />
    </div>
  );
}

function Eyebrow({ n, children, light = false }) {
  return (
    <div className={`lp-mono flex items-center gap-2.5 ${light ? 'text-white/70' : 'text-[#8796A8]'}`}>
      {n ? <span>{n} —</span> : <span className="w-2 h-2 rounded-full bg-[#0F9DA8]" aria-hidden="true" />}
      <span>{children}</span>
    </div>
  );
}

function ArrowLink({ children, onClick, dark = false }) {
  return (
    <button type="button" onClick={onClick}
      className={`group inline-flex items-center gap-4 pb-2.5 border-b bg-transparent text-[15px] font-semibold cursor-pointer ${dark ? 'border-white/40 text-white' : 'border-[#0B2545] text-[#0B2545]'}`}>
      {children}
      <span className="w-8 h-8 rounded-full bg-[#0F9DA8] text-white flex items-center justify-center transition-transform duration-300 group-hover:translate-x-1 group-hover:-rotate-45">
        <ArrowRight className="w-4 h-4" aria-hidden="true" />
      </span>
    </button>
  );
}

/* ------------------------------------------------------------------ hero 3D orbit */
const NODES = [
  { icon: QrCode, label: 'Attendance', sub: 'Check in', x: 8, y: 30, z: 70, tint: '#DDECEE', fd: '0s' },
  { icon: Award, label: 'Report cards', sub: 'Assess', x: 79, y: 22, z: 110, tint: '#E0E9F3', fd: '-1.5s' },
  { icon: MonitorCheck, label: 'CBT', sub: 'Practice', x: 88, y: 58, z: 40, tint: '#DDECEE', fd: '-3s' },
  { icon: CreditCard, label: 'Billing', sub: 'Operate', x: 70, y: 84, z: 90, tint: '#E0E9F3', fd: '-2.2s' },
  { icon: Users, label: 'Parents', sub: 'Connect', x: 30, y: 86, z: 60, tint: '#DDECEE', fd: '-4s' },
  { icon: GraduationCap, label: 'Promotion', sub: 'Grow', x: 3, y: 64, z: 100, tint: '#E0E9F3', fd: '-0.8s' }
];

function HeroOrbit() {
  const stage = useRef(null);
  const scene = useRef(null);
  const move = useCallback(e => {
    const st = stage.current, sc = scene.current;
    if (!st || !sc || reduced()) return;
    const r = st.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    sc.style.setProperty('--ry', `${-10 + (x - 0.5) * 22}deg`);
    sc.style.setProperty('--rx', `${6 + (0.5 - y) * 16}deg`);
  }, []);
  const leave = () => { const sc = scene.current; if (sc) { sc.style.setProperty('--ry', '-10deg'); sc.style.setProperty('--rx', '6deg'); } };

  return (
    <div ref={stage} onMouseMove={move} onMouseLeave={leave} className="lp-stage relative w-full max-w-155 aspect-square mx-auto select-none" aria-hidden="true">
      <div ref={scene} className="lp-scene w-full h-full">
        {/* big tinted planet behind */}
        <div className="lp-z rounded-full" style={{ '--z': '-120px', left: '30%', top: '2%', width: '66%', height: '66%', background: 'radial-gradient(circle at 35% 30%, #E9F2F3, #D2E4E6 70%)' }} />
        {/* rings */}
        <div className="lp-z rounded-full border border-[#D5DFEA]" style={{ '--z': '-40px', inset: '6%' }} />
        <div className="lp-z rounded-full border border-dashed border-[#BCD3E3] lp-spin" style={{ '--z': '-20px', inset: '16%' }} />
        <div className="lp-z rounded-full border border-[#E1E8F0]" style={{ '--z': '0px', inset: '26%' }} />
        {/* tilted 3D orbit with a satellite */}
        <div className="lp-z" style={{ '--z': '0px', inset: '12%' }}>
          <div className="w-full h-full rounded-full border-2 border-[#0F9DA8]/35 lp-orbit3d">
            <span className="absolute -top-2 left-1/2 w-4 h-4 -ml-2 rounded-full bg-[#0F9DA8] shadow-[0_0_8px_1px_rgba(15,157,168,.3)]" />
          </div>
        </div>
        {/* connector lines */}
        <svg className="lp-z w-full h-full" style={{ '--z': '10px', inset: 0 }} viewBox="0 0 100 100" preserveAspectRatio="none">
          {NODES.map((n, i) => (
            <line key={i} x1="50" y1="50" x2={n.x + 4} y2={n.y + 4} stroke="#C9D6E3" strokeWidth="0.25" strokeDasharray="1.2 1.2" />
          ))}
        </svg>
        {/* central sphere */}
        <div className="lp-z" style={{ '--z': '80px', left: '50%', top: '50%', width: '25%', height: '25%', marginLeft: '-12.5%', marginTop: '-12.5%' }}>
          <span className="absolute inset-0 rounded-full bg-[#0F9DA8]/25 lp-ping" />
          <div className="relative w-full h-full rounded-full lp-sphere flex flex-col items-center justify-center">
            <SisMark title="SIS" className="w-[42%]! h-auto!" />
            <span className="lp-mono text-[8px]! text-[#0F9DA8] tracking-[.25em]!">Core</span>
          </div>
        </div>
        {/* nodes */}
        {NODES.map(n => {
          const Icon = n.icon;
          return (
            <div key={n.label} className="lp-z" style={{ '--z': `${n.z}px`, left: `${n.x}%`, top: `${n.y}%` }}>
              <div className="lp-float flex items-center gap-2.5" style={{ '--fd': n.fd }}>
                <span className="w-11 h-11 max-sm:w-9 max-sm:h-9 rounded-full flex items-center justify-center border border-white shadow-[0_4px_10px_-6px_rgba(11,37,69,.22)]" style={{ background: n.tint }}>
                  <Icon className="w-5 h-5 max-sm:w-4 max-sm:h-4 text-[#0B2545]" />
                </span>
                <span className="leading-tight max-sm:hidden">
                  <span className="block text-[13px] font-semibold text-[#0B2545]">{n.label}</span>
                  <span className="lp-mono text-[9px]! text-[#8796A8]">{n.sub}</span>
                </span>
              </div>
            </div>
          );
        })}
        {/* floating glass stat cards (closest to the viewer) */}
        <div className="lp-z max-md:hidden" style={{ '--z': '150px', left: '-6%', top: '2%' }}>
          <div className="lp-float rounded-2xl bg-white border border-[#E4EBF2] shadow-[0_10px_22px_-18px_rgba(11,37,69,.25)] px-4 py-3 w-50" style={{ '--fd': '-2s', '--fdur': '7s' }}>
            <div className="lp-mono text-[9px]! text-[#8796A8]">Present today</div>
            <div className="flex items-baseline gap-1.5 mt-1"><span className="text-[22px] font-bold tracking-tight">1,182</span><span className="text-[12px] text-[#8796A8]">/ 1,240</span></div>
            <div className="h-1.5 rounded-full bg-[#E8F1F2] mt-2 overflow-hidden"><div className="h-full w-[95%] rounded-full bg-[#0F9DA8]" /></div>
          </div>
        </div>
        <div className="lp-z max-md:hidden" style={{ '--z': '170px', left: '60%', top: '93%' }}>
          <div className="lp-float rounded-2xl bg-[#0B2545] text-white shadow-[0_12px_24px_-18px_rgba(11,37,69,.4)] px-4 py-3 flex items-center gap-3" style={{ '--fd': '-4s', '--fdur': '8s' }}>
            <span className="w-8 h-8 rounded-full bg-[#0F9DA8] flex items-center justify-center"><Check className="w-4 h-4" /></span>
            <span className="leading-tight"><span className="block text-[13px] font-semibold">JSS 2A report cards</span><span className="lp-mono text-[9px]! text-white/60">Ready to print</span></span>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ module mock visuals */
function ModuleVisual({ k }) {
  if (k === 'gate') {
    return (
      <div className="lp-stage w-56 h-72 mx-auto">
        <div className="lp-flip relative w-full h-full">
          <div className="lp-face absolute inset-0 rounded-2xl bg-white border border-[#E4EBF2] shadow-[0_14px_28px_-22px_rgba(11,37,69,.3)] overflow-hidden">
            <div className="h-16 bg-[#0B2545] flex items-center px-4 gap-2"><SisTile size={28} tile="white" radius={8} /><span className="text-white text-[12px] font-semibold">Student ID card</span></div>
            <div className="p-4 flex gap-3 items-center"><span className="w-14 h-16 rounded-lg bg-[#E8F1F2]" /><span className="flex flex-col gap-1.5"><span className="w-24 h-2.5 rounded bg-[#0B2545]/80" /><span className="w-16 h-2 rounded bg-[#C6D1DD]" /><span className="w-20 h-2 rounded bg-[#C6D1DD]" /></span></div>
            <div className="mx-4 grid grid-cols-6 gap-1 p-2 rounded-lg bg-[#F2F5F7]">{Array.from({ length: 36 }, (_, i) => <span key={i} className={`aspect-square rounded-[2px] ${(i * 7 + (i % 5)) % 3 ? 'bg-[#0B2545]' : 'bg-transparent'}`} />)}</div>
          </div>
          <div className="lp-face absolute inset-0 rounded-2xl bg-[#0F9DA8] text-white flex flex-col items-center justify-center gap-2 shadow-[0_14px_28px_-22px_rgba(11,37,69,.3)]" style={{ transform: 'rotateY(180deg)' }}>
            <Check className="w-10 h-10" /><span className="text-[15px] font-semibold">Arrived 7:42 AM</span><span className="lp-mono text-[9px]! text-white/80">SMS sent to parent</span>
          </div>
        </div>
      </div>
    );
  }
  if (k === 'results') {
    return (
      <Tilt className="w-72 rounded-2xl bg-white border border-[#E4EBF2] shadow-[0_14px_28px_-22px_rgba(11,37,69,.28)] p-4 mx-auto" max={10}>
        <div className="flex justify-between items-center"><span className="text-[13px] font-semibold">Term 1 report</span><span className="lp-mono text-[9px]! text-[#0F9DA8]">1st of 38</span></div>
        {[['Mathematics', 92], ['English', 84], ['Basic Science', 88], ['Civic Education', 79]].map(([s, v], i) => (
          <div key={s} className="mt-3"><div className="flex justify-between text-[12px]"><span>{s}</span><b>{v}</b></div>
            <div className="h-1.5 rounded-full bg-[#EDF2F7] mt-1 overflow-hidden"><div className="h-full rounded-full bg-[#2D9CDB] lp-reveal is-in" style={{ width: `${v}%`, '--d': `${i * 120}ms` }} /></div></div>
        ))}
        <div className="mt-4 flex justify-between items-center border-t border-[#E4EBF2] pt-3"><span className="lp-mono text-[9px]! text-[#8796A8]">Average</span><span className="text-[20px] font-bold">85.8%</span></div>
      </Tilt>
    );
  }
  if (k === 'early') {
    const R = [['Literacy & Phonics', 3], ['Numeracy', 2], ['Rhymes & Songs', 3], ['Social Habits', 1]];
    const L = ['Emerging', 'Developing', 'Achieved'], C = ['#D97706', '#2D9CDB', '#0F9DA8'];
    return (
      <div className="flex flex-col gap-3 items-center">
        <Tilt className="w-72 rounded-2xl bg-white border border-[#E4EBF2] shadow-[0_14px_28px_-22px_rgba(11,37,69,.28)] p-4" max={10}>
          <div className="flex justify-between items-center"><span className="text-[13px] font-semibold">Nursery 1 report</span><span className="lp-mono text-[9px]! text-[#0F9DA8]">Early years</span></div>
          {R.map(([a, n]) => (
            <div key={a} className="mt-2.5 flex justify-between items-center text-[12px]"><span>{a}</span>
              <span className="flex items-center gap-1.5"><span className="flex gap-0.5">{[1, 2, 3].map(i => <span key={i} className="w-2 h-2 rounded-full" style={{ background: i <= n ? C[n - 1] : '#E4EBF2' }} />)}</span><b className="w-17 text-right" style={{ color: C[n - 1] }}>{L[n - 1]}</b></span></div>
          ))}
        </Tilt>
        <div className="w-72 rounded-2xl bg-[#0B2545] text-white px-4 py-3 flex items-center gap-3 lp-float" style={{ '--fdur': '3.2s' }}>
          <ShieldCheck className="w-5 h-5 text-[#5FD3DB] flex-none" /><span className="text-[12px] leading-4"><b className="block text-[13px]">Ada collected by Aunty Chioma</b><span className="text-white/70">2:41 PM · photo checked · SMS sent</span></span>
        </div>
      </div>
    );
  }
  if (k === 'cbt') {
    return (
      <Tilt className="w-72 rounded-2xl bg-white border border-[#E4EBF2] shadow-[0_14px_28px_-22px_rgba(11,37,69,.28)] p-4 mx-auto" max={10}>
        <div className="flex justify-between items-center"><span className="lp-mono text-[9px]! text-[#8796A8]">Question 7 of 40</span><span className="flex items-center gap-1 text-[12px] font-semibold text-[#0F9DA8]"><Clock className="w-3.5 h-3.5" /><span className="lp-blink">24:18</span></span></div>
        <p className="text-[14px] font-semibold mt-3">What is the value of x if 3x + 5 = 20?</p>
        {['x = 3', 'x = 5', 'x = 7', 'x = 15'].map((o, i) => (
          <div key={o} className={`mt-2 px-3 py-2 rounded-lg border text-[13px] flex items-center gap-2 ${i === 1 ? 'border-[#0F9DA8] bg-[#E8F1F2]' : 'border-[#E4EBF2]'}`}>
            <span className={`w-4 h-4 rounded-full border ${i === 1 ? 'border-[#0F9DA8] bg-[#0F9DA8]' : 'border-[#C6D1DD]'}`} />{o}</div>
        ))}
        <div className="lp-mono text-[9px]! text-[#8796A8] mt-3">Autosaved</div>
      </Tilt>
    );
  }
  if (k === 'parents') {
    return (
      <Tilt className="w-52 h-80 rounded-[28px] bg-[#0B2545] p-2.5 shadow-[0_16px_30px_-22px_rgba(11,37,69,.4)] mx-auto" max={12}>
        <div className="w-full h-full rounded-[22px] bg-white p-3 flex flex-col gap-2">
          <div className="mx-auto w-14 h-1.5 rounded-full bg-[#E4EBF2]" />
          <span className="text-[12px] font-semibold mt-1">Complete Chioma&rsquo;s profile</span>
          <span className="w-16 h-20 rounded-xl bg-[#E8F1F2] mx-auto flex items-center justify-center"><Smartphone className="w-5 h-5 text-[#0F9DA8]" /></span>
          {[70, 85, 60, 90].map((w, i) => <span key={i} className="h-6 rounded-md border border-[#E4EBF2] bg-[#F2F5F7]" style={{ width: `${w}%` }} />)}
          <span className="mt-auto h-8 rounded-lg bg-[#0F9DA8] text-white text-[11px] font-semibold flex items-center justify-center">Send profile</span>
        </div>
      </Tilt>
    );
  }
  if (k === 'promotion') {
    return (
      <div className="flex items-center gap-3 justify-center">
        {['JSS 1A', 'JSS 2A', 'JSS 3A'].map((c, i) => (
          <React.Fragment key={c}>
            <Tilt className={`w-24 h-28 rounded-2xl border flex flex-col items-center justify-center gap-1 ${i === 1 ? 'bg-[#0B2545] text-white border-[#0B2545]' : 'bg-white border-[#E4EBF2]'}`} max={14}>
              <span className="text-[15px] font-bold">{c}</span><span className={`lp-mono text-[9px]! ${i === 1 ? 'text-white/60' : 'text-[#8796A8]'}`}>{['2025/26', '2026/27', '2027/28'][i]}</span>
            </Tilt>
            {i < 2 ? <ArrowRight className="w-5 h-5 text-[#0F9DA8] lp-float" style={{ '--fdur': '2.4s' }} /> : null}
          </React.Fragment>
        ))}
      </div>
    );
  }
  return (
    <Tilt className="w-72 rounded-2xl bg-white border border-[#E4EBF2] shadow-[0_14px_28px_-22px_rgba(11,37,69,.28)] p-4 mx-auto" max={10}>
      <div className="flex justify-between items-center"><span className="text-[13px] font-semibold">Invoice INV-1052</span><span className="px-2 py-0.5 rounded-full bg-[#E8F1F2] text-[#0C858E] text-[11px] font-semibold">Paid</span></div>
      {[['1,240 students × ₦2,000', '₦2,480,000'], ['Volume discount (10%)', '−₦248,000']].map(([a, b]) => (
        <div key={a} className="flex justify-between text-[12px] mt-3"><span className="text-[#5B6B80]">{a}</span><b className={b.startsWith('−') ? 'text-[#0F9DA8]' : ''}>{b}</b></div>
      ))}
      <div className="mt-4 flex justify-between items-center border-t border-[#E4EBF2] pt-3"><span className="lp-mono text-[9px]! text-[#8796A8]">Total</span><span className="text-[20px] font-bold">₦2,232,000</span></div>
      <div className="mt-3 h-9 rounded-lg bg-[#0B2545] text-white text-[12px] font-semibold flex items-center justify-center gap-2"><ShieldCheck className="w-4 h-4" />Payment confirmed</div>
    </Tilt>
  );
}

/* ------------------------------------------------------------------ page */
export function LandingPage({ authConfig, onOpenAuth, onSignedIn, onToast }) {
  const root = useRef(null);
  useReveal(root);

  const [mobileMenu, setMobileMenu] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [active, setActive] = useState(0);
  const [autoplay, setAutoplay] = useState(true);
  const [calcStudents, setCalcStudents] = useState(250);
  const [calcCycle, setCalcCycle] = useState('term');
  const [calcPlan, setCalcPlan] = useState('Standard');

  const [reg, setReg] = useState({ schoolName: '', city: '', plan: 'Standard', term: termNow(), logo: '', name: '', email: '', password: '', password2: '', terms: false });
  const [regErrs, setRegErrs] = useState({});
  const [regBusy, setRegBusy] = useState(false);
  const [googleOpen, setGoogleOpen] = useState(false);
  const [gCred, setGCred] = useState(null); // live Google: { credential, picture }
  const [gForm, setGForm] = useState({ email: '', name: '', schoolName: '', city: '', plan: 'Standard', term: termNow(), terms: false });
  const [gErrs, setGErrs] = useState({});
  const [contact, setContact] = useState({ name: '', email: '', schoolName: '', phone: '', message: '' });
  const [cErrs, setCErrs] = useState({});
  const [cBusy, setCBusy] = useState(false);
  const [cSent, setCSent] = useState(false);

  const [setupRef, setupSeen] = useInView(0.4);
  const [railRef, railSeen] = useInView(0.5);
  const trialDays = authConfig?.trialDays || 30;

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 24);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);

  // the module explorer moves on by itself until someone picks a module
  useEffect(() => {
    if (!autoplay || reduced()) return undefined;
    const t = setTimeout(() => setActive(a => (a + 1) % MODULES.length), 6000);
    return () => clearTimeout(t);
  }, [active, autoplay]);

  const scrollTo = id => {
    setMobileMenu(false);
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' });
  };
  const pickPlan = planName => { setReg(r => ({ ...r, plan: planName })); setCalcPlan(planName); scrollTo('register'); };

  const estimate = useMemo(() => {
    const n = Math.max(1, Math.min(10000, Number(calcStudents) || 1));
    const unit = (PLANS_DATA.find(p => p.name === calcPlan) || PLANS_DATA[1]).price;
    const volPct = n >= 2000 ? 15 : n >= 1000 ? 10 : n >= 500 ? 5 : 0;
    const terms = calcCycle === 'session' ? 3 : 1;
    const base = unit * n * terms;
    const afterVol = Math.round(base * (1 - volPct / 100));
    const total = calcCycle === 'session' ? Math.round(afterVol - base * 0.1) : afterVol;
    return { n, unit, volPct, total, perStudent: Math.round(total / n / terms) };
  }, [calcStudents, calcCycle, calcPlan]);

  /* ----- forms (unchanged behaviour) ----- */
  const submitRegister = async e => {
    e.preventDefault();
    const err = {};
    if (reg.schoolName.trim().length < 2) err.schoolName = 'Enter your school name.';
    if (reg.name.trim().length < 2) err.name = 'Enter your full name.';
    if (!isEmail(reg.email.trim())) err.email = 'Enter a valid email address.';
    const pwc = pwChecklist(reg.password, reg.password2);
    if (!pwc[0][1] || !pwc[1][1] || !pwc[2][1]) err.pw = 'Use at least 8 characters with a letter and a number.';
    if (!pwc[3][1]) err.pw2 = 'Passwords do not match.';
    if (!reg.terms) err.terms = 'Accept the terms of service to continue.';
    if (Object.keys(err).length) { setRegErrs(err); return; }
    setRegErrs({});
    setRegBusy(true);
    try {
      const col = reg.logo ? await coloursFromImage(reg.logo) : null; // report card colours from the logo
      const r = await api('POST', '/api/auth/signup', {
        schoolName: reg.schoolName.trim(), city: reg.city.trim(), plan: reg.plan, term: reg.term, logo: reg.logo, reportColor: col?.main, reportAccent: col?.accent,
        name: reg.name.trim(), email: reg.email.trim(), password: reg.password, terms: true
      });
      await onSignedIn(r.user);
      onToast(`Welcome to SIS! ${trialDays}-day free trial started for ${r.user.school.name}.`);
    } catch (ex) {
      if (ex.field) setRegErrs({ [ex.field]: ex.message });
      else setRegErrs({ top: ex.message });
    } finally {
      setRegBusy(false);
    }
  };

  const submitGoogleSignup = async e => {
    e.preventDefault();
    const err = {};
    if (!gCred && !isEmail(gForm.email.trim())) err.email = 'Enter a valid Gmail or Google email address.';
    if (gForm.schoolName.trim().length < 2) err.schoolName = 'Enter your school name.';
    if (gForm.name.trim().length < 2) err.name = 'Enter your full name.';
    if (!gForm.terms) err.terms = 'Accept the terms to continue.';
    if (Object.keys(err).length) { setGErrs(err); return; }
    setGErrs({});
    setRegBusy(true);
    try {
      const col = reg.logo ? await coloursFromImage(reg.logo) : null;
      const r = await api('POST', '/api/auth/google', {
        intent: 'signup', credential: gCred?.credential, email: gForm.email.trim(), name: gForm.name.trim(), schoolName: gForm.schoolName.trim(),
        city: gForm.city.trim(), plan: gForm.plan, term: gForm.term, logo: reg.logo, reportColor: col?.main, reportAccent: col?.accent, terms: true
      });
      setGoogleOpen(false);
      await onSignedIn(r.user);
      onToast(`School account created with Google (${r.user.email})`);
    } catch (ex) {
      setGErrs({ top: ex.status === 401 && gCred ? `${ex.message} Close this window and choose Sign up with Google again.` : ex.message });
    } finally {
      setRegBusy(false);
    }
  };

  const submitContact = async e => {
    e.preventDefault();
    const err = {};
    if (contact.name.trim().length < 2) err.name = 'Enter your name.';
    if (!isEmail(contact.email.trim())) err.email = 'Enter a valid email address.';
    if (contact.message.trim().length < 5) err.message = 'Write a short message.';
    if (Object.keys(err).length) { setCErrs(err); return; }
    setCErrs({});
    setCBusy(true);
    try {
      await api('POST', '/api/public/contact', {
        name: contact.name.trim(), email: contact.email.trim(), schoolName: contact.schoolName.trim(), phone: contact.phone.trim(), message: contact.message.trim()
      });
      setCSent(true);
      setContact({ name: '', email: '', schoolName: '', phone: '', message: '' });
      onToast('Message delivered to the SIS team.');
    } catch (ex) {
      setCErrs(ex.fields || { top: ex.message });
    } finally {
      setCBusy(false);
    }
  };

  const mod = MODULES[active];
  const ModIcon = mod.icon;
  const btnPrimary = 'inline-flex items-center justify-center gap-2 rounded-full bg-[#0F9DA8] hover:bg-[#0C858E] text-white font-semibold transition-colors';

  return (
    <div ref={root} className="lp min-h-screen">
      {/* ================= NAV ================= */}
      <header className={`fixed top-0 inset-x-0 z-50 transition-all duration-300 ${scrolled ? 'py-2.5 bg-white/95 backdrop-blur-md border-b border-[#E4EBF2]' : 'py-4'}`}>
        <div className="max-w-330 mx-auto px-6 max-sm:px-4 flex items-center justify-between gap-4">
          <button type="button" onClick={() => scrollTo('home')} className="flex items-center gap-2.5 bg-transparent border-0 p-0" aria-label="SIS home">
            <SisTile size={40} tile="navy" radius={12} />
            <span className="max-sm:hidden text-left leading-tight"><b className="block text-[15px] tracking-tight">SIS</b><span className="lp-mono text-[9px]! text-[#8796A8]">School OS</span></span>
          </button>

          <nav aria-label="Main" className={`hidden lg:flex items-center gap-1 rounded-full border border-[#E4EBF2] px-1.5 py-1.5 transition-all ${scrolled ? 'bg-white/80 backdrop-blur-md' : 'bg-white/60 backdrop-blur'}`}>
            {NAV_ITEMS.map(([id, label]) => (
              <a key={id} href={`#${id}`} onClick={e => { e.preventDefault(); scrollTo(id); }}
                className="px-4 py-1.5 rounded-full text-[14px] font-medium text-[#0B2545]! hover:bg-[#E8F1F2] transition-colors no-underline">{label}</a>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <button type="button" onClick={() => onOpenAuth('signin')} className="max-sm:hidden px-4 py-2 rounded-full text-[14px] font-semibold text-[#0B2545] bg-transparent hover:bg-[#E8F1F2] transition-colors">Sign in</button>
            <button type="button" onClick={() => scrollTo('register')} className={`${btnPrimary} px-5 py-2.5 text-[14px]`}>Start free trial</button>
            <button type="button" onClick={() => setMobileMenu(v => !v)} aria-label={mobileMenu ? 'Close menu' : 'Open menu'} aria-expanded={mobileMenu}
              className="lg:hidden w-10 h-10 rounded-full border border-[#E4EBF2] bg-white/80 backdrop-blur flex items-center justify-center">
              {mobileMenu ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
        {mobileMenu ? (
          <div className="lg:hidden mx-4 mt-2 rounded-2xl bg-white border border-[#E4EBF2] shadow-[0_12px_24px_-18px_rgba(11,37,69,.25)] p-2 flex flex-col">
            {NAV_ITEMS.map(([id, label]) => (
              <a key={id} href={`#${id}`} onClick={e => { e.preventDefault(); scrollTo(id); }} className="px-4 py-3 rounded-xl text-[15px] font-medium text-[#0B2545]! no-underline hover:bg-[#E8F1F2]">{label}</a>
            ))}
            <button type="button" onClick={() => { setMobileMenu(false); onOpenAuth('signin'); }} className="text-left px-4 py-3 rounded-xl text-[15px] font-semibold text-[#0F9DA8] bg-transparent">Sign in</button>
          </div>
        ) : null}
      </header>

      {/* ================= HERO ================= */}
      <section id="home" className="relative pt-32 max-md:pt-28 pb-10 overflow-hidden">
        <div className="pointer-events-none absolute -right-60 -top-40 w-225 h-225 rounded-full border border-[#EEF2F6]" aria-hidden="true" />
        <div className="pointer-events-none absolute -right-30 -top-10 w-170 h-170 rounded-full border border-[#EEF2F6]" aria-hidden="true" />
        <div className="max-w-330 mx-auto px-6 max-sm:px-4 grid grid-cols-[1.05fr_1fr] max-lg:grid-cols-1 gap-8 items-center">
          <div className="relative">
            <div data-reveal className="lp-reveal"><Eyebrow>The school operating system</Eyebrow></div>
            <h1 data-reveal className="lp-reveal lp-display text-[clamp(56px,9.2vw,138px)] mt-6" style={{ '--d': '120ms' }}>
              Run your<br />whole school<br />from one<br />place<span className="text-[#0F9DA8]">.</span>
            </h1>
            <span className="absolute right-[12%] top-[38%] w-4 h-4 rounded-full bg-[#0F9DA8] lp-float max-lg:hidden" aria-hidden="true" />
            <span className="absolute left-[46%] top-[6%] w-2 h-2 rounded-full bg-[#0B2545] lp-float max-lg:hidden" style={{ '--fd': '-2s' }} aria-hidden="true" />
            <div className="mt-10 grid grid-cols-[1fr_auto] max-sm:grid-cols-1 gap-8 items-end">
              <p data-reveal className="lp-reveal text-[18px] max-sm:text-[16px] leading-relaxed text-[#5B6B80] max-w-110" style={{ '--d': '240ms' }}>
                Attendance, results, report cards, CBT, billing and parents. Everything a Nigerian school runs on, finally connected in one place.
              </p>
              <div data-reveal className="lp-reveal flex flex-col gap-4 items-start" style={{ '--d': '360ms' }}>
                <ArrowLink onClick={() => scrollTo('register')}>Start {trialDays}-day free trial</ArrowLink>
                <button type="button" onClick={() => onOpenAuth('signin')} className="text-[14px] font-semibold text-[#2D9CDB] bg-transparent hover:underline">Already on SIS? Sign in</button>
              </div>
            </div>
          </div>
          <div data-reveal className="lp-reveal relative" style={{ '--d': '200ms' }}>
            <HeroOrbit />
          </div>
        </div>
        <div className="max-w-330 mx-auto px-6 max-sm:px-4 mt-10 flex justify-between items-center lp-mono text-[10px]! text-[#A5B2C1]">
          <button type="button" onClick={() => scrollTo('problem')} className="flex items-center gap-2 bg-transparent text-[#A5B2C1] lp-mono text-[10px]!">Scroll to explore <ArrowDownRight className="w-3.5 h-3.5" /></button>
          <span className="max-md:hidden">Seven modules · One connected school</span>
          <span>{trialDays} days free · No card needed</span>
        </div>
      </section>

      {/* ================= KEYWORD BAND ================= */}
      <div className="bg-[#0B2545] text-white py-4 overflow-hidden" aria-hidden="true">
        <div className="lp-marquee-track">
          {[0, 1].map(r => (
            <div key={r} className="flex items-center">
              {KEYWORDS.map(k => (
                <span key={k + r} className="flex items-center text-[13px] font-semibold tracking-[.2em] uppercase whitespace-nowrap">
                  <span className="px-7">{k}</span><span className="w-1.5 h-1.5 rounded-full bg-[#0F9DA8]" />
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* ================= 02 PROBLEM ================= */}
      <section id="problem" className="relative py-32 max-md:py-20">
        <div className="pointer-events-none absolute right-[6%] top-20 lp-display text-[clamp(120px,22vw,320px)] text-[#F1F5F8] max-md:hidden" aria-hidden="true">02</div>
        <div className="relative max-w-330 mx-auto px-6 max-sm:px-4 grid grid-cols-[180px_1fr] max-lg:grid-cols-1 gap-10">
          <div className="pt-4"><Eyebrow n="02">The problem</Eyebrow><div className="hidden lg:block w-px h-28 bg-[#E4EBF2] mt-6 ml-1" /></div>
          <div>
            <h2 data-reveal className="lp-display text-[clamp(40px,6.4vw,92px)]">
              <Words text="Your school is bigger than paper registers and WhatsApp groups." />
            </h2>
            <div className="mt-12 grid grid-cols-[1.4fr_1fr] max-md:grid-cols-1 gap-10">
              <p data-reveal className="lp-reveal text-[20px] max-sm:text-[17px] leading-relaxed text-[#5B6B80]">
                Registers to mark. Scores to add up. Report cards to write. Parents to reach. Fees to chase. It all lives in ten different places.
              </p>
              <div data-reveal className="lp-reveal border-l border-[#E4EBF2] pl-6" style={{ '--d': '150ms' }}>
                <div className="lp-mono text-[9px]! text-[#8796A8]">The fix</div>
                <p className="text-[15px] text-[#0B2545] mt-2">SIS gives every part of school life one home, so nothing gets lost and nobody does the same work twice.</p>
              </div>
            </div>
            <div ref={railRef} className="mt-16 border-y border-[#E4EBF2] py-6 relative">
              <div className="absolute left-0 right-0 top-1/2 h-px bg-[#E4EBF2]" aria-hidden="true" />
              <div className="absolute left-0 top-1/2 h-px bg-[#0F9DA8] transition-[width] duration-[1800ms] ease-out" style={{ width: railSeen ? '100%' : '0%' }} aria-hidden="true" />
              <ol className="relative flex justify-between gap-2 overflow-x-auto">
                {['Register', 'Attend', 'Assess', 'Report', 'Promote'].map((s, i) => (
                  <li key={s} className="flex items-center gap-2.5 bg-white px-3 lp-mono text-[10px]! text-[#0B2545] transition-all duration-500" style={{ transitionDelay: `${i * 300}ms`, opacity: railSeen ? 1 : 0.35 }}>
                    <span className={`w-3.5 h-3.5 rounded-full border-2 transition-colors duration-500 ${railSeen ? 'border-[#0F9DA8] bg-[#0F9DA8]' : 'border-[#0B2545] bg-white'}`} style={{ transitionDelay: `${i * 300}ms` }} />{s}
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      </section>

      {/* ================= 03 PLATFORM EXPLORER ================= */}
      <section id="platform" className="bg-[#F2F5F7] py-28 max-md:py-20 border-y border-[#EEF2F6]">
        <div className="max-w-330 mx-auto px-6 max-sm:px-4">
          <div className="flex justify-between items-end gap-8 flex-wrap">
            <div><Eyebrow n="03">The platform</Eyebrow>
              <h2 data-reveal className="lp-reveal lp-display text-[clamp(48px,7.4vw,108px)] mt-5">Find your<br />way in<span className="text-[#0F9DA8]">.</span></h2></div>
            <p data-reveal className="lp-reveal text-[15px] text-[#5B6B80] max-w-70">Seven modules that share one record for every student. Pick one, then follow the thread.</p>
          </div>

          <div className="mt-14 grid grid-cols-[280px_1fr] max-lg:grid-cols-1 gap-6">
            <div role="tablist" aria-label="Modules" className="flex flex-col max-lg:flex-row max-lg:overflow-x-auto max-lg:gap-2">
              {MODULES.map((m, i) => {
                const Icon = m.icon, on = i === active;
                return (
                  <button key={m.key} type="button" role="tab" aria-selected={on} onClick={() => { setActive(i); setAutoplay(false); }}
                    className={`relative text-left flex items-center gap-3 py-4 px-2 border-b border-[#E4EBF2] bg-transparent transition-colors max-lg:border max-lg:rounded-2xl max-lg:px-4 max-lg:min-w-55 ${on ? 'text-[#0B2545]' : 'text-[#8796A8] hover:text-[#0B2545]'}`}>
                    <span className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${on ? 'bg-[#0F9DA8] text-white' : 'bg-white border border-[#E4EBF2]'}`}><Icon className="w-4.5 h-4.5" /></span>
                    <span className="flex-1 leading-tight"><span className="block text-[15px] font-semibold">{m.name}</span><span className="lp-mono text-[9px]! text-[#A5B2C1]">{m.tag}</span></span>
                    <span className="lp-mono text-[9px]!">{String(i + 1).padStart(2, '0')}</span>
                    {on && autoplay ? <span className="absolute left-0 bottom-0 h-0.5 bg-[#0F9DA8] lp-autobar max-lg:hidden" style={{ '--dur': '6s' }} key={`bar-${active}`} /> : null}
                  </button>
                );
              })}
            </div>

            <div key={mod.key} className="lp-panel relative rounded-3xl bg-white border border-[#E4EBF2] overflow-hidden min-h-120 grid grid-cols-[1.2fr_1fr] max-md:grid-cols-1" role="tabpanel">
              <div className="absolute right-0 top-0 w-[38%] h-[46%] max-md:hidden" style={{ background: mod.tint }} aria-hidden="true" />
              <div className="relative p-10 max-sm:p-6 flex flex-col">
                <div className="flex items-center gap-3">
                  <span className="w-12 h-12 rounded-xl flex items-center justify-center" style={{ background: mod.tint }}><ModIcon className="w-5 h-5" /></span>
                  <span className="leading-tight"><span className="lp-mono text-[9px]! text-[#8796A8] block">{mod.tag}</span><span className="text-[13px] text-[#8796A8]">SIS / {String(active + 1).padStart(2, '0')}</span></span>
                </div>
                <h3 className="lp-display text-[clamp(48px,6vw,88px)] mt-10">{mod.title}</h3>
                <p className="text-[17px] leading-relaxed text-[#5B6B80] mt-5 max-w-120">{mod.desc}</p>
                <div className="mt-6 border-l-2 border-[#0F9DA8] pl-4"><span className="lp-mono text-[9px]! text-[#8796A8] block">What it means</span><b className="text-[15px]">{mod.point}</b></div>
                <div className="mt-auto pt-10">
                  <div className="flex justify-between items-center border-t border-[#E4EBF2] pt-4">
                  <span className="lp-mono text-[9px]! text-[#A5B2C1]">Explore this module</span>
                  <button type="button" onClick={() => scrollTo('register')} className="group flex items-center gap-3 text-[14px] font-semibold bg-transparent">Try it free
                    <span className="w-9 h-9 rounded-full bg-[#0B2545] text-white flex items-center justify-center group-hover:bg-[#0F9DA8] transition-colors"><ArrowRight className="w-4 h-4" /></span></button>
                  </div>
                </div>
              </div>
              <div className="relative flex items-center justify-center p-8 max-md:pb-12">
                <div className="absolute right-6 top-6 lp-mono text-[9px]! text-[#8796A8]">{String(active + 1).padStart(2, '0')} / {String(MODULES.length).padStart(2, '0')}</div>
                <ModuleVisual k={mod.key} />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ================= 04 ROLES ================= */}
      <section id="roles" className="py-28 max-md:py-20">
        <div className="max-w-330 mx-auto px-6 max-sm:px-4">
          <Eyebrow n="04">For every role</Eyebrow>
          <h2 data-reveal className="lp-display text-[clamp(44px,6.6vw,96px)] mt-5 max-w-250"><Words text="One school. Four ways in." /></h2>
          <div className="mt-14 grid grid-cols-4 max-lg:grid-cols-2 max-sm:grid-cols-1 gap-5">
            {ROLES.map((r, i) => {
              const Icon = r.icon;
              return (
                <div key={r.title} data-reveal className="lp-reveal" style={{ '--d': `${i * 110}ms` }}>
                  <Tilt className={`h-full rounded-3xl p-7 border ${i === 0 ? 'bg-[#0B2545] text-white border-[#0B2545]' : 'bg-white border-[#E4EBF2]'}`}>
                    <div className="flex justify-between items-start" style={{ transform: 'translateZ(30px)' }}>
                      <span className={`w-12 h-12 rounded-2xl flex items-center justify-center ${i === 0 ? 'bg-[#0F9DA8]' : 'bg-[#E8F1F2]'}`}><Icon className={`w-5 h-5 ${i === 0 ? 'text-white' : 'text-[#0B2545]'}`} /></span>
                      <span className={`lp-mono text-[9px]! ${i === 0 ? 'text-white/50' : 'text-[#A5B2C1]'}`}>{String(i + 1).padStart(2, '0')}</span>
                    </div>
                    <h3 className="text-[22px] font-semibold tracking-tight mt-10" style={{ transform: 'translateZ(40px)' }}>{r.title}</h3>
                    <ul className="mt-5 flex flex-col gap-3" style={{ transform: 'translateZ(20px)' }}>
                      {r.points.map(p => (
                        <li key={p} className={`flex gap-2.5 text-[14px] ${i === 0 ? 'text-white/85' : 'text-[#5B6B80]'}`}><Check className="w-4 h-4 mt-0.5 flex-none text-[#0F9DA8]" />{p}</li>
                      ))}
                    </ul>
                  </Tilt>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ================= 05 SETUP (full-bleed tint) ================= */}
      <section className="relative overflow-hidden py-28 max-md:py-20" style={{ background: 'linear-gradient(135deg, #EEF3F4 0%, #EDF2F7 100%)' }}>
        <div className="pointer-events-none absolute -right-40 -top-40 w-175 h-175 rounded-full border border-[#0F9DA8]/20" aria-hidden="true" />
        <div className="pointer-events-none absolute -right-10 top-20 w-110 h-110 rounded-full border border-[#2D9CDB]/20 lp-spin-rev" aria-hidden="true" />
        <div className="relative max-w-330 mx-auto px-6 max-sm:px-4 grid grid-cols-2 max-lg:grid-cols-1 gap-14 items-center">
          <div>
            <Eyebrow n="05">Live in 24 hours</Eyebrow>
            <h2 data-reveal className="lp-reveal lp-display text-[clamp(48px,7vw,104px)] mt-5">Your school,<br />live by<br />tomorrow<span className="text-[#0F9DA8]">.</span></h2>
            <p data-reveal className="lp-reveal text-[18px] text-[#5B6B80] mt-8 max-w-110 leading-relaxed">Send us the Excel list you already have. Parents complete the profiles from their phones. Nobody on your staff types a single name.</p>
          </div>
          <div ref={setupRef} data-reveal className="lp-reveal">
            <Tilt className="rounded-3xl bg-white border border-[#E4EBF2] p-8 max-sm:p-5 shadow-[0_14px_28px_-22px_rgba(11,37,69,.22)]" max={5}>
              <div className="flex justify-between items-start border-b border-[#E4EBF2] pb-5">
                <div><div className="lp-mono text-[9px]! text-[#8796A8]">Students imported</div>
                  <div className="flex items-center gap-3 mt-2"><span className="w-11 h-11 rounded-full bg-[#E8F1F2] flex items-center justify-center"><Sparkles className="w-5 h-5 text-[#0F9DA8]" /></span><span className="text-[22px] font-semibold">Greenfield School</span></div></div>
                <div className="text-right"><div className="lp-display text-[56px] max-sm:text-[40px]"><CountUp to={1240} run={setupSeen} /></div><div className="lp-mono text-[9px]! text-[#8796A8]">Students</div></div>
              </div>
              <ol className="relative mt-6 flex flex-col gap-5">
                <span className="absolute left-[7px] top-2 bottom-2 w-px bg-[#E4EBF2]" aria-hidden="true" />
                <span className="absolute left-[7px] top-2 w-px bg-[#0F9DA8] transition-[height] duration-[2400ms] ease-out" style={{ height: setupSeen ? 'calc(100% - 16px)' : '0' }} aria-hidden="true" />
                {SETUP.map((s, i) => (
                  <li key={s.t} className="relative flex items-center gap-4 pl-0.5">
                    <span className={`relative z-10 w-3.5 h-3.5 rounded-full border-2 transition-colors duration-500 ${setupSeen ? 'bg-[#0F9DA8] border-[#0F9DA8]' : 'bg-white border-[#0B2545]'}`} style={{ transitionDelay: `${i * 550}ms` }} />
                    <span className="flex-1"><b className="text-[15px] block">{s.t}</b><span className="text-[13px] text-[#5B6B80]">{s.s}</span></span>
                    <span className="lp-mono text-[9px]! text-[#8796A8]">Step {i + 1}</span>
                  </li>
                ))}
              </ol>
              <div className="mt-7 pt-5 border-t border-[#E4EBF2] flex justify-between items-center">
                <span className="lp-mono text-[9px]! text-[#8796A8]">Setup progress</span>
                <span className="flex items-center gap-2 text-[14px] font-semibold"><Zap className="w-4 h-4 text-[#0F9DA8]" />{setupSeen ? <CountUp to={100} run={setupSeen} dur={2400} format={n => `${n}%`} /> : '0%'}</span>
              </div>
            </Tilt>
          </div>
        </div>
      </section>

      {/* ================= 06 PRICING ================= */}
      <section id="pricing" className="py-28 max-md:py-20">
        <div className="max-w-330 mx-auto px-6 max-sm:px-4">
          <div className="flex justify-between items-end gap-8 flex-wrap">
            <div><Eyebrow n="06">Pricing</Eyebrow>
              <h2 data-reveal className="lp-reveal lp-display text-[clamp(44px,6.6vw,96px)] mt-5">Pay per student.<br />Nothing else<span className="text-[#0F9DA8]">.</span></h2></div>
            <p data-reveal className="lp-reveal text-[15px] text-[#5B6B80] max-w-80">Per student, per term. {trialDays} days free. Bigger schools pay less, and paying per session saves 10%.</p>
          </div>
          <div className="mt-14 grid grid-cols-3 max-lg:grid-cols-1 gap-5">
            {PLANS_DATA.map((p, i) => (
              <div key={p.name} data-reveal className="lp-reveal" style={{ '--d': `${i * 120}ms` }}>
                <Tilt className={`h-full rounded-3xl p-8 border flex flex-col ${p.popular ? 'bg-[#0B2545] text-white border-[#0B2545]' : 'bg-white border-[#E4EBF2]'}`} max={6}>
                  <div className="flex justify-between items-center">
                    <span className="text-[20px] font-semibold">{p.name}</span>
                    <span className={`lp-mono text-[9px]! px-2.5 py-1 rounded-full ${p.popular ? 'bg-[#0F9DA8] text-white' : 'bg-[#E8F1F2] text-[#0C858E]'}`}>{p.badge}</span>
                  </div>
                  <div className="mt-8 flex items-baseline gap-2"><span className="lp-display text-[64px]">{naira(p.price)}</span></div>
                  <div className={`lp-mono text-[9px]! ${p.popular ? 'text-white/60' : 'text-[#8796A8]'}`}>Per student · per term</div>
                  <p className={`text-[14px] mt-5 ${p.popular ? 'text-white/80' : 'text-[#5B6B80]'}`}>{p.desc}</p>
                  <ul className="mt-6 flex flex-col gap-3 flex-1">
                    {p.features.map(f => <li key={f} className={`flex gap-2.5 text-[14px] ${p.popular ? 'text-white/90' : 'text-[#0B2545]'}`}><Check className="w-4 h-4 mt-0.5 flex-none text-[#0F9DA8]" />{f}</li>)}
                  </ul>
                  <button type="button" onClick={() => pickPlan(p.name)} className={`mt-8 h-12 rounded-full font-semibold text-[14px] transition-colors ${p.popular ? 'bg-[#0F9DA8] hover:bg-[#0C858E] text-white' : 'bg-[#0B2545] hover:bg-[#123866] text-white'}`}>Start with {p.name}</button>
                </Tilt>
              </div>
            ))}
          </div>

          {/* calculator */}
          <div data-reveal className="lp-reveal mt-8 rounded-3xl border border-[#E4EBF2] bg-[#F2F5F7] p-8 max-sm:p-5 grid grid-cols-[1.3fr_1fr] max-lg:grid-cols-1 gap-8 items-center">
            <div className="flex flex-col gap-6">
              <div className="lp-mono text-[9px]! text-[#8796A8]">Estimate your cost</div>
              <label className="block">
                <span className="flex justify-between text-[14px] font-semibold"><span>Active students</span><span className="text-[#0F9DA8]">{estimate.n.toLocaleString('en-NG')}</span></span>
                <input type="range" min="20" max="3000" step="10" value={calcStudents} onChange={e => setCalcStudents(e.target.value)} className="w-full mt-3 accent-[#0F9DA8]" aria-label="Number of active students" />
              </label>
              <div className="flex gap-3 flex-wrap">
                <div className="flex rounded-full border border-[#E4EBF2] bg-white p-1" role="group" aria-label="Plan">
                  {PLANS_DATA.map(p => <button key={p.name} type="button" onClick={() => setCalcPlan(p.name)} aria-pressed={calcPlan === p.name} className={`px-4 py-1.5 rounded-full text-[13px] font-semibold transition-colors ${calcPlan === p.name ? 'bg-[#0B2545] text-white' : 'bg-transparent text-[#5B6B80]'}`}>{p.name}</button>)}
                </div>
                <div className="flex rounded-full border border-[#E4EBF2] bg-white p-1" role="group" aria-label="Billing cycle">
                  {[['term', 'Per term'], ['session', 'Per session (−10%)']].map(([v, l]) => <button key={v} type="button" onClick={() => setCalcCycle(v)} aria-pressed={calcCycle === v} className={`px-4 py-1.5 rounded-full text-[13px] font-semibold transition-colors ${calcCycle === v ? 'bg-[#0F9DA8] text-white' : 'bg-transparent text-[#5B6B80]'}`}>{l}</button>)}
                </div>
              </div>
            </div>
            <div className="rounded-2xl bg-white border border-[#E4EBF2] p-6">
              <div className="lp-mono text-[9px]! text-[#8796A8]">{calcCycle === 'session' ? 'Per session (3 terms)' : 'Per term'}</div>
              <div className="lp-display text-[52px] mt-2">{naira(estimate.total)}</div>
              <div className="text-[13px] text-[#5B6B80] mt-2">About {naira(estimate.perStudent)} per student per term{estimate.volPct ? <> · <b className="text-[#0F9DA8]">{estimate.volPct}% volume discount</b></> : null}</div>
            </div>
          </div>
        </div>
      </section>

      {/* ================= 07 REGISTER ================= */}
      <section id="register" className="bg-[#F2F5F7] border-y border-[#EEF2F6] py-28 max-md:py-20">
        <div className="max-w-330 mx-auto px-6 max-sm:px-4 grid grid-cols-[1fr_1.1fr] max-lg:grid-cols-1 gap-14">
          <div>
            <Eyebrow n="07">Get started</Eyebrow>
            <h2 data-reveal className="lp-reveal lp-display text-[clamp(48px,6.8vw,100px)] mt-5">{trialDays} days<br />on us<span className="text-[#0F9DA8]">.</span></h2>
            <p data-reveal className="lp-reveal text-[18px] text-[#5B6B80] mt-8 max-w-105 leading-relaxed">Create your school in two minutes. Import your students, invite your teachers and see everything working before you pay anything.</p>
            <ul data-reveal className="lp-reveal mt-8 flex flex-col gap-3">
              {['No card needed', 'Import students from Excel', 'Cancel any time'].map(t => <li key={t} className="flex gap-3 items-center text-[15px]"><span className="w-6 h-6 rounded-full bg-[#0F9DA8] text-white flex items-center justify-center"><Check className="w-3.5 h-3.5" /></span>{t}</li>)}
            </ul>
            <button type="button" onClick={() => onOpenAuth('signin')} className="mt-10 text-[14px] font-semibold text-[#2D9CDB] bg-transparent hover:underline">Already have an account? Sign in</button>
          </div>

          <div data-reveal className="lp-reveal rounded-3xl bg-white border border-[#E4EBF2] p-8 max-sm:p-5">
            <form onSubmit={submitRegister} noValidate className="flex flex-col gap-4">
              {regErrs.top ? <AlertBox kind="bad" title="Could not create your school">{regErrs.top}</AlertBox> : null}
              {authConfig?.googleClientId && !authConfig?.devGoogle ? (
                <GoogleSignInButton
                  clientId={authConfig.googleClientId}
                  text="signup_with"
                  onCredential={credential => {
                    const g = readGoogleCredential(credential);
                    setGCred({ credential, picture: g.picture });
                    setGErrs({});
                    setGForm(f => ({ ...f, email: g.email, name: reg.name.trim() || g.name, schoolName: f.schoolName || reg.schoolName, city: f.city || reg.city, plan: reg.plan, term: reg.term }));
                    setGoogleOpen(true);
                  }}
                />
              ) : (
              <button type="button" onClick={() => { setGCred(null); setGoogleOpen(true); }} className="h-12 rounded-full border border-[#D5DFEA] bg-white hover:bg-[#F2F5F7] flex items-center justify-center gap-3 text-[14px] font-semibold">
                <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" /><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" /><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" /><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.3-2.3 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" /></svg>
                Sign up with Google
              </button>
              )}
              <div className="flex items-center gap-3 lp-mono text-[9px]! text-[#A5B2C1]"><span className="flex-1 h-px bg-[#E4EBF2]" />or with email<span className="flex-1 h-px bg-[#E4EBF2]" /></div>
              <Field label="School name *" id="lp-sname" error={regErrs.schoolName}>
                <input id="lp-sname" placeholder="e.g. Royal Crown Academy" className={inputCls(regErrs.schoolName)} value={reg.schoolName} onChange={e => setReg(f => ({ ...f, schoolName: e.target.value }))} />
              </Field>
              <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-4">
                <Field label="City / State" id="lp-scity">
                  <input id="lp-scity" placeholder="e.g. Lagos" className={inputCls(false)} value={reg.city} onChange={e => setReg(f => ({ ...f, city: e.target.value }))} />
                </Field>
                <Field label="Plan" id="lp-splan">
                  <select id="lp-splan" className={inputCls(false)} value={reg.plan} onChange={e => setReg(f => ({ ...f, plan: e.target.value }))}>
                    {PLANS_DATA.map(p => <option key={p.name} value={p.name}>{p.name} · {naira(p.price)}/student</option>)}
                  </select>
                </Field>
              </div>
              <Field label="Current term" id="lp-sterm" help="Which term is your school in right now? You can change it later in Settings.">
                    <select id="lp-sterm" className={inputCls(false)} value={reg.term} onChange={e => setReg(f => ({ ...f, term: e.target.value }))}>
                      {TERM_NAMES.map(t => <option key={t} value={t}>{t} · {sessionNow()} session</option>)}
                    </select>
                  </Field>
              <div className="flex items-center gap-4">
                {reg.logo ? <img src={reg.logo} alt="School logo preview" className="w-14 h-14 rounded-xl object-contain border border-[#E4EBF2] bg-white p-1" /> : <span className="w-14 h-14 rounded-xl border-2 border-dashed border-[#D5DFEA] flex items-center justify-center text-[#A5B2C1]"><Building2 className="w-5 h-5" /></span>}
                <label className="text-[14px] font-semibold text-[#2D9CDB] cursor-pointer hover:underline">
                  {reg.logo ? 'Change school logo' : 'Upload school logo (optional)'}
                  <input type="file" accept="image/*" className="sr-only" onChange={e => resizeLogo(e.target.files[0], url => setReg(f => ({ ...f, logo: url })))} />
                </label>
                {reg.logo ? <button type="button" onClick={() => setReg(f => ({ ...f, logo: '' }))} className="text-[13px] text-[#8796A8] bg-transparent hover:underline">Remove</button> : null}
              </div>
              <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-4">
                <Field label="Your full name *" id="lp-aname" error={regErrs.name}>
                  <input id="lp-aname" placeholder="e.g. Mrs. Ada Obi" className={inputCls(regErrs.name)} value={reg.name} onChange={e => setReg(f => ({ ...f, name: e.target.value }))} />
                </Field>
                <Field label="Email *" id="lp-aem" error={regErrs.email}>
                  <input id="lp-aem" type="email" placeholder="you@school.com" className={inputCls(regErrs.email)} value={reg.email} onChange={e => setReg(f => ({ ...f, email: e.target.value }))} />
                </Field>
              </div>
              <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-4">
                <Field label="Password *" id="lp-pw" error={regErrs.pw}>
                  <input id="lp-pw" type="password" autoComplete="new-password" className={inputCls(regErrs.pw)} value={reg.password} onChange={e => setReg(f => ({ ...f, password: e.target.value }))} />
                </Field>
                <Field label="Confirm password *" id="lp-pw2" error={regErrs.pw2}>
                  <input id="lp-pw2" type="password" autoComplete="new-password" className={inputCls(regErrs.pw2)} value={reg.password2} onChange={e => setReg(f => ({ ...f, password2: e.target.value }))} />
                </Field>
              </div>
              <PasswordRules pw={reg.password} pw2={reg.password2} />
              <label className="flex gap-2.5 items-start cursor-pointer text-[13px] text-[#5B6B80]">
                <input type="checkbox" checked={reg.terms} onChange={e => setReg(f => ({ ...f, terms: e.target.checked }))} className="mt-1 accent-[#0F9DA8]" />
                <span>I agree to the SIS <a href="/terms" target="_blank" rel="noreferrer" className="text-[#1F6FB2] underline">terms of service</a> and <a href="/privacy" target="_blank" rel="noreferrer" className="text-[#1F6FB2] underline">privacy policy</a>.</span>
              </label>
              {regErrs.terms ? <span className="text-[12px] text-[#B42318] font-medium">{regErrs.terms}</span> : null}
              <button type="submit" disabled={regBusy} className={`${btnPrimary} h-13 text-[15px] disabled:opacity-60`}>
                {regBusy ? 'Creating your school…' : <>Create school & start {trialDays}-day trial <ArrowRight className="w-4 h-4" /></>}
              </button>
            </form>
          </div>
        </div>
      </section>

      {/* ================= 08 WHY SIS ================= */}
      <section id="about" className="py-28 max-md:py-20">
        <div className="max-w-330 mx-auto px-6 max-sm:px-4 grid grid-cols-[1fr_1.6fr] max-lg:grid-cols-1 gap-14">
          <div>
            <Eyebrow n="08">Why SIS</Eyebrow>
            <h2 data-reveal className="lp-reveal lp-display text-[clamp(48px,6.6vw,96px)] mt-5">Made for<br />schools<br />like yours<span className="text-[#0F9DA8]">.</span></h2>
            <div className="w-40 h-px bg-[#E4EBF2] mt-8" />
            <p data-reveal className="lp-reveal text-[16px] text-[#5B6B80] mt-6 max-w-90 leading-relaxed">SIS is built around how Nigerian schools actually run: terms and sessions, CA and exams, class positions and parents who live on their phones.</p>
          </div>
          <ol className="border-t border-[#E4EBF2]">
            {[
              [GraduationCap, 'Built for Nigerian schools', 'Curriculum', 'Primary · JSS · SS'],
              [Smartphone, 'Works on any phone', 'Mobile', 'Nothing to install'],
              [ShieldCheck, 'Secure by design', 'Security', 'Every action logged'],
              [CreditCard, 'Pay by bank transfer', 'Payments', 'Upload receipt · Confirmed fast'],
              [LifeBuoy, 'Real people on support', 'Support', 'In the app and by email'],
              [FileText, `Free for ${trialDays} days`, 'Trial', 'No card needed']
            ].map(([Icon, t, s, v], i) => (
              <li key={t} data-reveal className="lp-reveal grid grid-cols-[48px_56px_1fr_auto] max-sm:grid-cols-[36px_44px_1fr] items-center gap-3 py-5 border-b border-[#E4EBF2] group" style={{ '--d': `${i * 70}ms` }}>
                <span className={`lp-mono text-[10px]! ${i < 3 ? 'text-[#0B2545]' : 'text-[#A5B2C1]'}`}>{String(i + 1).padStart(2, '0')}</span>
                <span className="w-11 h-11 max-sm:w-9 max-sm:h-9 rounded-full bg-[#E8F1F2] flex items-center justify-center transition-transform duration-300 group-hover:scale-110 group-hover:bg-[#0F9DA8] group-hover:text-white"><Icon className="w-5 h-5 max-sm:w-4 max-sm:h-4" /></span>
                <span className="leading-tight"><b className="block text-[16px]">{t}</b><span className="lp-mono text-[9px]! text-[#A5B2C1]">{s}</span></span>
                <span className="text-[14px] font-semibold text-right max-sm:hidden">{v}</span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ================= 09 CONTACT ================= */}
      <section id="contact" className="relative overflow-hidden bg-[#0B2545] text-white py-28 max-md:py-20">
        <div className="pointer-events-none absolute -left-40 -bottom-60 w-175 h-175 rounded-full border border-white/10" aria-hidden="true" />
        <div className="relative max-w-330 mx-auto px-6 max-sm:px-4 grid grid-cols-[1fr_1.1fr] max-lg:grid-cols-1 gap-14">
          <div>
            <Eyebrow n="09" light>Contact</Eyebrow>
            <h2 data-reveal className="lp-reveal lp-display text-[clamp(48px,6.8vw,100px)] mt-5">Talk to<br />a human<span className="text-[#0F9DA8]">.</span></h2>
            <p data-reveal className="lp-reveal text-[18px] text-white/70 mt-8 max-w-105 leading-relaxed">Want a demo for your school, or have a question about pricing for a large school? Send a message and the SIS team will reply by email.</p>
            <ul data-reveal className="lp-reveal mt-10 flex flex-col gap-4 text-[15px] text-white/85">
              <li className="flex items-center gap-3"><Mail className="w-5 h-5 text-[#0F9DA8]" />Replies within one working day</li>
              <li className="flex items-center gap-3"><MapPin className="w-5 h-5 text-[#0F9DA8]" />Lagos, Nigeria</li>
              <li className="flex items-center gap-3"><Phone className="w-5 h-5 text-[#0F9DA8]" />Demos by phone or video call</li>
            </ul>
          </div>
          <div data-reveal className="lp-reveal rounded-3xl bg-white text-[#0B2545] p-8 max-sm:p-5">
            {cSent ? (
              <div className="flex flex-col items-center text-center gap-3 py-16">
                <span className="w-14 h-14 rounded-full bg-[#E8F1F2] flex items-center justify-center"><Check className="w-7 h-7 text-[#0F9DA8]" /></span>
                <b className="text-[22px]">Message sent</b>
                <p className="text-[15px] text-[#5B6B80] max-w-80">Thank you. The SIS team will reply to your email soon.</p>
                <button type="button" onClick={() => setCSent(false)} className="mt-2 text-[14px] font-semibold text-[#2D9CDB] bg-transparent hover:underline">Send another message</button>
              </div>
            ) : (
              <form onSubmit={submitContact} noValidate className="flex flex-col gap-4">
                {cErrs.top ? <AlertBox kind="bad" title="Could not send">{cErrs.top}</AlertBox> : null}
                <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-4">
                  <Field label="Your name *" id="c-name" error={cErrs.name}><input id="c-name" className={inputCls(cErrs.name)} value={contact.name} onChange={e => setContact(f => ({ ...f, name: e.target.value }))} /></Field>
                  <Field label="Email *" id="c-email" error={cErrs.email}><input id="c-email" type="email" className={inputCls(cErrs.email)} value={contact.email} onChange={e => setContact(f => ({ ...f, email: e.target.value }))} /></Field>
                  <Field label="School name" id="c-school"><input id="c-school" className={inputCls(false)} value={contact.schoolName} onChange={e => setContact(f => ({ ...f, schoolName: e.target.value }))} /></Field>
                  <Field label="Phone number" id="c-phone"><input id="c-phone" type="tel" className={inputCls(false)} value={contact.phone} onChange={e => setContact(f => ({ ...f, phone: e.target.value }))} /></Field>
                </div>
                <Field label="Message *" id="c-msg" error={cErrs.message}><textarea id="c-msg" rows={5} className={inputCls(cErrs.message)} value={contact.message} onChange={e => setContact(f => ({ ...f, message: e.target.value }))} /></Field>
                <button type="submit" disabled={cBusy} className={`${btnPrimary} h-12 text-[15px] disabled:opacity-60`}>{cBusy ? 'Sending…' : <>Send message <ArrowRight className="w-4 h-4" /></>}</button>
              </form>
            )}
          </div>
        </div>
      </section>

      {/* ================= CLOSING CTA ================= */}
      <section className="relative overflow-hidden py-32 max-md:py-20">
        <div className="pointer-events-none absolute right-[-8%] top-1/2 -translate-y-1/2 w-[46vw] h-[46vw] max-w-180 max-h-180 rounded-full max-md:hidden" style={{ background: 'radial-gradient(circle at 35% 30%, #E9F2F3, #D2E4E6 75%)' }} aria-hidden="true">
          <span className="absolute left-[30%] top-[18%] w-3 h-3 rounded-full bg-[#0B2545] lp-float" />
        </div>
        <div className="relative max-w-330 mx-auto px-6 max-sm:px-4">
          <Eyebrow n="10">Your move</Eyebrow>
          <h2 data-reveal className="lp-reveal lp-display text-[clamp(56px,9vw,136px)] mt-6">Start today.<br />Run everything<br />tomorrow<span className="text-[#0F9DA8]">.</span></h2>
          <div className="mt-10 flex flex-wrap items-center gap-6">
            <p className="text-[16px] text-[#5B6B80] max-w-80">Your next term can be the first one without paper registers.</p>
            <button type="button" onClick={() => scrollTo('register')} className="group h-14 px-8 rounded-none bg-[#0B2545] hover:bg-[#0F9DA8] text-white text-[15px] font-semibold flex items-center gap-4 transition-colors">
              Start free trial <span className="w-8 h-8 rounded-full border border-white/40 flex items-center justify-center group-hover:translate-x-1 transition-transform"><ArrowRight className="w-4 h-4" /></span>
            </button>
          </div>
        </div>
      </section>

      {/* ================= FOOTER ================= */}
      <footer className="border-t border-[#E4EBF2] py-8">
        <div className="max-w-330 mx-auto px-6 max-sm:px-4 flex flex-wrap items-center justify-between gap-6">
          <div className="flex items-center gap-3"><SisTile size={32} tile="navy" radius={9} /><span className="lp-mono text-[9px]! text-[#8796A8]">The school operating system</span></div>
          <nav aria-label="Footer" className="flex flex-wrap gap-5 text-[14px]">
            {NAV_ITEMS.map(([id, label]) => <a key={id} href={`#${id}`} onClick={e => { e.preventDefault(); scrollTo(id); }} className="text-[#5B6B80]! hover:text-[#2D9CDB]! no-underline">{label}</a>)}
            <a href="/privacy" className="text-[#5B6B80]! hover:text-[#2D9CDB]! no-underline">Privacy</a>
            <a href="/terms" className="text-[#5B6B80]! hover:text-[#2D9CDB]! no-underline">Terms</a>
            <button type="button" onClick={() => onOpenAuth('signin')} className="text-[#0F9DA8] font-semibold bg-transparent hover:underline">Sign in</button>
          </nav>
          <span className="lp-mono text-[9px]! text-[#A5B2C1]">© {new Date().getFullYear()} SIS Portal by Tech Bridge Academy</span>
        </div>
      </footer>

      {/* ================= Google sign-up ================= */}
      <Modal open={googleOpen} onClose={() => !regBusy && setGoogleOpen(false)} title={gCred ? 'Finish setting up your school' : 'Register school with Google'}>
        <form onSubmit={submitGoogleSignup} noValidate className="flex flex-col gap-3.5">
          {authConfig?.devGoogle ? <AlertBox kind="info" title="Local Google Sign-In">Enter your Gmail account details below to create a school locally.</AlertBox> : null}
          {gErrs.top ? <AlertBox kind="bad" title="Could not continue">{gErrs.top}</AlertBox> : null}
          {gCred ? (
            <div className="flex items-center gap-3 p-3 rounded-xl border border-[#E4EBF2] bg-[#F2F5F7]">
              {gCred.picture ? <img src={gCred.picture} alt="" className="w-9 h-9 rounded-full" referrerPolicy="no-referrer" /> : null}
              <div className="min-w-0"><div className="text-[12px] text-[#5B6B80]">Signed in with Google as</div><strong className="block truncate">{gForm.email}</strong></div>
            </div>
          ) : (
            <Field label="Google / Gmail address *" id="lpg-em" error={gErrs.email}>
              <input id="lpg-em" type="email" placeholder="yourschool@gmail.com" className={inputCls(gErrs.email)} value={gForm.email} onChange={e => setGForm(f => ({ ...f, email: e.target.value }))} />
            </Field>
          )}
          <Field label="Your full name *" id="lpg-name" error={gErrs.name}>
            <input id="lpg-name" placeholder="e.g. Mr. Musa Ibrahim" className={inputCls(gErrs.name)} value={gForm.name} onChange={e => setGForm(f => ({ ...f, name: e.target.value }))} />
          </Field>
          <Field label="School name *" id="lpg-sch" error={gErrs.schoolName}>
            <input id="lpg-sch" placeholder="e.g. Royal Crown Academy" className={inputCls(gErrs.schoolName)} value={gForm.schoolName} onChange={e => setGForm(f => ({ ...f, schoolName: e.target.value }))} />
          </Field>
          <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-3">
            <Field label="City / State" id="lpg-city"><input id="lpg-city" placeholder="e.g. Abuja" className={inputCls(false)} value={gForm.city} onChange={e => setGForm(f => ({ ...f, city: e.target.value }))} /></Field>
            <Field label="Plan" id="lpg-plan">
              <select id="lpg-plan" className={inputCls(false)} value={gForm.plan} onChange={e => setGForm(f => ({ ...f, plan: e.target.value }))}>
                {PLANS_DATA.map(p => <option key={p.name} value={p.name}>{p.name}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Current term" id="lpg-term" help="Which term is your school in right now? You can change it later in Settings.">
                    <select id="lpg-term" className={inputCls(false)} value={gForm.term} onChange={e => setGForm(f => ({ ...f, term: e.target.value }))}>
                      {TERM_NAMES.map(t => <option key={t} value={t}>{t} · {sessionNow()} session</option>)}
                    </select>
                  </Field>
          <label className="flex gap-2 items-start cursor-pointer text-[13px]">
            <input type="checkbox" checked={gForm.terms} onChange={e => setGForm(f => ({ ...f, terms: e.target.checked }))} className="mt-1 accent-[#0F9DA8]" />
            <span>I agree to the SIS <a href="/terms" target="_blank" rel="noreferrer" className="text-[#1F6FB2] underline">terms of service</a> and <a href="/privacy" target="_blank" rel="noreferrer" className="text-[#1F6FB2] underline">privacy policy</a>.</span>
          </label>
          {gErrs.terms ? <span className="text-[12px] text-[#B42318] font-medium">{gErrs.terms}</span> : null}
          <div className="flex justify-end gap-3 pt-1">
            <button type="button" onClick={() => setGoogleOpen(false)} disabled={regBusy} className="px-4 py-2 rounded-full border border-[#C5CDD6] bg-white text-[13px] font-semibold">Cancel</button>
            <button type="submit" disabled={regBusy} className="px-5 py-2 rounded-full bg-[#0F9DA8] hover:bg-[#0C858E] text-white text-[13px] font-semibold">{regBusy ? 'Creating…' : 'Create school with Google'}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
