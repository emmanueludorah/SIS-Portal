import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api';
import { plural } from '../lib/format';
import { AlertBox, Button, Card, Chip, ConfirmModal, DataTable, EmptyBox, Field, PageHead, Skeleton, StatCard, inputCls } from '../components/ui';

const GRADUATE = '__graduate__';
const DECISIONS = [['promote', 'Promote'], ['repeat', 'Repeat'], ['graduate', 'Graduate'], ['withdraw', 'Withdraw']];

export function PromotionView({ onReload, onToast }) {
  const [d, setD] = useState(null);
  const [pass, setPass] = useState(40);
  const [targets, setTargets] = useState({});
  const [decisions, setDecisions] = useState({});
  const [filter, setFilter] = useState('All classes');
  const [start, setStart] = useState('');
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = async (p = pass) => {
    try {
      const r = await api('GET', `/api/promotion?pass=${p}`);
      setD(r);
      setTargets(t => { const n = {}; r.classes.forEach(c => { n[c.name] = t[c.name] !== undefined ? t[c.name] : c.target || c.name; }); return n; });
    } catch (e) {
      onToast(e.message);
    }
  };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const decisionOf = s => decisions[s.id] || 'promote';
  const outcome = s => {
    const dcs = decisionOf(s);
    if (dcs !== 'promote') return dcs;
    return targets[s.cls] === GRADUATE ? 'graduate' : targets[s.cls] === s.cls ? 'repeat' : 'promote';
  };
  const counts = useMemo(() => {
    const c = { promote: 0, repeat: 0, graduate: 0, withdraw: 0 };
    (d?.students || []).forEach(s => { c[outcome(s)]++; });
    return c;
  }, [d, decisions, targets]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!d) return (<><PageHead title="Promotion" sub="End of session" /><Card><Skeleton rows={6} /></Card></>);

  const options = cls => {
    const list = [...new Set([...(d.existingClasses || []), d.classes.find(c => c.name === cls)?.target].filter(x => x && x !== GRADUATE))];
    return list.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  };
  const shown = d.students.filter(s => filter === 'All classes' || s.cls === filter);
  const belowPass = d.students.filter(s => s.recommend === 'repeat');

  const run = async () => {
    setBusy(true);
    try {
      const r = await api('POST', '/api/promotion', { classTargets: targets, decisions, nextSessionStart: start || null });
      setConfirm(null);
      await onReload();
      await load();
      onToast(`Done: ${r.promoted} promoted, ${r.repeated} repeating, ${r.graduated} graduated. ${r.nextSession} Term 1 is now active.`);
    } catch (e) {
      onToast(e.message);
    } finally {
      setBusy(false);
    }
  };
  const undo = async () => {
    setBusy(true);
    try {
      const r = await api('POST', '/api/promotion/undo');
      setConfirm(null);
      setDecisions({});
      await onReload();
      await load();
      onToast(`Promotion for ${r.session} undone. ${plural(r.students, 'student')} moved back.`);
    } catch (e) {
      onToast(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHead title="Promotion" sub={`End of session · ${d.session} → ${d.nextSession}`} />

      {d.undoable ? (
        <AlertBox kind="info" title={`Promotion for ${d.undoable} is complete`}>
          <div className="flex flex-wrap items-center gap-3 justify-between">
            <span>{d.session} is now the active session. Made a mistake? You can undo the promotion until results or invoices are created for {d.session}.</span>
            <Button variant="secondary" size="sm" onClick={() => setConfirm({ title: `Undo promotion for ${d.undoable}?`, msg: 'Every student goes back to their previous class and status, and the new session terms are removed.', label: 'Undo promotion', tone: 'danger', run: undo })}>
              Undo promotion
            </Button>
          </div>
        </AlertBox>
      ) : null}

      {d.done || d.undoable ? null : !d.students.length ? (
        <Card><EmptyBox title="No active students" msg="Register or import students first." /></Card>
      ) : (
        <>
          {!d.isLastTerm ? (
            <AlertBox kind="warn" title={`The active term is ${d.activeTerm || 'not set'}`}>
              Promotion is normally done at the end of the last term, after its results are published. Promoting now closes {d.session} and starts {d.nextSession}.
            </AlertBox>
          ) : null}

          <div className="grid grid-cols-4 max-md:grid-cols-2 gap-4">
            <StatCard label="Promote" value={counts.promote} sub="Move up a class" />
            <StatCard label="Repeat" value={counts.repeat} sub="Stay in the same class" />
            <StatCard label="Graduate" value={counts.graduate} sub="Leave the school" />
            <StatCard label="Withdraw" value={counts.withdraw} sub="Leaving early" />
          </div>

          <Card title="1. Where each class goes">
            <p className="text-[13px] text-[#4A5C73]">SIS suggests the next class. Change any of them. Classes that don't exist yet are created automatically.</p>
            <DataTable heads={['Current class', { label: 'Students', num: true }, 'Next session class']}>
              {d.classes.map(c => (
                <tr key={c.name}>
                  <td><strong>{c.name}</strong></td>
                  <td className="text-center">{c.students}</td>
                  <td className="min-w-60">
                    <select aria-label={`Next class for ${c.name}`} className={inputCls(false)} value={targets[c.name] ?? ''} onChange={e => setTargets(t => ({ ...t, [c.name]: e.target.value }))}>
                      {options(c.name).map(o => (
                        <option key={o} value={o}>{o === c.name ? `${o} (stay)` : d.existingClasses.includes(o) ? o : `${o} (new class)`}</option>
                      ))}
                      <option value={GRADUATE}>Graduate (leave school)</option>
                    </select>
                  </td>
                </tr>
              ))}
            </DataTable>
          </Card>

          <Card
            title="2. Students who should not move up"
            action={
              belowPass.length ? (
                <Button variant="secondary" size="sm" onClick={() => setDecisions(x => { const n = { ...x }; belowPass.forEach(s => { n[s.id] = 'repeat'; }); return n; })}>
                  Mark {plural(belowPass.length, 'student')} below {d.passMark}% to repeat
                </Button>
              ) : null
            }
          >
            <div className="flex gap-4 flex-wrap items-end">
              <Field label="Pass mark for the session (%)" id="pm" help="Session average below this is flagged">
                <input id="pm" type="number" min="0" max="100" className={inputCls(false)} value={pass} onChange={e => setPass(e.target.value)} onBlur={() => load(pass)} />
              </Field>
              <Field label="Show" id="pf">
                <select id="pf" className={inputCls(false)} value={filter} onChange={e => setFilter(e.target.value)}>
                  {['All classes', ...d.classes.map(c => c.name)].map(o => <option key={o}>{o}</option>)}
                </select>
              </Field>
            </div>
            <div className="max-h-120 overflow-y-auto">
              <DataTable heads={['Student', 'Class', { label: 'Session avg', num: true }, 'Suggestion', 'Decision', 'Next class']}>
                {shown.map(s => {
                  const o = outcome(s);
                  return (
                    <tr key={s.id}>
                      <td><strong>{s.name}</strong><div className="text-[12px] text-[#4A5C73]">{s.id}</div></td>
                      <td>{s.cls}</td>
                      <td className="text-center">{s.avg == null ? '—' : `${s.avg}%`}</td>
                      <td>{s.avg == null ? <span className="text-[12px] text-[#4A5C73]">No results</span> : <Chip label={s.recommend === 'repeat' ? 'Repeat' : 'Promote'} />}</td>
                      <td className="min-w-36">
                        <select aria-label={`Decision for ${s.name}`} className={inputCls(false)} value={decisionOf(s)} onChange={e => setDecisions(x => ({ ...x, [s.id]: e.target.value }))}>
                          {DECISIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                        </select>
                      </td>
                      <td>{o === 'graduate' ? 'Graduates' : o === 'withdraw' ? 'Leaves' : o === 'repeat' ? s.cls : targets[s.cls]}</td>
                    </tr>
                  );
                })}
              </DataTable>
            </div>
          </Card>

          <Card title="3. Start the new session">
            <div className="flex gap-4 flex-wrap items-end">
              <Field label={`${d.nextSession} Term 1 starts on (optional)`} id="ns">
                <input id="ns" type="date" className={inputCls(false)} value={start} onChange={e => setStart(e.target.value)} />
              </Field>
              <Button
                onClick={() => setConfirm({
                  title: `Promote students and start ${d.nextSession}?`,
                  msg: `${counts.promote} promoted, ${counts.repeat} repeating, ${counts.graduate} graduating, ${counts.withdraw} withdrawn. ${d.session} will be closed and ${d.nextSession} Term 1 becomes the active term. You can undo this until new results or invoices are created.`,
                  label: 'Promote students',
                  run
                })}
              >
                Promote students
              </Button>
            </div>
            <p className="text-[13px] text-[#4A5C73]">Graduated and withdrawn students keep their records and results, but their ID cards are deactivated and they are no longer billed.</p>
          </Card>
        </>
      )}

      <ConfirmModal open={!!confirm} {...(confirm || {})} busy={busy} onCancel={() => setConfirm(null)} onConfirm={confirm?.run} />
    </>
  );
}
