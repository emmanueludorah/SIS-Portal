import React, { useEffect, useState } from 'react';
import { Check, Flag } from 'lucide-react';
import { api } from '../lib/api';
import { fmtStamp, fmtWhen, plural } from '../lib/format';
import {
  AlertBox,
  Button,
  Card,
  Chip,
  ConfirmModal,
  DataTable,
  EmptyBox,
  Field,
  Modal,
  PageHead,
  Skeleton,
  StatCard,
  Tabs,
  inputCls
} from './ui';

export function AddQuestionModal({ open, subjects, defaultSubject, onClose, onSaved, onToast }) {
  const [subject, setSubject] = useState(defaultSubject || subjects[0] || 'Mathematics');
  const [type, setType] = useState('Objective');
  const [topic, setTopic] = useState('');
  const [text, setText] = useState('');
  const [opts, setOpts] = useState(['', '', '', '']);
  const [answer, setAnswer] = useState('0');
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setSubject(defaultSubject || subjects[0] || 'Mathematics');
      setType('Objective');
      setTopic('');
      setText('');
      setOpts(['', '', '', '']);
      setAnswer('0');
      setErrs({});
      setBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultSubject]);

  const submit = async e => {
    e.preventDefault();
    const nextErr = {};
    if (text.trim().length < 10) nextErr.qx = 'Write the full question (at least 10 characters).';
    if (type === 'Objective') {
      opts.forEach((o, i) => {
        if (!o.trim()) nextErr['qo' + i] = `Enter option ${'ABCD'[i]}.`;
      });
    }
    if (Object.keys(nextErr).length) {
      setErrs(nextErr);
      return;
    }
    setBusy(true);
    try {
      await api('POST', '/api/questions', {
        subject,
        topic,
        type,
        text,
        options: type === 'Objective' ? opts : null,
        answer: type === 'Objective' ? +answer : null
      });
      await onSaved();
      onToast('Question added to the bank.');
      onClose();
    } catch (err) {
      if (err.fields) setErrs(err.fields);
      else onToast(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Add question">
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-4">
          <Field label="Subject" id="qsub" error={errs.qsub}>
            <select id="qsub" className={inputCls(errs.qsub)} value={subject} onChange={e => setSubject(e.target.value)}>
              {subjects.map(s => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </Field>
          <Field label="Type" id="qt">
            <select id="qt" className={inputCls(false)} value={type} onChange={e => setType(e.target.value)}>
              <option value="Objective">Objective</option>
              <option value="Theory">Theory</option>
            </select>
          </Field>
        </div>
        <Field label="Topic" id="qtp">
          <input id="qtp" className={inputCls(false)} value={topic} onChange={e => setTopic(e.target.value)} placeholder="e.g. Algebra" />
        </Field>
        <Field label="Question" id="qx" error={errs.qx}>
          <textarea id="qx" rows={3} className={inputCls(errs.qx)} value={text} onChange={e => setText(e.target.value)} />
        </Field>
        {type === 'Objective' ? (
          <>
            <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-3">
              {[0, 1, 2, 3].map(i => (
                <Field key={i} label={`Option ${'ABCD'[i]}`} id={`qo${i}`} error={errs['qo' + i]}>
                  <input
                    id={`qo${i}`}
                    className={inputCls(errs['qo' + i])}
                    value={opts[i]}
                    onChange={e => {
                      const next = opts.slice();
                      next[i] = e.target.value;
                      setOpts(next);
                    }}
                  />
                </Field>
              ))}
            </div>
            <Field label="Correct option" id="qa" error={errs.qa}>
              <select id="qa" className={inputCls(errs.qa)} value={answer} onChange={e => setAnswer(e.target.value)}>
                {['A', 'B', 'C', 'D'].map((l, i) => (
                  <option key={l} value={String(i)}>{l}</option>
                ))}
              </select>
            </Field>
          </>
        ) : null}
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
        </div>
      </form>
    </Modal>
  );
}

export function ExamMonitorView({ examId, role, exams, onBack, onToast }) {
  const [data, setData] = useState(null);

  const load = async () => {
    try {
      const r = await api('GET', `/api/exams/${examId}/monitor`);
      setData(r);
    } catch (e) {
      onToast(e.message);
    }
  };

  useEffect(() => {
    load();
    const id = setInterval(load, 5000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [examId]);

  const x = data?.exam || exams.find(e => e.id == examId);
  const rows = data?.rows || [];
  const cnt = k => rows.filter(r => r.status === k).length;

  return (
    <>
      <PageHead
        title="Monitor exam"
        sub={x ? x.title : 'Exam'}
        crumbs={`${role === 'admin' ? 'CBT' : 'CBT exams'} / Monitor`}
        actions={
          <>
            <Button variant="secondary" onClick={load}>Refresh</Button>
            <Button variant="secondary" onClick={onBack}>Back</Button>
          </>
        }
      />
      {!data ? (
        <Card><Skeleton rows={6} /></Card>
      ) : (
        <>
          <div className="grid grid-cols-4 max-lg:grid-cols-2 gap-4">
            <StatCard label="In progress" value={cnt('In progress')} sub="Writing now" />
            <StatCard label="Submitted" value={cnt('Submitted')} sub="Finished" />
            <StatCard label="Offline" value={cnt('Offline')} sub="No ping > 45 s" />
            <StatCard label="Not started" value={cnt('Not started')} sub="Not signed in" />
          </div>
          <Card>
            <DataTable
              heads={['Student', 'Status', 'Integrity flags', 'Progress']}
              empty={<EmptyBox title="No students in this class" />}
            >
              {rows.map((r, idx) => (
                <tr key={`${r.name}-${idx}`}>
                  <td>{r.name}</td>
                  <td><Chip label={r.status} /></td>
                  <td>
                    {r.warns ? (
                      <Chip
                        label={`${plural(r.warns, 'tab switch', 'tab switches')}${r.auto ? ', auto-submitted' : ''}`}
                        kindOverride={r.warns >= 3 ? 'Failed' : 'Pending'}
                      />
                    ) : (
                      <span className="text-[#4A5C73] text-[12px]">None</span>
                    )}
                  </td>
                  <td>
                    <div
                      className="h-2 rounded bg-[#E1E7EF] overflow-hidden min-w-30 mb-0.5"
                      role="progressbar"
                      aria-valuenow={r.answered}
                      aria-valuemin={0}
                      aria-valuemax={r.total}
                      aria-label={`${r.name} answered ${r.answered} of ${r.total}`}
                    >
                      <div
                        className="h-full bg-sis-blue"
                        style={{ width: `${r.total ? (r.answered / r.total) * 100 : 0}%` }}
                      />
                    </div>
                    <span className="text-[12px] text-[#4A5C73]">
                      {r.answered} / {r.total} answered
                    </span>
                  </td>
                </tr>
              ))}
            </DataTable>
            <p className="text-[12px] text-[#4A5C73]">
              Last updated {fmtStamp(data.at)} (refreshes every 5 s). Teachers cannot see students&apos; answers during the exam.
            </p>
          </Card>
        </>
      )}
    </>
  );
}

export function SubmissionsMarking({ exams, selectedId, onSelect, onReload, onToast }) {
  const list = exams.filter(x => x.status === 'Closed' || x.submissions > 0);
  const eid = Number(selectedId || (list[0] && list[0].id) || 0);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [markingRow, setMarkingRow] = useState(null);
  const [scoreVal, setScoreVal] = useState('');
  const [scoreErr, setScoreErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmRel, setConfirmRel] = useState(false);
  const [tab, setTab] = useState('scores');

  const load = async id => {
    if (!id) return;
    setLoading(true);
    try {
      setData(await api('GET', `/api/exams/${id}/submissions`));
    } catch (e) {
      onToast(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (eid) load(eid);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eid]);

  if (!list.length) {
    return (
      <Card>
        <EmptyBox
          title="No exam submissions yet"
          msg="Submissions appear once students finish an exam."
        />
      </Card>
    );
  }

  const ex = data?.exam || list.find(x => x.id === eid) || list[0];
  const allMarked = data && data.rows.every(r => r.theoryMax === 0 || r.theory !== null);

  const saveTheory = async e => {
    e.preventDefault();
    const v = Number(scoreVal);
    if (scoreVal === '' || isNaN(v) || v < 0 || v > markingRow.theoryMax) {
      setScoreErr(`Enter a score from 0 to ${markingRow.theoryMax}.`);
      return;
    }
    setBusy(true);
    try {
      await api('POST', `/api/attempts/${markingRow.id}/theory`, { score: v });
      setMarkingRow(null);
      await load(ex.id);
      await onReload();
      onToast('Marks saved.');
    } catch (err) {
      setScoreErr(err.message);
    } finally {
      setBusy(false);
    }
  };

  const releaseResults = async () => {
    setBusy(true);
    try {
      await api('POST', `/api/exams/${ex.id}/release`);
      setConfirmRel(false);
      await onReload();
      await load(ex.id);
      onToast('Results released.');
    } catch (err) {
      onToast(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <div className="flex gap-4 flex-wrap items-end">
        <div className="min-w-65">
          <Field label="Exam" id="mark-exam">
            <select
              id="mark-exam"
              className={inputCls(false)}
              value={eid}
              onChange={e => onSelect(e.target.value)}
            >
              {list.map(x => (
                <option key={x.id} value={x.id}>
                  {x.title} ({x.status})
                </option>
              ))}
            </select>
          </Field>
        </div>
      </div>

      {loading || !data ? (
        <Skeleton rows={4} />
      ) : (
        <>
          <div className="flex justify-between items-center gap-3 flex-wrap">
            <div>
              <h3 className="text-[16px] font-semibold">{ex.title}</h3>
              <div className="text-[12px] text-[#4A5C73]">
                Objective questions are marked automatically. Theory answers need marking before results can be released.
              </div>
            </div>
            <Button
              disabled={!(allMarked && !ex.released && ex.status === 'Closed')}
              onClick={() => setConfirmRel(true)}
            >
              {ex.released ? 'Results released' : 'Release results'}
            </Button>
          </div>

          {ex.status !== 'Closed' ? (
            <AlertBox kind="info" title={`Exam is still ${ex.status.toLowerCase()}`}>
              Close the exam before releasing results to students.
            </AlertBox>
          ) : !allMarked ? (
            <AlertBox kind="warn" title="Marking incomplete">
              {data.rows.filter(r => r.theoryMax > 0 && r.theory === null).length} submissions still need theory marks before results can be released.
            </AlertBox>
          ) : null}

          <Tabs items={[['scores', 'Scores'], ['flags', 'Flagged questions']]} active={tab} onChange={setTab} />

          {tab === 'flags' ? (
            <FlaggedQuestions examId={ex.id} released={!!ex.released} onChanged={async () => { await load(ex.id); await onReload(); }} onToast={onToast} />
          ) : (
          <DataTable
            heads={['Student', { label: 'Objective', num: true }, { label: 'Theory', num: true }, { label: 'Total', num: true }, 'Marking']}
            empty={<EmptyBox title="No submissions for this exam yet" />}
          >
            {data.rows.map(r => (
              <tr key={r.id}>
                <td>
                  {r.name}
                  {r.warns ? (
                    <span className="text-[12px] text-[#4A5C73] ml-1.5">({plural(r.warns, 'warning')})</span>
                  ) : null}
                </td>
                <td className="text-center">{r.objective} / {r.objectiveMax}</td>
                <td className="text-center">
                  {r.theoryMax ? (r.theory === null ? '—' : `${r.theory} / ${r.theoryMax}`) : 'N/A'}
                </td>
                <td className="text-center">
                  {r.theoryMax && r.theory === null ? '—' : `${r.objective + (r.theory || 0)} / ${r.objectiveMax + r.theoryMax}`}
                </td>
                <td>
                  {!r.theoryMax ? (
                    <Chip label="Marked" />
                  ) : r.theory === null ? (
                    <div className="flex items-center gap-2">
                      <Chip label="Needs marking" />
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setMarkingRow(r);
                          setScoreVal('');
                          setScoreErr('');
                        }}
                      >
                        Mark
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <Chip label="Marked" />
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setMarkingRow(r);
                          setScoreVal(String(r.theory));
                          setScoreErr('');
                        }}
                      >
                        Edit
                      </Button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </DataTable>
          )}
        </>
      )}

      <Modal
        open={!!markingRow}
        onClose={() => setMarkingRow(null)}
        title={markingRow ? `Mark theory · ${markingRow.name}` : ''}
      >
        {markingRow ? (
          <form onSubmit={saveTheory} noValidate className="flex flex-col gap-4">
            <p className="text-[12px] text-[#4A5C73]">
              Objective score: {markingRow.objective} / {markingRow.objectiveMax}.
            </p>
            {data.theoryQs.map((q, qi) => (
              <div key={q.id} className="bg-sis-bg border border-sis-border rounded-lg p-3 flex flex-col gap-1">
                <strong className="text-[12px]">Q{qi + 1}: {q.text}</strong>
                <p className="text-[13px]">{markingRow.theoryAnswers[qi] || 'No answer written.'}</p>
              </div>
            ))}
            <Field label={`Theory score (0 to ${markingRow.theoryMax})`} id="ts" error={scoreErr}>
              <input
                id="ts"
                type="number"
                min={0}
                max={markingRow.theoryMax}
                className={inputCls(scoreErr)}
                value={scoreVal}
                onChange={e => setScoreVal(e.target.value)}
              />
            </Field>
            <div className="flex justify-end gap-3">
              <Button variant="secondary" onClick={() => setMarkingRow(null)} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save marks'}</Button>
            </div>
          </form>
        ) : null}
      </Modal>

      <ConfirmModal
        open={confirmRel}
        title="Release results to students?"
        msg={`Students in ${ex.cls} can see their scores immediately. This cannot be undone.`}
        label="Release results"
        busy={busy}
        onCancel={() => setConfirmRel(false)}
        onConfirm={releaseResults}
      />
    </Card>
  );
}

/* ---------- Flagged questions: what students flagged during the exam, and how the teacher settles it ---------- */
const LETTERS = 'ABCD';
const FIX_TEXT = {
  keep: 'Kept as it is',
  answer: 'Correct answer changed',
  void: 'Everyone given the mark'
};

// The answer(s) that currently earn the mark for this question
const rightAnswers = q => (q.fix && q.fix.action === 'answer' ? q.fix.answers : q.answer == null ? [] : [q.answer]);

function FlaggedQuestions({ examId, released, onChanged, onToast }) {
  const [data, setData] = useState(null);
  const [showAll, setShowAll] = useState(false);
  const [resolving, setResolving] = useState(null);
  const [undoing, setUndoing] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      setData(await api('GET', `/api/exams/${examId}/flags`));
    } catch (e) {
      onToast(e.message);
    }
  };
  useEffect(() => {
    setData(null);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [examId]);

  if (!data) return <Skeleton rows={3} />;

  const flagged = data.questions.filter(q => q.flaggedBy.length || q.fix);
  const open = flagged.filter(q => q.flaggedBy.length && !q.fix).length;
  const list = (showAll ? data.questions : flagged).slice().sort((a, b) => b.flaggedBy.length - a.flaggedBy.length || a.no - b.no);

  const undo = async () => {
    setBusy(true);
    try {
      const r = await api('POST', `/api/exams/${examId}/questions/${undoing.id}/fix`, { action: 'undo' });
      setUndoing(null);
      await load();
      await onChanged();
      onToast(r.changed ? `Undone. ${plural(r.changed, 'score')} changed back.` : 'Undone.');
    } catch (e) {
      onToast(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="text-[13px] text-[#4A5C73]">
        Students tap the flag on questions they were unsure about. A question many students flag may be wrong or unclear.
        Check it, then resolve it. Scores update for everyone straight away.
      </p>

      <div className="flex justify-between items-center gap-3 flex-wrap">
        <div className="flex gap-2 flex-wrap">
          <Chip label={open ? `${plural(open, 'question')} to check` : 'Nothing to check'} kindOverride={open ? 'Needs marking' : 'Achieved'} />
          <Chip label={`${plural(data.submitted, 'submission')}`} kindOverride="Answered" />
        </div>
        <label className="flex items-center gap-2 text-[13px] cursor-pointer">
          <input type="checkbox" checked={showAll} onChange={e => setShowAll(e.target.checked)} />
          Show all questions
        </label>
      </div>

      {!list.length ? (
        <EmptyBox
          title="No flagged questions"
          msg={data.submitted ? 'No student flagged a question in this exam.' : 'Flags show here once students submit.'}
        />
      ) : (
        list.map(q => (
          <FlaggedCard key={q.id} q={q} total={data.submitted} onResolve={() => setResolving(q)} onUndo={() => setUndoing(q)} />
        ))
      )}

      <ResolveModal
        q={resolving}
        examId={examId}
        released={released}
        onClose={() => setResolving(null)}
        onSaved={async r => {
          setResolving(null);
          await load();
          await onChanged();
          onToast(r.changed ? `Saved. Scores changed for ${plural(r.changed, 'student')}.` : 'Saved. No scores changed.');
        }}
      />

      <ConfirmModal
        open={!!undoing}
        title={undoing ? `Undo the fix for Q${undoing.no}?` : ''}
        msg="The question goes back to its original answer and every score is marked again."
        label="Undo fix"
        busy={busy}
        onCancel={() => setUndoing(null)}
        onConfirm={undo}
      />
    </div>
  );
}

function FlaggedCard({ q, total, onResolve, onUndo }) {
  const right = rightAnswers(q);
  const answered = q.picks ? q.picks.reduce((a, b) => a + b, 0) : 0;
  const n = q.flaggedBy.length;
  return (
    <article className="border border-sis-border rounded-xl p-4 flex flex-col gap-3 bg-white">
      <div className="flex justify-between items-start gap-3 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <strong className="text-[14px]">Q{q.no}</strong>
          <span className="text-[12px] text-[#4A5C73]">{q.type}</span>
          {n ? (
            <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#B45309] bg-[#FEF3C7] border border-[#F59E0B]/50 rounded-full px-2.5 py-1">
              <Flag size={13} fill="currentColor" aria-hidden="true" />
              Flagged by {n} of {total}
            </span>
          ) : null}
        </div>
        {q.fix ? <Chip label={FIX_TEXT[q.fix.action]} kindOverride="Achieved" /> : n ? <Chip label="Needs checking" kindOverride="Needs marking" /> : null}
      </div>

      <p className="text-[15px] font-medium leading-6">{q.text}</p>

      {q.options ? (
        <ul className="flex flex-col gap-1.5" aria-label="What students picked">
          {q.options.map((o, i) => {
            const c = q.picks[i], pct = answered ? Math.round((c / answered) * 100) : 0, ok = q.fix?.action === 'void' || right.includes(i);
            return (
              <li key={i} className={`relative rounded-lg border px-3 py-2 overflow-hidden ${ok ? 'border-[#10B981]/60' : 'border-sis-border'}`}>
                <div className={`absolute inset-y-0 left-0 ${ok ? 'bg-[#D1FAE5]' : 'bg-[#EEF2F6]'}`} style={{ width: `${pct}%` }} aria-hidden="true" />
                <div className="relative flex justify-between gap-3 text-[13px]">
                  <span className="flex items-center gap-1.5">
                    <strong>{LETTERS[i]}.</strong> {o}
                    {right.includes(i) ? <Check size={15} className="text-[#047857]" aria-label="earns the mark" /> : null}
                  </span>
                  <span className="text-[#4A5C73] whitespace-nowrap">{plural(c, 'student')}</span>
                </div>
              </li>
            );
          })}
          {q.blank ? <li className="text-[12px] text-[#4A5C73]">Left blank: {q.blank}</li> : null}
        </ul>
      ) : (
        <p className="text-[12px] text-[#4A5C73]">Theory answers are marked by hand from the Scores tab.</p>
      )}

      {n ? <p className="text-[12px] text-[#4A5C73]"><strong>Flagged by:</strong> {q.flaggedBy.join(', ')}</p> : null}

      {q.fix ? (
        <div className="text-[12px] bg-[#ECFDF5] border border-[#10B981]/40 rounded-lg px-3 py-2">
          <strong>{FIX_TEXT[q.fix.action]}</strong>
          {q.fix.action === 'answer' ? ` · now ${q.fix.answers.map(i => LETTERS[i]).join(' or ')}` : ''}
          {q.fix.bank ? ' · question bank updated' : ''}
          <div className="text-[#4A5C73]">By {q.fix.by} · {fmtStamp(q.fix.at)}{q.fix.note ? ` · “${q.fix.note}”` : ''}</div>
        </div>
      ) : null}

      <div className="flex gap-2 justify-end">
        {q.fix ? (
          <>
            <Button variant="ghost" size="sm" onClick={onUndo}>Undo</Button>
            <Button variant="secondary" size="sm" onClick={onResolve}>Change</Button>
          </>
        ) : (
          <Button size="sm" onClick={onResolve}>Resolve</Button>
        )}
      </div>
    </article>
  );
}

function ResolveModal({ q, examId, released, onClose, onSaved }) {
  const [action, setAction] = useState('keep');
  const [answers, setAnswers] = useState([]);
  const [bank, setBank] = useState(true);
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!q) return;
    setAction(q.fix ? q.fix.action : 'keep');
    setAnswers(q.fix?.action === 'answer' ? q.fix.answers : []);
    setBank(q.fix ? q.fix.bank : true);
    setNote(q.fix?.note || '');
    setErr('');
  }, [q]);

  if (!q) return null;
  const objective = !!q.options;
  const choices = [
    ['keep', 'Keep as it is', 'The question and its answer are correct. No scores change.'],
    ...(objective
      ? [
          ['answer', 'Change the correct answer', 'Pick the right option. Tick two options to accept both. Every student is marked again.'],
          ['void', 'Give everyone the mark', 'The question is wrong or unclear. Every student who sat the exam gets this mark.']
        ]
      : [])
  ];
  const toggle = i => {
    setErr('');
    setAnswers(a => (a.includes(i) ? a.filter(x => x !== i) : [...a, i].sort()));
  };

  const save = async () => {
    if (action === 'answer' && !answers.length) return setErr('Choose the correct answer.');
    setBusy(true);
    try {
      const r = await api('POST', `/api/exams/${examId}/questions/${q.id}/fix`, { action, answers, note, updateBank: answers.length === 1 && bank });
      onSaved(r);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={!!q} onClose={onClose} title={`Resolve Q${q.no}`}>
      <div className="flex flex-col gap-4">
        <p className="text-[14px] font-medium">{q.text}</p>
        {released ? (
          <AlertBox kind="warn" title="Results are already released.">
            Students will see their new scores straight away.
          </AlertBox>
        ) : null}

        <fieldset className="flex flex-col gap-2">
          <legend className="text-[13px] font-semibold mb-1">What should happen?</legend>
          {choices.map(([v, t, h]) => (
            <label key={v} className={`flex gap-3 items-start border rounded-lg px-3 py-2.5 cursor-pointer ${action === v ? 'border-sis-blue bg-sis-tint' : 'border-sis-border'}`}>
              <input type="radio" name="fix" className="mt-1" checked={action === v} onChange={() => { setAction(v); setErr(''); }} />
              <span>
                <span className="block text-[14px] font-semibold">{t}</span>
                <span className="block text-[12px] text-[#4A5C73]">{h}</span>
              </span>
            </label>
          ))}
        </fieldset>

        {action === 'answer' ? (
          <div className="flex flex-col gap-2" id="fixAns">
            <span className="text-[13px] font-semibold">Correct answer</span>
            {q.options.map((o, i) => (
              <label key={i} className="flex items-center gap-2.5 text-[14px] cursor-pointer">
                <input type="checkbox" checked={answers.includes(i)} onChange={() => toggle(i)} />
                <strong>{LETTERS[i]}.</strong> {o}
                {i === q.answer ? <span className="text-[12px] text-[#4A5C73]">(current answer)</span> : null}
              </label>
            ))}
            {answers.length === 1 ? (
              <label className="flex items-start gap-2.5 text-[13px] cursor-pointer mt-1">
                <input type="checkbox" className="mt-0.5" checked={bank} onChange={e => setBank(e.target.checked)} />
                <span>Also fix it in the question bank, so future exams use this answer</span>
              </label>
            ) : null}
          </div>
        ) : null}

        <Field label="Note (optional)" id="fixNote" help="e.g. Option C was printed wrongly">
          <input id="fixNote" className={inputCls(false)} value={note} maxLength={300} onChange={e => setNote(e.target.value)} />
        </Field>

        {err ? <p className="text-[13px] text-[#B42318]" role="alert">{err}</p> : null}

        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
        </div>
      </div>
    </Modal>
  );
}

export function ScheduleExamModal({ exam, onClose, onSaved, onToast }) {
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (exam) {
      const d = new Date(Date.now() + 3600000);
      setDate(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
      setTime(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
      setErrs({});
      setBusy(false);
    }
  }, [exam]);

  const submit = async e => {
    e.preventDefault();
    const next = {};
    if (!date) next.sd = 'Choose a date.';
    if (!time) next.st = 'Choose a start time.';
    if (Object.keys(next).length) { setErrs(next); return; }
    setBusy(true);
    try {
      await api('POST', `/api/exams/${exam.id}/schedule`, { date, time });
      await onSaved();
      onToast('Exam scheduled.');
      onClose();
    } catch (err) {
      if (err.field) setErrs({ [err.field]: err.message });
      else onToast(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={!!exam} onClose={onClose} title={exam ? `Schedule "${exam.title}"` : ''}>
      {exam ? (
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <p className="text-[12px] text-[#4A5C73]">
            Students in {exam.cls} will see the exam and its start time.
          </p>
          <Field label="Date" id="sd" error={errs.sd}>
            <input id="sd" type="date" className={inputCls(errs.sd)} value={date} onChange={e => setDate(e.target.value)} />
          </Field>
          <Field label="Start time" id="st" error={errs.st}>
            <input id="st" type="time" className={inputCls(errs.st)} value={time} onChange={e => setTime(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Schedule exam'}</Button>
          </div>
        </form>
      ) : null}
    </Modal>
  );
}

export function ExamRowActions({ x, onMonitor, onSchedule, onOpenNow, onCloseExam, onCancel, onMark }) {
  if (x.status === 'Live') {
    return (
      <div className="flex gap-2 flex-wrap">
        <Button variant="secondary" size="sm" onClick={() => onMonitor(x.id)}>Monitor</Button>
        <Button variant="ghost" size="sm" onClick={() => onCloseExam(x)}>Close</Button>
      </div>
    );
  }
  if (x.status === 'Draft') {
    return (
      <div className="flex gap-2 flex-wrap">
        <Button variant="secondary" size="sm" onClick={() => onSchedule(x)}>Schedule</Button>
        <Button variant="ghost" size="sm" onClick={() => onOpenNow(x)}>Open now</Button>
      </div>
    );
  }
  if (x.status === 'Scheduled') {
    return (
      <div className="flex gap-2 flex-wrap">
        <Button variant="secondary" size="sm" onClick={() => onOpenNow(x)}>Open now</Button>
        <Button variant="dangerSoft" size="sm" onClick={() => onCancel(x)}>Cancel</Button>
      </div>
    );
  }
  return x.released ? (
    <span className="text-[12px] text-[#4A5C73]">Released · {fmtWhen(x.starts)}</span>
  ) : (
    <Button variant="secondary" size="sm" onClick={() => onMark(x.id)}>Mark &amp; release</Button>
  );
}
