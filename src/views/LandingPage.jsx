import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  Bell,
  BookOpen,
  Building2,
  CalendarDays,
  Check,
  CreditCard,
  FileSpreadsheet,
  GraduationCap,
  LifeBuoy,
  Mail,
  MapPin,
  Menu,
  MonitorCheck,
  Phone,
  QrCode,
  ShieldCheck,
  Sparkles,
  Users,
  X
} from 'lucide-react';
import { api } from '../lib/api';
import { isEmail, naira, pwChecklist } from '../lib/format';
import { AlertBox, Field, Modal, PasswordRules, inputCls } from '../components/ui';

const NAV_ITEMS = [
  ['home', 'Home'],
  ['platform', 'Platform'],
  ['pricing', 'Pricing'],
  ['register', 'Register'],
  ['about', 'About'],
  ['contact', 'Contact']
];

const PLANS_DATA = [
  {
    name: 'Basic',
    price: 900,
    badge: 'Essential operations',
    desc: 'For schools digitising daily attendance, guardian alerts, and published results.',
    features: [
      'Smart QR ID card gate attendance',
      'Guardian SMS & email alerts (500 SMS / term)',
      'Teacher score entry & report cards',
      'School calendar events & bell alerts'
    ]
  },
  {
    name: 'Standard',
    price: 1500,
    popular: true,
    badge: 'Most popular',
    desc: 'Complete academic, CBT, and attendance suite for growing primary & secondary schools.',
    features: [
      'Everything in Basic + 2,000 SMS / term',
      'JSS & SS CBT exams and CA tests with anti-tab monitor',
      'Custom school logo on report cards & ID cards',
      'Parent onboarding links & student portals',
      'End-of-session class promotion & cumulative records'
    ]
  },
  {
    name: 'Premium',
    price: 1800,
    badge: 'Full scale & priority',
    desc: 'Built for multi-arm schools running large exam cohorts and high-volume messaging.',
    features: [
      'Everything in Standard',
      'Unlimited SMS delivery allowance',
      'Spreadsheet bulk student import & fast onboarding',
      'Dedicated priority Super Admin support desk'
    ]
  }
];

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

export function LandingPage({ authConfig, onOpenAuth, onSignedIn, onToast }) {
  const [mobileMenu, setMobileMenu] = useState(false);
  const [calcStudents, setCalcStudents] = useState(250);
  const [calcCycle, setCalcCycle] = useState('term'); // 'term' | 'session'
  const [calcPlan, setCalcPlan] = useState('Standard');

  // Register form state (directly creates school + signs in admin)
  const [reg, setReg] = useState({
    schoolName: '',
    city: '',
    plan: 'Standard',
    logo: '',
    name: '',
    email: '',
    password: '',
    password2: '',
    terms: false
  });
  const [regErrs, setRegErrs] = useState({});
  const [regBusy, setRegBusy] = useState(false);

  // Google signup modal inside Register
  const [googleOpen, setGoogleOpen] = useState(false);
  const [gForm, setGForm] = useState({ email: '', name: '', schoolName: '', city: '', plan: 'Standard', terms: false });
  const [gErrs, setGErrs] = useState({});

  // Contact form state (delivers to Super Admin Support -> Website inquiries)
  const [contact, setContact] = useState({ name: '', email: '', schoolName: '', phone: '', message: '' });
  const [cErrs, setCErrs] = useState({});
  const [cBusy, setCBusy] = useState(false);
  const [cSent, setCSent] = useState(false);

  const trialDays = authConfig?.trialDays || 30;

  const scrollTo = id => {
    setMobileMenu(false);
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const pickPlan = planName => {
    setReg(r => ({ ...r, plan: planName }));
    setCalcPlan(planName);
    scrollTo('register');
  };

  const estimate = useMemo(() => {
    const n = Math.max(1, Math.min(10000, Number(calcStudents) || 1));
    const unit = (PLANS_DATA.find(p => p.name === calcPlan) || PLANS_DATA[1]).price;
    const volPct = n >= 2000 ? 15 : n >= 1000 ? 10 : n >= 500 ? 5 : 0;
    const terms = calcCycle === 'session' ? 3 : 1;
    const base = unit * n * terms;
    const afterVol = Math.round(base * (1 - volPct / 100));
    const total = calcCycle === 'session' ? Math.round(afterVol * 0.9) : afterVol;
    return { n, unit, volPct, total };
  }, [calcStudents, calcCycle, calcPlan]);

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
      const r = await api('POST', '/api/auth/signup', {
        schoolName: reg.schoolName.trim(),
        city: reg.city.trim(),
        plan: reg.plan,
        logo: reg.logo,
        name: reg.name.trim(),
        email: reg.email.trim(),
        password: reg.password,
        terms: true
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
    if (!isEmail(gForm.email.trim())) err.email = 'Enter a valid Gmail or Google email address.';
    if (gForm.schoolName.trim().length < 2) err.schoolName = 'Enter your school name.';
    if (gForm.name.trim().length < 2) err.name = 'Enter your full name.';
    if (!gForm.terms) err.terms = 'Accept the terms to continue.';
    if (Object.keys(err).length) { setGErrs(err); return; }

    setGErrs({});
    setRegBusy(true);
    try {
      const r = await api('POST', '/api/auth/google', {
        intent: 'signup',
        email: gForm.email.trim(),
        name: gForm.name.trim(),
        schoolName: gForm.schoolName.trim(),
        city: gForm.city.trim(),
        plan: gForm.plan,
        logo: reg.logo,
        terms: true
      });
      setGoogleOpen(false);
      await onSignedIn(r.user);
      onToast(`School account created with Google (${r.user.email})`);
    } catch (ex) {
      setGErrs({ top: ex.message });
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
        name: contact.name.trim(),
        email: contact.email.trim(),
        schoolName: contact.schoolName.trim(),
        phone: contact.phone.trim(),
        message: contact.message.trim()
      });
      setCSent(true);
      setContact({ name: '', email: '', schoolName: '', phone: '', message: '' });
      onToast('Message delivered to the SIS Super Admin team.');
    } catch (ex) {
      setCErrs(ex.fields || { top: ex.message });
    } finally {
      setCBusy(false);
    }
  };

  return (
    <div
      className="min-h-screen bg-[#FFFFFF] text-[#0B2545]"
      style={{ fontFamily: "'Montaser Arabic', 'Inter', system-ui, -apple-system, sans-serif" }}
    >
      {/* Top Navbar */}
      <header className="sticky top-0 z-40 bg-[#FFFFFF]/95 backdrop-blur border-b border-[#E3ECF5]">
        <div className="max-w-7xl mx-auto px-6 max-sm:px-4 h-18 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenu(v => !v)}
              aria-label={mobileMenu ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenu}
              className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[#D4E0ED] text-[#0B2545] bg-white hover:bg-[#F3F8FC]"
            >
              {mobileMenu ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <button
              type="button"
              onClick={() => scrollTo('home')}
              className="flex items-center gap-2.5 bg-transparent border-0 p-0 text-left"
            >
              <span className="w-10 h-10 rounded-xl bg-[#0B2545] text-white font-extrabold text-[15px] flex items-center justify-center relative">
                SIS
                <span className="w-2.5 h-2.5 rounded-full bg-[#0F9DA8] absolute -top-0.5 -right-0.5 border-2 border-white" />
              </span>
              <span className="flex flex-col leading-tight">
                <strong className="text-[16px] font-extrabold text-[#0B2545] tracking-tight">SIS Platform</strong>
                <span className="text-[11px] text-[#0F9DA8] font-semibold">School Information System</span>
              </span>
            </button>
          </div>

          <nav aria-label="Landing navigation" className="hidden lg:flex items-center gap-1">
            {NAV_ITEMS.map(([id, label]) => (
              <a
                key={id}
                href={`#${id}`}
                onClick={e => { e.preventDefault(); scrollTo(id); }}
                className="px-3.5 py-2 rounded-lg text-[14px] font-semibold text-[#0B2545]/85 hover:text-[#2D9CDB] hover:bg-[#F2F8FC] transition-colors"
              >
                {label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => onOpenAuth('signin')}
              className="px-4 py-2 rounded-lg text-[14px] font-semibold text-[#2D9CDB] hover:text-[#0B2545] hover:bg-[#F2F8FC] border border-[#D4E0ED] bg-white transition-colors"
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => scrollTo('register')}
              className="px-4 py-2 rounded-lg text-[14px] font-semibold text-white bg-[#0F9DA8] hover:bg-[#0C858E] transition-colors shadow-xs"
            >
              Start free trial
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Slide-in Drawer from Left */}
      {mobileMenu ? (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-72 max-w-[82vw] bg-[#0B2545] text-white h-full p-5 flex flex-col gap-2 shadow-2xl">
            <div className="flex items-center justify-between pb-4 mb-2 border-b border-white/15">
              <strong className="text-[16px] text-white">SIS Platform</strong>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileMenu(false)}
                className="w-8 h-8 rounded-lg bg-white/10 text-white flex items-center justify-center border-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {NAV_ITEMS.map(([id, label]) => (
              <a
                key={id}
                href={`#${id}`}
                onClick={e => { e.preventDefault(); scrollTo(id); }}
                className="px-3 py-2.5 rounded-lg text-[15px] font-semibold text-white/90 hover:bg-white/10 hover:text-white"
              >
                {label}
              </a>
            ))}
            <div className="mt-auto pt-4 border-t border-white/15 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => { setMobileMenu(false); onOpenAuth('signin'); }}
                className="w-full py-2.5 rounded-lg border border-white/25 bg-white/10 text-white font-semibold text-[14px]"
              >
                Sign in to portal
              </button>
              <button
                type="button"
                onClick={() => scrollTo('register')}
                className="w-full py-2.5 rounded-lg bg-[#0F9DA8] text-white font-semibold text-[14px]"
              >
                Register school
              </button>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close menu backdrop"
            onClick={() => setMobileMenu(false)}
            className="flex-1 bg-[#0B2545]/45 border-0"
          />
        </div>
      ) : null}

      {/* 1. HOME (HERO) */}
      <section id="home" className="relative overflow-hidden bg-white border-b border-[#E3ECF5]">
        <div
          aria-hidden="true"
          className="absolute -top-28 -right-24 w-110 h-110 rounded-full bg-[#0F9DA8]/8 pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute -bottom-32 -left-24 w-96 h-96 rounded-full bg-[#2D9CDB]/8 pointer-events-none"
        />

        <div className="max-w-7xl mx-auto px-6 max-sm:px-4 py-18 max-md:py-12 grid grid-cols-[1.1fr_0.9fr] max-lg:grid-cols-1 gap-12 items-center relative z-10">
          <div className="flex flex-col gap-6">
            <div className="inline-flex items-center gap-2 self-start px-3.5 py-1.5 rounded-full bg-[#0F9DA8]/10 text-[#0F9DA8] text-[13px] font-semibold border border-[#0F9DA8]/20">
              <Sparkles className="w-4 h-4" />
              <span>{trialDays}-day free trial · Built for modern K–12 schools</span>
            </div>

            <h1 className="text-[46px] max-md:text-[34px] leading-[1.14] font-extrabold text-[#0B2545] tracking-[-0.02em] m-0">
              Every student, every teacher, every portal — connected in one place.
            </h1>

            <p className="text-[17px] leading-7 text-[#0B2545]/75 max-w-150 m-0">
              Run smart QR ID gate attendance with live parent SMS &amp; email alerts, automated report cards with your school crest, secure JSS &amp; SS CBT exams, calendar events, and term billing on one fast platform.
            </p>

            <div className="flex flex-wrap items-center gap-3.5 pt-1">
              <button
                type="button"
                onClick={() => scrollTo('register')}
                className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-[#0F9DA8] hover:bg-[#0C858E] text-white font-bold text-[15px] shadow-sm transition-colors"
              >
                <span>Register your school</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onOpenAuth('signin')}
                className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-white hover:bg-[#F3F8FC] text-[#0B2545] font-bold text-[15px] border-2 border-[#0B2545]/15 transition-colors"
              >
                <span>Sign in to portal</span>
              </button>
              <a
                href="#pricing"
                onClick={e => { e.preventDefault(); scrollTo('pricing'); }}
                className="px-2 py-2 text-[14px] font-semibold text-[#2D9CDB] hover:underline"
              >
                View term pricing →
              </a>
            </div>

            <div className="grid grid-cols-3 max-sm:grid-cols-1 gap-4 pt-4 border-t border-[#E3ECF5]">
              {[
                ['4 Connected Portals', 'Admin, Teacher, Student & Super Admin'],
                ['Instant Alerts', 'Gate arrival, late & departure SMS/email'],
                ['Zero Setup Friction', 'Start free in 60 seconds, import via Excel']
              ].map(([t, s]) => (
                <div key={t}>
                  <strong className="block text-[14px] font-bold text-[#0B2545]">{t}</strong>
                  <span className="text-[12px] text-[#0B2545]/70">{s}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Connected Portals Card */}
          <div className="bg-[#0B2545] text-white rounded-3xl p-7 max-sm:p-5 shadow-xl relative overflow-hidden">
            <div aria-hidden="true" className="absolute -right-14 -top-14 w-48 h-48 rounded-full bg-[#0F9DA8]/20" />
            <div className="relative z-10 flex flex-col gap-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-bold uppercase tracking-wider text-[#0F9DA8]">Live connected portals</span>
                <span className="px-2.5 py-1 rounded-full bg-white/10 text-[11px] font-semibold text-white/90">Single sign-in</span>
              </div>
              <h2 className="text-[22px] font-bold text-white m-0">Access any role from one workspace</h2>

              <div className="grid grid-cols-1 gap-3 pt-1">
                {[
                  {
                    icon: Building2,
                    role: 'School Admin Portal',
                    desc: 'Register students, issue QR ID cards, approve results, run gate scans & post calendar events.'
                  },
                  {
                    icon: BookOpen,
                    role: 'Teacher Portal',
                    desc: 'Enter CA & Exam scores, schedule CBT / CA tests, mark theory scripts, track class attendance.'
                  },
                  {
                    icon: GraduationCap,
                    role: 'Student Portal',
                    desc: 'Take live CBT & CA tests, check upcoming exams, print report cards & view event alerts.'
                  },
                  {
                    icon: ShieldCheck,
                    role: 'Super Admin Portal',
                    desc: 'Onboard schools, automate term/session billing, publish app updates & answer support.'
                  }
                ].map(item => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.role}
                      type="button"
                      onClick={() => onOpenAuth('signin')}
                      className="text-left flex items-start gap-3.5 p-3.5 rounded-2xl bg-white/8 hover:bg-white/14 border border-white/12 transition-colors group"
                    >
                      <span className="w-10 h-10 rounded-xl bg-[#0F9DA8] text-white flex items-center justify-center flex-none">
                        <Icon className="w-5 h-5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <strong className="flex items-center justify-between text-[14px] text-white font-bold">
                          {item.role}
                          <ArrowRight className="w-3.5 h-3.5 text-[#2D9CDB] opacity-75 group-hover:translate-x-0.5 transition-transform" />
                        </strong>
                        <span className="block text-[12px] text-white/75 leading-4.5 mt-0.5">{item.desc}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. PLATFORM */}
      <section id="platform" className="bg-[#F6FAFD] py-20 max-md:py-14 border-b border-[#E3ECF5]">
        <div className="max-w-7xl mx-auto px-6 max-sm:px-4">
          <div className="max-w-2xl mb-12">
            <span className="text-[13px] font-bold uppercase tracking-wider text-[#0F9DA8]">Platform</span>
            <h2 className="text-[34px] max-md:text-[26px] font-extrabold text-[#0B2545] mt-1.5 mb-3">
              Everything your school runs daily — built cleanly together
            </h2>
            <p className="text-[16px] text-[#0B2545]/75 m-0">
              No disconnected spreadsheets or separate CBT tools. Attendance, assessments, report cards, parent onboarding, and billing share one live record.
            </p>
          </div>

          <div className="grid grid-cols-3 max-lg:grid-cols-2 max-sm:grid-cols-1 gap-6">
            {[
              {
                icon: QrCode,
                title: 'Smart ID Cards & Gate Attendance',
                desc: 'Generate scannable QR ID cards for every active student, deactivate lost cards instantly, and trigger automatic SMS/email notices on arrival, late entry, or departure.'
              },
              {
                icon: MonitorCheck,
                title: 'JSS & SS CBT Exams & CA Tests',
                desc: 'Schedule upcoming CA tests and terminal exams with automatic start-time locking, shuffled questions, tab-switch warning counters, and real-time student monitoring.'
              },
              {
                icon: Award,
                title: 'Branded Results & Report Cards',
                desc: 'Teachers enter CA1, CA2, Test, Assignment & Exam scores; Admins approve and publish. Print or download full-class or individual report cards featuring your school logo.'
              },
              {
                icon: FileSpreadsheet,
                title: 'Parent Onboarding & Excel Import',
                desc: 'Import class lists in bulk from spreadsheets, generate private parent completion links for photos and medical records, and invite students to their own portal with one click.'
              },
              {
                icon: CalendarDays,
                title: 'School Calendar & Bell Alerts',
                desc: 'Post school events for students, teachers, or both with live notification bell badges, and receive platform-wide announcements directly inside every portal.'
              },
              {
                icon: CreditCard,
                title: 'Automated Billing & Support Desk',
                desc: 'Automatic per-term or per-session Paystack invoicing with volume discounts, free trial tracking, and direct School Admin to Super Admin support messaging.'
              }
            ].map(feat => {
              const Icon = feat.icon;
              return (
                <div
                  key={feat.title}
                  className="bg-white rounded-2xl p-6 border border-[#E3ECF5] hover:border-[#0F9DA8]/50 transition-colors flex flex-col gap-3 shadow-2xs"
                >
                  <span className="w-11 h-11 rounded-xl bg-[#0F9DA8]/12 text-[#0F9DA8] flex items-center justify-center">
                    <Icon className="w-5 h-5" />
                  </span>
                  <h3 className="text-[18px] font-bold text-[#0B2545] m-0">{feat.title}</h3>
                  <p className="text-[14px] leading-6 text-[#0B2545]/75 m-0">{feat.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. PRICING */}
      <section id="pricing" className="bg-[#FFFFFF] py-20 max-md:py-14 border-b border-[#E3ECF5]">
        <div className="max-w-7xl mx-auto px-6 max-sm:px-4">
          <div className="flex items-end justify-between gap-6 flex-wrap mb-10">
            <div className="max-w-2xl">
              <span className="text-[13px] font-bold uppercase tracking-wider text-[#0F9DA8]">Pricing</span>
              <h2 className="text-[34px] max-md:text-[26px] font-extrabold text-[#0B2545] mt-1.5 mb-2">
                Simple per-student pricing per term
              </h2>
              <p className="text-[16px] text-[#0B2545]/75 m-0">
                Every school starts with a <strong>{trialDays}-day free trial</strong>. Pay only for active students, with automatic volume and annual session discounts.
              </p>
            </div>
            <div className="flex items-center gap-2 text-[13px] font-semibold text-[#0B2545] bg-[#F6FAFD] px-4 py-2.5 rounded-xl border border-[#E3ECF5]">
              <Bell className="w-4 h-4 text-[#0F9DA8]" />
              <span>Save 5%–15% at 500+ students · 10% off full-session billing</span>
            </div>
          </div>

          <div className="grid grid-cols-3 max-lg:grid-cols-1 gap-6 mb-10">
            {PLANS_DATA.map(plan => (
              <div
                key={plan.name}
                className={`rounded-2xl p-7 flex flex-col gap-5 border transition-shadow ${
                  plan.popular
                    ? 'bg-[#0B2545] text-white border-[#0B2545] shadow-xl'
                    : 'bg-white text-[#0B2545] border-[#D4E0ED]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-[20px] font-extrabold">{plan.name}</strong>
                  <span
                    className={`px-3 py-1 rounded-full text-[11px] font-bold ${
                      plan.popular ? 'bg-[#0F9DA8] text-white' : 'bg-[#0F9DA8]/12 text-[#0F9DA8]'
                    }`}
                  >
                    {plan.badge}
                  </span>
                </div>

                <div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-[36px] font-extrabold tracking-tight">{naira(plan.price)}</span>
                    <span className={`text-[13px] ${plan.popular ? 'text-white/75' : 'text-[#0B2545]/65'}`}>
                      / active student / term
                    </span>
                  </div>
                  <p className={`text-[13px] mt-2 mb-0 leading-5 ${plan.popular ? 'text-white/80' : 'text-[#0B2545]/75'}`}>
                    {plan.desc}
                  </p>
                </div>

                <ul className="list-none m-0 p-0 flex flex-col gap-2.5 flex-1">
                  {plan.features.map(f => (
                    <li key={f} className="flex items-start gap-2.5 text-[14px]">
                      <Check className="w-4 h-4 text-[#0F9DA8] flex-none mt-1" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>

                <button
                  type="button"
                  onClick={() => pickPlan(plan.name)}
                  className={`w-full py-3 rounded-xl font-bold text-[14px] transition-colors ${
                    plan.popular
                      ? 'bg-[#0F9DA8] hover:bg-[#0C858E] text-white'
                      : 'bg-[#0B2545] hover:bg-[#133868] text-white'
                  }`}
                >
                  Choose {plan.name} · Start {trialDays}-day trial
                </button>
              </div>
            ))}
          </div>

          {/* Interactive Term / Session Cost Estimator */}
          <div className="bg-[#F6FAFD] border border-[#D4E0ED] rounded-2xl p-6 flex items-center justify-between gap-6 flex-wrap">
            <div className="flex flex-col gap-1 max-w-md">
              <strong className="text-[16px] text-[#0B2545]">Estimate your school bill</strong>
              <span className="text-[13px] text-[#0B2545]/75">
                Volume discounts apply automatically at 500 (5%), 1,000 (10%), and 2,000+ (15%) students.
              </span>
            </div>

            <div className="flex items-center gap-4 flex-wrap">
              <label className="flex flex-col gap-1 text-[12px] font-semibold text-[#0B2545]">
                Students
                <input
                  type="number"
                  min={1}
                  max={10000}
                  value={calcStudents}
                  onChange={e => setCalcStudents(e.target.value)}
                  className="w-28 px-3 py-2 rounded-lg border border-[#C5CDD6] bg-white text-[14px] font-semibold text-[#0B2545]"
                />
              </label>

              <label className="flex flex-col gap-1 text-[12px] font-semibold text-[#0B2545]">
                Plan
                <select
                  value={calcPlan}
                  onChange={e => setCalcPlan(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-[#C5CDD6] bg-white text-[14px] font-semibold text-[#0B2545]"
                >
                  {PLANS_DATA.map(p => <option key={p.name} value={p.name}>{p.name}</option>)}
                </select>
              </label>

              <div className="flex flex-col gap-1 text-[12px] font-semibold text-[#0B2545]">
                Billing cycle
                <div className="inline-flex rounded-lg border border-[#C5CDD6] bg-white p-0.5">
                  {[['term', 'Per term'], ['session', 'Full session (-10%)']].map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setCalcCycle(k)}
                      className={`px-3 py-1.5 rounded-md text-[12px] font-semibold border-0 ${
                        calcCycle === k ? 'bg-[#0F9DA8] text-white' : 'bg-transparent text-[#0B2545]'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="text-right">
              <div className="text-[26px] font-extrabold text-[#0B2545]">{naira(estimate.total)}</div>
              <div className="text-[12px] text-[#0F9DA8] font-semibold">
                {calcCycle === 'session' ? 'Per session (3 terms)' : 'Per term'}
                {estimate.volPct ? ` · ${estimate.volPct}% volume discount applied` : ''}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 4. REGISTER */}
      <section id="register" className="bg-[#F6FAFD] py-20 max-md:py-14 border-b border-[#E3ECF5]">
        <div className="max-w-7xl mx-auto px-6 max-sm:px-4 grid grid-cols-[0.9fr_1.1fr] max-lg:grid-cols-1 gap-12 items-start">
          <div className="flex flex-col gap-5">
            <span className="text-[13px] font-bold uppercase tracking-wider text-[#0F9DA8]">Register</span>
            <h2 className="text-[34px] max-md:text-[26px] font-extrabold text-[#0B2545] m-0">
              Launch your school portal in under a minute
            </h2>
            <p className="text-[16px] text-[#0B2545]/75 m-0">
              Creating a school sets up your School Admin account, active academic term, grading scale, and {trialDays}-day free trial automatically.
            </p>

            <div className="flex flex-col gap-4 pt-2">
              {[
                ['1', 'Create your school workspace', 'Pick a plan, upload your school crest (optional), and set your admin sign-in.'],
                ['2', 'Import students & assign teachers', 'Add JSS/SS/Primary classes manually or bulk-upload via spreadsheet.'],
                ['3', 'Go live across every portal', 'Teachers enter scores & CBT tests while parents get automated gate alerts.']
              ].map(([n, t, d]) => (
                <div key={n} className="flex gap-3.5 items-start">
                  <span className="w-8 h-8 rounded-full bg-[#0B2545] text-white font-bold text-[14px] flex items-center justify-center flex-none">
                    {n}
                  </span>
                  <div>
                    <strong className="block text-[15px] text-[#0B2545]">{t}</strong>
                    <span className="text-[13px] text-[#0B2545]/75">{d}</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="bg-white border border-[#D4E0ED] rounded-2xl p-5 mt-2 flex flex-col gap-2">
              <strong className="text-[14px] text-[#0B2545]">Already registered on SIS?</strong>
              <p className="text-[13px] text-[#0B2545]/75 m-0">
                Admins, teachers, and students can sign directly into their workspace using their school email or activation link.
              </p>
              <button
                type="button"
                onClick={() => onOpenAuth('signin')}
                className="self-start mt-1 text-[14px] font-bold text-[#2D9CDB] hover:underline bg-transparent border-0 p-0"
              >
                Go to portal Sign in →
              </button>
            </div>
          </div>

          <div className="bg-white border border-[#D4E0ED] rounded-2xl p-7 max-sm:p-5 shadow-sm">
            <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
              <div>
                <h3 className="text-[22px] font-extrabold text-[#0B2545] m-0">Register your school</h3>
                <span className="text-[13px] text-[#0B2545]/70">Instant access · {trialDays}-day free trial</span>
              </div>
              <button
                type="button"
                disabled={regBusy}
                onClick={() => {
                  setGForm({ email: '', name: '', schoolName: reg.schoolName, city: reg.city, plan: reg.plan, terms: false });
                  setGErrs({});
                  setGoogleOpen(true);
                }}
                className="px-3.5 py-2 rounded-lg border border-[#C5CDD6] bg-white hover:bg-[#F3F8FC] text-[#0B2545] text-[13px] font-semibold inline-flex items-center gap-2"
              >
                <span>Sign up with Google</span>
              </button>
            </div>

            {regErrs.top ? <AlertBox kind="bad" title="Could not register school">{regErrs.top}</AlertBox> : null}

            <form onSubmit={submitRegister} noValidate className="flex flex-col gap-3.5 mt-3">
              <Field label="School name *" id="lp-sname" error={regErrs.schoolName}>
                <input
                  id="lp-sname"
                  placeholder="e.g. Greenfield Secondary School"
                  className={inputCls(regErrs.schoolName)}
                  value={reg.schoolName}
                  onChange={e => setReg(f => ({ ...f, schoolName: e.target.value }))}
                />
              </Field>

              <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-3">
                <Field label="City / State" id="lp-scity">
                  <input
                    id="lp-scity"
                    placeholder="e.g. Lagos"
                    className={inputCls(false)}
                    value={reg.city}
                    onChange={e => setReg(f => ({ ...f, city: e.target.value }))}
                  />
                </Field>
                <Field label="Selected plan" id="lp-splan">
                  <select
                    id="lp-splan"
                    className={inputCls(false)}
                    value={reg.plan}
                    onChange={e => setReg(f => ({ ...f, plan: e.target.value }))}
                  >
                    <option value="Basic">Basic (₦900 / student)</option>
                    <option value="Standard">Standard (₦1,500 / student)</option>
                    <option value="Premium">Premium (₦1,800 / student)</option>
                  </select>
                </Field>
              </div>

              <div className="flex items-center gap-3 flex-wrap">
                {reg.logo ? (
                  <img src={reg.logo} alt="School logo preview" className="w-10 h-10 rounded-lg border border-[#D4E0ED] object-contain p-0.5 bg-white" />
                ) : null}
                <label className="inline-flex items-center px-3 py-1.5 rounded-lg border border-[#C5CDD6] bg-white hover:bg-[#F3F8FC] text-[13px] font-semibold cursor-pointer text-[#0B2545]">
                  {reg.logo ? 'Change school logo' : 'Upload school logo (optional)'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={e => {
                      resizeLogo(e.target.files?.[0], logo => setReg(f => ({ ...f, logo })));
                      e.target.value = '';
                    }}
                  />
                </label>
                {reg.logo ? (
                  <button type="button" onClick={() => setReg(f => ({ ...f, logo: '' }))} className="text-[12px] text-[#2D9CDB] hover:underline bg-transparent border-0 p-0">
                    Remove
                  </button>
                ) : null}
              </div>

              <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-3">
                <Field label="Administrator full name *" id="lp-aname" error={regErrs.name}>
                  <input
                    id="lp-aname"
                    placeholder="e.g. Mrs. Chidinma Okonkwo"
                    className={inputCls(regErrs.name)}
                    value={reg.name}
                    onChange={e => setReg(f => ({ ...f, name: e.target.value }))}
                  />
                </Field>
                <Field label="Administrator email *" id="lp-aem" error={regErrs.email}>
                  <input
                    id="lp-aem"
                    type="email"
                    placeholder="admin@yourschool.sch"
                    className={inputCls(regErrs.email)}
                    value={reg.email}
                    onChange={e => setReg(f => ({ ...f, email: e.target.value }))}
                  />
                </Field>
              </div>

              <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-3">
                <Field label="Password *" id="lp-pw" error={regErrs.pw}>
                  <input
                    id="lp-pw"
                    type="password"
                    autoComplete="new-password"
                    className={inputCls(regErrs.pw)}
                    value={reg.password}
                    onChange={e => setReg(f => ({ ...f, password: e.target.value }))}
                  />
                </Field>
                <Field label="Confirm password *" id="lp-pw2" error={regErrs.pw2}>
                  <input
                    id="lp-pw2"
                    type="password"
                    autoComplete="new-password"
                    className={inputCls(regErrs.pw2)}
                    value={reg.password2}
                    onChange={e => setReg(f => ({ ...f, password2: e.target.value }))}
                  />
                </Field>
              </div>

              <PasswordRules pw={reg.password} pw2={reg.password2} />

              <label className="flex gap-2.5 items-start cursor-pointer text-[13px] text-[#0B2545]/85">
                <input
                  type="checkbox"
                  checked={reg.terms}
                  onChange={e => setReg(f => ({ ...f, terms: e.target.checked }))}
                  className="mt-1"
                />
                <span>I agree to the SIS terms of service and student data privacy policy.</span>
              </label>
              {regErrs.terms ? <span className="text-[12px] text-[#B42318] font-medium">{regErrs.terms}</span> : null}

              <button
                type="submit"
                disabled={regBusy}
                className="w-full py-3 rounded-xl bg-[#0F9DA8] hover:bg-[#0C858E] text-white font-bold text-[15px] transition-colors disabled:opacity-60"
              >
                {regBusy ? 'Creating school portal…' : `Create school & start ${trialDays}-day trial`}
              </button>
            </form>
          </div>
        </div>
      </section>

      {/* 5. ABOUT */}
      <section id="about" className="bg-[#FFFFFF] py-20 max-md:py-14 border-b border-[#E3ECF5]">
        <div className="max-w-7xl mx-auto px-6 max-sm:px-4 grid grid-cols-2 max-lg:grid-cols-1 gap-12 items-center">
          <div className="flex flex-col gap-4">
            <span className="text-[13px] font-bold uppercase tracking-wider text-[#0F9DA8]">About SIS</span>
            <h2 className="text-[34px] max-md:text-[26px] font-extrabold text-[#0B2545] m-0">
              Built so school teams spend less time chasing paper and more time teaching
            </h2>
            <p className="text-[16px] leading-7 text-[#0B2545]/75 m-0">
              Traditional school workflows split attendance books, score sheets, CBT scripts, and parent notices across disconnected tools. SIS unites School Admins, Teachers, Students, and Guardians on a single trusted record with clear approval trails.
            </p>
            <p className="text-[15px] leading-7 text-[#0B2545]/75 m-0">
              From smart morning gate scans to published term report cards and automated Paystack invoices, every action stays auditable, fast, and accessible on desktop and mobile.
            </p>
          </div>

          <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-4">
            {[
              {
                icon: ShieldCheck,
                title: 'Role-Isolated Security',
                desc: 'Dedicated permissions for Super Admin, School Admin, Teacher, and Student accounts.'
              },
              {
                icon: Users,
                title: 'Parents Stay Informed',
                desc: 'Guardians get SMS & email arrival alerts and private onboarding links with zero extra logins.'
              },
              {
                icon: LifeBuoy,
                title: 'Direct Platform Support',
                desc: 'School Admins message SIS Support directly with screenshot attachments from inside their portal.'
              },
              {
                icon: GraduationCap,
                title: 'Built for Nigerian Curricula',
                desc: 'Early Childhood, Primary, JSS, and SS Science/Arts/Commercial subjects supported out of the box.'
              }
            ].map(card => {
              const Icon = card.icon;
              return (
                <div key={card.title} className="p-5 rounded-2xl bg-[#F6FAFD] border border-[#E3ECF5] flex flex-col gap-2">
                  <Icon className="w-5 h-5 text-[#0F9DA8]" />
                  <strong className="text-[15px] text-[#0B2545]">{card.title}</strong>
                  <span className="text-[13px] text-[#0B2545]/75 leading-5">{card.desc}</span>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 6. CONTACT */}
      <section id="contact" className="bg-[#0B2545] text-white py-20 max-md:py-14">
        <div className="max-w-7xl mx-auto px-6 max-sm:px-4 grid grid-cols-[0.9fr_1.1fr] max-lg:grid-cols-1 gap-12 items-start">
          <div className="flex flex-col gap-5">
            <span className="text-[13px] font-bold uppercase tracking-wider text-[#0F9DA8]">Contact</span>
            <h2 className="text-[34px] max-md:text-[26px] font-extrabold text-white m-0">
              Talk to the SIS onboarding &amp; support team
            </h2>
            <p className="text-[15px] leading-7 text-white/80 m-0">
              Have questions about migrating an existing school, bulk student imports, or volume pricing? Send us a message and it delivers straight to our Super Admin inbox.
            </p>

            <div className="flex flex-col gap-3.5 pt-2 text-[14px]">
              <div className="flex items-center gap-3">
                <span className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center text-[#0F9DA8]">
                  <Mail className="w-4 h-4" />
                </span>
                <span>support@sis.app</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center text-[#0F9DA8]">
                  <Phone className="w-4 h-4" />
                </span>
                <span>Mon–Fri · 8:00 AM – 6:00 PM WAT</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center text-[#0F9DA8]">
                  <MapPin className="w-4 h-4" />
                </span>
                <span>Lagos &amp; Abuja · Serving schools nationwide</span>
              </div>
            </div>
          </div>

          <div className="bg-white text-[#0B2545] rounded-2xl p-7 max-sm:p-5 shadow-xl">
            <h3 className="text-[20px] font-extrabold m-0 mb-1">Send a message</h3>
            <p className="text-[13px] text-[#0B2545]/70 m-0 mb-4">
              Inquiries go directly to the Super Admin portal for prompt follow-up.
            </p>

            {cSent ? (
              <AlertBox kind="ok" title="Message received">
                Thank you! Your message has been delivered to the Super Admin support portal.
              </AlertBox>
            ) : null}
            {cErrs.top ? <AlertBox kind="bad" title="Could not send message">{cErrs.top}</AlertBox> : null}

            <form onSubmit={submitContact} noValidate className="flex flex-col gap-3.5 mt-3">
              <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-3">
                <Field label="Your name *" id="c-name" error={cErrs.name}>
                  <input
                    id="c-name"
                    placeholder="e.g. Mr. Tunde Bello"
                    className={inputCls(cErrs.name)}
                    value={contact.name}
                    onChange={e => setContact(c => ({ ...c, name: e.target.value }))}
                  />
                </Field>
                <Field label="Email address *" id="c-email" error={cErrs.email}>
                  <input
                    id="c-email"
                    type="email"
                    placeholder="you@school.edu"
                    className={inputCls(cErrs.email)}
                    value={contact.email}
                    onChange={e => setContact(c => ({ ...c, email: e.target.value }))}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-3">
                <Field label="School name" id="c-school">
                  <input
                    id="c-school"
                    placeholder="Optional"
                    className={inputCls(false)}
                    value={contact.schoolName}
                    onChange={e => setContact(c => ({ ...c, schoolName: e.target.value }))}
                  />
                </Field>
                <Field label="Phone number" id="c-phone">
                  <input
                    id="c-phone"
                    placeholder="Optional"
                    className={inputCls(false)}
                    value={contact.phone}
                    onChange={e => setContact(c => ({ ...c, phone: e.target.value }))}
                  />
                </Field>
              </div>
              <Field label="Message *" id="c-msg" error={cErrs.message}>
                <textarea
                  id="c-msg"
                  rows={4}
                  placeholder="Tell us about your school or question..."
                  className={inputCls(cErrs.message)}
                  value={contact.message}
                  onChange={e => setContact(c => ({ ...c, message: e.target.value }))}
                />
              </Field>
              <button
                type="submit"
                disabled={cBusy}
                className="py-3 px-5 rounded-xl bg-[#0F9DA8] hover:bg-[#0C858E] text-white font-bold text-[14px] transition-colors disabled:opacity-60 self-start"
              >
                {cBusy ? 'Sending…' : 'Send message'}
              </button>
            </form>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="bg-[#081C35] text-white/75 py-8 border-t border-white/10">
        <div className="max-w-7xl mx-auto px-6 max-sm:px-4 flex items-center justify-between gap-4 flex-wrap text-[13px]">
          <div className="flex items-center gap-2.5">
            <strong className="text-white">SIS Platform</strong>
            <span>· School Information System</span>
          </div>
          <div className="flex items-center gap-5 flex-wrap">
            {NAV_ITEMS.map(([id, label]) => (
              <a
                key={id}
                href={`#${id}`}
                onClick={e => { e.preventDefault(); scrollTo(id); }}
                className="text-white/75 hover:text-[#2D9CDB] transition-colors"
              >
                {label}
              </a>
            ))}
            <button
              type="button"
              onClick={() => onOpenAuth('signin')}
              className="text-[#0F9DA8] hover:underline font-semibold bg-transparent border-0 p-0"
            >
              Sign in
            </button>
          </div>
        </div>
      </footer>

      {/* Google Sign-up Modal */}
      <Modal open={googleOpen} onClose={() => !regBusy && setGoogleOpen(false)} title="Register school with Google">
        <form onSubmit={submitGoogleSignup} noValidate className="flex flex-col gap-3.5">
          {authConfig?.devGoogle ? (
            <AlertBox kind="info" title="Local Google Sign-In">
              Enter your Gmail account details below to create a school locally.
            </AlertBox>
          ) : null}
          {gErrs.top ? <AlertBox kind="bad" title="Could not continue">{gErrs.top}</AlertBox> : null}
          <Field label="Google / Gmail address *" id="lpg-em" error={gErrs.email}>
            <input
              id="lpg-em"
              type="email"
              placeholder="yourschool@gmail.com"
              className={inputCls(gErrs.email)}
              value={gForm.email}
              onChange={e => setGForm(f => ({ ...f, email: e.target.value }))}
            />
          </Field>
          <Field label="Your full name *" id="lpg-name" error={gErrs.name}>
            <input
              id="lpg-name"
              placeholder="e.g. Mr. Musa Ibrahim"
              className={inputCls(gErrs.name)}
              value={gForm.name}
              onChange={e => setGForm(f => ({ ...f, name: e.target.value }))}
            />
          </Field>
          <Field label="School name *" id="lpg-sch" error={gErrs.schoolName}>
            <input
              id="lpg-sch"
              placeholder="e.g. Royal Crown Academy"
              className={inputCls(gErrs.schoolName)}
              value={gForm.schoolName}
              onChange={e => setGForm(f => ({ ...f, schoolName: e.target.value }))}
            />
          </Field>
          <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-3">
            <Field label="City / State" id="lpg-city">
              <input
                id="lpg-city"
                placeholder="e.g. Abuja"
                className={inputCls(false)}
                value={gForm.city}
                onChange={e => setGForm(f => ({ ...f, city: e.target.value }))}
              />
            </Field>
            <Field label="Plan" id="lpg-plan">
              <select
                id="lpg-plan"
                className={inputCls(false)}
                value={gForm.plan}
                onChange={e => setGForm(f => ({ ...f, plan: e.target.value }))}
              >
                <option value="Basic">Basic</option>
                <option value="Standard">Standard</option>
                <option value="Premium">Premium</option>
              </select>
            </Field>
          </div>
          <label className="flex gap-2 items-start cursor-pointer text-[13px]">
            <input type="checkbox" checked={gForm.terms} onChange={e => setGForm(f => ({ ...f, terms: e.target.checked }))} className="mt-1" />
            <span>I agree to the SIS terms of service and student data privacy policy.</span>
          </label>
          {gErrs.terms ? <span className="text-[12px] text-[#B42318] font-medium">{gErrs.terms}</span> : null}
          <div className="flex justify-end gap-3 pt-1">
            <button type="button" onClick={() => setGoogleOpen(false)} disabled={regBusy} className="px-4 py-2 rounded-lg border border-[#C5CDD6] bg-white text-[13px] font-semibold">
              Cancel
            </button>
            <button type="submit" disabled={regBusy} className="px-4 py-2 rounded-lg bg-[#0F9DA8] hover:bg-[#0C858E] text-white text-[13px] font-semibold">
              {regBusy ? 'Creating…' : 'Create school with Google'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
