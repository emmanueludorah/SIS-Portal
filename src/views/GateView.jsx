import React, { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { fmtDate, fmtHM, fmtTime, initials, plural } from '../lib/format';
import { AlertBox, Button, Card, Chip, Field, Modal, PageHead, inputCls } from '../components/ui';

export function GateView({ data, onReload, onSignOut, onToast, embedded = false, onOpenPickup }) {
  const [mode, setMode] = useState('Arrival');
  const [view, setView] = useState({ type: 'ready' }); // ready | success | dup | invalid | network
  const [cardInput, setCardInput] = useState('');
  const [clock, setClock] = useState(() => new Date());
  const [camOn, setCamOn] = useState(false);
  const [manualStep, setManualStep] = useState(0); // 0=closed, 1=form, 2=confirm
  const [manualSearch, setManualSearch] = useState('');
  const [manualVals, setManualVals] = useState({ sid: '', type: 'Arrival', reason: 'Forgotten card' });

  const inputRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const lastScanRef = useRef({ code: '', manual: null });

  const stopCam = () => {
    setCamOn(false);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    const id = setInterval(() => setClock(new Date()), 1000);
    return () => {
      clearInterval(id);
      stopCam();
    };
  }, []);

  // A gate phone or tablet stays open all day: refresh every minute so new gate-window times
  // (changed in Settings on another device) and today's counts show without reloading the page
  useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === 'visible') onReload().catch(() => {}); }, 60000);
    return () => clearInterval(id);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (view.type === 'ready' && !manualStep) {
      inputRef.current?.focus();
    }
    if (view.type === 'success') {
      const t = setInterval(() => {
        setView(prev => {
          if (prev.type !== 'success') return prev;
          if (prev.left <= 1) return { type: 'ready' };
          return { ...prev, left: prev.left - 1 };
        });
      }, 1000);
      return () => clearInterval(t);
    }
    if (view.type === 'dup' || view.type === 'invalid') {
      const t = setTimeout(() => setView({ type: 'ready' }), 9000);
      return () => clearTimeout(t);
    }
  }, [view.type, manualStep]);

  const runScan = async (code, manual) => {
    const clean = String(code || '').trim();
    if (!manual && !clean) return;
    lastScanRef.current = { code: clean, manual: manual || null };
    try {
      const payload = manual
        ? { mode, studentId: manual.studentId, manual: { reason: manual.reason } }
        : { mode, code: clean };
      const r = await api('POST', '/api/gate/scan', payload);
      if (r.type === 'success') {
        setView({
          type: 'success',
          s: r.student,
          mode: r.mode,
          status: r.status,
          at: new Date(r.at),
          left: 5,
          notified: r.notified
        });
        onReload().catch(() => {});
      } else if (r.type === 'dup') {
        setView({ type: 'dup', s: r.student, mode: r.mode, time: fmtHM(r.time) });
      } else {
        setView({ type: 'invalid', reason: r.reason, code: r.code, pickup: !!r.pickup });
      }
    } catch (e) {
      if (e.status === 401) return;
      if (e.network) setView({ type: 'network' });
      else onToast(e.message);
    }
  };

  useEffect(() => {
    if (!camOn || !streamRef.current || !videoRef.current) return;
    const v = videoRef.current;
    v.srcObject = streamRef.current;
    v.play().catch(() => {});
    if (!('BarcodeDetector' in window)) return;
    const det = new window.BarcodeDetector({ formats: ['qr_code'] });
    const id = setInterval(async () => {
      if (view.type !== 'ready' || v.readyState < 2) return;
      try {
        const codes = await det.detect(v);
        if (codes.length && codes[0].rawValue) runScan(codes[0].rawValue);
      } catch { }
    }, 500);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camOn, view.type, mode]);

  const startCam = async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      onToast('Camera access is not available in this browser.');
      return;
    }
    try {
      streamRef.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      setCamOn(true);
      if (!('BarcodeDetector' in window)) {
        onToast('Camera preview started. Use a USB QR scanner or type the card ID below.', 'info');
      }
    } catch (e) {
      onToast('Could not open camera: ' + (e.message || 'permission denied'));
      stopCam();
    }
  };

  // Gate accounts already have the active students; school admins search the server (fast for big schools)
  const localStudents = Array.isArray(data.students) ? data.students.filter(s => !s.status || s.status === 'Active') : null;
  const [remoteStudents, setRemoteStudents] = useState([]);
  const [remoteSeen, setRemoteSeen] = useState({});
  const useRemote = !localStudents;
  useEffect(() => {
    if (!useRemote || manualStep !== 1) return undefined;
    let off = false;
    const t = setTimeout(async () => {
      try {
        const r = await api('GET', `/api/students/search?q=${encodeURIComponent(manualSearch.trim())}`);
        if (off) return;
        setRemoteStudents(r.rows);
        setRemoteSeen(m => { const n = { ...m }; r.rows.forEach(x => { n[x.id] = x; }); return n; });
        setManualVals(v => ({ ...v, sid: r.rows.some(x => x.id === v.sid) ? v.sid : r.rows[0]?.id || '' }));
      } catch (e) { if (!off) onToast(e.message); }
    }, manualSearch ? 250 : 0);
    return () => { off = true; clearTimeout(t); };
  }, [manualSearch, manualStep, useRemote]); // eslint-disable-line react-hooks/exhaustive-deps
  const activeStudents = localStudents || remoteStudents;

  const openManual = () => {
    if (localStudents && !localStudents.length) { onToast('No active students found.', 'info'); return; }
    setManualSearch('');
    setManualVals({ sid: localStudents ? localStudents[0].id : '', type: mode, reason: 'Forgotten card' });
    setManualStep(1);
  };

  const cfg = data.school.settings;
  const counts = data.counts || { arr: 0, dep: 0 };
  const manualQuery = manualSearch.trim().toLowerCase();
  const filteredManualStudents = useRemote ? remoteStudents : manualQuery
    ? activeStudents.filter(s =>
        [s.name, s.id, s.cls, s.code].some(v => String(v || '').toLowerCase().includes(manualQuery))
      )
    : activeStudents;
  const manualStu = activeStudents.find(s => s.id === manualVals.sid) || remoteSeen[manualVals.sid];

  return (
    <div className={embedded ? 'flex flex-col gap-4' : 'p-6 max-md:p-3 flex flex-col gap-4 max-w-300 mx-auto'}>
      {embedded ? (
        <PageHead
          title="Gate scanner"
          sub={`${fmtDate(clock)} · ${fmtTime(clock)}`}
          actions={
            <Chip
              label={view.type === 'network' ? 'Offline' : 'Scanner ready'}
              kindOverride={view.type === 'network' ? 'Failed' : 'Present'}
            />
          }
        />
      ) : (
        <div className="bg-sis-navy text-white rounded-2xl px-6 py-5 flex justify-between items-center gap-4 flex-wrap">
          <div>
            <h1 className="text-[28px] max-md:text-[22px] font-bold tracking-[-0.01em] text-white m-0">
              {data.school.name}
            </h1>
            <p className="text-[12px] text-white/85 m-0">Main gate · {data.me.name}</p>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <Button variant="danger" size="sm" onClick={onSignOut}>Sign out</Button>
            <Chip
              label={view.type === 'network' ? 'Offline' : 'Scanner ready'}
              kindOverride={view.type === 'network' ? 'Failed' : 'Present'}
            />
            <div className="text-right">
              <div className="text-[28px] max-md:text-[22px] font-bold leading-8">{fmtTime(clock)}</div>
              <div className="text-[12px] text-white/85">{fmtDate(clock)}</div>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3" role="group" aria-label="Scan mode">
        {['Arrival', 'Departure'].map(m => {
          const pressed = mode === m;
          return (
            <button
              key={m}
              type="button"
              aria-pressed={pressed}
              onClick={() => setMode(m)}
              className={`p-5 max-md:p-3.5 text-[20px] max-md:text-[15px] font-bold rounded-xl border-2 transition-colors ${
                pressed
                  ? 'bg-sis-blue border-sis-blue text-white'
                  : 'bg-white border-[#C5CDD6] text-[#4A5C73] hover:bg-[#F0F3F8]'
              }`}
            >
              {m === 'Arrival' ? 'ARRIVAL / ENTRANCE' : 'DEPARTURE / EXIT'}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-[1fr_340px] max-lg:grid-cols-1 gap-4">
        <section
          aria-live="polite"
          className="bg-white border border-sis-border rounded-xl p-6 max-md:p-4 min-h-120 max-md:min-h-95 flex flex-col items-center justify-center text-center gap-4 shadow-[0_1px_3px_rgba(11,37,69,0.07)]"
        >
          {view.type === 'ready' ? (
            <>
              {camOn ? (
                <div className="w-[min(520px,100%)] h-75 max-md:h-55 rounded-xl overflow-hidden bg-black relative">
                  <video ref={videoRef} muted playsInline className="w-full h-full object-cover" />
                </div>
              ) : (
                <div
                  role="img"
                  aria-label="Camera view"
                  className="w-[min(520px,100%)] h-75 max-md:h-55 bg-[#E1E7EF] rounded-xl relative flex items-center justify-center text-[#4A5C73] font-medium"
                >
                  <span aria-hidden="true" className="absolute top-4 left-4 w-14 h-14 border-t-4 border-l-4 border-sis-blue" />
                  <span aria-hidden="true" className="absolute bottom-4 right-4 w-14 h-14 border-b-4 border-r-4 border-sis-blue" />
                  Camera view with scan frame
                </div>
              )}
              <div className="text-[32px] max-md:text-[24px] leading-10 font-bold">Scan student ID</div>
              <p className="text-[#4A5C73]">Hold the QR code inside the frame or scan with a USB reader</p>
              <form
                onSubmit={e => {
                  e.preventDefault();
                  if (cardInput.trim()) {
                    const v = cardInput;
                    setCardInput('');
                    runScan(v);
                  }
                }}
                className="flex gap-2 w-[min(380px,100%)] items-end"
              >
                <div className="flex-1 text-left">
                  <Field label="Card ID (QR scanners type here)" id="card">
                    <input
                      ref={inputRef}
                      id="card"
                      placeholder="e.g. SIS/24/001"
                      autoComplete="off"
                      className={inputCls(false)}
                      value={cardInput}
                      onChange={e => setCardInput(e.target.value)}
                    />
                  </Field>
                </div>
                <Button type="submit">Scan</Button>
              </form>
              <div>
                {camOn ? (
                  <Button variant="secondary" size="sm" onClick={stopCam}>Stop camera</Button>
                ) : (
                  <Button variant="secondary" size="sm" onClick={startCam}>Use camera</Button>
                )}
              </div>
            </>
          ) : view.type === 'success' ? (
            <>
              <div className="flex gap-6 items-center text-left flex-wrap justify-center">
                <div className="w-45 h-55 rounded-lg bg-sis-tint text-[#0B2545] font-bold flex items-center justify-center flex-none">
                  {initials(view.s.name)}
                </div>
                <div>
                  <div className="text-[32px] max-md:text-[24px] leading-10 font-bold">{view.s.name}</div>
                  <p className="text-[#4A5C73]">{view.s.id} · {view.s.cls}</p>
                  <div className="flex gap-3 my-3">
                    <Chip label={view.mode} big />
                    <Chip label={view.status} big />
                  </div>
                  <p><strong>{fmtDate(view.at).replace(/^\w+, /, '')} · {fmtTime(view.at)}</strong></p>
                </div>
              </div>
              <AlertBox kind="ok" title="Attendance saved.">
                {view.notified ? 'Guardian notification queued.' : 'Guardian notifications are turned off for this event.'}
              </AlertBox>
              <p className="text-[#4A5C73]">Returning to scan in {plural(view.left, 'second')}</p>
              <div className="h-1.5 bg-[#E1E7EF] rounded overflow-hidden w-65" aria-hidden="true">
                <div className="h-full bg-sis-blue transition-all duration-1000 ease-linear" style={{ width: `${(view.left / 5) * 100}%` }} />
              </div>
            </>
          ) : view.type === 'dup' ? (
            <>
              <div className="w-30 h-35 rounded-lg bg-sis-tint text-[#0B2545] font-bold flex items-center justify-center">
                {initials(view.s.name)}
              </div>
              <div className="text-[28px] font-bold">{view.s.name}</div>
              <p className="text-[#4A5C73]">{view.s.id} · {view.s.cls}</p>
              <Chip label="Already scanned today" big kindOverride="Pending" />
              <AlertBox kind="warn" label="Repeat scan" title="No new record created.">
                First {view.mode.toLowerCase()} recorded at {view.time}. The repeat scan was logged.
              </AlertBox>
              <Button variant="secondary" onClick={() => setView({ type: 'ready' })}>Dismiss</Button>
            </>
          ) : view.type === 'invalid' ? (
            <>
              <div className={`text-[32px] font-bold ${view.pickup ? 'text-[#8A5300]' : 'text-[#B91C1C]'}`}>{view.pickup ? 'Use safe pick-up' : 'Card not accepted'}</div>
              <AlertBox kind={view.pickup ? 'warn' : 'bad'} label={view.pickup ? 'Safe pick-up class' : 'Not accepted'} title={view.reason}>Card ID {view.code}</AlertBox>
              <div className="flex gap-3">
                {view.pickup && onOpenPickup ? <Button onClick={onOpenPickup}>Open safe pick-up</Button> : null}
                <Button onClick={() => setView({ type: 'ready' })}>Scan again</Button>
                <Button variant="secondary" onClick={openManual}>Manual entry</Button>
              </div>
              {view.pickup ? null : <p className="text-[12px] text-[#4A5C73]">Report deactivated cards to the School Admin.</p>}
            </>
          ) : (
            <>
              <div className="text-[32px] font-bold text-[#B91C1C]">Cannot reach the server</div>
              <AlertBox kind="bad" title="Scan was not saved.">Check the connection and try again.</AlertBox>
              <div className="flex gap-3">
                <Button onClick={() => runScan(lastScanRef.current.code, lastScanRef.current.manual)}>Retry</Button>
                <Button variant="secondary" onClick={openManual}>Manual entry</Button>
              </div>
            </>
          )}
        </section>

        <Card title="Recent scans">
          <div className="flex flex-col gap-3">
            {(data.recent || []).slice(0, 6).map((r, i) => (
              <div key={i} className="flex justify-between items-center gap-3">
                <div className="flex gap-2.5 items-center min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-sis-tint text-[#0B2545] text-[12px] font-bold flex items-center justify-center flex-none">
                    {initials(r.name)}
                  </div>
                  <div className="min-w-0">
                    <strong className="block truncate">{r.name}</strong>
                    <div className="text-[12px] text-[#4A5C73]">{fmtTime(new Date(r.at))} · {r.mode}</div>
                  </div>
                </div>
                <Chip label={r.result} />
              </div>
            ))}
            {!(data.recent && data.recent.length) ? (
              <div className="text-center p-4 text-[#4A5C73]">No scans recorded today.</div>
            ) : null}
          </div>
        </Card>
      </div>

      <div className="flex justify-between items-center flex-wrap gap-3">
        <Button variant="secondary" onClick={openManual}>Manual entry</Button>
        <span className="text-[12px] text-[#4A5C73]">
          Today: {counts.arr || 0} arrivals · {counts.dep || 0} departures (window {fmtHM(cfg.arrOpen)}–{fmtHM(cfg.arrClose)}, late after {fmtHM(cfg.lateAfter)})
        </span>
      </div>

      <Modal
        open={manualStep > 0}
        onClose={() => setManualStep(0)}
        title={manualStep === 2 ? 'Confirm manual entry?' : 'Manual attendance entry'}
      >
        {manualStep === 1 ? (
          <>
            <p className="text-[12px] text-[#4A5C73]">Use for a forgotten or damaged card, or an authorized exception.</p>
            <Field label="Search student" id="msearch">
              <input
                id="msearch"
                type="search"
                className={inputCls(false)}
                placeholder="Search by name, admission ID, class, or card ID"
                value={manualSearch}
                onChange={e => {
                  const val = e.target.value;
                  setManualSearch(val);
                  if (useRemote) return; // the server search runs after a short pause
                  const q = val.trim().toLowerCase();
                  const matches = q
                    ? activeStudents.filter(s =>
                        [s.name, s.id, s.cls, s.code].some(v => String(v || '').toLowerCase().includes(q))
                      )
                    : activeStudents;
                  setManualVals(v => ({
                    ...v,
                    sid: matches.some(m => m.id === v.sid) ? v.sid : matches[0]?.id || ''
                  }));
                }}
              />
            </Field>
            <Field label={`Student${manualQuery ? ` (${filteredManualStudents.length} matching)` : ''}`} id="msid">
              <select
                id="msid"
                className={inputCls(false)}
                value={manualVals.sid}
                disabled={!filteredManualStudents.length}
                onChange={e => setManualVals(v => ({ ...v, sid: e.target.value }))}
              >
                {filteredManualStudents.length ? (
                  filteredManualStudents.map(s => (
                    <option key={s.id} value={s.id}>{s.name} ({s.id} · {s.cls})</option>
                  ))
                ) : (
                  <option value="">No matching students</option>
                )}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Scan type" id="mtype">
                <select id="mtype" className={inputCls(false)} value={manualVals.type} onChange={e => setManualVals(v => ({ ...v, type: e.target.value }))}>
                  <option value="Arrival">Arrival</option>
                  <option value="Departure">Departure</option>
                </select>
              </Field>
              <Field label="Reason" id="mreason">
                <select id="mreason" className={inputCls(false)} value={manualVals.reason} onChange={e => setManualVals(v => ({ ...v, reason: e.target.value }))}>
                  <option value="Forgotten card">Forgotten card</option>
                  <option value="Damaged card">Damaged card</option>
                  <option value="Authorized exception">Authorized exception</option>
                </select>
              </Field>
            </div>
            <div className="flex justify-end gap-3">
              <Button variant="secondary" onClick={() => setManualStep(0)}>Cancel</Button>
              <Button disabled={!manualVals.sid} onClick={() => setManualStep(2)}>Review</Button>
            </div>
          </>
        ) : manualStep === 2 ? (
          <>
            <p className="text-[#4A5C73]">
              Record <strong>{manualStu ? manualStu.name : manualVals.sid}</strong> as{' '}
              <strong>{manualVals.type.toLowerCase()}</strong> ({manualVals.reason}). This is saved in the audit log with your name.
            </p>
            <div className="flex justify-end gap-3">
              <Button variant="secondary" onClick={() => setManualStep(0)}>Cancel</Button>
              <Button
                onClick={() => {
                  const targetMode = manualVals.type === 'Departure' ? 'Departure' : 'Arrival';
                  setMode(targetMode);
                  setManualStep(0);
                  runScan('', { studentId: manualVals.sid, reason: manualVals.reason });
                }}
              >
                Confirm and save
              </Button>
            </div>
          </>
        ) : null}
      </Modal>
    </div>
  );
}
