// Messages the server sent back as errors in the last few seconds, so a toast showing one is drawn as an error
const recentErrors = new Map();
export const isRecentError = msg => { const t = recentErrors.get(String(msg)); return !!t && Date.now() - t < 15000; };

export class ApiError extends Error {
  constructor(status, data = {}) {
    super(data.error || 'Request failed');
    this.status = status;
    Object.assign(this, data);
    recentErrors.set(this.message, Date.now());
    if (recentErrors.size > 40) recentErrors.delete(recentErrors.keys().next().value);
  }
}

let sessionExpiredHandler = null;
export function setSessionExpiredHandler(fn) {
  sessionExpiredHandler = fn;
}

export async function api(method, url, body) {
  let res;
  try {
    res = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined || method !== 'GET' ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : (method !== 'GET' ? '{}' : undefined)
    });
  } catch {
    throw new ApiError(0, {
      error: 'Cannot reach the server. Check your connection and try again.',
      network: true
    });
  }

  let data = {};
  try {
    data = await res.json();
  } catch {
    if (!res.ok && res.status >= 500) {
      data = {
        error: 'Cannot reach the SIS backend server. Make sure "npm run dev:server" (port 5173) is running.'
      };
    }
  }

  if (res.status === 401 && url !== '/api/auth/login' && url !== '/api/auth/me') {
    if (sessionExpiredHandler) sessionExpiredHandler();
    throw new ApiError(401, data);
  }
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

export const enc = encodeURIComponent;

// Download a file the server builds (exports, backups). Errors come back as JSON and are thrown like api().
export async function downloadFile(url) {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) {
    let data = {};
    try { data = await res.json(); } catch { /* not JSON */ }
    if (res.status === 401 && sessionExpiredHandler) sessionExpiredHandler();
    throw new ApiError(res.status, data);
  }
  const name = (/filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '') || [])[1] || 'download';
  const blob = await res.blob(), href = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = href; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 60000);
  return { name, size: blob.size };
}

export function downloadCsv(name, rows) {
  const csv = rows
    .map(r =>
      r
        .map(c => {
          const s = String(c == null ? '' : c);
          return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
        })
        .join(',')
    )
    .join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
