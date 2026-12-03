import React, { useEffect, useState } from 'react';
import { Download, HardDrive, Archive, Cloud, ExternalLink, Unplug } from 'lucide-react';
import { api, downloadFile, enc } from '../lib/api';
import { fmtStamp } from '../lib/format';
import { AlertBox, Button, Card, ConfirmModal, DataTable } from './ui';

const mb = n => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/* "Export all school data": a ZIP with an Excel workbook (one sheet per kind of record) and the school's photos.
   School Admins download their own school; the Super Admin can download any school's. */
export function ExportDataButton({ url, onToast, variant = 'primary', label = 'Export all school data' }) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const f = await downloadFile(url);
      onToast(`Downloaded ${f.name} (${mb(f.size)}).`);
    } catch (e) { onToast(e.message); } finally { setBusy(false); }
  };
  return (
    <Button variant={variant} onClick={run} disabled={busy}>
      <Download size={16} aria-hidden="true" /> {busy ? 'Preparing your file…' : label}
    </Button>
  );
}

export function ExportDataCard({ onToast }) {
  return (
    <Card title="Export all school data">
      <p className="text-[14px] text-[#4A5C73] -mt-1">
        Download everything SIS holds for your school in one ZIP file: an Excel workbook with a sheet for students, staff, classes, attendance,
        scores, report card comments, safe pick-up, CBT, messages and invoices, plus your students&rsquo; photos.
      </p>
      <ul className="text-[13px] text-[#4A5C73] list-disc pl-5 flex flex-col gap-1">
        <li>The Students sheet uses the same columns as the Excel student import, so the file can be imported again as it is.</li>
        <li>It contains private information about children and families. Keep it safe and delete copies you no longer need.</li>
      </ul>
      <div><ExportDataButton url="/api/export/school" onToast={onToast} /></div>
    </Card>
  );
}

/* Super Admin → Service health: weekly full backup to Google Drive (server/drive.js) */
export function DriveBackupCard({ onToast }) {
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState('');
  const [askOff, setAskOff] = useState(false);
  const load = () => api('GET', '/api/super/drive').then(setSt).catch(e => onToast(e.message));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // while a backup uploads, check every 4 seconds
  useEffect(() => {
    if (!st?.running) return undefined;
    const t = setInterval(() => api('GET', '/api/super/drive').then(n => {
      setSt(n);
      if (!n.running) onToast(n.lastError ? `Backup failed: ${n.lastError}` : 'Backup uploaded to Google Drive.');
    }).catch(() => null), 4000);
    return () => clearInterval(t);
  }, [st?.running]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (key, fn) => {
    setBusy(key);
    try { await fn(); } catch (e) { onToast(e.message); } finally { setBusy(''); }
  };
  const connect = () => act('connect', async () => { const r = await api('POST', '/api/super/drive/connect', {}); window.location.href = r.url; });
  if (!st) return <Card title="Google Drive backups"><p className="text-[14px] text-[#4A5C73]">Loading…</p></Card>;
  return (
    <Card title="Google Drive backups">
      <p className="text-[14px] text-[#4A5C73] -mt-1">
        Once a week SIS sends a full backup (the whole database and every photo) to a <b className="text-sis-navy">SIS Portal backups</b> folder
        in your Google Drive and keeps the newest {st.keep}. If anything ever happens to the server, your schools&rsquo; data is safe there.
        SIS can only see the files it puts in that folder, nothing else in your Drive.
      </p>
      {!st.configured ? (
        <AlertBox kind="info" title="One setup step first">
          Add <code>GOOGLE_CLIENT_SECRET</code> in Railway, and in Google Cloud add this address under the OAuth client&rsquo;s
          &ldquo;Authorized redirect URIs&rdquo;: <code className="break-all">{st.redirectUri}</code> (see README → Google Drive backups).
        </AlertBox>
      ) : !st.connected ? (
        <>
          {st.needsReconnect ? (
            <AlertBox kind="error" title="Google Drive was disconnected">{st.lastError || 'Connect it again to keep backups going.'}</AlertBox>
          ) : null}
          <div><Button onClick={connect} disabled={!!busy}><Cloud size={16} aria-hidden="true" /> {busy === 'connect' ? 'Opening Google…' : 'Connect Google Drive'}</Button></div>
        </>
      ) : (
        <>
          <ul className="text-[14px] text-[#4A5C73] flex flex-col gap-1">
            <li>Connected to <b className="text-sis-navy">{st.email || 'your Google account'}</b></li>
            <li>{st.running ? <b className="text-sis-navy">Uploading a backup now…</b>
              : st.lastAt ? <>Last backup: <b className="text-sis-navy">{fmtStamp(st.lastAt)}</b>{st.lastSize ? ` (${mb(st.lastSize)})` : ''}</>
                : 'No backup in Drive yet.'}</li>
            {!st.running && st.nextAt ? <li>Next backup: {st.scheduled ? fmtStamp(st.nextAt) : 'automatic backups run on the live site only'}</li> : null}
          </ul>
          {st.lastError && !st.running ? <AlertBox kind="error" title="The last backup failed">{st.lastError} SIS will try again tomorrow.</AlertBox> : null}
          <div className="flex flex-wrap gap-2.5">
            <Button onClick={() => act('now', async () => { setSt(await api('POST', '/api/super/drive/backup', {})); onToast('Backup started. It uploads in the background.'); })} disabled={!!busy || st.running}>
              <Cloud size={16} aria-hidden="true" /> {st.running ? 'Uploading…' : 'Back up to Drive now'}
            </Button>
            {st.folderUrl ? (
              <a href={st.folderUrl} target="_blank" rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 rounded-lg border font-semibold leading-5 px-4 py-2.5 text-[14px] min-h-9.5 bg-white hover:bg-sis-tint hover:border-sis-blue/50 text-sis-navy border-[#CBD7E1]">
                <ExternalLink size={16} aria-hidden="true" /> Open folder
              </a>
            ) : null}
            <Button variant="ghost" onClick={() => setAskOff(true)} disabled={!!busy || st.running}>
              <Unplug size={16} aria-hidden="true" /> Disconnect
            </Button>
          </div>
          <ConfirmModal
            open={askOff}
            title="Disconnect Google Drive?"
            msg={<>SIS will stop sending weekly backups to <b className="text-sis-navy">{st.email || 'your Google Drive'}</b>. The backups already in your Drive stay there. You can connect again at any time.</>}
            label="Disconnect"
            tone="danger"
            busy={busy === 'off'}
            onCancel={() => setAskOff(false)}
            onConfirm={() => act('off', async () => { setSt(await api('POST', '/api/super/drive/disconnect', {})); setAskOff(false); onToast('Google Drive disconnected.'); })}
          />
        </>
      )}
    </Card>
  );
}

/* Super Admin → Service health: nightly backups and a full backup download */
export function BackupsCard({ onToast }) {
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState('');
  const load = () => api('GET', '/api/super/backups').then(setInfo).catch(e => onToast(e.message));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (key, fn) => {
    setBusy(key);
    try { await fn(); } catch (e) { onToast(e.message); } finally { setBusy(''); }
  };
  const backups = info?.backups || [];
  return (
    <Card title="Backups">
      <p className="text-[14px] text-[#4A5C73] -mt-1">
        SIS saves a copy of the whole database every night after 2:00 AM and keeps the last {info?.keep || 7} on the server. Those copies are on the same storage
        as the live data, so keep Google Drive backups on (above), or download a <b className="text-sis-navy">full backup</b> now and then.
      </p>
      {info && !info.enabled ? (
        <AlertBox kind="info" title="Nightly backups are off on this server">They run automatically on the live site. You can still save one now or download a full backup.</AlertBox>
      ) : null}
      <div className="flex flex-wrap gap-2.5">
        <Button onClick={() => act('full', async () => { const f = await downloadFile('/api/super/backups/full'); onToast(`Downloaded ${f.name} (${mb(f.size)}).`); })} disabled={!!busy}>
          <Archive size={16} aria-hidden="true" /> {busy === 'full' ? 'Preparing full backup…' : 'Download full backup'}
        </Button>
        <Button variant="secondary" onClick={() => act('now', async () => { const r = await api('POST', '/api/super/backups/now', {}); setInfo(i => ({ ...i, backups: r.backups })); onToast('Backup saved.'); })} disabled={!!busy}>
          <HardDrive size={16} aria-hidden="true" /> {busy === 'now' ? 'Saving…' : 'Back up now'}
        </Button>
      </div>
      {backups.length ? (
        <DataTable heads={['Nightly backup', 'Saved', 'Size', '']}>
          {backups.map(b => (
            <tr key={b.name}>
              <td><strong>{b.name}</strong></td>
              <td>{fmtStamp(b.at)}</td>
              <td>{mb(b.size)}</td>
              <td className="text-right">
                <Button variant="ghost" size="sm" disabled={!!busy}
                  onClick={() => act(b.name, async () => { await downloadFile(`/api/super/backups/file?name=${enc(b.name)}`); onToast(`Downloaded ${b.name}.`); })}>
                  <Download size={15} aria-hidden="true" /> {busy === b.name ? 'Downloading…' : 'Download'}
                </Button>
              </td>
            </tr>
          ))}
        </DataTable>
      ) : info ? <p className="text-[13px] text-[#4A5C73]">No nightly backups yet. The first one is saved tonight, or tap Back up now.</p> : null}
    </Card>
  );
}
