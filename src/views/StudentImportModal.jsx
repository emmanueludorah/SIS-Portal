import React, { useRef, useState } from 'react';
import { api, downloadCsv } from '../lib/api';
import { plural } from '../lib/format';
import { AlertBox, Button, Chip, DataTable, Modal, Switch } from '../components/ui';

/* Column titles people actually use, mapped to the fields the server expects */
const HEADERS = {
  firstName: ['first name', 'firstname', 'first', 'given name'],
  middleName: ['middle name', 'middlename', 'other name', 'other names', 'middle'],
  surname: ['surname', 'last name', 'lastname', 'family name'],
  gender: ['gender', 'sex'],
  dob: ['date of birth', 'dob', 'birth date', 'birthday'],
  cls: ['class', 'class name', 'class arm', 'current class'],
  admissionDate: ['admission date', 'date of admission', 'date admitted', 'enrolment date', 'enrollment date'],
  admissionNo: ['admission number', 'admission no', 'adm no', 'reg no', 'registration number', 'student id'],
  guardianName: ['guardian name', 'parent name', 'parent guardian name', 'guardian', 'parent'],
  guardianPhone: ['guardian phone', 'parent phone', 'phone', 'phone number', 'guardian phone number', 'parent phone number'],
  guardianEmail: ['guardian email', 'parent email', 'email'],
  guardianRel: ['guardian relationship', 'relationship', 'relation'],
  address: ['address', 'home address'],
  stateOrigin: ['state of origin', 'state'],
  lga: ['lga', 'local government', 'local government area']
};
const TITLES = ['First name *', 'Middle name', 'Surname *', 'Gender *', 'Date of birth', 'Class *', 'Admission date', 'Admission number', 'Guardian name *', 'Guardian phone *', 'Guardian email *', 'Guardian relationship', 'Address', 'State of origin', 'LGA'];
const norm = h => String(h || '').toLowerCase().replace(/\*/g, '').replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();
const pad = n => String(n).padStart(2, '0');

// Excel gives dates as Date objects (UTC midnight), serial numbers, or text like 12/05/2013
function toIsoDate(v) {
  if (v == null || v === '') return '';
  if (v instanceof Date) return isNaN(v) ? '' : `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}`;
  if (typeof v === 'number' && v > 1000 && v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  const s = String(v).trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
  if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s); // Nigerian format: day/month/year
  if (m) return `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
  return s;
}

function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

// Turn sheet rows (first row = titles) into objects the server understands
function toStudents(sheet) {
  const [head = [], ...body] = sheet;
  const keys = head.map(h => {
    const n = norm(h);
    return Object.keys(HEADERS).find(k => HEADERS[k].includes(n)) || null;
  });
  const missing = ['firstName', 'surname', 'gender', 'cls', 'guardianName', 'guardianPhone'].filter(k => !keys.includes(k));
  const rows = [];
  body.forEach((cells, i) => {
    if (!cells || cells.every(c => c == null || String(c).trim() === '')) return;
    const o = { _row: i + 2 };
    keys.forEach((k, j) => {
      if (!k) return;
      const v = cells[j];
      o[k] = k === 'dob' || k === 'admissionDate' ? toIsoDate(v) : v == null ? '' : String(v instanceof Date ? toIsoDate(v) : v).trim();
    });
    rows.push(o);
  });
  return { rows, missing };
}

export function StudentImportModal({ open, onClose, classes, onReload, onToast }) {
  const [file, setFile] = useState(null);
  const [rows, setRows] = useState(null);
  const [check, setCheck] = useState(null);
  const [createClasses, setCreateClasses] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef(null);

  const reset = () => { setFile(null); setRows(null); setCheck(null); setError(''); if (input.current) input.current.value = ''; };
  const close = () => { reset(); onClose(); };

  const validate = async (list, cc = createClasses) => {
    setBusy(true);
    try {
      setCheck(await api('POST', '/api/students/import', { rows: list, dryRun: true, createClasses: cc }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const onFile = async f => {
    reset();
    if (!f) return;
    setFile(f);
    setBusy(true);
    try {
      let sheet;
      if (/\.csv$/i.test(f.name)) sheet = parseCsv((await f.text()).replace(/^﻿/, ''));
      else if (/\.xlsx$/i.test(f.name)) {
        const { readSheet } = await import('read-excel-file/universal');
        sheet = await readSheet(f);
      } else throw new Error('Choose an Excel (.xlsx) or CSV file. Old .xls files: open in Excel and “Save As” .xlsx first.');
      const { rows: list, missing } = toStudents(sheet);
      if (missing.length) {
        const label = { firstName: 'First name', surname: 'Surname', gender: 'Gender', cls: 'Class', guardianName: 'Guardian name', guardianPhone: 'Guardian phone' };
        throw new Error(`Missing column${missing.length > 1 ? 's' : ''}: ${missing.map(k => label[k]).join(', ')}. Use the template so the column titles match.`);
      }
      if (!list.length) throw new Error('The file has no student rows under the column titles.');
      setRows(list);
      await validate(list);
    } catch (e) {
      setError(e.message || 'Could not read this file.');
      setBusy(false);
    }
  };

  const doImport = async () => {
    setBusy(true);
    try {
      const r = await api('POST', '/api/students/import', { rows, createClasses });
      await onReload();
      onToast(`${plural(r.created, 'student')} imported.${r.invalid ? ` ${plural(r.invalid, 'row')} skipped because of errors.` : ''}`);
      close();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const bad = check ? check.results.filter(r => r.errors.length) : [];

  return (
    <Modal open={open} onClose={close} title="Import students from Excel" maxWidth="max-w-200">
      <div className="flex flex-col gap-4">
        <ol className="list-decimal pl-5 text-[14px] flex flex-col gap-1">
          <li>
            Download the template, fill one student per row, and save it.{' '}
            <a className="text-sis-azure hover:text-sis-azure-hover font-semibold underline" href="/student-import-template.xlsx" download>Excel template</a>
            {' · '}
            <button type="button" className="text-sis-azure hover:text-sis-azure-hover font-semibold underline" onClick={() => downloadCsv('student-import-template.csv', [TITLES])}>CSV template</button>
          </li>
          <li>Upload the file. SIS checks every row before anything is saved.</li>
          <li>Fix any rows with errors (or skip them), then import.</li>
        </ol>

        <div className="flex items-center gap-3 flex-wrap">
          <input ref={input} type="file" accept=".xlsx,.csv" className="hidden" onChange={e => onFile(e.target.files[0])} />
          <Button variant="secondary" onClick={() => input.current && input.current.click()} disabled={busy}>
            {file ? 'Choose another file' : 'Choose file'}
          </Button>
          <span className="text-[13px] text-[#4A5C73]">{file ? file.name : 'Excel (.xlsx) or CSV, up to 2,000 students'}</span>
        </div>

        {error ? <AlertBox kind="bad" title="Can't import this file">{error}</AlertBox> : null}
        {busy && !check ? <p className="text-[13px] text-[#4A5C73]">Checking the file…</p> : null}

        {check ? (
          <>
            <div className="flex gap-3 flex-wrap items-center">
              <Chip label={`${check.valid} ready`} kindOverride="Ready" />
              {check.invalid ? <Chip label={`${check.invalid} with errors`} kindOverride="Error" /> : null}
              {check.newClasses.length ? (
                <span className="text-[13px] text-[#4A5C73]">New classes: <strong className="text-[#0B2545]">{check.newClasses.join(', ')}</strong></span>
              ) : null}
            </div>
            <Switch
              label="Create classes that don't exist yet"
              checked={createClasses}
              onChange={v => { setCreateClasses(v); validate(rows, v); }}
            />
            <div className="max-h-80 overflow-y-auto">
              <DataTable heads={['Row', 'Student', 'Class', 'Status']}>
                {(bad.length ? bad.concat(check.results.filter(r => !r.errors.length)) : check.results).slice(0, 300).map(r => (
                  <tr key={r.row}>
                    <td>{r.row}</td>
                    <td>{r.name || <span className="text-[#94A3B8]">—</span>}</td>
                    <td>{r.cls || '—'}{r.cls && !classes.includes(r.cls) ? <span className="block text-[11px] text-[#4A5C73]">new class</span> : null}</td>
                    <td>
                      {r.errors.length ? (
                        <ul className="text-[12px] text-[#B91C1C] list-disc pl-4">{r.errors.map(e => <li key={e}>{e}</li>)}</ul>
                      ) : (
                        <Chip label="Ready" />
                      )}
                    </td>
                  </tr>
                ))}
              </DataTable>
            </div>
            {check.results.length > 300 ? <p className="text-[12px] text-[#4A5C73]">Showing the first 300 rows{bad.length ? ' (rows with errors first)' : ''}.</p> : null}
          </>
        ) : null}

        <div className="flex justify-end gap-3 flex-wrap">
          <Button variant="secondary" onClick={close} disabled={busy}>Cancel</Button>
          <Button onClick={doImport} disabled={busy || !check || !check.valid}>
            {busy && check ? 'Importing…' : check ? `Import ${plural(check.valid, 'student')}` : 'Import'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
