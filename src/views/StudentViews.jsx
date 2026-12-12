import React, { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { Flag } from 'lucide-react';
import {
  cbtClassOk, fmtDate, fmtDay, fmtHM, fmtTime, fmtWhen, initials, maskPhone,
  minsOf, nowMins, ordinal, pad, plural, pwChecklist
} from '../lib/format';
import {
  AlertBox, AlertStrip, Button, Card, Chip, ConfirmModal, DataTable, DefinitionList,
  EmptyBox, Field, IdCard, PageHead, PasswordInput, PasswordRules, StatCard, Tabs, inputCls
} from '../components/ui';
import { ReportCardSheet, downloadReportCardHtml } from '../components/ReportCardSheet';
import { SchoolCalendar } from '../components/SchoolCalendar';

export const STUDENT_NAV = [
  ['overview', 'Overview'],
  ['results', 'My results'],
  ['cbt', 'CBT exams'],
  ['events', 'Calendar & events'],
  ['attendance', 'My attendance'],
  ['profile', 'Profile']
];

const storageKey = aid => `sis_exam_${aid}`;

export function LiveExamRunner({ session, student, onFinished, onToast }) {
  const [cur, setCur] = useState(() => {
    const a = session.attempt;
    return Math.max(0, Math.min(session.questions.length - 1, a.furthest || 0));
  });
  const [answers, setAnswers] = useState(() => session.attempt.answers || {});
  const [flags, setFlags] = useState(() => session.attempt.flags || []);
  const [furthest, setFurthest] = useState(() => session.attempt.furthest || 0);
  const [warns, setWarns] = useState(() => session.attempt.warns || 0);
  const [offline, setOffline] = useState(false);
  const [savedLabel, setSavedLabel] = useState(() => fmtTime(new Date()));
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [busy, setBusy] = useState(false);

  const skewRef = useRef(Date.parse(session.attempt.now) - Date.now());
  const calcSecs = () =>
    Math.max(0, Math.floor((Date.parse(session.attempt.deadline) - (Date.now() + skewRef.current)) / 1000));
  const [secs, setSecs] = useState(calcSecs);

  const stateRef = useRef({ answers, flags, cur, furthest, dirty: false, offline: false });
  stateRef.current = { ...stateRef.current, answers, flags, cur, furthest };
  const submittingRef = useRef(false);
  const saveTimerRef = useRef(null);

  const persistLocal = (a = answers, fl = flags, c = cur, f = furthest) => {
    try {
      localStorage.setItem(storageKey(session.attempt.id), JSON.stringify({ answers: a, flags: fl, cur: c, furthest: f }));
    } catch { }
  };

  const syncNow = async () => {
    const s = stateRef.current;
    try {
      const r = await api('PUT', `/api/attempts/${session.attempt.id}`, {
        answers: s.answers,
        flags: s.flags,
        cur: s.cur
      });
      if (r.submitted) {
        try { localStorage.removeItem(storageKey(session.attempt.id)); } catch { }
        onFinished({ title: session.exam.title, ref: '', answered: 0, total: session.questions.length, auto: true });
        return;
      }
      stateRef.current.dirty = false;
      if (stateRef.current.offline) onToast('Reconnected. Answers synced.');
      stateRef.current.offline = false;
      setOffline(false);
      setSavedLabel(fmtTime(new Date(r.saved || Date.now())));
    } catch (e) {
      if (e.network) {
        stateRef.current.offline = true;
        setOffline(true);
      }
    }
  };

  const finishExam = async timeUp => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setBusy(true);
    const s = stateRef.current;
    try {
      const r = await api('POST', `/api/attempts/${session.attempt.id}/submit`, {
        answers: s.answers,
        flags: s.flags,
        cur: s.cur
      });
      try { localStorage.removeItem(storageKey(session.attempt.id)); } catch { }
      onFinished({
        title: session.exam.title,
        ref: r.ref,
        answered: r.answered,
        total: session.questions.length,
        auto: r.auto || !!timeUp
      });
    } catch (e) {
      submittingRef.current = false;
      if (e.network) onToast('Cannot reach the server to submit. Your answers are saved locally — check your connection and try again.');
      else onToast(e.message);
    } finally {
      setBusy(false);
      setConfirmSubmit(false);
    }
  };

  useEffect(() => {
    const tId = setInterval(() => {
      const left = calcSecs();
      setSecs(left);
      if (left <= 0) finishExam(true);
    }, 1000);
    const sId = setInterval(() => {
      if (stateRef.current.dirty || stateRef.current.offline) syncNow();
    }, 15000);

    const onVis = async () => {
      if (!document.hidden || !session.attempt.tab) return;
      try {
        const r = await api('POST', `/api/attempts/${session.attempt.id}/warn`);
        setWarns(r.warns);
        if (r.submitted) {
          const s = stateRef.current;
          const ansCount = Object.values(s.answers).filter(v => v !== null && v !== '').length;
          try { localStorage.removeItem(storageKey(session.attempt.id)); } catch { }
          onToast('Exam submitted automatically after reaching the warning limit.', 'info');
          onFinished({
            title: session.exam.title,
            ref: r.ref || '',
            answered: ansCount,
            total: session.questions.length,
            auto: true
          });
        } else {
          onToast(`Warning ${r.warns} of ${session.attempt.maxWarns}: leaving the exam screen is recorded.`);
        }
      } catch { }
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      clearInterval(tId);
      clearInterval(sId);
      clearTimeout(saveTimerRef.current);
      document.removeEventListener('visibilitychange', onVis);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.attempt.id]);

  const qs = session.questions;
  const q = qs[cur];
  const noBack = session.attempt.noBack;
  const flaggedSet = new Set(flags);
  const isFlagged = flaggedSet.has(q.id);
  const answeredCount = qs.filter(x => answers[x.id] !== undefined && answers[x.id] !== null && answers[x.id] !== '').length;

  const scheduleSave = (nextAns, nextFlags, nextCur, nextFurthest) => {
    stateRef.current.dirty = true;
    persistLocal(nextAns, nextFlags, nextCur, nextFurthest);
    clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(syncNow, 400);
  };

  const setAnswer = (qid, val) => {
    const next = { ...answers, [qid]: val };
    setAnswers(next);
    scheduleSave(next, flags, cur, furthest);
  };

  const toggleFlag = qid => {
    const next = flaggedSet.has(qid) ? flags.filter(id => id !== qid) : [...flags, qid];
    setFlags(next);
    scheduleSave(answers, next, cur, furthest);
  };

  const goQuestion = idx => {
    if (noBack && idx < furthest) return;
    const nf = Math.max(furthest, idx);
    setCur(idx);
    setFurthest(nf);
    scheduleSave(answers, flags, idx, nf);
  };

  return (
    <div className="min-h-screen bg-sis-bg">
      <div className="flex justify-between items-center gap-4 flex-wrap bg-sis-navy text-white px-8 py-4 max-md:p-4 max-md:flex-col max-md:items-start">
        <div>
          <h1 className="text-[20px] leading-7 font-bold text-white m-0">{session.exam.title}</h1>
          <div className="text-[12px] text-white/90">{student.name} · {student.id}</div>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <Chip
            label={offline ? 'Saved on this device' : `Answers saved ${savedLabel}`}
            kindOverride={offline ? 'Pending' : 'Delivered'}
          />
          <div className="bg-[#FFF0D1] text-[#8A5300] rounded-[10px] px-4 py-1.5 text-center" role="timer" aria-label="Time remaining">
            <span className="text-[12px] block">Time remaining</span>
            <b className="text-[26px] leading-8 block">{pad(Math.floor(secs / 60))}:{pad(secs % 60)}</b>
          </div>
        </div>
      </div>

      {warns ? (
        <AlertStrip label={`Warning ${warns} of ${session.attempt.maxWarns}`}>
          Leaving the exam screen is recorded. At {session.attempt.maxWarns} warnings your exam is submitted automatically.
        </AlertStrip>
      ) : null}
      {offline ? (
        <AlertStrip label="Offline">
          Connection lost. Your answers are saved on this device and will sync automatically.
        </AlertStrip>
      ) : null}

      <div className="grid grid-cols-[1fr_360px] max-xl:grid-cols-1 gap-6 p-8 max-md:p-4 items-start max-w-7xl mx-auto">
        <section className="bg-white border border-sis-border rounded-xl p-7 flex flex-col gap-5 shadow-[0_1px_3px_rgba(11,37,69,0.07)]">
          <div className="flex justify-between items-center gap-3">
            <strong className="text-[#4A5C73]">Question {cur + 1} of {qs.length}</strong>
            {isFlagged ? (
              <Chip label="Flagged for review" kindOverride="Pending" />
            ) : (
              <Chip label={`${q.type}${q.type === 'Objective' ? ' · 1 mark' : ''}`} kindOverride="Draft" />
            )}
          </div>

          <h2 id="qtext" className="text-[20px] leading-7 font-semibold m-0">{q.text}</h2>

          {q.type === 'Objective' ? (
            <div role="radiogroup" aria-labelledby="qtext" className="flex flex-col gap-3">
              {(q.options || []).map((o, i) => {
                const checked = answers[q.id] === i;
                return (
                  <button
                    key={i}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    onClick={() => setAnswer(q.id, i)}
                    className={`flex items-center gap-3 w-full text-left text-[16px] rounded-[10px] transition-colors ${
                      checked
                        ? 'bg-sis-tint border-2 border-sis-blue px-3.75 py-3.25 font-semibold text-[#0B2545]'
                        : 'bg-white border border-[#C5CDD6] px-4 py-3.5 hover:bg-[#F0F3F8]'
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-full border-2 flex-none ${
                        checked ? 'border-sis-blue' : 'border-[#6F7C8D]'
                      }`}
                      style={checked ? { background: 'radial-gradient(#0F9DA8 45%, transparent 50%)' } : undefined}
                    />
                    {'ABCD'[i]}. {o}
                  </button>
                );
              })}
            </div>
          ) : (
            <Field label="Your answer" id="thans">
              <textarea
                id="thans"
                rows={6}
                placeholder="Write your answer here…"
                className={inputCls(false)}
                value={answers[q.id] || ''}
                onChange={e => setAnswer(q.id, e.target.value)}
              />
            </Field>
          )}

          <div className="flex justify-between items-center flex-wrap gap-3">
            <Button variant="secondary" disabled={cur === 0 || noBack} onClick={() => goQuestion(cur - 1)}>
              Previous
            </Button>
            {/* flag icon: tap to mark this question to come back to (amber when flagged) */}
            <button type="button" onClick={() => toggleFlag(q.id)} aria-pressed={isFlagged}
              aria-label={isFlagged ? `Remove flag from question ${cur + 1}` : `Flag question ${cur + 1} for review`}
              title={isFlagged ? 'Remove flag' : 'Flag for review'}
              className={`w-11 h-11 rounded-full flex items-center justify-center border transition-colors ${isFlagged
                ? 'bg-[#FEF3C7] border-[#F59E0B] text-[#B45309]'
                : 'bg-white border-[#CBD7E1] text-[#4A5C73] hover:border-[#F59E0B] hover:text-[#B45309]'}`}>
              <Flag size={19} strokeWidth={2.2} fill={isFlagged ? 'currentColor' : 'none'} aria-hidden="true" />
            </button>
            <Button disabled={cur === qs.length - 1} onClick={() => goQuestion(cur + 1)}>
              Next
            </Button>
          </div>
          {noBack ? <p className="text-[12px] text-[#4A5C73]">Going back to earlier questions is disabled for this exam.</p> : null}
        </section>

        <Card title="Question navigator">
          <div className="grid grid-cols-5 max-md:grid-cols-4 gap-2">
            {qs.map((item, i) => {
              const isAns = answers[item.id] !== undefined && answers[item.id] !== null && answers[item.id] !== '';
              const isFl = flaggedSet.has(item.id);
              const lockedBack = noBack && i < furthest;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={lockedBack}
                  onClick={() => goQuestion(i)}
                  aria-label={`Question ${i + 1}${isAns ? ', answered' : ', not answered'}${isFl ? ', flagged' : ''}${i === cur ? ', current' : ''}`}
                  className={`h-10 rounded-lg border font-semibold disabled:opacity-45 disabled:cursor-not-allowed ${
                    isFl
                      ? 'bg-[#FFF0D1] border-[#8A5300] text-[#8A5300]'
                      : isAns
                        ? 'bg-sis-blue border-sis-blue text-white'
                        : 'bg-white border-[#C5CDD6] text-[#0B2545] hover:bg-[#F0F3F8]'
                  } ${i === cur ? 'outline-[3px] outline-[#0B2545] outline-offset-1' : ''}`}
                >
                  {i + 1}{isFl ? '*' : ''}
                </button>
              );
            })}
          </div>
          <div className="text-[12px] text-[#4A5C73]">
            Blue = answered ({answeredCount}) · Amber with * = flagged ({flaggedSet.size}) · White = unanswered ({qs.length - answeredCount}) · Heavy outline = current
          </div>
          <Button onClick={() => setConfirmSubmit(true)}>Submit exam</Button>
          <p className="text-[12px] text-[#4A5C73]">You can review answers before final submission.</p>
        </Card>
      </div>

      <ConfirmModal
        open={confirmSubmit}
        title="Submit exam?"
        msg={
          <>
            You have answered {answeredCount} of {qs.length} questions.
            {qs.length - answeredCount ? <> <strong>{qs.length - answeredCount} unanswered.</strong></> : null}
            {flaggedSet.size ? <> {plural(flaggedSet.size, 'question')} flagged for review.</> : null} You cannot change answers after submitting.
          </>
        }
        label="Submit exam"
        busy={busy}
        onCancel={() => setConfirmSubmit(false)}
        onConfirm={() => finishExam(false)}
      />
    </div>
  );
}

const liveExamStatus = (x, nowMs) => {
  if (!x || x.status === 'Closed' || !x.starts) return x?.status || 'Closed';
  const st = Date.parse(x.starts);
  const en = x.ends ? Date.parse(x.ends) : Infinity;
  if (!isNaN(st) && nowMs < st) return 'Scheduled';
  if (!isNaN(en) && nowMs >= en) return 'Closed';
  return 'Live';
};

export function StudentViews({ screen, data, onNav, onReload, onStartExam, examDone, onClearExamDone, onToast }) {
  const s = data.student;
  const [selectedTerm, setSelectedTerm] = useState('');
  const [profTab, setProfTab] = useState('details');
  const [cp, setCp] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [pwErrs, setPwErrs] = useState({});
  const [pwOk, setPwOk] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);
  const [instrExam, setInstrExam] = useState(null);
  const [agree, setAgree] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    setInstrExam(null);
    setAgree(false);
    if (screen !== 'cbt') onClearExamDone();
    if (screen === 'events' && data.eventsUnread > 0 && onReload) {
      api('POST', '/api/events/seen').then(() => onReload()).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen]);

  /* =================== OVERVIEW =================== */
  const isSecondary = cbtClassOk(s.cls, data.school?.settings); // this class can use CBT
  const resolvedExams = isSecondary
    ? data.exams.map(x => ({ ...x, liveStatus: liveExamStatus(x, nowMs) }))
    : [];
  const openExams = resolvedExams.filter(x => x.liveStatus === 'Live' && (!x.attempt || x.attempt.status !== 'Submitted'));
  const upcomingExams = resolvedExams.filter(x => x.liveStatus === 'Scheduled' && (!x.attempt || x.attempt.status !== 'Submitted'));

  useEffect(() => {
    if (!onReload) return;
    const becameLive = data.exams.some(x => x.status === 'Scheduled' && liveExamStatus(x, nowMs) === 'Live');
    if (becameLive) onReload().catch(() => {});
  }, [data.exams, nowMs, onReload]);

  if (screen === 'overview') {
    const todayRow = data.days.find(d => d.date === data.today);
    const todayStatus = todayRow
      ? todayRow.status
      : nowMins() < minsOf(data.school.settings.arrClose)
        ? 'Not arrived'
        : 'Absent';
    const latest = data.results[0];

    return (
      <>
        <PageHead title={`Welcome, ${s.name.split(' ')[0]}`} sub={`${s.cls} · ${fmtDate(new Date())}`} />
        <div className="grid grid-cols-4 max-md:grid-cols-2 gap-4">
          <StatCard label="Today" value={todayStatus} sub={todayRow && todayRow.arr ? `Arrived ${fmtHM(todayRow.arr)}` : 'Not scanned yet'} />
          <StatCard label={latest && latest.early ? 'Latest report' : 'Latest average'} value={latest ? (latest.early ? `${latest.counts.Achieved} of ${latest.subjects} achieved` : `${latest.avg}%`) : '—'} sub={latest ? latest.term : 'No published results'} />
          <StatCard label="Position" value={latest ? ordinal(latest.pos) : '—'} sub={latest ? `of ${latest.of}` : '—'} />
          <StatCard
            label="Open exams"
            value={isSecondary ? openExams.length : 'N/A'}
            sub={isSecondary ? (upcomingExams.length ? `${upcomingExams.length} upcoming` : openExams.length ? 'Open now' : 'None open right now') : 'Not used in your class'}
          />
        </div>
        <div className="grid grid-cols-[2fr_1fr] max-lg:grid-cols-1 gap-6">
          <Card title="Open & upcoming exams / CA tests" action={isSecondary ? <Button variant="ghost" size="sm" onClick={() => onNav('cbt')}>View all</Button> : null}>
            {!isSecondary ? (
              <div className="text-center p-4 text-[#4A5C73]">CBT exams and CA tests are not used in your class.</div>
            ) : openExams.length || upcomingExams.length ? (
              <div className="flex flex-col gap-3">
                {openExams.map(x => (
                  <div key={x.id} className="flex justify-between items-center flex-wrap gap-3 pb-3 border-b border-sis-border last:border-b-0 last:pb-0">
                    <div>
                      <strong className="block">{x.title}</strong>
                      <div className="text-[12px] text-[#4A5C73]">{x.kind || 'Exam'} · {x.subject} · {x.q} questions · {x.mins} min</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Chip label={x.kind === 'CA Test' ? 'Open CA test' : 'Open exam'} />
                      <Button size="sm" onClick={() => onNav('cbt')}>Open exams</Button>
                    </div>
                  </div>
                ))}
                {upcomingExams.map(x => (
                  <div key={x.id} className="flex justify-between items-center flex-wrap gap-3 pb-3 border-b border-sis-border last:border-b-0 last:pb-0">
                    <div>
                      <strong className="block">{x.title}</strong>
                      <div className="text-[12px] text-[#4A5C73]">
                        {x.kind || 'Exam'} · {x.subject} · Starts {fmtWhen(x.starts)}
                      </div>
                    </div>
                    <Chip label={x.kind === 'CA Test' ? 'Upcoming CA test' : 'Upcoming exam'} />
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center p-4 text-[#4A5C73]">No open or upcoming exams or CA tests scheduled.</div>
            )}
          </Card>

          <Card
            title="School events & notices"
            action={<Button variant="ghost" size="sm" onClick={() => onNav('events')}>Open calendar</Button>}
          >
            <div className="flex flex-col gap-3">
              {(data.events || []).slice(0, 2).map(ev => (
                <div key={ev.id}>
                  <strong className="block">{ev.title}</strong>
                  <div className="text-[12px] text-[#4A5C73]">
                    {fmtDay(ev.eventDate)}{ev.startTime ? ` · ${ev.startTime}` : ''}{ev.location ? ` · ${ev.location}` : ''}
                  </div>
                </div>
              ))}
              {latest ? (
                <div>
                  <strong className="block">Results published</strong>
                  <div className="text-[12px] text-[#4A5C73]">{latest.term} report card is available in My results.</div>
                </div>
              ) : (
                <div>
                  <strong className="block">Term in progress</strong>
                  <div className="text-[12px] text-[#4A5C73]">Published report cards will appear in My results.</div>
                </div>
              )}
              <div>
                <strong className="block">Gate attendance</strong>
                <div className="text-[12px] text-[#4A5C73]">Bring your student ID card every school day.</div>
              </div>
            </div>
          </Card>
        </div>
      </>
    );
  }

  /* =================== CALENDAR & EVENTS =================== */
  if (screen === 'events') {
    return (
      <>
        <PageHead title="Calendar & events" sub="Upcoming school events and announcements" />
        <SchoolCalendar events={data.events || []} />
      </>
    );
  }

  /* =================== RESULTS =================== */
  if (screen === 'results') {
    const list = data.results;
    if (!list.length) {
      return (
        <>
          <PageHead title="My results" sub="Published report cards" />
          <Card><EmptyBox title="No published results yet" msg="Your report cards will appear here once approved and published by the school." /></Card>
        </>
      );
    }
    const r = list.find(x => x.term === selectedTerm) || list[0];

    return (
      <>
        <PageHead
          title="My results"
          sub={`Published by ${data.school.name} · ${r.term}`}
          actions={
            <div className="flex gap-2 flex-wrap no-print">
              <Button
                variant="secondary"
                onClick={() => downloadReportCardHtml({ school: data.school, student: s, cls: r.cls || s.cls, term: r.term, report: r })}
              >
                Download result
              </Button>
              <Button onClick={() => window.print()}>Print / Save PDF</Button>
            </div>
          }
        />

        <ReportCardSheet school={data.school} student={s} cls={r.cls || s.cls} term={r.term} report={r} />

        {list.length > 1 ? (
          <Card title="Result history" className="no-print">
            <div className="flex flex-col gap-3">
              {list.map(x => (
                <div key={x.term} className="flex justify-between items-center gap-3">
                  <div>
                    <strong className="block">{x.term}</strong>
                    <div className="text-[12px] text-[#4A5C73]">{x.early ? `Achieved ${x.counts.Achieved} of ${x.subjects}` : `Average ${x.avg}% · ${ordinal(x.pos)} of ${x.of}`}</div>
                  </div>
                  {x.term === r.term ? (
                    <Chip label="Published" />
                  ) : (
                    <Button variant="secondary" size="sm" onClick={() => { setSelectedTerm(x.term); window.scrollTo(0, 0); }}>
                      View
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </Card>
        ) : null}
      </>
    );
  }

  /* =================== ATTENDANCE =================== */
  if (screen === 'attendance') {
    return (
      <>
        <PageHead title="My attendance" sub="Your last 10 recorded school days" />
        <Card>
          <DataTable heads={['Date', 'Arrival', 'Departure', 'Status']} empty={<EmptyBox title="No attendance records yet" />}>
            {data.days.map(d => (
              <tr key={d.date}>
                <td>{fmtDay(d.date)}</td>
                <td>{fmtHM(d.arr)}</td>
                <td>{fmtHM(d.dep)}</td>
                <td><Chip label={d.status} /></td>
              </tr>
            ))}
          </DataTable>
        </Card>
      </>
    );
  }

  /* =================== PROFILE =================== */
  if (screen === 'profile') {
    const changePassword = async e => {
      e.preventDefault();
      const rules = pwChecklist(pw, pw2);
      const err = {};
      if (!cp) err.cp = 'Enter your current password.';
      if (!rules[0][1] || !rules[1][1] || !rules[2][1]) err.pw = 'Use at least 8 characters with a letter and a number.';
      if (!rules[3][1]) err.pw2 = 'Passwords do not match.';
      if (Object.keys(err).length) { setPwErrs(err); setPwOk(false); return; }
      setPwBusy(true);
      try {
        await api('POST', '/api/auth/password', { current: cp, password: pw });
        setPwErrs({}); setCp(''); setPw(''); setPw2(''); setPwOk(true);
        onToast('Password updated.');
      } catch (err2) {
        setPwErrs(err2.field ? { [err2.field]: err2.message } : { cp: err2.message });
        setPwOk(false);
      } finally {
        setPwBusy(false);
      }
    };

    return (
      <>
        <PageHead title="Profile" sub="Your details and sign-in settings" />
        <Tabs items={[['details', 'Details'], ['security', 'Password'], ['card', 'ID card']]} active={profTab} onChange={setProfTab} />
        {profTab === 'details' ? (
          <Card title="My details">
            <DefinitionList
              items={[
                ['Name', s.name],
                ['Admission number', s.id],
                ['Class', s.cls],
                ['Guardian', `${s.guardian.name} · ${maskPhone(s.guardian.phone)}`]
              ]}
            />
            <p className="text-[12px] text-[#4A5C73]">To change these details, ask the School Admin.</p>
          </Card>
        ) : profTab === 'security' ? (
          <Card title="Change password">
            {pwOk ? <AlertBox kind="ok" title="Password changed">Other sessions were signed out. Use the new password next time you sign in.</AlertBox> : null}
            <form onSubmit={changePassword} noValidate className="flex flex-col gap-4 max-w-110">
              <Field label="Current password" id="cp" error={pwErrs.cp}><PasswordInput id="cp" autoComplete="current-password" error={pwErrs.cp} value={cp} onChange={e => setCp(e.target.value)} /></Field>
              <Field label="New password" id="npw" error={pwErrs.pw}><PasswordInput id="npw" autoComplete="new-password" error={pwErrs.pw} value={pw} onChange={e => setPw(e.target.value)} /></Field>
              <Field label="Confirm new password" id="npw2" error={pwErrs.pw2}><PasswordInput id="npw2" autoComplete="new-password" error={pwErrs.pw2} value={pw2} onChange={e => setPw2(e.target.value)} /></Field>
              <PasswordRules pw={pw} pw2={pw2} />
              <div><Button type="submit" disabled={pwBusy}>{pwBusy ? 'Updating…' : 'Update password'}</Button></div>
            </form>
          </Card>
        ) : (
          <Card title="My ID card">
            <div className="flex items-start flex-wrap gap-6">
              <IdCard student={s} schoolName={data.school.name} schoolLogo={data.school.logo} termLabel={data.term?.label} />
              <div className="flex flex-col gap-3 flex-1 min-w-55">
                <div><Chip label={s.card} big /></div>
                <p className="text-[12px] text-[#4A5C73]">
                  Show this card at the gate every morning and afternoon. If you lose it, tell the School Admin so it can be deactivated.
                </p>
              </div>
            </div>
          </Card>
        )}
      </>
    );
  }

  /* =================== CBT EXAMS =================== */
  if (examDone) {
    return (
      <>
        <PageHead title="Exam submitted" sub={examDone.title} />
        {examDone.auto ? (
          <AlertBox kind="warn" title="Submitted automatically">
            Your exam was submitted automatically because time expired or the warning limit was reached.
          </AlertBox>
        ) : null}
        <AlertBox kind="ok" title="Your exam was submitted successfully">
          {examDone.ref ? <>Reference <strong>{examDone.ref}</strong>. </> : null}
          You answered {examDone.answered} of {examDone.total} questions. Results will be visible once released by your teacher.
        </AlertBox>
        <div><Button onClick={() => { onClearExamDone(); setInstrExam(null); }}>Back to exams</Button></div>
      </>
    );
  }

  if (instrExam) {
    const maxW = instrExam.settings?.max || 3;
    return (
      <>
        <PageHead title="Exam instructions" sub={instrExam.title} crumbs="CBT exams / Instructions" />
        <Card>
          <p>{instrExam.instructions || 'Answer all questions carefully.'}</p>
          <ul className="m-0 pl-5 flex flex-col gap-2 list-disc">
            <li>You have <strong>{instrExam.mins} minutes</strong> ({instrExam.q} questions). The timer is always visible.</li>
            <li>Your answers are <strong>saved automatically</strong> as you go and kept locally if your connection drops.</li>
            {instrExam.settings?.back ? (
              <li><strong>No going back:</strong> once you move to the next question, you cannot return to earlier questions.</li>
            ) : (
              <li>Tap the <strong>flag</strong> on a question you want to come back to before you submit.</li>
            )}
            {instrExam.settings?.tab !== false ? (
              <li><strong>Stay on this screen.</strong> Leaving the exam tab is recorded. After <strong>{maxW} warnings</strong> the exam is submitted automatically.</li>
            ) : null}
          </ul>
          <label className="flex gap-2.5 items-center cursor-pointer">
            <input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} />
            <span>I have read and understood the instructions.</span>
          </label>
          <div className="flex gap-3">
            <Button variant="secondary" onClick={() => { setInstrExam(null); setAgree(false); }}>Back</Button>
            <Button disabled={!agree} onClick={() => onStartExam(instrExam.id)}>
              {instrExam.attempt?.status === 'In progress' ? 'Resume exam' : 'Start exam'}
            </Button>
          </div>
        </Card>
      </>
    );
  }

  if (!isSecondary) {
    return (
      <>
        <PageHead title="CBT exams" sub="Not used in your class" />
        <Card>
          <EmptyBox
            title="CBT exams not active for this class"
            msg="Your school does not use computer-based tests (CBT) for your class. Your teachers will tell you how your tests are taken."
          />
        </Card>
      </>
    );
  }

  const completedOrPast = resolvedExams.filter(
    x => (x.attempt && x.attempt.status === 'Submitted') || x.liveStatus === 'Closed'
  );

  const renderExamCard = x => {
    const a = x.attempt;
    const isCA = x.kind === 'CA Test';
    return (
      <Card key={x.id}>
        <div className="flex justify-between items-center flex-wrap gap-3">
          <div>
            <h3 className="text-[16px] font-semibold">{x.title}</h3>
            <div className="text-[12px] text-[#4A5C73]">
              {x.kind || 'Exam'} · {x.subject} · {x.q} questions · {x.mins} minutes
            </div>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            {a && a.status === 'Submitted' ? (
              x.released ? (
                <>
                  <Chip label="Published" />
                  <strong>{(a.objective || 0) + (a.theory || 0)} / {(a.objective_max || 0) + (a.theory_max || 0)}</strong>
                </>
              ) : (
                <>
                  <Chip label="Submitted" />
                  <span className="text-[12px] text-[#4A5C73]">Ref {a.ref || ''} · Awaiting release</span>
                </>
              )
            ) : x.liveStatus === 'Live' ? (
              <>
                <Chip label={isCA ? 'Open CA test' : 'Open exam'} />
                <Button onClick={() => { setInstrExam(x); setAgree(false); }}>
                  {a && a.status === 'In progress' ? 'Resume exam' : 'View instructions'}
                </Button>
              </>
            ) : x.liveStatus === 'Scheduled' ? (
              <>
                <Chip label={isCA ? 'Upcoming CA test' : 'Upcoming exam'} />
                <span className="text-[12px] text-[#4A5C73]">Starts {fmtWhen(x.starts)}</span>
              </>
            ) : (
              <>
                <Chip label="Closed" />
                <span className="text-[12px] text-[#4A5C73]">Not attempted</span>
              </>
            )}
          </div>
        </div>
      </Card>
    );
  };

  return (
    <>
      <PageHead title="CBT exams & CA tests" sub="Open exams, upcoming CA tests, and past attempts" />
      {resolvedExams.length ? (
        <div className="flex flex-col gap-6">
          {openExams.length ? (
            <div className="flex flex-col gap-3">
              <h2 className="text-[16px] font-semibold m-0">Open exams</h2>
              {openExams.map(renderExamCard)}
            </div>
          ) : null}
          {upcomingExams.length ? (
            <div className="flex flex-col gap-3">
              <h2 className="text-[16px] font-semibold m-0">Upcoming exams &amp; CA tests</h2>
              {upcomingExams.map(renderExamCard)}
            </div>
          ) : null}
          {completedOrPast.length ? (
            <div className="flex flex-col gap-3">
              <h2 className="text-[16px] font-semibold m-0">Completed &amp; closed</h2>
              {completedOrPast.map(renderExamCard)}
            </div>
          ) : null}
        </div>
      ) : (
        <Card><EmptyBox title="No CBT exams or CA tests assigned yet" msg={`Exams and CA tests scheduled for ${s.cls} will appear here.`} /></Card>
      )}
    </>
  );
}
