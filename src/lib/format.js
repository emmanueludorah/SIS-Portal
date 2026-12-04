export const pad = n => String(n).padStart(2, '0');

export const ROLE_LABEL = {
  super: 'Super Admin',
  admin: 'School Admin',
  teacher: 'Teacher',
  student: 'Student',
  gate: 'Gate operator'
};

export const HOME_SCREEN = {
  super: 'overview',
  admin: 'dashboard',
  teacher: 'overview',
  student: 'overview',
  gate: 'gate'
};

export const minsOf = s => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s || '');
  return m ? +m[1] * 60 + +m[2] : NaN;
};

export const nowMins = () => {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
};

export const fmtHM = s => {
  const m = minsOf(s);
  if (isNaN(m)) return s || '—';
  let h = Math.floor(m / 60);
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${pad(h)}:${pad(m % 60)} ${ap}`;
};

export const fmtTime = d => fmtHM(`${pad(d.getHours())}:${pad(d.getMinutes())}`);

// Accepts a Date or a date string ('2026-12-04' or a full timestamp)
export const fmtDate = d => {
  if (!d) return '—';
  const x = d instanceof Date ? d : new Date(String(d).length === 10 ? d + 'T12:00:00' : d);
  return isNaN(x) ? '—' : x.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
};

export const fmtDay = s => {
  if (!s) return '—';
  return new Date(s.length === 10 ? s + 'T12:00:00' : s).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short'
  });
};

export const fmtStamp = s => {
  if (!s) return '—';
  const d = new Date(s);
  return (
    d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) +
    ' ' +
    pad(d.getHours()) +
    ':' +
    pad(d.getMinutes())
  );
};

export const fmtWhen = s => {
  if (!s) return 'Not set';
  const d = new Date(s);
  const t = new Date();
  const diff = Math.round(
    (new Date(d).setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86400000
  );
  const day =
    diff === 0
      ? 'Today'
      : diff === 1
        ? 'Tomorrow'
        : diff === -1
          ? 'Yesterday'
          : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  return `${day} ${fmtTime(d)}`;
};

export const naira = n => '₦' + Number(n || 0).toLocaleString('en-NG');
export const initials = n =>
  String(n || '')
    .replace(/^(Mr|Mrs|Ms|Dr)\.?\s+/, '')
    .split(/\s+/)
    .map(x => x[0] || '')
    .join('')
    .slice(0, 3);

export const ordinal = n =>
  n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');

export const plural = (n, w, p) => `${n} ${n === 1 ? w : p || w + 's'}`;

export const isEmail = s => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s || '');
export const isPhone = s => /^(\+?234|0)[789][01]\d{8}$/.test(String(s || '').replace(/\s/g, ''));

export const gradeOf = (n, school) => {
  const g = (school && school.settings && school.settings.grades) || [
    ['A', 70],
    ['B', 60],
    ['C', 50],
    ['D', 45],
    ['E', 40],
    ['F', 0]
  ];
  for (const x of g) if (n >= x[1]) return x[0];
  return 'F';
};

export const statusOf = (id, att, school) => {
  const a = att && att[id];
  if (a) return a.status;
  return nowMins() < minsOf(school?.settings?.arrClose || '12:00') ? 'Not arrived' : 'Absent';
};

export const maskPhone = p => {
  const s = String(p || '');
  return s.length >= 7 ? `${s.slice(0, 4)} •••• ${s.slice(-3)}` : s || '—';
};

export const pwChecklist = (pw, pw2) => [
  ['At least 8 characters', (pw || '').length >= 8],
  ['Contains a number', /\d/.test(pw || '')],
  ['Contains a letter', /[a-zA-Z]/.test(pw || '')],
  ['Both passwords match', Boolean(pw) && pw === pw2]
];

/* Academic calendar (same rule as the server): a session runs September to July.
   Term 1 ≈ Sept–Dec, Term 2 ≈ Jan–Apr, Term 3 ≈ May–Aug. */
export const TERM_NAMES = ['Term 1', 'Term 2', 'Term 3'];
export const sessionNow = (d = new Date()) => { const y = d.getFullYear(); return d.getMonth() >= 8 ? `${y}/${y + 1}` : `${y - 1}/${y}`; };
export const termNow = (d = new Date()) => { const m = d.getMonth(); return m >= 8 ? 'Term 1' : m <= 3 ? 'Term 2' : 'Term 3'; };

// CBT: JSS and SS always; Primary 2–6 too when the school turns it on (same rule as the server)
export const cbtClassOk = (cls, settings) => {
  const c = String(cls || '').trim();
  return /^(?:JSS|SS)/i.test(c) || (!!(settings && settings.cbtPrimary) && /^(?:Primary|Grade)\s*[2-6](?!\d)/i.test(c));
};
