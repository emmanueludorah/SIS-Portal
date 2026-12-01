'use strict';
/*
 * Image storage: student photos and school logos are saved as files instead of inside the database.
 * Files are named by the SHA-256 of their content (unguessable, de-duplicated, safe to cache forever)
 * and served from /uploads/<kind>/<hash>.<ext>.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const KINDS = ['students', 'logos', 'support', 'pickup', 'receipts'];
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };
const MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf' };
const MAX_BYTES = 2 * 1024 * 1024;
const RECEIPT_MAX = 3 * 1024 * 1024;
// Public images. Payment receipts are NOT served here: only signed-in staff can open them (see RECEIPT_RE).
const URL_RE = /^\/uploads\/(students|logos|support|pickup)\/([a-f0-9]{64})\.(jpg|png|webp)$/;
const RECEIPT_RE = /^\/uploads\/receipts\/([a-f0-9]{64})\.(jpg|png|webp|pdf)$/;

// Check the file really is the image type it claims to be
function looksLike(buf, ext) {
  if (ext === 'jpg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (ext === 'png') return buf.slice(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  if (ext === 'webp') return buf.slice(0, 4).toString('latin1') === 'RIFF' && buf.slice(8, 12).toString('latin1') === 'WEBP';
  if (ext === 'pdf') return buf.slice(0, 5).toString('latin1') === '%PDF-';
  return false;
}

module.exports = function createStorage({ dir, fail }) {
  const ROOT = path.resolve(dir);
  KINDS.forEach(k => fs.mkdirSync(path.join(ROOT, k), { recursive: true }));

  const fileOf = url => { const m = URL_RE.exec(url || ''); return m ? path.join(ROOT, m[1], `${m[2]}.${m[3]}`) : null; };
  const exists = url => { const f = fileOf(url); return !!f && fs.existsSync(f); };
  const receiptFile = url => { const m = RECEIPT_RE.exec(url || ''); return m ? path.join(ROOT, 'receipts', `${m[1]}.${m[2]}`) : null; };

  // Save a data: URL as a file and return its /uploads/ URL (or null if it isn't a valid image)
  function saveDataUrl(dataUrl, kind) {
    if (!KINDS.includes(kind)) return null;
    const m = /^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(dataUrl || ''));
    if (!m || (m[1] === 'application/pdf' && kind !== 'receipts')) return null;
    const ext = EXT[m[1]], buf = Buffer.from(m[2], 'base64');
    if (!buf.length || buf.length > (kind === 'receipts' ? RECEIPT_MAX : MAX_BYTES) || !looksLike(buf, ext)) return null;
    const name = `${crypto.createHash('sha256').update(buf).digest('hex')}.${ext}`;
    const file = path.join(ROOT, kind, name);
    if (!fs.existsSync(file)) { const tmp = `${file}.${process.pid}.tmp`; fs.writeFileSync(tmp, buf); fs.renameSync(tmp, file); }
    return `/uploads/${kind}/${name}`;
  }

  /*
   * Turn what the browser sent into what we store:
   *   ''             -> '' (removed)
   *   data:image/... -> saved as a file, returns its URL
   *   /uploads/...   -> kept (already stored)
   *   anything else  -> the current value
   * strict: reject an unreadable new image with a clear error instead of ignoring it.
   */
  function accept(value, kind, current = '', { strict = true } = {}) {
    if (value === '' || value === null) return '';
    if (typeof value !== 'string') return current || '';
    if (value.startsWith('data:')) {
      const url = saveDataUrl(value, kind);
      if (!url) { if (strict) fail(400, 'That image could not be saved. Use a JPG or PNG photo under 2 MB.'); return current || ''; }
      return url;
    }
    if (exists(value)) return value;
    return current || '';
  }

  // GET /uploads/...  (long cache: the name changes whenever the image changes)
  function serve(req, res, pathname) {
    const file = fileOf(pathname);
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    if (!file) { res.writeHead(404); return res.end(); }
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404); return res.end(); }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(file).slice(1)], 'Content-Length': st.size,
        'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff'
      });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(file).pipe(res);
    });
  }

  // One-time move of images still stored inside the database (older installs)
  function migrate({ all, run, db }) {
    let moved = 0;
    for (const [table, col, kind] of [['students', 'photo', 'students'], ['schools', 'logo', 'logos']]) {
      let last = '';
      for (;;) {
        const rows = all(`SELECT id, ${col} v FROM ${table} WHERE ${col} LIKE 'data:%' AND CAST(id AS TEXT) > ? ORDER BY CAST(id AS TEXT) LIMIT 100`, last);
        if (!rows.length) break;
        rows.forEach(r => { const url = saveDataUrl(r.v, kind); if (url) { run(`UPDATE ${table} SET ${col}=? WHERE id=?`, url, r.id); moved++; } last = String(r.id); });
      }
    }
    if (moved) {
      try { db.exec('VACUUM'); } catch { /* not critical */ }
      console.log(`Moved ${moved} image${moved === 1 ? '' : 's'} out of the database into ${ROOT}`);
    }
    return moved;
  }

  return { ROOT, saveDataUrl, accept, serve, migrate, exists, receiptFile, URL_RE, MIME };
};
