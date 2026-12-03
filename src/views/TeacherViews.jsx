import React, { useEffect, useState } from 'react';
import { api, downloadCsv } from '../lib/api';
import { cbtClassOk, fmtDate, fmtHM, fmtWhen, gradeOf, pad, plural, statusOf } from '../lib/format';
import {
  AlertBox, Button, Card, Chip, ConfirmModal, DataTable, DeniedBox,
  EmptyBox, Field, PageHead, StatCard, Switch, inputCls
} from '../components/ui';
import {
  AddQuestionModal, ExamMonitorView, ExamRowActions, ScheduleExamModal, SubmissionsMarking
} from '../components/CbtShared';
import { SchoolCalendar } from '../components/SchoolCalendar';

export const TEACHER_NAV = [
  ['overview', 'Overview'],
  ['classes', 'My classes'],
  ['scores', 'Score entry'],
  ['comments', 'Report comments'],
  ['cbt', 'CBT exams'],
  ['events', 'Calendar & events'],
  ['attendance', 'Class attendance'],
  ['approvals', 'Result approvals']
];

// The school's score setup (CA parts + exam = 100) comes with each sheet
const DEFAULT_SCHEME = [{ key: 'ca1', label: 'CA 1', max: 10 }, { key: 'ca2', label: 'CA 2', max: 10 }, { key: 'test', label: 'Test', max: 20 }, { key: 'assign', label: 'Assignment', max: 10 }, { key: 'exam', label: 'Exam', max: 50, exam: true }];
const rowErrors = (r, sc) => sc.filter(c => r[c.key] === '' || r[c.key] == null || isNaN(+r[c.key]) || +r[c.key] < 0 || +r[c.key] > c.max).map(c => c.key);
const rowTotal = (r, sc) => sc.reduce((a, c) => a + (+r[c.key] || 0), 0);
// Early years (Creche, Nursery, KG): a skill rating per child instead of scores
const RATINGS = [
  ['Emerging', 'Just starting to show this skill', 'bg-[#FFF6E5] text-[#8A5300] border-[#F5D9A8]'],
  ['Developing', 'Can do it with some help', 'bg-[#EEF7FC] text-[#1B6FA3] border-[#B9DDF2]'],
  ['Achieved', 'Can do it confidently on their own', 'bg-[#E9F8F5] text-[#0A6B5F] border-[#A8E0D5]']
];

export function TeacherViews({ screen, data, onNav, onReload, onToast }) {
  const mySubjects = [...new Set(data.assignments.map(a => a.subject))];
  const myClasses = [...new Set(data.assignments.map(a => a.cls))];
  const cbtPrimary = !!data.school?.settings?.cbtPrimary;
  const secondaryClasses = (myClasses.length ? myClasses : data.classes).filter(c => cbtClassOk(c, data.school?.settings)); // classes that can use CBT
  const allSubjects = [...new Set(data.constants.JUNIOR.concat(data.constants.SENIOR, mySubjects))];

  const [rosterCls, setRosterCls] = useState(null);
  const [selectedSheetId, setSelectedSheetId] = useState('');
  const [draftSheet, setDraftSheet] = useState(null); // { sheetId, rows }
  const formClasses = data.formClasses || [];
  const [attCls, setAttCls] = useState(formClasses[0] || myClasses[0] || '');
  const [marks, setMarks] = useState({}); // class register: { studentId: 'Present' | 'Late' | 'Absent' }

  // CBT state
  const [cbtSub, setCbtSub] = useState(null); // null | { v: 'create' } | { v: 'monitor', id } | { v: 'marking', id } | { v: 'denied', id }
  const [schedExam, setSchedExam] = useState(null);
  const [qAddOpen, setQAddOpen] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);

  // Create exam form state
  const [exForm, setExForm] = useState({
    xt: '', kind: 'Exam', xc: '', xsj: '', xd: '', xtm: '09:00', xm: '45',
    xi: 'Answer all questions. Your answers save automatically.',
    xq: 'Pick from question bank',
    selectedQ: [],
    shuf: true, opt: true, tab: true, back: false, max: '3'
  });
  const [exErrs, setExErrs] = useState({});

  useEffect(() => {
    if (screen !== 'classes') setRosterCls(null);
    if (screen !== 'cbt') setCbtSub(null);
    if (screen === 'events' && data.eventsUnread > 0) {
      api('POST', '/api/events/seen').then(() => onReload()).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen]);

  const activeSheet =
    (selectedSheetId && data.sheets.find(s => String(s.id) === String(selectedSheetId))) ||
    data.sheets.find(s => s.status === 'Returned') ||
    data.sheets[0] ||
    null;

  useEffect(() => {
    if (activeSheet && (!draftSheet || draftSheet.sheetId !== activeSheet.id)) {
      setDraftSheet({ sheetId: activeSheet.id, rows: activeSheet.scores.map(r => ({ ...r })) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSheet?.id, activeSheet?.status]);

  const runConfirm = async fn => {
    setBusy(true);
    try {
      await fn();
      setConfirm(null);
    } catch (e) {
      onToast(e.message);
    } finally {
      setBusy(false);
    }
  };

  /* =================== OVERVIEW =================== */
  if (screen === 'overview') {
    const live = data.exams.filter(x => x.status === 'Live');
    const todoSheets = data.sheets.filter(s => s.status === 'Draft' || s.status === 'Returned');
    const c0 = myClasses[0];
    const c0Stu = c0 ? data.students.filter(s => s.cls === c0 && s.status === 'Active') : [];
    const presentC0 = c0Stu.filter(s => ['Present', 'Late', 'Departed', 'Early release'].includes(statusOf(s.id, data.att, data.school))).length;

    return (
      <>
        <PageHead title={`Welcome, ${data.me.name}`} sub={fmtDate(new Date())} />
        <div className="grid grid-cols-4 max-md:grid-cols-2 gap-4">
          <StatCard label="My assignments" value={data.assignments.length} sub={plural(myClasses.length, 'class', 'classes')} />
          <StatCard label="Open score sheets" value={todoSheets.length} sub={`${data.sheets.length} total this term`} />
          <StatCard label="CBT exams" value={data.exams.length} sub={`${live.length} live now`} />
          <StatCard label={c0 ? `Present (${c0})` : 'Students'} value={c0 ? `${presentC0} / ${c0Stu.length}` : data.students.length} sub="From the gate" />
        </div>
        <div className="grid grid-cols-[2fr_1fr] max-lg:grid-cols-1 gap-6">
          <Card title="To do">
            <div className="flex flex-col gap-3">
              {todoSheets.map(s => (
                <div key={s.id} className="flex justify-between items-center gap-3">
                  <div>
                    <strong className="block">{s.status === 'Returned' ? 'Fix returned scores: ' : 'Enter scores: '}{s.cls} · {s.subject}</strong>
                    <div className="text-[12px] text-[#4A5C73]">{s.term} · {s.status}</div>
                  </div>
                  <Button variant="secondary" size="sm" onClick={() => { setSelectedSheetId(String(s.id)); setDraftSheet(null); onNav('scores'); }}>
                    Open
                  </Button>
                </div>
              ))}
              {live.map(x => (
                <div key={x.id} className="flex justify-between items-center gap-3">
                  <div>
                    <strong className="block">{x.title}</strong>
                    <div className="text-[12px] text-[#4A5C73]">Live now · {x.cls}</div>
                  </div>
                  <Button variant="secondary" size="sm" onClick={() => { setCbtSub({ v: 'monitor', id: x.id }); onNav('cbt'); }}>
                    Monitor
                  </Button>
                </div>
              ))}
              {!todoSheets.length && !live.length ? (
                <EmptyBox title="All caught up" msg="Your score sheets are submitted and no exams are live right now." />
              ) : null}
            </div>
          </Card>

          <Card title="My classes & subjects">
            <div className="flex flex-col gap-3">
              {data.assignments.map(a => (
                <div key={`${a.cls}-${a.subject}`} className="flex justify-between items-center gap-3">
                  <div>
                    <strong className="block">{a.cls}</strong>
                    <div className="text-[12px] text-[#4A5C73]">{a.subject}</div>
                  </div>
                  <Button variant="secondary" size="sm" onClick={() => { setRosterCls(a.cls); onNav('classes'); }}>
                    Open roster
                  </Button>
                </div>
              ))}
              {!data.assignments.length ? <EmptyBox title="No classes assigned yet" msg="Ask your School Admin to assign your subjects." /> : null}
            </div>
          </Card>
        </div>

        <Card
          title="Upcoming school events"
          action={<Button variant="ghost" size="sm" onClick={() => onNav('events')}>Open calendar</Button>}
        >
          {(data.events || []).length ? (
            <div className="flex flex-col gap-2.5">
              {(data.events || []).slice(0, 3).map(ev => (
                <div key={ev.id} className="flex justify-between items-center gap-3 flex-wrap">
                  <div>
                    <strong className="block">{ev.title}</strong>
                    <div className="text-[12px] text-[#4A5C73]">
                      {fmtDate(ev.eventDate)}{ev.startTime ? ` · ${ev.startTime}` : ''}{ev.location ? ` · ${ev.location}` : ''}
                    </div>
                  </div>
                  <Chip label={ev.category || 'General'} kindOverride="Info" />
                </div>
              ))}
            </div>
          ) : (
            <div className="text-[13px] text-[#4A5C73]">No school events posted yet.</div>
          )}
        </Card>
      </>
    );
  }

  /* =================== MY CLASSES =================== */
  if (screen === 'classes') {
    if (rosterCls) {
      const rows = data.students.filter(s => s.cls === rosterCls && s.status === 'Active');
      const subjs = data.assignments.filter(a => a.cls === rosterCls).map(a => a.subject).join(', ');
      return (
        <>
          <PageHead
            title={`${rosterCls} roster`}
            sub={`${subjs} · ${plural(rows.length, 'student')}`}
            crumbs={`My classes / ${rosterCls}`}
            actions={<Button variant="secondary" onClick={() => setRosterCls(null)}>Back</Button>}
          />
          <Card>
            <DataTable
              heads={['Student', 'Admission no', 'Today']}
              empty={<EmptyBox title={`No active students in ${rosterCls} yet`} msg="The School Admin adds students to a class." />}
            >
              {rows.map(s => (
                <tr key={s.id}>
                  <td>{s.name}</td>
                  <td>{s.id}</td>
                  <td><Chip label={statusOf(s.id, data.att, data.school)} /></td>
                </tr>
              ))}
            </DataTable>
          </Card>
        </>
      );
    }

    return (
      <>
        <PageHead title="My classes" sub="Classes and subjects you teach this term" />
        <Card>
          <DataTable
            heads={['Class', 'Subject', { label: 'Students', num: true }, 'Actions']}
            empty={<EmptyBox title="No assignments yet" msg="Ask your School Admin to assign your classes and subjects." />}
          >
            {data.assignments.map(a => {
              const n = data.students.filter(s => s.cls === a.cls && s.status === 'Active').length;
              const sh = data.sheets.find(s => s.cls === a.cls && s.subject === a.subject);
              return (
                <tr key={`${a.cls}-${a.subject}`}>
                  <td><strong>{a.cls}</strong></td>
                  <td>{a.subject}</td>
                  <td className="text-center">{n}</td>
                  <td>
                    <div className="flex gap-2">
                      <Button variant="secondary" size="sm" onClick={() => setRosterCls(a.cls)}>Roster</Button>
                      {sh ? (
                        <Button variant="secondary" size="sm" onClick={() => { setSelectedSheetId(String(sh.id)); setDraftSheet(null); onNav('scores'); }}>
                          Enter scores
                        </Button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </DataTable>
        </Card>
      </>
    );
  }

  /* =================== SCORE ENTRY =================== */
  if (screen === 'scores') {
    if (!activeSheet) {
      return (
        <>
          <PageHead title="Score entry" sub="No active term or assigned sheets" />
          <Card><EmptyBox title="No score sheets available" msg="You will see score sheets here once you are assigned a class and subject." /></Card>
        </>
      );
    }

    const rows = draftSheet && draftSheet.sheetId === activeSheet.id ? draftSheet.rows : activeSheet.scores;
    const locked = !['Draft', 'Returned'].includes(activeSheet.status) || !activeSheet.termOpen;
    const early = !!activeSheet.early;
    const scheme = activeSheet.scheme || DEFAULT_SCHEME;
    const nerr = early ? rows.filter(r => !r.rating).length : rows.reduce((acc, r) => acc + rowErrors(r, scheme).length, 0);

    const updateCell = (idx, field, val) => {
      const next = rows.map((r, i) => (i === idx ? { ...r, [field]: early || val === '' ? val : Number(val) } : r));
      setDraftSheet({ sheetId: activeSheet.id, rows: next });
    };

    const saveDraft = async () => {
      setBusy(true);
      try {
        await api('PUT', `/api/sheets/${activeSheet.id}/scores`, { rows });
        await onReload();
        onToast('Draft saved.');
      } catch (e) { onToast(e.message); }
      finally { setBusy(false); }
    };

    const submitScores = () => setConfirm({
      title: 'Submit for review?',
      msg: `Submit ${activeSheet.cls} ${activeSheet.subject} to the School Admin? You will not be able to edit scores unless they are returned.`,
      label: 'Submit',
      run: () => runConfirm(async () => {
        await api('POST', `/api/sheets/${activeSheet.id}/submit`, { rows });
        setDraftSheet(null);
        await onReload();
        onToast('Submitted for review.');
      })
    });

    return (
      <>
        <PageHead
          title="Score entry"
          sub={`${activeSheet.cls} · ${activeSheet.subject} · ${activeSheet.term}`}
          crumbs={`My classes / ${activeSheet.cls} / ${activeSheet.subject}`}
          actions={
            <>
              <Chip label={activeSheet.status} />
              <Button
                variant="secondary"
                onClick={() => downloadCsv(
                  `scores-${activeSheet.cls}-${activeSheet.subject}.csv`,
                  early
                    ? [['Admission No', 'Child', 'Rating', 'Remark']].concat(rows.map(r => [r.adm, r.name, r.rating || '', r.remark || '']))
                    : [['Admission No', 'Student', ...scheme.map(c => `${c.label} (${c.max})`), 'Total', 'Grade']].concat(
                      rows.map(r => [r.adm, r.name, ...scheme.map(c => r[c.key] ?? ''), rowTotal(r, scheme), gradeOf(rowTotal(r, scheme), data.school)])
                    )
                )}
              >
                Export CSV
              </Button>
            </>
          }
        />

        {data.sheets.length > 1 ? (
          <Card>
            <div className="max-w-80">
              <Field label="Class & subject" id="sh-pick">
                <select
                  id="sh-pick"
                  className={inputCls(false)}
                  value={activeSheet.id}
                  onChange={e => { setSelectedSheetId(e.target.value); setDraftSheet(null); }}
                >
                  {data.sheets.map(s => <option key={s.id} value={s.id}>{s.cls} · {s.subject} ({s.status})</option>)}
                </select>
              </Field>
            </div>
          </Card>
        ) : null}

        {!activeSheet.termOpen ? (
          <AlertBox kind="info" title="Term closed">Score entry is locked because this term is closed.</AlertBox>
        ) : activeSheet.status === 'Pending' ? (
          <AlertBox kind="ok" title="Submitted for review">The School Admin has been notified. You can edit again if results are returned.</AlertBox>
        ) : activeSheet.status === 'Approved' ? (
          <AlertBox kind="ok" title="Approved by School Admin">Waiting for the School Admin to publish.</AlertBox>
        ) : activeSheet.status === 'Published' ? (
          <AlertBox kind="ok" title="Published">These results are now visible to students.</AlertBox>
        ) : activeSheet.status === 'Returned' ? (
          <AlertBox kind="warn" label="Needs changes" title="Returned by School Admin">{activeSheet.comment || 'Please review and correct the highlighted scores, then submit again.'}</AlertBox>
        ) : null}

        <Card>
          {early ? (
            <>
              <div className="flex flex-wrap gap-2 text-[12px]" aria-label="Rating key">
                {RATINGS.map(([k, d, cls]) => <span key={k} className={`px-2.5 py-1 rounded-full border ${cls}`}><b>{k}</b>: {d}</span>)}
              </div>
              <div className="flex flex-col divide-y divide-sis-border border border-sis-border rounded-xl">
                {rows.map((r, i) => (
                  <div key={r.adm} className={`grid grid-cols-[minmax(160px,1fr)_auto_minmax(200px,1.2fr)] max-lg:grid-cols-1 gap-3 items-center px-4 py-3 ${i % 2 ? 'bg-sis-zebra' : 'bg-white'}`}>
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{r.name}</div>
                      <div className="text-[12px] text-[#4A5C73]">{r.adm}</div>
                    </div>
                    <div className="flex gap-1.5 flex-wrap" role="radiogroup" aria-label={`${r.name}: rating for ${activeSheet.subject}`}>
                      {RATINGS.map(([k, , cls]) => {
                        const on = r.rating === k;
                        return (
                          <button
                            key={k}
                            type="button"
                            role="radio"
                            aria-checked={on}
                            disabled={locked}
                            onClick={() => updateCell(i, 'rating', k)}
                            className={`px-3 py-1.5 rounded-lg border text-[13px] font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed ${on ? cls + ' ring-2 ring-offset-1 ring-current' : 'bg-white border-[#CBD7E1] text-[#4A5C73] hover:border-sis-blue/60'}`}
                          >
                            {k}
                          </button>
                        );
                      })}
                    </div>
                    <input
                      type="text"
                      maxLength={200}
                      disabled={locked}
                      aria-label={`${r.name}: remark for ${activeSheet.subject} (optional)`}
                      placeholder="Short remark (optional), e.g. Knows letters A to M"
                      className={inputCls(false)}
                      value={r.remark || ''}
                      onChange={e => updateCell(i, 'remark', e.target.value)}
                    />
                  </div>
                ))}
              </div>
            </>
          ) : (
          <div className="overflow-x-auto border border-sis-border rounded-lg">
            <table className="w-full min-w-220 border-collapse">
              <thead>
                <tr>
                  {['S/N', 'Admission No', 'Student', ...scheme.map(c => `${c.label} /${c.max}`), 'Total /100', 'Grade', 'Notes'].map((h, i, all) => (
                    <th key={i} className={`bg-sis-th text-[#0B2545] text-[12px] font-semibold px-3 py-2.5 whitespace-nowrap ${i >= 3 && i < all.length - 1 ? 'text-center' : 'text-left'}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="[&>tr:nth-child(even)]:bg-sis-zebra [&>tr>td]:px-3 [&>tr>td]:py-2.5 [&>tr>td]:border-t [&>tr>td]:border-[#E1E7EF] [&>tr>td]:align-middle">
                {rows.map((r, i) => {
                  const errs = rowErrors(r, scheme);
                  const tot = rowTotal(r, scheme);
                  return (
                    <tr key={r.adm}>
                      <td>{i + 1}</td>
                      <td>{r.adm}</td>
                      <td className="whitespace-nowrap">{r.name}</td>
                      {scheme.map(({ key: f, label, max }) => {
                        const bad = errs.includes(f);
                        return (
                          <td key={f} className="text-center">
                            <input
                              type="number"
                              inputMode="numeric"
                              min={0}
                              max={max}
                              disabled={locked}
                              aria-invalid={bad ? 'true' : 'false'}
                              aria-label={`${r.name}, ${label} score out of ${max}`}
                              className={`w-16 text-center rounded-md bg-white p-1.5 text-[14px] disabled:bg-[#E1E7EF] ${
                                bad ? 'border-2 border-[#DC2626]' : 'border border-[#C5CDD6] focus:border-2 focus:border-[#2D9CDB] focus:outline-none'
                              }`}
                              value={r[f] == null ? '' : r[f]}
                              onChange={e => updateCell(i, f, e.target.value)}
                            />
                          </td>
                        );
                      })}
                      <td className="text-center">
                        <span className="inline-block min-w-12 text-center bg-[#F0F3F8] rounded-md px-2 py-1.5 font-semibold">
                          {errs.length ? '—' : tot}
                        </span>
                      </td>
                      <td className="text-center">
                        <span className="inline-block min-w-12 text-center bg-[#F0F3F8] rounded-md px-2 py-1.5 font-semibold">
                          {errs.length ? '—' : gradeOf(tot, data.school)}
                        </span>
                      </td>
                      <td className="text-[12px] min-w-37.5">
                        {errs.length && scheme.every(c => r[c.key] === '' || r[c.key] == null) ? (
                          <span className="text-[#4A5C73]">Not marked yet</span>
                        ) : errs.length ? (
                          <span className="text-[#B91C1C] font-medium">
                            {errs.map(f => { const c = scheme.find(x => x.key === f); return `${c.label} must be 0–${c.max}`; }).join('; ')}
                          </span>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          )}
          <div className="flex justify-between items-center flex-wrap gap-3">
            <span className="text-[12px] text-[#4A5C73]">
              {early
                ? (nerr ? `${plural(nerr, 'child', 'children')} still to rate · ` : 'Everyone rated · ')
                : (nerr ? `${plural(nerr, 'validation error')} to fix · ` : 'All scores valid · ')}
              {(early ? plural(rows.length, 'child', 'children') : plural(rows.length, 'student'))}
            </span>
            <div className="flex gap-3">
              <Button variant="secondary" disabled={locked || busy} onClick={saveDraft}>Save draft</Button>
              <Button disabled={locked || nerr > 0 || !rows.length || busy} onClick={submitScores}>Submit for review</Button>
            </div>
          </div>
        </Card>
        <ConfirmModal open={!!confirm} {...(confirm || {})} busy={busy} onCancel={() => setConfirm(null)} onConfirm={confirm?.run} />
      </>
    );
  }

  /* =================== CBT EXAMS =================== */
  if (screen === 'cbt') {
    if (cbtSub?.v === 'monitor') {
      return <ExamMonitorView examId={cbtSub.id} role="teacher" exams={data.exams} onBack={() => setCbtSub(null)} onToast={onToast} />;
    }
    if (cbtSub?.v === 'marking') {
      return (
        <>
          <PageHead
            title="Submissions & marking"
            sub="Mark theory answers and release results"
            crumbs="CBT exams / Marking"
            actions={<Button variant="secondary" onClick={() => setCbtSub(null)}>Back to exams</Button>}
          />
          <SubmissionsMarking
            exams={data.exams}
            selectedId={cbtSub.id}
            onSelect={id => setCbtSub({ v: 'marking', id })}
            onReload={onReload}
            onToast={onToast}
          />
        </>
      );
    }
    if (cbtSub?.v === 'denied') {
      return (
        <>
          <PageHead title="Create exam" sub="Not allowed" crumbs="CBT exams / Create" />
          <DeniedBox
            msg={<>You are not assigned to teach <strong>{cbtSub.id}</strong>. Ask the School Admin to assign you to this class and subject first.</>}
            action={<Button variant="secondary" onClick={() => setCbtSub(null)}>Back to CBT exams</Button>}
          />
        </>
      );
    }
    if (cbtSub?.v === 'create') {
      const bankForSubj = data.questions.filter(q => q.subject === exForm.xsj);
      const selectedForSubj = bankForSubj.filter(q => exForm.selectedQ.includes(q.id));

      const submitCreate = async (e, publish = true) => {
        if (e && e.preventDefault) e.preventDefault();
        const err = {};
        const mins = +exForm.xm;
        if (!exForm.xt.trim()) err.xt = 'Give the assessment a title.';
        if (!exForm.xd) err.xd = 'Choose a date.';
        if (!exForm.xtm) err.xtm = 'Choose a start time.';
        if (!(mins >= 5 && mins <= 180)) err.xm = 'Duration must be 5 to 180 minutes.';
        if (!selectedForSubj.length) err.xq = 'Select at least one question from the bank.';
        if (Object.keys(err).length) { setExErrs(err); return; }

        setBusy(true);
        try {
          await api('POST', '/api/exams', {
            title: exForm.xt, kind: exForm.kind, cls: exForm.xc, subject: exForm.xsj, date: exForm.xd, time: exForm.xtm,
            mins, instructions: exForm.xi, questionIds: selectedForSubj.map(q => q.id), publish,
            settings: { shuf: exForm.shuf, opt: exForm.opt, tab: exForm.tab, back: exForm.back, max: +exForm.max }
          });
          setCbtSub(null);
          await onReload();
          onToast(publish ? `${exForm.kind} set and visible to students.` : 'Draft saved.');
        } catch (err2) {
          if (err2.denied) { setCbtSub({ v: 'denied', id: err2.denied }); setExErrs({}); }
          else if (err2.fields) setExErrs(err2.fields);
          else onToast(err2.message);
        } finally {
          setBusy(false);
        }
      };

      return (
        <>
          <PageHead
            title="Create exam / CA test"
            sub="Schedule immediately for students or save as draft"
            crumbs="CBT exams / Create"
            actions={<Button variant="secondary" onClick={() => setCbtSub(null)}>Cancel</Button>}
          />
          <Card>
            {!secondaryClasses.length ? (
              <AlertBox kind="info" title={cbtPrimary ? 'Primary 2–6, JSS and SS classes only' : 'Secondary school classes only'}>
                {cbtPrimary ? 'CBT exams are available for Primary 2–6, JSS and SS classes.' : 'CBT exams are only available for Junior Secondary (JSS) and Senior Secondary (SS) classes.'}
              </AlertBox>
            ) : null}
            <form onSubmit={e => submitCreate(e, true)} noValidate className="flex flex-col gap-4">
              <div className="grid grid-cols-2 max-md:grid-cols-1 gap-4">
                <Field label="Title" id="xt" error={exErrs.xt}><input id="xt" placeholder="e.g. JSS 2 Mathematics CA Test 1" className={inputCls(exErrs.xt)} value={exForm.xt} onChange={e => setExForm(f => ({ ...f, xt: e.target.value }))} /></Field>
                <Field label="Assessment type" id="xkind">
                  <select id="xkind" className={inputCls(false)} value={exForm.kind} onChange={e => setExForm(f => ({ ...f, kind: e.target.value }))}>
                    <option value="Exam">Exam</option>
                    <option value="CA Test">CA Test</option>
                  </select>
                </Field>
                <Field label={cbtPrimary ? 'Class (Primary 2–6, JSS, SS)' : 'Class (JSS / SS only)'} id="xc" error={exErrs.xc} help={secondaryClasses.length ? `Your CBT classes: ${secondaryClasses.join(', ')}.` : ''}>
                  <select id="xc" className={inputCls(exErrs.xc)} value={exForm.xc} disabled={!secondaryClasses.length} onChange={e => setExForm(f => ({ ...f, xc: e.target.value }))}>
                    {secondaryClasses.length ? (
                      secondaryClasses.map(c => <option key={c} value={c}>{c}</option>)
                    ) : (
                      <option value="">{cbtPrimary ? 'No Primary 2–6, JSS or SS classes assigned' : 'No JSS or SS classes assigned'}</option>
                    )}
                  </select>
                </Field>
                <Field label="Subject" id="xsj">
                  <select id="xsj" className={inputCls(false)} value={exForm.xsj} onChange={e => setExForm(f => ({ ...f, xsj: e.target.value }))}>
                    {allSubjects.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </Field>
                <Field label="Duration (minutes)" id="xm" error={exErrs.xm}><input id="xm" type="number" min={5} max={180} className={inputCls(exErrs.xm)} value={exForm.xm} onChange={e => setExForm(f => ({ ...f, xm: e.target.value }))} /></Field>
                <Field label="Date" id="xd" error={exErrs.xd}><input id="xd" type="date" className={inputCls(exErrs.xd)} value={exForm.xd} onChange={e => setExForm(f => ({ ...f, xd: e.target.value }))} /></Field>
                <Field label="Start time" id="xtm" error={exErrs.xtm}><input id="xtm" type="time" className={inputCls(exErrs.xtm)} value={exForm.xtm} onChange={e => setExForm(f => ({ ...f, xtm: e.target.value }))} /></Field>
              </div>
              <Field label="Instructions for students" id="xi">
                <textarea id="xi" rows={3} className={inputCls(false)} value={exForm.xi} onChange={e => setExForm(f => ({ ...f, xi: e.target.value }))} />
              </Field>
              <Field label="Questions" id="xq">
                <select id="xq" className={inputCls(false)} value={exForm.xq} onChange={e => setExForm(f => ({ ...f, xq: e.target.value }))}>
                  <option value="Pick from question bank">Pick from question bank</option>
                  <option value="Write new questions">Write new questions</option>
                </select>
              </Field>
              {exForm.xq === 'Pick from question bank' ? (
                <div className="flex flex-col gap-2">
                  <span className="text-[12px] font-semibold text-[#4A5C73]">
                    School question bank · {exForm.xsj} ({plural(bankForSubj.length, 'question')} shared by teachers)
                  </span>
                  <div className="flex flex-col gap-2 max-h-60 overflow-auto border border-[#C5CDD6] rounded-lg p-3" role="group">
                    {bankForSubj.length ? bankForSubj.map(b => {
                      const checked = exForm.selectedQ.includes(b.id);
                      return (
                        <label key={b.id} className="flex gap-3 items-start text-[14px] cursor-pointer">
                          <input
                            type="checkbox"
                            className="mt-1"
                            checked={checked}
                            onChange={e => setExForm(f => ({
                              ...f,
                              selectedQ: e.target.checked ? [...f.selectedQ, b.id] : f.selectedQ.filter(id => id !== b.id)
                            }))}
                          />
                          <span>
                            {b.text}{' '}
                            <span className="text-[12px] text-[#4A5C73]">· {b.topic} · {b.type}</span>
                          </span>
                        </label>
                      );
                    }) : <p className="text-[12px] text-[#4A5C73]">No {exForm.xsj} questions in the bank yet. Add one first.</p>}
                  </div>
                  <span className={`text-[12px] ${exErrs.xq ? 'text-[#B91C1C] font-medium' : 'text-[#4A5C73]'}`}>
                    {exErrs.xq || `${selectedForSubj.length} selected`}
                  </span>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  <p className="text-[12px] text-[#4A5C73]">
                    Write new questions. They are saved to the {exForm.xsj} question bank so you can select them below.
                  </p>
                  <div><Button variant="secondary" onClick={() => setQAddOpen(true)}>Add question</Button></div>
                </div>
              )}

              <h3 className="text-[16px] font-semibold mt-2">Exam integrity</h3>
              <div className="flex flex-col gap-3">
                <Switch label="Shuffle question order for each student" checked={exForm.shuf} onChange={v => setExForm(f => ({ ...f, shuf: v }))} />
                <Switch label="Shuffle answer options" checked={exForm.opt} onChange={v => setExForm(f => ({ ...f, opt: v }))} />
                <Switch label="Record when a student leaves the exam tab" checked={exForm.tab} onChange={v => setExForm(f => ({ ...f, tab: v }))} />
                <Switch label="Do not allow going back to earlier questions" checked={exForm.back} onChange={v => setExForm(f => ({ ...f, back: v }))} />
              </div>
              <div className="max-w-65">
                <Field label="Auto-submit after this many warnings" id="ac_max">
                  <select id="ac_max" className={inputCls(false)} value={exForm.max} onChange={e => setExForm(f => ({ ...f, max: e.target.value }))}>
                    {['2', '3', '5'].map(o => <option key={o} value={o}>{o}</option>)}
                  </select>
                </Field>
              </div>
              <div className="flex gap-3 flex-wrap">
                <Button type="submit" disabled={busy || !secondaryClasses.length}>
                  {busy ? 'Saving…' : exForm.kind === 'CA Test' ? 'Schedule CA test' : 'Schedule exam'}
                </Button>
                <Button variant="secondary" disabled={busy || !secondaryClasses.length} onClick={e => submitCreate(e, false)}>
                  Save as draft
                </Button>
              </div>
            </form>
          </Card>
          <AddQuestionModal open={qAddOpen} subjects={allSubjects} defaultSubject={exForm.xsj} onClose={() => setQAddOpen(false)} onSaved={onReload} onToast={onToast} />
        </>
      );
    }

    const startNewExam = () => {
      const d = new Date(Date.now() + 86400000);
      setExForm({
        xt: '', kind: 'Exam', xc: secondaryClasses[0] || '', xsj: mySubjects[0] || data.constants.JUNIOR[0],
        xd: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, xtm: '09:00', xm: '45',
        xi: 'Answer all questions. Your answers save automatically.', xq: 'Pick from question bank',
        selectedQ: [], shuf: true, opt: true, tab: true, back: false, max: '3'
      });
      setExErrs({});
      setCbtSub({ v: 'create' });
    };

    return (
      <>
        <PageHead title="CBT exams & CA tests" sub="Exams and CA tests you created" actions={<Button onClick={startNewExam}>Create exam / CA</Button>} />
        <Card>
          <DataTable
            heads={['Assessment', 'Class', 'When', 'Duration', 'Status', 'Actions']}
            empty={<EmptyBox title="You have not created any exams or CA tests" action={<Button onClick={startNewExam}>Create exam / CA</Button>} />}
          >
            {data.exams.map(x => (
              <tr key={x.id}>
                <td>
                  <strong>{x.title}</strong>
                  <div className="text-[12px] text-[#4A5C73]">{x.kind || 'Exam'} · {x.q} questions · {x.subject}</div>
                </td>
                <td>{x.cls}</td>
                <td>{fmtWhen(x.starts)}</td>
                <td>{x.mins} min</td>
                <td><div className="flex gap-1.5 flex-wrap"><Chip label={x.status} />{x.status === 'Closed' && x.released ? <Chip label="Published" /> : null}</div></td>
                <td>
                  <ExamRowActions
                    x={x}
                    onMonitor={id => setCbtSub({ v: 'monitor', id })}
                    onSchedule={ex => setSchedExam(ex)}
                    onOpenNow={ex => setConfirm({ title: `Open "${ex.title}" now?`, msg: `Students in ${ex.cls} can start immediately.`, label: 'Open now', run: () => runConfirm(async () => { await api('POST', `/api/exams/${ex.id}/open`); await onReload(); onToast('Exam is now live.'); }) })}
                    onCloseExam={ex => setConfirm({ title: `Close "${ex.title}"?`, msg: 'Any in-progress attempts will be submitted automatically.', label: 'Close exam', tone: 'danger', run: () => runConfirm(async () => { await api('POST', `/api/exams/${ex.id}/close`); await onReload(); onToast('Exam closed.'); }) })}
                    onCancel={ex => setConfirm({ title: `Cancel "${ex.title}"?`, msg: 'The exam returns to Draft and students no longer see it.', label: 'Cancel exam', tone: 'danger', run: () => runConfirm(async () => { await api('POST', `/api/exams/${ex.id}/cancel`); await onReload(); onToast('Exam moved back to Draft.'); }) })}
                    onMark={id => setCbtSub({ v: 'marking', id: String(id) })}
                  />
                </td>
              </tr>
            ))}
          </DataTable>
        </Card>
        <ScheduleExamModal exam={schedExam} onClose={() => setSchedExam(null)} onSaved={onReload} onToast={onToast} />
        <ConfirmModal open={!!confirm} {...(confirm || {})} busy={busy} onCancel={() => setConfirm(null)} onConfirm={confirm?.run} />
      </>
    );
  }

  /* =================== CALENDAR & EVENTS =================== */
  if (screen === 'events') {
    return (
      <>
        <PageHead title="Calendar & events" sub="School events posted by the School Admin" />
        <SchoolCalendar events={data.events || []} />
      </>
    );
  }

  /* =================== CLASS ATTENDANCE =================== */
  if (screen === 'attendance') {
    const regClasses = [...new Set(formClasses.concat(myClasses))];
    const cls = attCls || regClasses[0] || '';
    const rows = cls ? data.students.filter(s => s.cls === cls && s.status === 'Active') : [];
    const canMark = formClasses.includes(cls);
    const current = id => statusOf(id, data.att, data.school);
    const markOf = id => marks[id] || (['Present', 'Late', 'Absent'].includes(current(id)) && (data.att[id] || {}).status ? current(id) : '');
    const changed = rows.filter(s => marks[s.id] && marks[s.id] !== current(s.id));
    const MARKS = [['Present', 'bg-[#E9F8F5] text-[#0A6B5F] border-[#A8E0D5]'], ['Late', 'bg-[#FFF6E5] text-[#8A5300] border-[#F5D9A8]'], ['Absent', 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]']];
    const saveRegister = async () => {
      setBusy(true);
      try {
        const r = await api('POST', '/api/register', { cls, marks: changed.map(s => ({ id: s.id, status: marks[s.id] })) });
        setMarks({});
        await onReload();
        onToast(`Register saved: ${r.Present} present, ${r.Late} late, ${r.Absent} absent${r.alerts ? ` · ${plural(r.alerts, 'parent')} notified` : ''}.`);
      } catch (e) { onToast(e.message); }
      finally { setBusy(false); }
    };
    return (
      <>
        <PageHead
          title={canMark ? 'Class register' : 'Class attendance'}
          sub={`${cls || 'No class'} · ${fmtDate(new Date())}`}
          crumbs={cls ? `My classes / ${cls}` : ''}
          actions={canMark && rows.length ? (
            <>
              <Button variant="secondary" disabled={busy} onClick={() => setMarks(m => { const n = { ...m }; rows.forEach(s => { if (!(data.att[s.id] || {}).arr) n[s.id] = 'Present'; }); return n; })}>Mark everyone present</Button>
              <Button disabled={busy || !changed.length} onClick={saveRegister}>{busy ? 'Saving…' : `Save register${changed.length ? ` (${changed.length})` : ''}`}</Button>
            </>
          ) : null}
        />
        <Card>
          {regClasses.length > 1 ? (
            <div className="max-w-60">
              <Field label="Class" id="tac">
                <select id="tac" className={inputCls(false)} value={cls} onChange={e => { setAttCls(e.target.value); setMarks({}); }}>
                  {regClasses.map(c => <option key={c} value={c}>{c}{formClasses.includes(c) ? ' (form class)' : ''}</option>)}
                </select>
              </Field>
            </div>
          ) : null}
          {canMark ? (
            <AlertBox kind="info" title="Mark the register in class">
              Tap Present, Late or Absent for each child, then Save. Parents get the same arrival message as a gate scan. Children already scanned at the gate are marked for you.
            </AlertBox>
          ) : cls ? (
            <p className="text-[13px] text-[#4A5C73]">Only the form teacher of {cls} can mark its register. You can see today&rsquo;s attendance below.</p>
          ) : null}
          <DataTable
            heads={canMark ? ['Child', 'Arrival', 'Status now', 'Mark'] : ['Student', 'Admission no', 'Arrival', 'Departure', 'Status']}
            empty={<EmptyBox title="No students in this class" />}
          >
            {rows.map(s => {
              const a = data.att[s.id] || {};
              if (!canMark) {
                return (
                  <tr key={s.id}>
                    <td>{s.name}</td>
                    <td>{s.id}</td>
                    <td>{fmtHM(a.arr)}</td>
                    <td>{fmtHM(a.dep)}</td>
                    <td><Chip label={current(s.id)} /></td>
                  </tr>
                );
              }
              const sel = markOf(s.id);
              return (
                <tr key={s.id}>
                  <td><strong>{s.name}</strong><div className="text-[12px] text-[#4A5C73]">{s.id}</div></td>
                  <td>{fmtHM(a.arr)}</td>
                  <td><Chip label={current(s.id)} /></td>
                  <td>
                    <div className="flex gap-1.5 flex-wrap" role="radiogroup" aria-label={`${s.name}: attendance`}>
                      {MARKS.map(([k, c]) => (
                        <button
                          key={k}
                          type="button"
                          role="radio"
                          aria-checked={sel === k}
                          disabled={busy}
                          onClick={() => setMarks(m => ({ ...m, [s.id]: k }))}
                          className={`px-3 py-1.5 rounded-lg border text-[13px] font-semibold cursor-pointer transition-colors ${sel === k ? c + ' ring-2 ring-offset-1 ring-current' : 'bg-white border-[#CBD7E1] text-[#4A5C73] hover:border-sis-blue/60'}`}
                        >
                          {k}
                        </button>
                      ))}
                    </div>
                  </td>
                </tr>
              );
            })}
          </DataTable>
        </Card>
      </>
    );
  }

  /* =================== APPROVALS (DENIED) =================== */
  return (
    <>
      <PageHead title="Result approvals" sub="School Admin only" />
      <DeniedBox
        msg="Only School Admins can approve, return and publish results. You can submit your scores for review from Score entry."
        action={<Button variant="secondary" onClick={() => onNav('scores')}>Go to score entry</Button>}
      />
    </>
  );
}
