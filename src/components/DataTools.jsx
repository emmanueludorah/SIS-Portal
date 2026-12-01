import React, { useEffect, useState } from 'react';
import { Download, HardDrive, Archive } from 'lucide-react';
import { api, downloadFile, enc } from '../lib/api';
import { fmtStamp } from '../lib/format';
import { AlertBox, Button, Card, DataTable } from './ui';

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
        SIS saves a copy of the whole database every night after 2:00 AM and keeps the last {info?.keep || 14}. Those copies are on the same storage as the live
        data, so also download a <b className="text-sis-navy">full backup</b> (database and every photo) to your computer or Google Drive regularly, for example every week.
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
