import React, { useState } from 'react';
import { api } from '../lib/api';
import { TERM_NAMES, isEmail, plural, pwChecklist, sessionNow, termNow } from '../lib/format';
import { AlertBox, Button, Field, Modal, PasswordRules, inputCls } from '../components/ui';
import { coloursFromImage } from '../components/ReportCardSheet';
import { GoogleSignInButton, readGoogleCredential } from '../components/GoogleSignIn';

function GoogleButton({ label, onClick, disabled }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="w-full min-h-10.5 px-4 rounded-lg border border-[#C5CDD6] bg-white hover:bg-[#F8FBFC] text-[#0B2545] font-semibold text-[14px] inline-flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
    >
      <svg className="w-4.5 h-4.5 flex-none" viewBox="0 0 24 24" aria-hidden="true">
        <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87Z" />
        <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.94-2.86l-3.88-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.96H1.28v3.1A12 12 0 0 0 12 24Z" />
        <path fill="#FBBC05" d="M5.28 14.33a7.2 7.2 0 0 1 0-4.66V6.57H1.28a12 12 0 0 0 0 10.86l4-3.1Z" />
        <path fill="#EA4335" d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.57l4 3.1C6.23 6.86 8.88 4.75 12 4.75Z" />
      </svg>
      <span>{label}</span>
    </button>
  );
}

export function SplashView() {
  return (
    <div
      role="status"
      aria-label="Loading SIS"
      className="sis-splash min-h-screen bg-sis-navy text-white flex flex-col items-center justify-center gap-4"
    >
      <div className="w-24 h-24 rounded-3xl bg-white text-sis-navy flex items-center justify-center text-[36px] font-extrabold shadow-[0_12px_32px_rgba(0,0,0,0.2)]">
        SIS
      </div>
      <h1 className="text-[24px] font-bold text-white m-0">School Information System</h1>
      <p className="m-0 opacity-85">Attendance · Results · CBT</p>
      <div className="sis-loadbar w-35 h-1 rounded-xs bg-white/30 overflow-hidden" aria-hidden="true">
        <i className="block h-full w-[40%] bg-white rounded-xs" />
      </div>
    </div>
  );
}

function resizeLogoImage(file, cb) {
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

export function AuthViews({ auth, setAuth, tokenInfo, clearTokenInfo, devLinks, authConfig, topError, onSignedIn, onBackHome, onToast }) {
  const [em, setEm] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [schoolName, setSchoolName] = useState('');
  const [city, setCity] = useState('');
  const [plan, setPlan] = useState('Standard');
  const [term, setTerm] = useState(termNow());
  const [schoolLogo, setSchoolLogo] = useState('');
  const [fullName, setFullName] = useState('');
  const [terms, setTerms] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [errs, setErrs] = useState(topError ? { top: topError } : {});
  const [sentTo, setSentTo] = useState('');
  const [devLink, setDevLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [googleModal, setGoogleModal] = useState(null); // null | { intent: 'signup' | 'signin' }
  const [gForm, setGForm] = useState({ email: '', name: '', schoolName: '', city: '', plan: 'Standard', term: termNow(), terms: false });
  const [gErrs, setGErrs] = useState({});

  const goAuth = (next, keepEm = false) => {
    if (next === 'signin' || next === 'signup') clearTokenInfo();
    setAuth(next);
    setErrs({});
    setPw('');
    setPw2('');
    setTerms(false);
    if (!keepEm) setEm('');
  };

  const pwErrors = () => {
    const r = pwChecklist(pw, pw2);
    const e = {};
    if (!r[0][1] || !r[1][1] || !r[2][1]) e.pw = 'Use at least 8 characters with a letter and a number.';
    if (!r[3][1]) e.pw2 = 'Passwords do not match.';
    return e;
  };

  const handleSignin = async e => {
    e.preventDefault();
    if (busy) return;
    const email = em.trim().toLowerCase();
    const nextErr = {};
    if (!email) nextErr.em = 'Enter your email address.';
    else if (!isEmail(email)) nextErr.em = 'Enter a valid email, for example name@gmail.com.';
    if (!pw) nextErr.pw = 'Enter your password.';
    if (Object.keys(nextErr).length) { setErrs(nextErr); return; }

    setBusy(true);
    try {
      const r = await api('POST', '/api/auth/login', { email, password: pw });
      await onSignedIn(r.user);
      onToast(`Signed in as ${r.user.email}`);
    } catch (err) {
      if (err.status === 423) {
        goAuth('locked');
      } else if (err.status === 401) {
        setErrs({
          top: {
            t: err.message && err.message.includes('Google') ? err.message : 'Email or password is incorrect.',
            m: err.left ? `${plural(err.left, 'attempt')} left before this account is locked.` : ''
          }
        });
      } else {
        setErrs({ top: { t: err.message, m: err.hint || '' } });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSignup = async e => {
    e.preventDefault();
    if (busy) return;
    const email = em.trim().toLowerCase();
    const nextErr = pwErrors();
    if (schoolName.trim().length < 2) nextErr.schoolName = 'Enter your school name.';
    if (fullName.trim().length < 2) nextErr.name = 'Enter your full name.';
    if (!email) nextErr.em = 'Enter your email address (personal Gmail or school email).';
    else if (!isEmail(email)) nextErr.em = 'Enter a valid email, for example school@gmail.com.';
    if (!terms) nextErr.terms = 'You must accept the terms to continue.';
    if (Object.keys(nextErr).length) { setErrs(nextErr); return; }

    setBusy(true);
    try {
      const col = schoolLogo ? await coloursFromImage(schoolLogo) : null; // report card colours from the logo
      const r = await api('POST', '/api/auth/signup', {
        schoolName: schoolName.trim(),
        city: city.trim(),
        plan,
        term,
        logo: schoolLogo,
        reportColor: col?.main,
        reportAccent: col?.accent,
        name: fullName.trim(),
        email,
        password: pw,
        terms: true
      });
      await onSignedIn(r.user);
      onToast(`Welcome! ${schoolName.trim()} is ready.`);
    } catch (err) {
      if (err.field) setErrs({ [err.field]: err.message });
      else setErrs({ top: { t: err.message, m: err.hint || '' } });
    } finally {
      setBusy(false);
    }
  };

  const openGoogleAuth = intent => {
    if (!authConfig?.devGoogle && !authConfig?.googleClientId) {
      onToast('Google Sign-In is not configured on this server. Use email sign-up instead.');
      return;
    }
    setGErrs({});
    setGForm({
      email: em.trim(),
      name: fullName.trim(),
      schoolName: schoolName.trim(),
      city: city.trim(),
      plan,
      term,
      terms: false
    });
    setGoogleModal({ intent });
  };

  // Live Google: Google's own button gives a signed token; the server checks it with Google
  const liveGoogle = !!authConfig?.googleClientId && !authConfig?.devGoogle;
  const signInWithGoogle = async credential => {
    setBusy(true);
    setErrs({});
    try {
      const r = await api('POST', '/api/auth/google', { intent: 'signin', credential });
      await onSignedIn(r.user);
      onToast(`Signed in with Google (${r.user.email})`);
    } catch (err) {
      setErrs({ top: { t: err.message, m: err.status === 404 ? 'New school? Choose "Create a school account" below.' : err.hint || '' } });
    } finally {
      setBusy(false);
    }
  };
  const startGoogleSignup = credential => {
    const g = readGoogleCredential(credential);
    setGErrs({});
    setGForm({ email: g.email, name: fullName.trim() || g.name, schoolName: schoolName.trim(), city: city.trim(), plan, term, terms: false });
    setGoogleModal({ intent: 'signup', credential, picture: g.picture });
  };

  const handleGoogleSubmit = async e => {
    e.preventDefault();
    if (busy || !googleModal) return;
    const intent = googleModal.intent;
    const credential = googleModal.credential || null;
    const email = gForm.email.trim().toLowerCase();
    const nextErr = {};
    if (!credential) {
      if (!email) nextErr.email = 'Enter your Google / Gmail address.';
      else if (!isEmail(email)) nextErr.email = 'Enter a valid Gmail or Google email address.';
    }
    if (intent === 'signup') {
      if (gForm.schoolName.trim().length < 2) nextErr.schoolName = 'Enter your school name.';
      if (gForm.name.trim().length < 2) nextErr.name = 'Enter your full name.';
      if (!gForm.terms) nextErr.terms = 'Accept the terms to continue.';
    }
    if (Object.keys(nextErr).length) { setGErrs(nextErr); return; }

    setBusy(true);
    try {
      const col = intent === 'signup' && schoolLogo ? await coloursFromImage(schoolLogo) : null;
      const r = await api('POST', '/api/auth/google', {
        intent,
        credential: credential || undefined,
        reportColor: col?.main,
        reportAccent: col?.accent,
        email,
        name: gForm.name.trim(),
        schoolName: gForm.schoolName.trim(),
        city: gForm.city.trim(),
        plan: gForm.plan,
        term: gForm.term,
        logo: schoolLogo,
        terms: gForm.terms
      });
      setGoogleModal(null);
      await onSignedIn(r.user);
      onToast(intent === 'signup' ? `School account created with Google (${r.user.email})` : `Signed in with Google (${r.user.email})`);
    } catch (err) {
      setGErrs({ top: err.status === 401 && credential ? `${err.message} Close this window and choose Sign up with Google again.` : err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleForgot = async e => {
    e.preventDefault();
    const email = em.trim();
    if (!isEmail(email)) {
      setErrs({ em: email ? 'Enter a valid email, for example name@school.edu.' : 'Enter your school email.' });
      return;
    }
    setBusy(true);
    try {
      const r = await api('POST', '/api/auth/forgot', { email });
      setSentTo(email);
      setDevLink(r.devLink || '');
      goAuth('sent', true);
    } catch (err) {
      setErrs({ em: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async e => {
    e.preventDefault();
    const nextErr = pwErrors();
    if (Object.keys(nextErr).length) { setErrs(nextErr); return; }
    setBusy(true);
    try {
      await api('POST', '/api/auth/reset', { token: tokenInfo.token, password: pw });
      clearTokenInfo();
      goAuth('resetdone');
    } catch (err) {
      if (err.status === 410) goAuth('badlink');
      else setErrs({ top: { t: err.message } });
    } finally {
      setBusy(false);
    }
  };

  const handleInvite = async e => {
    e.preventDefault();
    const nextErr = pwErrors();
    if (!terms) nextErr.terms = 'You must accept the terms to continue.';
    if (Object.keys(nextErr).length) { setErrs(nextErr); return; }
    setBusy(true);
    try {
      await api('POST', '/api/auth/invite', { token: tokenInfo.token, password: pw, terms: true });
      const invitedEmail = tokenInfo.email;
      clearTokenInfo();
      goAuth('activated');
      setEm(invitedEmail);
    } catch (err) {
      if (err.status === 410) goAuth('badlink');
      else setErrs({ top: { t: err.message } });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen grid grid-cols-[1.05fr_1fr] max-md:grid-cols-1">
      <div className="bg-linear-to-br from-sis-navy via-[#0E3157] to-[#0B4A63] text-white p-12 max-md:p-6 flex flex-col justify-between gap-8 max-md:gap-4 relative overflow-hidden">
        <div aria-hidden="true" className="absolute rounded-full bg-sis-blue/25 blur-3xl w-105 h-105 -right-35 -top-30" />
        <div aria-hidden="true" className="absolute rounded-full border border-white/10 w-130 h-130 -right-50 -top-45" />
        <div aria-hidden="true" className="absolute rounded-full bg-sis-azure/20 blur-3xl w-75 h-75 -left-25 -bottom-22.5" />
        <div aria-hidden="true" className="absolute rounded-full border border-dashed border-white/12 w-95 h-95 -left-40 -bottom-40" />

        <div className="relative z-10 flex items-center gap-3 text-[16px]">
          <span className="relative w-10 h-10 rounded-xl bg-white text-sis-navy font-extrabold text-[15px] flex items-center justify-center flex-none shadow-[0_8px_22px_-6px_rgba(15,157,168,0.9)]">
            SIS
            <span aria-hidden="true" className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-sis-blue border-2 border-sis-navy" />
          </span>
          <strong>School Information System</strong>
        </div>

        <div className="relative z-10">
          <h2 className="text-[34px] max-md:text-[24px] leading-10.5 max-md:leading-7.5 font-bold tracking-[-0.01em] text-white max-w-115 mb-6 max-md:mb-3">
            Every student, every day, in one place<span className="text-sis-accent">.</span>
          </h2>
          <ul className="list-none m-0 p-0 flex flex-col gap-4 max-w-115 max-md:hidden">
            {[
              ['1', 'Smart ID gate attendance', 'with instant SMS and email alerts to parents'],
              ['2', 'Results', 'entered by teachers, approved and published online'],
              ['3', 'Computer-based tests', 'with built-in integrity checks']
            ].map(([n, b, rest]) => (
              <li key={n} className="flex gap-3 items-start leading-5.5 text-white">
                <i className="not-italic w-7 h-7 rounded-full bg-sis-blue text-white shadow-[0_0_0_4px_rgba(15,157,168,0.25)] flex items-center justify-center font-bold text-[13px] flex-none">
                  {n}
                </i>
                <span><b>{b}</b> {rest}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative z-10 text-[12px] opacity-85 max-md:hidden">
          Parents get SMS and email notifications and do not need an account.
        </div>
      </div>

      <div className="flex flex-col items-center justify-center gap-4 px-6 py-8 bg-sis-bg">
        <div className={`bg-white border border-sis-border rounded-xl w-full ${auth === 'signup' ? 'max-w-125' : 'max-w-110'} p-8 max-md:p-5 flex flex-col gap-4 shadow-[0_1px_3px_rgba(11,37,69,0.07)]`}>
          <div className="flex justify-between items-center gap-3">
            <div className="flex gap-3 items-center">
              <span className="font-bold text-[22px] text-sis-navy">SIS</span>
              <div>
                <strong className="block">
                  {auth === 'invite' ? 'Welcome' : auth === 'signup' ? 'Register your school' : 'Welcome back'}
                </strong>
                <div className="text-[12px] text-[#4A5C73]">
                  {tokenInfo?.school || 'School Information System'}
                </div>
              </div>
            </div>
            {onBackHome ? (
              <button
                type="button"
                onClick={onBackHome}
                className="text-[12px] font-semibold text-[#2D9CDB] hover:underline bg-transparent border-0 p-0 cursor-pointer"
              >
                ← Back to home
              </button>
            ) : null}
          </div>

          {auth === 'forgot' ? (
            <>
              <h1 className="text-[24px] leading-8 font-bold">Forgot your password?</h1>
              <p className="text-[#4A5C73]">Enter your email address and we will send a reset link.</p>
              <form onSubmit={handleForgot} noValidate className="flex flex-col gap-4">
                <Field label="Email address" id="em" error={errs.em}>
                  <input id="em" type="email" autoComplete="username" placeholder="you@gmail.com or name@school.edu" className={inputCls(errs.em)} value={em} onChange={e => setEm(e.target.value)} />
                </Field>
                <Button type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</Button>
                <Button variant="ghost" onClick={() => goAuth('signin')}>Back to sign in</Button>
              </form>
            </>
          ) : auth === 'sent' ? (
            <>
              <h1 className="text-[24px] leading-8 font-bold">Check your email</h1>
              <AlertBox kind="ok" title="Reset link sent">
                If an account exists for <strong>{sentTo}</strong>, a link has been sent. It expires in 30 minutes.
              </AlertBox>
              {devLink ? (
                <AlertBox kind="info" title="Development mode">
                  No email provider is configured, so the email was printed in the server console.{' '}
                  <a href={devLink} className="text-sis-azure hover:text-sis-azure-hover underline">Open the reset link</a>.
                </AlertBox>
              ) : null}
              <Button variant="ghost" onClick={() => goAuth('signin')}>Back to sign in</Button>
            </>
          ) : auth === 'reset' ? (
            <>
              <h1 className="text-[24px] leading-8 font-bold">Set a new password</h1>
              <p className="text-[12px] text-[#4A5C73]">For {tokenInfo?.email || ''}</p>
              {errs.top ? <AlertBox kind="bad" title={errs.top.t}>{errs.top.m}</AlertBox> : null}
              <form onSubmit={handleReset} noValidate className="flex flex-col gap-4">
                <Field label="New password" id="pw" error={errs.pw}>
                  <input id="pw" type="password" autoComplete="new-password" className={inputCls(errs.pw)} value={pw} onChange={e => setPw(e.target.value)} />
                </Field>
                <Field label="Confirm new password" id="pw2" error={errs.pw2}>
                  <input id="pw2" type="password" autoComplete="new-password" className={inputCls(errs.pw2)} value={pw2} onChange={e => setPw2(e.target.value)} />
                </Field>
                <PasswordRules pw={pw} pw2={pw2} />
                <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save password'}</Button>
              </form>
            </>
          ) : auth === 'resetdone' ? (
            <>
              <h1 className="text-[24px] leading-8 font-bold">Password updated</h1>
              <AlertBox kind="ok" title="You can now sign in">
                Your other devices were signed out for security.
              </AlertBox>
              <Button onClick={() => goAuth('signin')}>Go to sign in</Button>
            </>
          ) : auth === 'invite' ? (
            <>
              <h1 className="text-[24px] leading-8 font-bold">Activate your account</h1>
              <p className="text-[#4A5C73]">
                {tokenInfo?.by ? `${tokenInfo.by} invited you` : 'You have been invited'} to join{' '}
                {tokenInfo?.school} as a <strong>{tokenInfo?.role}</strong>.
              </p>
              {errs.top ? <AlertBox kind="bad" title={errs.top.t}>{errs.top.m}</AlertBox> : null}
              <form onSubmit={handleInvite} noValidate className="flex flex-col gap-4">
                <Field label="Email" id="iem">
                  <input id="iem" className={inputCls(false)} disabled value={tokenInfo?.email || ''} />
                </Field>
                <Field label="Create password" id="pw" error={errs.pw}>
                  <input id="pw" type="password" autoComplete="new-password" className={inputCls(errs.pw)} value={pw} onChange={e => setPw(e.target.value)} />
                </Field>
                <Field label="Confirm password" id="pw2" error={errs.pw2}>
                  <input id="pw2" type="password" autoComplete="new-password" className={inputCls(errs.pw2)} value={pw2} onChange={e => setPw2(e.target.value)} />
                </Field>
                <PasswordRules pw={pw} pw2={pw2} />
                <label className="flex gap-2 items-start cursor-pointer">
                  <input type="checkbox" checked={terms} onChange={e => setTerms(e.target.checked)} className="mt-1" />
                  <span>I accept the school&apos;s acceptable use and privacy terms.</span>
                </label>
                {errs.terms ? <span className="text-[12px] text-[#B91C1C] font-medium">{errs.terms}</span> : null}
                <Button type="submit" disabled={busy}>{busy ? 'Activating…' : 'Activate account'}</Button>
              </form>
            </>
          ) : auth === 'activated' ? (
            <>
              <h1 className="text-[24px] leading-8 font-bold">Account activated</h1>
              <AlertBox kind="ok" title="Welcome to SIS">
                You can sign in with your email and the new password.
              </AlertBox>
              <Button onClick={() => goAuth('signin', true)}>Go to sign in</Button>
            </>
          ) : auth === 'locked' ? (
            <>
              <h1 className="text-[24px] leading-8 font-bold">Account temporarily locked</h1>
              <AlertBox kind="bad" label="Account locked" title="Too many failed attempts">
                For your security this account is locked for 15 minutes. You can reset your password to unlock it sooner.
              </AlertBox>
              <Button onClick={() => goAuth('forgot')}>Reset password</Button>
              <Button variant="ghost" onClick={() => goAuth('signin')}>Back to sign in</Button>
            </>
          ) : auth === 'expired' ? (
            <>
              <h1 className="text-[24px] leading-8 font-bold">Your session expired</h1>
              <AlertBox kind="info" title="You were signed out after 30 minutes of inactivity">
                Sign in again to continue.
              </AlertBox>
              <Button onClick={() => goAuth('signin')}>Sign in again</Button>
            </>
          ) : auth === 'badlink' ? (
            <>
              <h1 className="text-[24px] leading-8 font-bold">This link has expired</h1>
              <AlertBox kind="bad" label="Link expired" title="The link has expired or was already used">
                Reset links last 30 minutes and invitations last 7 days. Ask for a new one.
              </AlertBox>
              <Button onClick={() => goAuth('forgot')}>Request a new reset link</Button>
              <Button variant="ghost" onClick={() => goAuth('signin')}>Back to sign in</Button>
            </>
          ) : auth === 'signup' ? (
            <>
              <div>
                <h1 className="text-[24px] leading-8 font-bold m-0">Create school account</h1>
                <p className="text-[#4A5C73] mt-1 mb-0">
                  Start your {authConfig?.trialDays || 30}-day free trial. No card needed. Sign up with Google or any email address.
                </p>
              </div>
              {errs.top ? <AlertBox kind="bad" title={errs.top.t}>{errs.top.m}</AlertBox> : null}

              {liveGoogle ? (
                <GoogleSignInButton clientId={authConfig.googleClientId} text="signup_with" onCredential={startGoogleSignup} />
              ) : (
                <GoogleButton label="Sign up with Google" onClick={() => openGoogleAuth('signup')} disabled={busy} />
              )}

              <div className="flex items-center gap-3 text-[12px] text-[#4A5C73]" aria-hidden="true">
                <span className="flex-1 h-px bg-sis-border" />
                <span>or register with email</span>
                <span className="flex-1 h-px bg-sis-border" />
              </div>

              <form onSubmit={handleSignup} noValidate className="flex flex-col gap-3.5">
                <Field label="School name" id="sname" error={errs.schoolName}>
                  <input
                    id="sname"
                    placeholder="e.g. Sunrise High School"
                    className={inputCls(errs.schoolName)}
                    value={schoolName}
                    onChange={e => setSchoolName(e.target.value)}
                  />
                </Field>
                <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-3">
                  <Field label="City / State" id="scity">
                    <input
                      id="scity"
                      placeholder="e.g. Lagos"
                      className={inputCls(false)}
                      value={city}
                      onChange={e => setCity(e.target.value)}
                    />
                  </Field>
                  <Field label="Plan" id="splan">
                    <select id="splan" className={inputCls(false)} value={plan} onChange={e => setPlan(e.target.value)}>
                      <option value="Basic">Basic (₦900 / student)</option>
                      <option value="Standard">Standard (₦1,500 / student)</option>
                      <option value="Premium">Premium (₦1,800 / student)</option>
                    </select>
                  </Field>
                </div>
                <Field label="Current term" id="sterm" help="Which term is your school in right now? You can change it later in Settings.">
                    <select id="sterm" className={inputCls(false)} value={term} onChange={e => setTerm(e.target.value)}>
                      {TERM_NAMES.map(t => <option key={t} value={t}>{t} · {sessionNow()} session</option>)}
                    </select>
                  </Field>
                <Field label="School logo (optional)" id="slogo">
                  <div className="flex items-center gap-3 flex-wrap">
                    {schoolLogo ? (
                      <img src={schoolLogo} alt="School logo preview" className="w-10 h-10 rounded-lg border border-sis-border object-contain bg-white p-0.5" />
                    ) : null}
                    <label className="inline-flex items-center px-3 py-1.5 rounded-lg border border-[#C5CDD6] bg-white hover:bg-[#F0F3F8] text-[13px] font-semibold cursor-pointer">
                      {schoolLogo ? 'Change logo' : 'Upload school logo'}
                      <input
                        id="slogo"
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={e => {
                          resizeLogoImage(e.target.files?.[0], setSchoolLogo);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    {schoolLogo ? (
                      <button type="button" onClick={() => setSchoolLogo('')} className="text-[12px] text-[#4A5C73] hover:underline bg-transparent border-0 p-0 cursor-pointer">
                        Remove
                      </button>
                    ) : null}
                  </div>
                </Field>
                <Field label="Your full name" id="aname" error={errs.name}>
                  <input
                    id="aname"
                    autoComplete="name"
                    placeholder="e.g. Mrs. Chidinma Okonkwo"
                    className={inputCls(errs.name)}
                    value={fullName}
                    onChange={e => setFullName(e.target.value)}
                  />
                </Field>
                <Field label="Email address (Gmail or school email)" id="sem" error={errs.em}>
                  <input
                    id="sem"
                    type="email"
                    autoComplete="email"
                    placeholder="school@gmail.com or admin@school.edu"
                    className={inputCls(errs.em)}
                    value={em}
                    onChange={e => setEm(e.target.value)}
                  />
                </Field>
                <Field label="Password" id="spw" error={errs.pw}>
                  <div className="flex gap-2">
                    <input
                      id="spw"
                      type={showPw ? 'text' : 'password'}
                      autoComplete="new-password"
                      className={`${inputCls(errs.pw)} flex-1`}
                      value={pw}
                      onChange={e => setPw(e.target.value)}
                    />
                    <Button variant="secondary" size="sm" onClick={() => setShowPw(v => !v)} aria-pressed={showPw}>
                      {showPw ? 'Hide' : 'Show'}
                    </Button>
                  </div>
                </Field>
                <Field label="Confirm password" id="spw2" error={errs.pw2}>
                  <input
                    id="spw2"
                    type={showPw ? 'text' : 'password'}
                    autoComplete="new-password"
                    className={inputCls(errs.pw2)}
                    value={pw2}
                    onChange={e => setPw2(e.target.value)}
                  />
                </Field>
                <PasswordRules pw={pw} pw2={pw2} />
                <label className="flex gap-2 items-start cursor-pointer text-[13px]">
                  <input type="checkbox" checked={terms} onChange={e => setTerms(e.target.checked)} className="mt-1" />
                  <span>I agree to the SIS terms of service and student data privacy policy.</span>
                </label>
                {errs.terms ? <span className="text-[12px] text-[#B91C1C] font-medium">{errs.terms}</span> : null}
                <Button type="submit" disabled={busy}>{busy ? 'Creating account…' : 'Create school account'}</Button>
              </form>

              <div className="text-center text-[13px] text-[#4A5C73] pt-1 border-t border-sis-border">
                Already registered?{' '}
                <button
                  type="button"
                  onClick={() => goAuth('signin')}
                  className="text-sis-azure hover:text-sis-azure-hover font-semibold hover:underline bg-transparent border-0 p-0 cursor-pointer"
                >
                  Sign in
                </button>
              </div>
            </>
          ) : (
            <>
              <h1 className="text-[24px] leading-8 font-bold">Sign in</h1>
              <p className="text-[#4A5C73]">Sign in with your Gmail, school email, or Google account.</p>
              {errs.top ? <AlertBox kind="bad" title={errs.top.t}>{errs.top.m}</AlertBox> : null}
              {liveGoogle ? (
                <GoogleSignInButton clientId={authConfig.googleClientId} text="continue_with" onCredential={signInWithGoogle} />
              ) : (
                <GoogleButton label="Continue with Google" onClick={() => openGoogleAuth('signin')} disabled={busy} />
              )}
              <div className="flex items-center gap-3 text-[12px] text-[#4A5C73]" aria-hidden="true">
                <span className="flex-1 h-px bg-sis-border" />
                <span>or with email</span>
                <span className="flex-1 h-px bg-sis-border" />
              </div>
              <form onSubmit={handleSignin} noValidate className="flex flex-col gap-4">
                <Field label="Email address" id="em" error={errs.em}>
                  <input
                    id="em"
                    type="email"
                    autoComplete="username"
                    placeholder="you@gmail.com or name@school.edu"
                    className={inputCls(errs.em)}
                    value={em}
                    onChange={e => setEm(e.target.value)}
                  />
                </Field>
                <Field label="Password" id="pw" error={errs.pw}>
                  <div className="flex gap-2">
                    <input
                      id="pw"
                      type={showPw ? 'text' : 'password'}
                      autoComplete="current-password"
                      className={`${inputCls(errs.pw)} flex-1`}
                      value={pw}
                      onChange={e => setPw(e.target.value)}
                    />
                    <Button variant="secondary" size="sm" onClick={() => setShowPw(v => !v)} aria-pressed={showPw}>
                      {showPw ? 'Hide' : 'Show'}
                    </Button>
                  </div>
                </Field>
                <Button type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</Button>
                <div className="text-center">
                  <button
                    type="button"
                    onClick={() => goAuth('forgot')}
                    className="text-[14px] font-semibold text-sis-azure hover:text-sis-azure-hover hover:underline bg-transparent border-0 p-1 cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
              </form>
              <div className="text-center text-[13px] text-[#4A5C73] pt-1 border-t border-sis-border">
                New school on SIS?{' '}
                <button
                  type="button"
                  onClick={() => goAuth('signup')}
                  className="text-sis-azure hover:text-sis-azure-hover font-semibold hover:underline bg-transparent border-0 p-0 cursor-pointer"
                >
                  Create a school account
                </button>
              </div>
            </>
          )}
        </div>

        <Modal
          open={!!googleModal}
          onClose={() => !busy && setGoogleModal(null)}
          title={googleModal?.credential ? 'Finish setting up your school' : googleModal?.intent === 'signup' ? 'Sign up with Google' : 'Continue with Google'}
        >
          <form onSubmit={handleGoogleSubmit} noValidate className="flex flex-col gap-3.5">
            {authConfig?.devGoogle ? (
              <AlertBox kind="info" title="Local Google Sign-In">
                No Google OAuth Client ID is set, so enter your Gmail account details below to continue locally (set <code>GOOGLE_CLIENT_ID</code> for live Google OAuth).
              </AlertBox>
            ) : null}
            {gErrs.top ? <AlertBox kind="bad" title="Could not continue">{gErrs.top}</AlertBox> : null}
            {googleModal?.credential ? (
              <div className="flex items-center gap-3 p-3 rounded-xl border border-sis-border bg-sis-zebra">
                {googleModal.picture ? <img src={googleModal.picture} alt="" className="w-9 h-9 rounded-full" referrerPolicy="no-referrer" /> : null}
                <div className="min-w-0">
                  <div className="text-[12px] text-[#4A5C73]">Signed in with Google as</div>
                  <strong className="block truncate">{gForm.email}</strong>
                </div>
              </div>
            ) : (
              <Field label="Google / Gmail address" id="gem" error={gErrs.email}>
                <input
                  id="gem"
                  type="email"
                  placeholder="yourschool@gmail.com"
                  className={inputCls(gErrs.email)}
                  value={gForm.email}
                  onChange={e => setGForm(f => ({ ...f, email: e.target.value }))}
                />
              </Field>
            )}
            {googleModal?.intent === 'signup' ? (
              <>
                <Field label="Your full name" id="gname" error={gErrs.name}>
                  <input
                    id="gname"
                    placeholder="e.g. Mr. Musa Ibrahim"
                    className={inputCls(gErrs.name)}
                    value={gForm.name}
                    onChange={e => setGForm(f => ({ ...f, name: e.target.value }))}
                  />
                </Field>
                <Field label="School name" id="gschool" error={gErrs.schoolName}>
                  <input
                    id="gschool"
                    placeholder="e.g. Royal Crown Academy"
                    className={inputCls(gErrs.schoolName)}
                    value={gForm.schoolName}
                    onChange={e => setGForm(f => ({ ...f, schoolName: e.target.value }))}
                  />
                </Field>
                <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-3">
                  <Field label="City / State" id="gcity">
                    <input
                      id="gcity"
                      placeholder="e.g. Abuja"
                      className={inputCls(false)}
                      value={gForm.city}
                      onChange={e => setGForm(f => ({ ...f, city: e.target.value }))}
                    />
                  </Field>
                  <Field label="Plan" id="gplan">
                    <select id="gplan" className={inputCls(false)} value={gForm.plan} onChange={e => setGForm(f => ({ ...f, plan: e.target.value }))}>
                      <option value="Basic">Basic</option>
                      <option value="Standard">Standard</option>
                      <option value="Premium">Premium</option>
                    </select>
                  </Field>
                </div>
                <Field label="Current term" id="gterm" help="Which term is your school in right now? You can change it later in Settings.">
                    <select id="gterm" className={inputCls(false)} value={gForm.term} onChange={e => setGForm(f => ({ ...f, term: e.target.value }))}>
                      {TERM_NAMES.map(t => <option key={t} value={t}>{t} · {sessionNow()} session</option>)}
                    </select>
                  </Field>
                <label className="flex gap-2 items-start cursor-pointer text-[13px]">
                  <input type="checkbox" checked={gForm.terms} onChange={e => setGForm(f => ({ ...f, terms: e.target.checked }))} className="mt-1" />
                  <span>I agree to the SIS terms of service and student data privacy policy.</span>
                </label>
                {gErrs.terms ? <span className="text-[12px] text-[#B91C1C] font-medium">{gErrs.terms}</span> : null}
              </>
            ) : null}
            <div className="flex justify-end gap-3 pt-1">
              <Button variant="secondary" onClick={() => setGoogleModal(null)} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy}>
                {busy ? 'Please wait…' : googleModal?.intent === 'signup' ? 'Create account with Google' : 'Continue with Google'}
              </Button>
            </div>
          </form>
        </Modal>

        {devLinks && (auth === 'signin' || auth === 'signup') ? (
          <div className="border border-dashed border-[#C5CDD6] rounded-xl px-4 py-3 bg-white w-full max-w-190 text-[12px] text-[#4A5C73]">
            <strong>Sample data:</strong> password <code className="bg-[#F0F3F8] px-1.5 py-0.5 rounded">demo1234</code> for{' '}
            super@sis.app · admin@greenfield.sch · teacher@greenfield.sch · student@greenfield.sch
          </div>
        ) : null}

        <p className="text-[12px] text-[#4A5C73] text-center">
          Parents get SMS and email notifications and do not need an account.
        </p>
      </div>
    </div>
  );
}
