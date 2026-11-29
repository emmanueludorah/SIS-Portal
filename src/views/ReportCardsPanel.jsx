import React, { useEffect, useMemo, useState } from 'react';
import { api, downloadCsv, enc } from '../lib/api';
import { ordinal } from '../lib/format';
import { Button, Card, Chip, DataTable, EmptyBox, Field, Modal, PageHead, Skeleton, inputCls } from '../components/ui';
import { ReportCardSheet, downloadReportCardHtml } from '../components/ReportCardSheet';
import { studentsByIds } from '../lib/useStudents';

const fmt = n => (n == null ? '—' : Number.isInteger(n) ? String(n) : Number(n).toFixed(1));

/*
 * Report cards for one class and term: positions, averages, comments, preview, download and print-all.
 * role="admin": any class, both comments.  role="teacher": only form classes, form teacher comment only.
 */
export function ReportCardsPanel({ data, role = 'admin', onToast, withHeader = false }) {
  const terms = data.resultTerms || [];
  const [term, setTerm] = useState(terms[0] || '');
  const [classes, setClasses] = useState(null);
  const [cls, setCls] = useState('');
  const [rows, setRows] = useState(null);
  const [loading, setLoading] = useState(false);
  const [edits, setEdits] = useState({});
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState(null);
  const [printAll, setPrintAll] = useState(false);
  const isAdmin = role === 'admin';

  useEffect(() => {
    if (!term) { setClasses([]); return; }
    let off = false;
    setClasses(null);
    api('GET', `/api/reportcards/classes?term=${enc(term)}`)
      .then(r => { if (off) return; setClasses(r.classes); setCls(c => (r.classes.includes(c) ? c : r.classes[0] || '')); })
      .catch(e => { if (!off) { setClasses([]); onToast(e.message); } });
    return () => { off = true; };
  }, [term]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = async () => {
    if (!term || !cls) { setRows([]); return; }
    setLoading(true);
    try {
      const r = await api('GET', `/api/reportcards?term=${enc(term)}&cls=${enc(cls)}`);
      setRows(r.students);
      setEdits({});
    } catch (e) {
      onToast(e.message);
      setRows([]);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, [term, cls]); // eslint-disable-line react-hooks/exhaustive-deps

  const val = (s, k) => (edits[s.id] && edits[s.id][k] !== undefined ? edits[s.id][k] : s.comments[k]);
  const setVal = (id, k, v) => setEdits(e => ({ ...e, [id]: { ...(e[id] || {}), [k]: v } }));
  const dirty = Object.keys(edits).length > 0;
  const withEdits = s => ({ ...s, comments: { teacher: val(s, 'teacher'), principal: val(s, 'principal') } });
  // Photo and details for each student on the list (school admins load them from the server)
  const [roster, setRoster] = useState({});
  const idsKey = (rows || []).map(r => r.id).join(',');
  useEffect(() => {
    if (data.students || !idsKey) return undefined;
    let off = false;
    studentsByIds(idsKey.split(','))
      .then(list => { if (!off) setRoster(Object.fromEntries(list.map(x => [x.id, x]))); })
      .catch(() => { /* the report still shows names without photos */ });
    return () => { off = true; };
  }, [idsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const studentOf = s => roster[s.id] || (data.students || []).find(x => x.id === s.id) || { id: s.id, name: s.name, cls };
  const hasCum = rows && rows.some(s => s.cum);
  const top = useMemo(() => (rows && rows.length ? rows.filter(s => s.pos === 1).map(s => s.name).join(', ') : ''), [rows]);
  const early = !!(rows && rows.length && rows[0].early); // Creche / Nursery / KG: skill ratings, no positions

  const fillSuggestions = () => {
    const next = { ...edits };
    rows.forEach(s => {
      const cur = next[s.id] || {};
      if (!val(s, 'teacher')) cur.teacher = s.suggested.teacher;
      if (isAdmin && !val(s, 'principal')) cur.principal = s.suggested.principal;
      if (Object.keys(cur).length) next[s.id] = cur;
    });
    setEdits(next);
    onToast('Suggested comments added to empty boxes. Review them, then save.');
  };

  const save = async () => {
    setSaving(true);
    try {
      const comments = Object.entries(edits).map(([id, c]) => ({ id, ...c }));
      const r = await api('PUT', '/api/reportcards/comments', { term, cls, comments });
      await load();
      onToast(`Comments saved for ${r.n} student${r.n === 1 ? '' : 's'}.`);
    } catch (e) {
      onToast(e.message);
    } finally {
      setSaving(false);
    }
  };

  const header = withHeader ? (
    <PageHead title="Report comments" sub="Write the form teacher's comment for each student in your class" />
  ) : null;

  if (!terms.length) {
    return (
      <>
        {header}
        <Card><EmptyBox title="No published results yet" msg={isAdmin ? 'Approve and publish results in the Approval queue first.' : 'Comments open once the School Admin publishes results for your class.'} /></Card>
      </>
    );
  }

  return (
    <>
      {header}
      <Card>
        <div className="flex gap-4 flex-wrap items-end">
          <div className="min-w-50">
            <Field label="Term" id="rct">
              <select id="rct" className={inputCls(false)} value={term} onChange={e => setTerm(e.target.value)}>
                {terms.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </Field>
          </div>
          <div className="min-w-50">
            <Field label="Class" id="rcc">
              <select id="rcc" className={inputCls(false)} value={cls} onChange={e => setCls(e.target.value)} disabled={!classes || !classes.length}>
                {classes && classes.length ? classes.map(c => <option key={c} value={c}>{c}</option>) : <option value="">{classes ? 'No classes' : 'Loading…'}</option>}
              </select>
            </Field>
          </div>
          {rows && rows.length ? (
            <div className="flex gap-2 flex-wrap ml-auto">
              <Button variant="secondary" onClick={fillSuggestions}>Suggest comments</Button>
              <Button onClick={save} disabled={!dirty || saving}>{saving ? 'Saving…' : 'Save comments'}</Button>
            </div>
          ) : null}
        </div>

        {classes && !classes.length ? (
          <EmptyBox
            title={`No published results in ${term}`}
            msg={isAdmin ? 'Publish results for a class in the Approval queue.' : 'There are no published results for your form class in this term yet.'}
          />
        ) : loading || !rows ? (
          <Skeleton rows={5} />
        ) : !rows.length ? (
          <EmptyBox title={`No published results for ${cls}`} />
        ) : (
          <>
            <div className="flex justify-between items-center flex-wrap gap-3">
              <p className="text-[13px] text-[#4A5C73]">
                {early ? (
                  <>{rows.length} {rows.length === 1 ? 'child' : 'children'} · Early years report: skill ratings, no positions</>
                ) : (
                  <>
                    {rows.length} students · Class average <strong className="text-[#0B2545]">{fmt(rows[0].classAvg)}%</strong>
                    {top ? <> · Top: <strong className="text-[#0B2545]">{top}</strong></> : null}
                  </>
                )}
              </p>
              <div className="flex gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => downloadCsv(
                    `results-${cls}-${term}.csv`,
                    early
                      ? [['Admission No', 'Name', 'Achieved', 'Developing', 'Emerging', 'Form teacher comment', 'Principal comment']].concat(
                        rows.map(s => [s.id, s.name, s.counts.Achieved, s.counts.Developing, s.counts.Emerging, val(s, 'teacher'), val(s, 'principal')]))
                      : [['Position', 'Admission No', 'Name', 'Total', 'Average (%)', 'Grade', ...(hasCum ? ['Cumulative average (%)', 'Cumulative position'] : []), 'Form teacher comment', 'Principal comment']].concat(
                      rows.map(s => [ordinal(s.pos), s.id, s.name, s.total, s.avg, s.grade, ...(hasCum ? [s.cum?.avg ?? '', s.cum ? ordinal(s.cum.pos) : ''] : []), val(s, 'teacher'), val(s, 'principal')])
                      )
                  )}
                >
                  Export CSV
                </Button>
                <Button variant="secondary" size="sm" onClick={() => setPrintAll(true)}>Print all report cards</Button>
              </div>
            </div>
            <DataTable
              heads={early ? ['Child', { label: 'Achieved', num: true }, 'Form teacher comment', 'Principal comment', ''] : [
                { label: 'Pos.', num: true }, 'Student', { label: 'Average', num: true }, { label: 'Grade', num: true },
                ...(hasCum ? [{ label: 'Cumulative', num: true }] : []),
                'Form teacher comment', 'Principal comment', ''
              ]}
            >
              {rows.map(s => (
                <tr key={s.id}>
                  {early ? (
                    <>
                      <td><strong>{s.name}</strong><div className="text-[12px] text-[#4A5C73]">{s.id}</div></td>
                      <td className="text-center whitespace-nowrap"><strong>{s.counts.Achieved}</strong> of {s.subjects}</td>
                    </>
                  ) : (
                    <>
                      <td className="text-center"><strong>{ordinal(s.pos)}</strong></td>
                      <td><strong>{s.name}</strong><div className="text-[12px] text-[#4A5C73]">{s.id}</div></td>
                      <td className="text-center">{fmt(s.avg)}%</td>
                      <td className="text-center"><Chip label={s.grade} kindOverride={s.grade === 'A' ? 'Published' : s.grade === 'F' ? 'Failed' : 'Info'} /></td>
                      {hasCum ? <td className="text-center">{s.cum ? <>{fmt(s.cum.avg)}%<div className="text-[11px] text-[#4A5C73]">{ordinal(s.cum.pos)}</div></> : '—'}</td> : null}
                    </>
                  )}
                  <td className="min-w-55">
                    <input aria-label={`Form teacher comment for ${s.name}`} className={inputCls(false)} maxLength={500} value={val(s, 'teacher')} placeholder={s.suggested.teacher} onChange={e => setVal(s.id, 'teacher', e.target.value)} />
                  </td>
                  <td className="min-w-55">
                    {isAdmin ? (
                      <input aria-label={`Principal comment for ${s.name}`} className={inputCls(false)} maxLength={500} value={val(s, 'principal')} placeholder={s.suggested.principal} onChange={e => setVal(s.id, 'principal', e.target.value)} />
                    ) : (
                      <span className="text-[13px] text-[#4A5C73]">{s.comments.principal || '—'}</span>
                    )}
                  </td>
                  <td><Button variant="secondary" size="sm" onClick={() => setPreview(s)}>Preview</Button></td>
                </tr>
              ))}
            </DataTable>
            {dirty ? <p className="text-[13px] text-[#8A5300]">You have unsaved comments.</p> : null}
          </>
        )}
      </Card>

      <Modal open={!!preview} onClose={() => setPreview(null)} maxWidth="max-w-240" title={preview ? `Report card · ${preview.name}` : ''}>
        {preview ? (
          <>
            <ReportCardSheet school={data.school} student={studentOf(preview)} cls={cls} term={term} report={withEdits(preview)} />
            <div className="flex justify-end gap-3 flex-wrap no-print">
              <Button variant="secondary" onClick={() => setPreview(null)}>Close</Button>
              <Button variant="secondary" onClick={() => downloadReportCardHtml({ school: data.school, student: studentOf(preview), cls, term, report: withEdits(preview) })}>Download</Button>
              <Button onClick={() => window.print()}>Print / Save PDF</Button>
            </div>
          </>
        ) : null}
      </Modal>

      <Modal open={printAll} onClose={() => setPrintAll(false)} maxWidth="max-w-240" title={`All report cards · ${cls} · ${term}`}>
        {printAll && rows ? (
          <>
            <div className="flex justify-between items-center gap-3 flex-wrap no-print">
              <p className="text-[13px] text-[#4A5C73]">{rows.length} report cards, one per page. Choose “Save as PDF” in the print dialog to make a PDF.</p>
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => setPrintAll(false)}>Close</Button>
                <Button onClick={() => window.print()}>Print all / Save PDF</Button>
              </div>
            </div>
            <div className="flex flex-col gap-6">
              {rows.map(s => (
                <div key={s.id} className="sis-page-break">
                  <ReportCardSheet school={data.school} student={studentOf(s)} cls={cls} term={term} report={withEdits(s)} />
                </div>
              ))}
            </div>
          </>
        ) : null}
      </Modal>
    </>
  );
}
