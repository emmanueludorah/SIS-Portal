'use strict';
/*
 * Small ZIP and Excel (.xlsx) writers, so exports and backups need no extra packages.
 * createZip(write) adds entries one at a time; write(buffer) sends bytes to a file or memory.
 */
const fsp = require('node:fs/promises');
const zlib = require('node:zlib');
const { promisify } = require('node:util');
const deflateRaw = promisify(zlib.deflateRaw);

const MAX_ENTRIES = 65000; // plain ZIP (no ZIP64) allows 65,535 entries and 4 GB
function dosStamp(d) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((Math.max(d.getFullYear(), 1980) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
  };
}

function createZip(write) {
  let offset = 0;
  const central = [], used = new Set();
  const uniqueName = name => {
    let n = String(name).replace(/\\/g, '/').replace(/^\/+/, '').replace(/\.\.\//g, '');
    if (!used.has(n)) { used.add(n); return n; }
    const dot = n.lastIndexOf('.'), base = dot > n.lastIndexOf('/') ? n.slice(0, dot) : n, ext = dot > n.lastIndexOf('/') ? n.slice(dot) : '';
    for (let i = 2; ; i++) { const c = `${base}-${i}${ext}`; if (!used.has(c)) { used.add(c); return c; } }
  };
  return {
    // compress: false for files that are already compressed (photos)
    async add(name, data, { compress = true, when = new Date() } = {}) {
      if (central.length >= MAX_ENTRIES) throw new Error('Too many files for one ZIP.');
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
      const crc = zlib.crc32(buf) >>> 0;
      let body = buf, method = 0;
      if (compress && buf.length > 64) { const z = await deflateRaw(buf); if (z.length < buf.length) { body = z; method = 8; } }
      const nameBuf = Buffer.from(uniqueName(name), 'utf8'), { time, date } = dosStamp(when);
      const h = Buffer.alloc(30);
      h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(method, 8);
      h.writeUInt16LE(time, 10); h.writeUInt16LE(date, 12); h.writeUInt32LE(crc, 14); h.writeUInt32LE(body.length, 18);
      h.writeUInt32LE(buf.length, 22); h.writeUInt16LE(nameBuf.length, 26); h.writeUInt16LE(0, 28);
      await write(Buffer.concat([h, nameBuf])); await write(body);
      central.push({ nameBuf, method, time, date, crc, csize: body.length, usize: buf.length, offset });
      offset += 30 + nameBuf.length + body.length;
      if (offset > 0xfffffff0) throw new Error('The ZIP is too large.');
    },
    get count() { return central.length; },
    async close() {
      const start = offset, parts = [];
      central.forEach(e => {
        const c = Buffer.alloc(46);
        c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(e.method, 10);
        c.writeUInt16LE(e.time, 12); c.writeUInt16LE(e.date, 14); c.writeUInt32LE(e.crc, 16); c.writeUInt32LE(e.csize, 20); c.writeUInt32LE(e.usize, 24);
        c.writeUInt16LE(e.nameBuf.length, 28); c.writeUInt32LE(e.offset, 42);
        parts.push(c, e.nameBuf);
      });
      const dir = Buffer.concat(parts), end = Buffer.alloc(22);
      end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length, 8); end.writeUInt16LE(central.length, 10);
      end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(start, 16);
      await write(dir); await write(end);
    }
  };
}

async function zipToFile(file) {
  const fh = await fsp.open(file, 'w');
  const z = createZip(b => fh.write(b));
  const close = z.close;
  z.close = async () => { try { await close(); } finally { await fh.close(); } };
  z.abort = async () => { try { await fh.close(); } catch { /* already closed */ } await fsp.rm(file, { force: true }); };
  return z;
}
function zipToBuffer() {
  const parts = [];
  const z = createZip(async b => { parts.push(b); });
  z.buffer = () => Buffer.concat(parts);
  return z;
}

/* ---------- Excel workbook: sheets = [{ name, rows: [[header…], [cell…], …] }] ---------- */
const xmlText = v => String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colName = i => { let s = ''; for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
const sheetTitle = (n, used) => {
  let t = String(n).replace(/[\[\]:*?/\\]/g, ' ').trim().slice(0, 31) || 'Sheet';
  for (let i = 2; used.has(t.toLowerCase()); i++) t = `${String(n).slice(0, 27)} (${i})`;
  used.add(t.toLowerCase()); return t;
};

function sheetXml(rows) {
  const widths = [];
  const body = rows.map((row, r) => `<row r="${r + 1}">${row.map((v, c) => {
    if (v == null || v === '') return '';
    const ref = colName(c) + (r + 1), style = r === 0 ? ' s="1"' : '';
    widths[c] = Math.max(widths[c] || 8, Math.min(50, String(v).length + 2));
    if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"${style}><v>${v}</v></c>`;
    return `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${xmlText(v)}</t></is></c>`;
  }).join('')}</row>`).join('');
  const cols = widths.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w || 8}" customWidth="1"/>`).join('')}</cols>` : '';
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    `${cols}<sheetData>${body}</sheetData></worksheet>`;
}

async function xlsx(sheets) {
  const z = zipToBuffer(), used = new Set(), list = sheets.map(s => ({ ...s, title: sheetTitle(s.name, used) }));
  await z.add('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    list.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + '</Types>');
  await z.add('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  await z.add('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
    list.map((s, i) => `<sheet name="${xmlText(s.title)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>');
  await z.add('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    list.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
    `<Relationship Id="rId${list.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
  await z.add('xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
    '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    '</styleSheet>');
  for (const [i, s] of list.entries()) await z.add(`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s.rows.length ? s.rows : [['(empty)']]));
  await z.close();
  return z.buffer();
}

module.exports = { createZip, zipToFile, zipToBuffer, xlsx };
