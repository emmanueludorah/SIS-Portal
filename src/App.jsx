import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api, enc, setSessionExpiredHandler } from './lib/api';
import { HOME_SCREEN } from './lib/format';
import { Shell } from './components/Shell';
import { Toast } from './components/ui';
import { splitToast, toastKind } from './lib/toast';
import { AuthViews, SplashView } from './views/AuthViews';
import { LandingPage } from './views/LandingPage';
import { SUPER_NAV, SuperViews } from './views/SuperViews';
import { ADMIN_NAV, AdminViews } from './views/AdminViews';
import { SCREEN_FEATURE, canUse } from './lib/plans';
import { TEACHER_NAV, TeacherViews } from './views/TeacherViews';
import { LiveExamRunner, STUDENT_NAV, StudentViews } from './views/StudentViews';
import { BillingBanner, SchoolBilling } from './views/BillingViews';
import { PromotionView } from './views/PromotionView';
import { SchoolSupport, SuperSupport, SuperUpdates } from './views/SupportViews';
import { ReportCardsPanel } from './views/ReportCardsPanel';
import { makeAppIcon } from './lib/photo';

const NAV_BY_ROLE = {
  super: SUPER_NAV,
  admin: ADMIN_NAV,
  teacher: TEACHER_NAV,
  student: STUDENT_NAV
};

export function App() {
  const [view, setView] = useState('splash'); // splash | auth | app
  const [auth, setAuth] = useState('signin');
  const [user, setUser] = useState(null);
  const [data, setData] = useState(null);
  const [screen, setScreen] = useState('');
  const [tokenInfo, setTokenInfo] = useState(null);
  const [devLinks, setDevLinks] = useState(false);
  const [authConfig, setAuthConfig] = useState({ devLinks: false, devGoogle: false, googleOAuthEnabled: false });
  const [topError, setTopError] = useState(null);
  const [toast, setToast] = useState({ id: 0, open: false });
  const [examSession, setExamSession] = useState(null);
  const [examDone, setExamDone] = useState(null);
  const [supportTicketId, setSupportTicketId] = useState(null);
  const toastTimer = useRef(null);

  // Message cards: green for done, red for problems (server errors are recognised automatically), blue for notes.
  // onToast('Saved.'), onToast(error) or onToast('Heads up.', 'info')
  const closeToast = useCallback(() => { clearTimeout(toastTimer.current); setToast(t => ({ ...t, open: false })); }, []);
  const showToast = useCallback((msg, kindArg) => {
    if (!msg) return;
    const text = msg instanceof Error ? msg.message : String(msg);
    const kind = kindArg || (msg instanceof Error ? 'error' : toastKind(text));
    const { title, body } = splitToast(text);
    const ms = Math.min(9000, (kind === 'error' ? 6000 : 4000) + Math.max(0, text.length - 60) * 35); // longer messages stay longer
    setToast(t => ({ id: t.id + 1, open: true, kind, title, body, ms }));
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(t => ({ ...t, open: false })), ms);
  }, []);

  const reload = useCallback(async () => {
    const d = await api('GET', '/api/data');
    setData(d);
    return d;
  }, []);

  const enterApp = useCallback(
    async u => {
      setUser(u);
      setView('app');
      setData(null);
      let d;
      try {
        d = await reload();
      } catch (e) {
        if (e.status !== 401) showToast(e.message);
        return;
      }
      // Back from Paystack checkout (?paystack=1&reference=...): confirm the payment, then open Billing
      const qs = new URLSearchParams(window.location.search);
      const payRef = qs.get('reference') || qs.get('trxref');
      if (payRef && u.role === 'admin') {
        window.history.replaceState(null, '', window.location.pathname + '#billing');
        try {
          const r = await api('POST', '/api/billing/verify', { reference: payRef });
          d = await reload();
          showToast(r.paid ? `Payment received. ${r.invoiceId} is now paid. Thank you!` : `Payment not completed (${r.status || 'pending'}). You can try again.`);
        } catch (e) {
          showToast(e.message);
        }
      }
      // Back from Google's screen after "Connect Google Drive" (?drive=ok#health)
      const driveResult = qs.get('drive');
      if (driveResult) {
        window.history.replaceState(null, '', window.location.pathname + '#health');
        if (u.role === 'super') {
          showToast({
            ok: 'Google Drive connected. The first backup is uploading now.',
            denied: 'Google Drive was not connected: permission was not given.',
            noscope: 'Google Drive was not connected: please tick the box that lets SIS add files to your Drive, then try again.',
            expired: 'That link expired. Tap Connect Google Drive again.'
          }[driveResult] || 'Google Drive could not be connected. Please try again.');
        }
      }
      const k = window.location.hash.slice(1);
      const nav = NAV_BY_ROLE[u.role] || [];
      const nextScreen = d && d.billingLocked ? 'billing' : u.role !== 'gate' && nav.some(n => n[0] === k) ? k : HOME_SCREEN[u.role];
      setScreen(nextScreen);
      if (u.role !== 'gate' && window.location.hash !== '#' + nextScreen) {
        window.history.replaceState(null, '', window.location.pathname + '#' + nextScreen);
      }
      window.scrollTo(0, 0);
    },
    [reload, showToast]
  );

  // The parent app's Home Screen icon is drawn from the school logo; redraw it whenever the logo changes
  const logo = data?.school?.logo, iconFor = data?.school?.appIconFor;
  useEffect(() => {
    if (user?.role !== 'admin' || !logo || iconFor === logo) return;
    makeAppIcon(logo).then(icon => api('PUT', '/api/settings/app-icon', { icon, src: logo })).catch(() => {});
  }, [user?.role, logo, iconFor]);

  useEffect(() => {
    setSessionExpiredHandler(() => {
      setExamSession(null);
      setExamDone(null);
      setUser(null);
      setData(null);
      setView('auth');
      setAuth('expired');
      setTopError(null);
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function boot() {
      const t0 = Date.now();
      const tok = new URLSearchParams(window.location.search).get('t');
      let me = null;
      let expired = false;
      let netErr = false;

      try {
        const cfg = await api('GET', '/api/auth/config');
        if (!cancelled && cfg) {
          setAuthConfig(cfg);
          setDevLinks(!!cfg.devLinks);
        }
      } catch { }

      try {
        const r = await api('GET', '/api/auth/me');
        me = r.user;
        setDevLinks(!!r.devLinks);
      } catch (e) {
        expired = !!e.expired;
        if (e.network) netErr = true;
      }

      const wait = Math.max(0, 900 - (Date.now() - t0));
      await new Promise(r => setTimeout(r, wait));
      if (cancelled) return;

      if (netErr) {
        setTopError({
          t: 'Cannot reach the server.',
          m: 'Check that the SIS server is running, then reload this page.'
        });
        setView('auth');
        setAuth('signin');
        return;
      }

      if (tok) {
        try {
          const info = await api('GET', '/api/auth/token/' + enc(tok));
          if (cancelled) return;
          setTokenInfo({ ...info, token: tok });
          setAuth(info.kind === 'invite' ? 'invite' : 'reset');
        } catch {
          if (cancelled) return;
          setAuth('badlink');
        }
        window.history.replaceState(null, '', window.location.pathname);
        setView('auth');
        return;
      }

      if (me) {
        await enterApp(me);
        return;
      }

      const h = window.location.hash;
      if (expired) {
        setView('auth');
        setAuth('expired');
      } else if (h === '#signin' || h === '#signup') {
        setView('auth');
        setAuth(h === '#signup' ? 'signup' : 'signin');
      } else {
        setView('landing');
      }
    }
    boot();
    return () => {
      cancelled = true;
    };
  }, [enterApp]);

  useEffect(() => {
    const onPop = () => {
      if (!user || user.role === 'gate') return;
      const k = window.location.hash.slice(1);
      const nav = NAV_BY_ROLE[user.role] || [];
      if (nav.some(n => n[0] === k)) setScreen(k);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [user]);

  useEffect(() => {
    if (view !== 'app' || examSession) return;
    const id = setInterval(() => reload().catch(() => {}), 15000);
    return () => clearInterval(id);
  }, [view, examSession, reload]);

  const markEventsSeen = useCallback(async () => {
    if (!user || (user.role !== 'student' && user.role !== 'teacher')) return;
    try {
      await api('POST', '/api/events/seen');
      setData(d => (d ? { ...d, eventsUnread: 0 } : d));
    } catch { }
  }, [user]);

  const markUpdatesSeen = useCallback(async () => {
    try {
      await api('POST', '/api/updates/seen');
      setData(d => (d ? { ...d, updatesUnread: 0, updates: (d.updates || []).map(u => ({ ...u, unread: false })) } : d));
    } catch { }
  }, []);

  const navigate = k => {
    setScreen(k);
    if (window.location.hash !== '#' + k) {
      window.history.pushState(null, '', '#' + k);
    }
    window.scrollTo(0, 0);
  };

  const signOut = async () => {
    setExamSession(null);
    setExamDone(null);
    setSupportTicketId(null);
    try {
      await api('POST', '/api/auth/logout');
    } catch { }
    setUser(null);
    setData(null);
    setView('auth');
    setAuth('signin');
    setTopError(null);
    window.history.replaceState(null, '', window.location.pathname);
    showToast('You have been signed out.', 'info');
  };

  const startStudentExam = async examId => {
    try {
      const s = await api('POST', `/api/exams/${examId}/start`);
      try {
        const cached = JSON.parse(localStorage.getItem(`sis_exam_${s.attempt.id}`) || 'null');
        if (cached && cached.answers) {
          s.attempt.answers = { ...s.attempt.answers, ...cached.answers };
          if (Array.isArray(cached.flags)) {
            s.attempt.flags = [...new Set((s.attempt.flags || []).concat(cached.flags))];
          }
          s.attempt.furthest = Math.max(s.attempt.furthest || 0, cached.furthest || 0);
        }
      } catch { }
      setExamDone(null);
      setExamSession(s);
      window.scrollTo(0, 0);
    } catch (e) {
      showToast(e.message);
    }
  };

  let content = null;
  if (view === 'splash' || (view === 'app' && !data)) {
    content = <SplashView />;
  } else if (view === 'landing') {
    content = (
      <LandingPage
        authConfig={authConfig}
        onOpenAuth={next => {
          setAuth(next || 'signin');
          setView('auth');
          window.scrollTo(0, 0);
        }}
        onSignedIn={enterApp}
        onToast={showToast}
      />
    );
  } else if (view === 'auth') {
    content = (
      <AuthViews
        auth={auth}
        setAuth={setAuth}
        tokenInfo={tokenInfo}
        clearTokenInfo={() => setTokenInfo(null)}
        devLinks={devLinks}
        authConfig={authConfig}
        topError={topError}
        onSignedIn={enterApp}
        onBackHome={() => {
          setView('landing');
          window.history.replaceState(null, '', window.location.pathname);
          window.scrollTo(0, 0);
        }}
        onToast={showToast}
      />
    );
  } else if (user.role === 'student' && examSession) {
    content = (
      <LiveExamRunner
        session={examSession}
        student={data.student}
        onFinished={async summary => {
          setExamSession(null);
          setExamDone(summary);
          await reload();
          window.scrollTo(0, 0);
        }}
        onToast={showToast}
      />
    );
  } else {
    const role = user.role;
    const locked = role === 'admin' && !!data.billingLocked; // school suspended (unpaid, trial ended or by SIS): Billing and Support only
    // plan features: admins see locked items (with an upgrade page); teachers and students just don't see them
    const navItems = locked ? [['billing', 'Billing'], ['support', 'Support']] : (NAV_BY_ROLE[role] || []).flatMap(([k, l]) => {
      const f = SCREEN_FEATURE[k];
      if (!f || canUse(data, f)) return [[k, l]];
      return role === 'admin' ? [[k, l, 'locked']] : [];
    });
    const activeScreen = locked ? (screen === 'support' ? 'support' : 'billing') : screen || HOME_SCREEN[role];
    content = (
      <Shell
        role={role}
        user={user}
        schoolLogo={data?.school?.logo ?? user?.school?.logo}
        navItems={navItems}
        screen={activeScreen}
        events={data.events || []}
        eventsUnread={data.eventsUnread || 0}
        onMarkEventsSeen={markEventsSeen}
        updates={data.updates || []}
        updatesUnread={data.updatesUnread || 0}
        onMarkUpdatesSeen={markUpdatesSeen}
        supportRecent={data.supportRecent || []}
        supportUnread={data.supportUnread || 0}
        onOpenSupport={id => { setSupportTicketId(id); navigate('support'); }}
        onNav={navigate}
        onSignOut={signOut}
      >
        {role === 'super' && activeScreen === 'support' ? (
          <SuperSupport data={data} openTicketId={supportTicketId} onClearOpenTicket={() => setSupportTicketId(null)} onReload={reload} onToast={showToast} />
        ) : role === 'super' && activeScreen === 'updates' ? (
          <SuperUpdates data={data} onReload={reload} onToast={showToast} />
        ) : role === 'admin' && activeScreen === 'support' ? (
          <SchoolSupport data={data} openTicketId={supportTicketId} onClearOpenTicket={() => setSupportTicketId(null)} onReload={reload} onToast={showToast} />
        ) : role === 'super' ? (
          <SuperViews screen={activeScreen} data={data} onNav={navigate} onReload={reload} onToast={showToast} />
        ) : role === 'admin' && activeScreen === 'billing' ? (
          <SchoolBilling data={data} onReload={reload} onToast={showToast} onOpenSupport={() => navigate('support')} />
        ) : role === 'admin' && activeScreen === 'promotion' ? (
          <PromotionView onReload={reload} onToast={showToast} />
        ) : role === 'teacher' && activeScreen === 'comments' ? (
          <ReportCardsPanel data={data} role="teacher" onToast={showToast} withHeader />
        ) : role === 'admin' ? (
          <>
            <BillingBanner alert={data.billingAlert} onOpenBilling={() => navigate('billing')} />
            <AdminViews screen={activeScreen} data={data} onNav={navigate} onReload={reload} onToast={showToast} />
          </>
        ) : role === 'teacher' ? (
          <TeacherViews screen={activeScreen} data={data} onNav={navigate} onReload={reload} onToast={showToast} />
        ) : (
          <StudentViews
            screen={activeScreen}
            data={data}
            onNav={navigate}
            onReload={reload}
            onStartExam={startStudentExam}
            examDone={examDone}
            onClearExamDone={() => setExamDone(null)}
            onToast={showToast}
          />
        )}
      </Shell>
    );
  }

  return (
    <>
      {content}
      <Toast toast={toast} onClose={closeToast} />
    </>
  );
}
