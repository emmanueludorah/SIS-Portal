import React, { useEffect, useState } from 'react';
import { ShieldCheck, Copy, Download } from 'lucide-react';
import { api } from '../lib/api';
import { AlertBox, Button, Card, Field, Modal, PasswordInput, inputCls } from './ui';

/*
 * Account security for School Admins and Super Admins:
 *   - change password
 *   - two-step verification with an authenticator app (Google Authenticator, Microsoft Authenticator, Authy…)
 *   - recovery codes
 */

const codeInput = (v, set, id, err) => (
  <input id={id} inputMode="numeric" autoComplete="one-time-code" maxLength={6} className={`${inputCls(err)} tracking-[0.4em] text-center text-[20px] font-bold`}
    value={v} onChange={e => set(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="000000" />
);

function RecoveryCodes({ codes, onDone }) {
  const text = `SIS recovery codes (each works once)\n\n${codes.join('\n')}\n`;
  const copy = async () => { try { await navigator.clipboard.writeText(text); } catch { window.prompt('Copy your recovery codes:', codes.join('  ')); } };
  const save = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    a.download = 'sis-recovery-codes.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  return (
    <div className="flex flex-col gap-3">
      <AlertBox kind="warn" label="Save these now" title="Your recovery codes">
        If you lose your phone, each code lets you sign in once. Store them somewhere safe (not on the same phone). You won&rsquo;t see them again.
      </AlertBox>
      <div className="grid grid-cols-2 gap-2 font-mono text-[15px] bg-[#F6F8FA] border border-sis-border rounded-xl p-4">
        {codes.map(c => <span key={c}>{c}</span>)}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={copy}><Copy size={15} className="mr-1.5" />Copy</Button>
        <Button variant="secondary" onClick={save}><Download size={15} className="mr-1.5" />Download</Button>
        <Button onClick={onDone}>I&rsquo;ve saved them</Button>
      </div>
    </div>
  );
}

export function AccountSecurityCard({ onToast }) {
  const [me, setMe] = useState(null);
  const load = async () => { try { setMe((await api('GET', '/api/auth/me')).user); } catch { setMe(null); } };
  useEffect(() => { load(); }, []);

  // change password
  const [pw, setPw] = useState({ cur: '', next: '', again: '' });
  const [pwErr, setPwErr] = useState({});
  const [pwBusy, setPwBusy] = useState(false);
  const savePw = async () => {
    const e = {};
    if (me?.hasPassword && !pw.cur) e.cp = 'Enter your current password.';
    if (pw.next.length < 8 || !/\d/.test(pw.next) || !/[a-z]/i.test(pw.next)) e.pw = 'Use at least 8 characters with a letter and a number.';
    if (pw.next !== pw.again) e.pw2 = "The passwords don't match.";
    setPwErr(e);
    if (Object.keys(e).length) return;
    setPwBusy(true);
    try {
      await api('POST', '/api/auth/password', { current: pw.cur, password: pw.next });
      setPw({ cur: '', next: '', again: '' });
      onToast('Password changed. Other devices were signed out.');
      load();
    } catch (err) { if (err.field) setPwErr({ [err.field]: err.message }); else onToast(err.message); } finally { setPwBusy(false); }
  };

  // two-step
  const [setup, setSetup] = useState(null); // { qr, secret }
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState(null);
  const [off, setOff] = useState(false);
  const [offPw, setOffPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const start = async () => {
    setBusy(true); setErr('');
    try { setSetup(await api('POST', '/api/auth/2fa/setup')); setCode(''); } catch (e) { onToast(e.message); } finally { setBusy(false); }
  };
  const enable = async () => {
    if (code.length !== 6) { setErr('Type the 6-digit code from your app.'); return; }
    setBusy(true); setErr('');
    try {
      const r = await api('POST', '/api/auth/2fa/enable', { code });
      setSetup(null); setCode(''); setCodes(r.recoveryCodes);
      onToast('Two-step verification is on. Other devices were signed out.');
      load();
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const disable = async () => {
    setBusy(true); setErr('');
    try {
      await api('POST', '/api/auth/2fa/disable', { password: offPw, code });
      setOff(false); setOffPw(''); setCode('');
      onToast('Two-step verification is off.');
      load();
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const newCodes = async () => {
    if (code.length !== 6) { setErr('Type the 6-digit code from your app first.'); return; }
    setBusy(true); setErr('');
    try { const r = await api('POST', '/api/auth/2fa/recovery', { code }); setCode(''); setCodes(r.recoveryCodes); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <>
      <Card title="Two-step verification">
        {!me ? null : me.twoStep ? (
          <div className="flex flex-col gap-3">
            <AlertBox kind="ok" label="On" title="Your account is protected with two-step verification">
              Signing in needs your password (or Google) and a 6-digit code from your authenticator app.
            </AlertBox>
            <Field label="Code from your app (to make new recovery codes or turn this off)" id="ts-code" error={err}>
              {codeInput(code, setCode, 'ts-code', err)}
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" disabled={busy} onClick={newCodes}>Make new recovery codes</Button>
              <Button variant="danger" disabled={busy} onClick={() => { setErr(''); setOff(true); }}>Turn off</Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <AlertBox kind={me.role === 'super' ? 'bad' : 'warn'} label="Off" title={me.role === 'super' ? 'Turn this on: your account controls every school' : 'Add a second lock to your account'}>
              With two-step verification, someone who learns your password still can&rsquo;t sign in without your phone.
              You&rsquo;ll need a free authenticator app such as Google Authenticator or Microsoft Authenticator.
            </AlertBox>
            <div><Button disabled={busy} onClick={start}><ShieldCheck size={16} className="mr-1.5" />Turn on two-step verification</Button></div>
          </div>
        )}
      </Card>

      <Card title="Change password">
        <div className="grid grid-cols-3 max-md:grid-cols-1 gap-4">
          {me?.hasPassword !== false ? (
            <Field label="Current password" id="pw-cur" error={pwErr.cp}>
              <PasswordInput id="pw-cur" autoComplete="current-password" error={pwErr.cp} value={pw.cur} onChange={e => setPw({ ...pw, cur: e.target.value })} />
            </Field>
          ) : null}
          <Field label="New password" id="pw-new" error={pwErr.pw} help="At least 8 characters with a letter and a number.">
            <PasswordInput id="pw-new" autoComplete="new-password" error={pwErr.pw} value={pw.next} onChange={e => setPw({ ...pw, next: e.target.value })} />
          </Field>
          <Field label="New password again" id="pw-again" error={pwErr.pw2}>
            <PasswordInput id="pw-again" autoComplete="new-password" error={pwErr.pw2} value={pw.again} onChange={e => setPw({ ...pw, again: e.target.value })} />
          </Field>
        </div>
        <div><Button disabled={pwBusy} onClick={savePw}>{pwBusy ? 'Saving…' : me?.hasPassword === false ? 'Set a password' : 'Change password'}</Button></div>
      </Card>

      <Modal open={!!setup} onClose={() => !busy && setSetup(null)} title="Turn on two-step verification" maxWidth="max-w-130">
        {setup ? (
          <div className="flex flex-col gap-4">
            <ol className="list-decimal pl-5 text-[14px] flex flex-col gap-1">
              <li>Open your authenticator app and tap <b>Add</b> (or <b>+</b>), then <b>Scan a QR code</b>.</li>
              <li>Scan this code. On the same phone? Choose <b>Enter a setup key</b> and type the key instead.</li>
              <li>Type the 6-digit code the app shows.</li>
            </ol>
            <img src={setup.qr} alt="QR code for your authenticator app" className="w-55 h-55 mx-auto rounded-lg border border-sis-border" />
            <div className="text-center">
              <div className="text-[11px] uppercase tracking-[0.08em] text-[#4A5C73] font-semibold">Setup key</div>
              <div className="font-mono text-[15px] font-bold text-sis-navy break-all select-all">{setup.secret}</div>
            </div>
            <Field label="6-digit code" id="ts-new" error={err}>{codeInput(code, setCode, 'ts-new', err)}</Field>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" disabled={busy} onClick={() => setSetup(null)}>Cancel</Button>
              <Button disabled={busy} onClick={enable}>{busy ? 'Checking…' : 'Turn on'}</Button>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal open={!!codes} onClose={() => setCodes(null)} title="Recovery codes" maxWidth="max-w-130">
        {codes ? <RecoveryCodes codes={codes} onDone={() => setCodes(null)} /> : null}
      </Modal>

      <Modal open={off} onClose={() => !busy && setOff(false)} title="Turn off two-step verification?">
        <div className="flex flex-col gap-4">
          <p className="text-[14px]">Your account will be protected by your password only.</p>
          {me?.hasPassword ? (
            <Field label="Your password" id="ts-off-pw">
              <PasswordInput id="ts-off-pw" value={offPw} onChange={e => setOffPw(e.target.value)} />
            </Field>
          ) : null}
          <Field label="Code from your app" id="ts-off-code" error={err}>{codeInput(code, setCode, 'ts-off-code', err)}</Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" disabled={busy} onClick={() => setOff(false)}>Keep it on</Button>
            <Button variant="danger" disabled={busy} onClick={disable}>Turn off</Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

/* Super Admin overview: a reminder until two-step verification is on */
export function TwoStepNudge({ onOpen }) {
  const [on, setOn] = useState(true);
  useEffect(() => { api('GET', '/api/auth/me').then(r => setOn(!!r.user.twoStep)).catch(() => {}); }, []);
  if (on) return null;
  return (
    <AlertBox kind="bad" label="Security" title="Turn on two-step verification for your Super Admin account">
      Your account can see and change every school. Protect it with a code from your phone.{' '}
      <button type="button" onClick={onOpen} className="text-sis-azure hover:text-sis-azure-hover underline">Set it up</button>
    </AlertBox>
  );
}

/* Sign-in, step 2: the code from the authenticator app (or a recovery code) */
export function TwoStepSignIn({ ticket, onSignedIn, onCancel, onToast }) {
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async e => {
    e.preventDefault();
    if (!recovery && code.length !== 6) { setErr('Type the 6-digit code from your authenticator app.'); return; }
    if (recovery && code.replace(/[^a-z0-9]/gi, '').length < 10) { setErr('Type one of your recovery codes, e.g. k7m2-9qpx-w4.'); return; }
    setBusy(true); setErr('');
    try {
      const r = await api('POST', '/api/auth/2fa/verify', { ticket, code });
      await onSignedIn(r.user);
      if (r.recoveryLeft !== undefined) onToast(`Signed in with a recovery code. ${r.recoveryLeft} left. Make new ones in Account security.`);
      else onToast(`Signed in as ${r.user.email}`);
    } catch (e2) {
      if (e2.status === 410) { onToast(e2.message); onCancel(); } else setErr(e2.message);
    } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={() => !busy && onCancel()} title="Two-step verification">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-[14px] text-[#0B2545]">
          {recovery ? 'Type one of the recovery codes you saved when you turned on two-step verification.' : 'Open your authenticator app and type the 6-digit code for SIS.'}
        </p>
        <Field label={recovery ? 'Recovery code' : '6-digit code'} id="si-code" error={err}>
          {recovery
            ? <input id="si-code" autoComplete="off" className={`${inputCls(err)} font-mono text-[18px] text-center`} value={code} maxLength={20} onChange={e => setCode(e.target.value)} autoFocus />
            : <input id="si-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus className={`${inputCls(err)} tracking-[0.4em] text-center text-[22px] font-bold`}
              value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="000000" />}
        </Field>
        <Button type="submit" disabled={busy}>{busy ? 'Checking…' : 'Sign in'}</Button>
        <button type="button" className="text-[13px] text-[#1F6FB2] underline cursor-pointer bg-transparent" onClick={() => { setRecovery(!recovery); setCode(''); setErr(''); }}>
          {recovery ? 'Use the code from my app instead' : 'Lost your phone? Use a recovery code'}
        </button>
      </form>
    </Modal>
  );
}
