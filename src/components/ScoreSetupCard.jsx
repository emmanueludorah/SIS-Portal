import React, { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { AlertBox, Button, Card, inputCls } from './ui';

/* School Admin → Results → Grading setup.
   How each subject's 100 marks are shared: up to 6 CA parts plus the exam. */
const MAX_CA = 6;
const DEFAULT = [
  { key: 'ca1', label: 'CA 1', max: 10 }, { key: 'ca2', label: 'CA 2', max: 10 }, { key: 'test', label: 'Test', max: 20 },
  { key: 'assign', label: 'Assignment', max: 10 }, { key: 'exam', label: 'Exam', max: 50, exam: true }
];
const PRESETS = [
  ['CA 40 + Exam 60', [['CA', 40], ['Exam', 60]]],
  ['CA 30 + Exam 70', [['CA', 30], ['Exam', 70]]],
  ['2 CAs + Exam 60', [['1st CA', 20], ['2nd CA', 20], ['Exam', 60]]],
  ['3 CAs + Exam 70', [['1st CA', 10], ['2nd CA', 10], ['3rd CA', 10], ['Exam', 70]]],
  ['SIS standard', DEFAULT.map(c => [c.label, c.max])]
];
const SEG = ['#0F9DA8', '#2D9CDB', '#7C5CDB', '#E58A00', '#D9467A', '#4C9A2A'];

let tmp = 0;
const asRows = list => list.map(c => ({ ...c, max: String(c.max), id: c.key || 'n' + ++tmp }));

export function ScoreSetupCard({ school, onSaved, onToast }) {
  const saved = school?.settings?.assessment || DEFAULT;
  const [rows, setRows] = useState(() => asRows(saved));
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  const [kept, setKept] = useState(0);
  const savedKey = JSON.stringify(saved);
  useEffect(() => { setRows(asRows(JSON.parse(savedKey))); setErrs({}); }, [savedKey]);

  const ca = rows.filter(r => !r.exam), exam = rows[rows.length - 1];
  const num = v => (/^\d+$/.test(String(v).trim()) ? +v : 0);
  const total = rows.reduce((a, r) => a + num(r.max), 0);
  const caTotal = ca.reduce((a, r) => a + num(r.max), 0);
  const changed = JSON.stringify(rows.map(r => [r.label.trim(), num(r.max)])) !== JSON.stringify(saved.map(c => [c.label, c.max]));
  const set = (i, k, v) => { setRows(rs => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r))); setErrs(e => ({ ...e, ['as_' + (k === 'label' ? 'l' : 'm') + i]: undefined })); };
  const addCa = () => setRows(rs => {
    const left = Math.max(0, 100 - rs.reduce((a, r) => a + num(r.max), 0));
    const n = rs.length; // new CA goes just before the exam
    return [...rs.slice(0, -1), { id: 'n' + ++tmp, key: '', label: `CA ${n}`, max: String(left || 10) }, rs[rs.length - 1]];
  });
  const remove = i => { setRows(rs => rs.filter((_, j) => j !== i)); setErrs({}); };
  const usePreset = p => { setRows(p.map(([label, max], i) => ({ id: 'n' + ++tmp, key: i === p.length - 1 ? 'exam' : '', label, max: String(max), exam: i === p.length - 1 }))); setErrs({}); };

  const save = async () => {
    setBusy(true);
    try {
      const r = await api('PUT', '/api/settings/assessment', { parts: rows.map(x => ({ key: x.key, label: x.label, max: num(x.max) || Number(x.max) })) });
      setErrs({});
      setKept(r.kept || 0);
      await onSaved();
      onToast('Score setup saved.');
    } catch (e) {
      if (e.fields) setErrs(e.fields);
      onToast(e.message);
    } finally { setBusy(false); }
  };

  return (
    <Card title="Score setup">
      <p className="text-[13px] text-[#4A5C73] -mt-1">
        Choose how each subject&rsquo;s 100 marks are shared between CA and the exam. Add a CA for each test, assignment or project you give.
      </p>

      <div className="flex flex-wrap gap-2" aria-label="Quick setups">
        {PRESETS.map(([name, p]) => (
          <button key={name} type="button" onClick={() => usePreset(p)}
            className="px-3 py-1.5 rounded-full border border-[#CBD7E1] bg-white text-[12.5px] font-semibold text-sis-navy hover:border-sis-blue hover:bg-sis-tint cursor-pointer">
            {name}
          </button>
        ))}
      </div>

      {/* share of the 100 marks */}
      <div className="flex flex-col gap-1.5">
        <div className="flex h-3 rounded-full overflow-hidden bg-[#E9EEF3]" aria-hidden="true">
          {rows.map((r, i) => num(r.max) > 0 ? (
            <span key={r.id} title={`${r.label} ${num(r.max)}`} className="h-full transition-all" style={{ width: `${Math.min(num(r.max), 100)}%`, background: r.exam ? '#0B2545' : SEG[i % SEG.length], marginRight: i < rows.length - 1 ? 2 : 0 }} />
          ) : null)}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-[#4A5C73]">
          {rows.map((r, i) => (
            <span key={r.id} className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full" style={{ background: r.exam ? '#0B2545' : SEG[i % SEG.length] }} />
              {r.label || '—'} <b className="text-sis-navy">{num(r.max)}</b>
            </span>
          ))}
        </div>
      </div>

      <div className="flex flex-col divide-y divide-sis-border border border-sis-border rounded-xl">
        {rows.map((r, i) => {
          const le = errs['as_l' + i], me = errs['as_m' + i];
          return (
            <div key={r.id} className={`grid grid-cols-[auto_1fr_110px_40px] max-sm:grid-cols-[auto_1fr_84px_36px] gap-3 items-start px-4 py-3 max-sm:px-3 ${r.exam ? 'bg-sis-zebra rounded-b-xl' : ''}`}>
              <span className="mt-3 w-6 h-6 rounded-full text-[11px] font-bold text-white flex items-center justify-center" style={{ background: r.exam ? '#0B2545' : SEG[i % SEG.length] }}>
                {r.exam ? 'E' : i + 1}
              </span>
              <div className="flex flex-col gap-1 min-w-0">
                <input aria-label={r.exam ? 'Exam name' : `Name of CA ${i + 1}`} maxLength={20} className={inputCls(le)} value={r.label}
                  onChange={e => set(i, 'label', e.target.value)} placeholder={r.exam ? 'Exam' : 'e.g. 1st Test'} />
                {le ? <span className="text-[12px] text-[#B91C1C] font-medium">{le}</span> : <span className="text-[11.5px] text-[#4A5C73]">{r.exam ? 'Exam (always last)' : 'Counts towards CA'}</span>}
              </div>
              <div className="flex flex-col gap-1">
                <input type="number" inputMode="numeric" min={1} max={100} aria-label={`Marks for ${r.label || 'this part'}`} className={`${inputCls(me)} text-center`}
                  value={r.max} onChange={e => set(i, 'max', e.target.value)} />
                {me ? <span className="text-[12px] text-[#B91C1C] font-medium">{me}</span> : <span className="text-[11.5px] text-[#4A5C73] text-center">marks</span>}
              </div>
              {!r.exam && ca.length > 1 ? (
                <button type="button" onClick={() => remove(i)} aria-label={`Remove ${r.label || 'this CA'}`}
                  className="mt-1.5 w-9 h-9 rounded-full flex items-center justify-center text-[#B91C1C] hover:bg-sis-danger-tint cursor-pointer">
                  <Trash2 size={17} />
                </button>
              ) : <span />}
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="secondary" size="sm" onClick={addCa} disabled={ca.length >= MAX_CA}>
          <Plus size={16} /> {ca.length >= MAX_CA ? `Up to ${MAX_CA} CAs` : 'Add a CA'}
        </Button>
        <div className={`px-3.5 py-2 rounded-full text-[13px] font-bold ${total === 100 ? 'bg-[#DCFCE7] text-[#166534]' : 'bg-sis-danger-tint text-[#B91C1C]'}`} role="status">
          Total {total} / 100
          {total < 100 ? ` · add ${100 - total} more` : total > 100 ? ` · remove ${total - 100}` : ''}
        </div>
      </div>

      <p className="text-[12.5px] text-[#4A5C73]">
        Report cards show <b className="text-sis-navy">CA /{caTotal}</b> and <b className="text-sis-navy">{exam?.label || 'Exam'} /{num(exam?.max)}</b>. Teachers enter each part on their score sheets.
        New settings apply to score sheets with no marks yet; sheets that already have marks keep the setup they were marked with.
      </p>

      {kept ? (
        <AlertBox kind="info" title={`${kept} score sheet${kept === 1 ? '' : 's'} kept the old setup`}>
          They already had marks this term. New score sheets, and sheets with no marks yet, use the new setup.
        </AlertBox>
      ) : null}

      <div className="flex gap-3 flex-wrap">
        <Button onClick={save} disabled={busy || total !== 100 || !changed}>{busy ? 'Saving…' : 'Save score setup'}</Button>
        {changed ? <Button variant="ghost" onClick={() => { setRows(asRows(saved)); setErrs({}); }}>Undo changes</Button> : null}
      </div>
    </Card>
  );
}
