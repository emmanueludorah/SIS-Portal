import React from 'react';
import { fmtDay, initials, ordinal } from '../lib/format';

/* ---------- school report card colours ---------- */
export const RC_DEFAULT = { main: '#0B2545', accent: '#0F9DA8' };
export const RC_PRESETS = [
  ['SIS default', '#0B2545', '#0F9DA8'],
  ['Navy & Gold', '#1E3A8A', '#EAB308'],
  ['Maroon & Gold', '#7F1D1D', '#EAB308'],
  ['Green & Gold', '#166534', '#FACC15'],
  ['Royal Blue & Red', '#1D4ED8', '#DC2626'],
  ['Purple & Gold', '#5B21B6', '#F59E0B'],
  ['Black & Gold', '#111827', '#D4A017'],
  ['Sky Blue & Navy', '#0284C7', '#0B2545']
];
export const isHex = h => /^#[0-9a-f]{6}$/i.test(h || '');
const rgbOf = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const toHex = a => '#' + a.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => { const x = rgbOf(a), y = rgbOf(b); return toHex(x.map((v, i) => v + (y[i] - v) * t)); }; // t = share of b
const lum = h => {
  const [r, g, b] = rgbOf(h).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

// Every colour the report card needs, worked out from the school's two colours
export function reportTheme(school, override) {
  const st = school?.settings || {};
  const main = isHex(override?.main) ? override.main : isHex(st.reportColor) ? st.reportColor : RC_DEFAULT.main;
  const accent = isHex(override?.accent) ? override.accent : isHex(st.reportAccent) ? st.reportAccent : RC_DEFAULT.accent;
  const light = lum(main) > 0.4; // light main colour → dark header text
  let ink = main;
  for (let i = 0; i < 12 && lum(ink) > 0.1; i++) ink = mix(ink, '#000000', 0.18); // readable on white
  return {
    main, accent, ink, light,
    head: `radial-gradient(circle at 100% 0%, ${accent}40 0, transparent 45%), linear-gradient(90deg, ${main} 0%, ${mix(main, light ? '#000000' : '#FFFFFF', 0.16)} 100%)`,
    headText: light ? '#111827' : '#FFFFFF',
    headSoft: light ? 'rgba(17,24,39,0.78)' : 'rgba(255,255,255,0.88)',
    badgeBg: light ? 'rgba(17,24,39,0.08)' : 'rgba(255,255,255,0.15)',
    badgeLine: light ? 'rgba(17,24,39,0.25)' : 'rgba(255,255,255,0.32)',
    th: mix(main, '#FFFFFF', 0.88),
    zebra: mix(main, '#FFFFFF', 0.965),
    tint: mix(main, '#FFFFFF', 0.9),
    line: mix(main, '#FFFFFF', 0.82)
  };
}

/* Read a logo's main colours for the report card.
   Ignores transparent, near-white and light-grey pixels, favours strong colours over black text,
   and returns { main, accent } (main = the darker one, used for the header) or null. */
export function coloursFromImage(src) {
  return new Promise(resolve => {
    if (!src || typeof window === 'undefined') return resolve(null);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onerror = () => resolve(null);
    img.onload = () => {
      try {
        const N = 72, c = document.createElement('canvas');
        const k = Math.min(N / img.width, N / img.height, 1);
        c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, c.width, c.height);
        const px = ctx.getImageData(0, 0, c.width, c.height).data;
        const buckets = new Map();
        for (let i = 0; i < px.length; i += 4) {
          const r = px[i], g = px[i + 1], b = px[i + 2], a = px[i + 3];
          if (a < 160) continue;                                   // transparent
          const max = Math.max(r, g, b), min = Math.min(r, g, b);
          if (min > 225) continue;                                 // white / paper
          if (max - min < 18 && max > 150) continue;               // light grey
          const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5);     // 8 levels per channel
          const e = buckets.get(key) || { n: 0, r: 0, g: 0, b: 0 };
          e.n++; e.r += r; e.g += g; e.b += b; buckets.set(key, e);
        }
        const total = [...buckets.values()].reduce((t, e) => t + e.n, 0);
        if (total < 20) return resolve(null);
        const cands = [...buckets.values()].filter(e => e.n / total > 0.015).map(e => {
          const rgb = [e.r / e.n, e.g / e.n, e.b / e.n];
          const max = Math.max(...rgb), min = Math.min(...rgb), sat = max ? (max - min) / max : 0;
          return { hex: toHex(rgb), rgb, sat, score: e.n * (0.3 + sat * 1.7) };
        }).sort((x, y) => y.score - x.score);
        if (!cands.length || cands[0].sat < 0.18) return resolve(null); // only black / grey: keep SIS colours
        const dist = (x, y) => Math.hypot(x.rgb[0] - y.rgb[0], x.rgb[1] - y.rgb[1], x.rgb[2] - y.rgb[2]);
        const first = cands[0];
        const second = cands.find(x => x !== first && x.sat >= 0.18 && dist(x, first) > 90);
        if (!second) {
          const l = lum(first.hex);
          const one = l > 0.4 ? { main: mix(first.hex, '#000000', 0.55), accent: first.hex } : { main: first.hex, accent: mix(first.hex, '#FFFFFF', 0.55) };
          return resolve({ main: one.main.toUpperCase(), accent: one.accent.toUpperCase() });
        }
        const [main, accent] = lum(first.hex) <= lum(second.hex) ? [first.hex, second.hex] : [second.hex, first.hex];
        resolve({ main: main.toUpperCase(), accent: accent.toUpperCase() });
      } catch { resolve(null); }
    };
    img.src = src;
  });
}

export function SchoolLogo({ school, size = 'md', theme }) {
  const t = theme || reportTheme(school);
  const dim = size === 'lg' ? 'w-16 h-16 rc-logo' : 'w-12 h-12';
  if (school?.logo) {
    return (
      <img
        src={school.logo}
        alt={`${school.name || 'School'} logo`}
        className={`${dim} rounded-xl object-contain bg-white p-1 border-2 flex-none`}
        style={{ borderColor: t.accent }}
      />
    );
  }
  const letters = initials(school?.name || 'SIS');
  return (
    <div
      aria-label={`${school?.name || 'School'} crest`}
      className={`${dim} rounded-xl bg-white border-2 flex flex-col items-center justify-center flex-none shadow-xs`}
      style={{ borderColor: t.accent, color: t.ink }}
    >
      <svg className="w-5 h-5" style={{ color: t.light ? t.ink : t.main }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
        <path d="M12 2L4 5.5v6.2c0 5.1 3.4 9.6 8 10.8 4.6-1.2 8-5.7 8-10.8V5.5L12 2z" />
        <path d="M8.5 11.5l2.3 2.3 4.7-4.8" />
      </svg>
      <span className="text-[10px] font-extrabold leading-none tracking-tight">{letters}</span>
    </div>
  );
}

// Small live preview of the report card header, used in Settings
export function ReportColourPreview({ school, colors }) {
  const t = reportTheme(school, colors);
  return (
    <div className="rounded-xl overflow-hidden border shadow-xs bg-white" style={{ borderColor: t.line }} aria-label="Report card colour preview">
      <div className="px-4 py-3.5 flex items-center justify-between gap-3 border-b-4" style={{ background: t.head, color: t.headText, borderBottomColor: t.accent }}>
        <div className="flex items-center gap-3 min-w-0">
          <SchoolLogo school={school} theme={t} />
          <div className="min-w-0">
            <div className="text-[14px] font-extrabold uppercase tracking-wide truncate" style={{ color: t.headText }}>{school?.name || 'Your school'}</div>
            {school?.motto ? <div className="text-[11px] italic truncate" style={{ color: t.headSoft }}>&ldquo;{school.motto}&rdquo;</div> : null}
          </div>
        </div>
        <span className="hidden sm:inline-block px-2 py-0.5 rounded-md border text-[9px] font-bold tracking-wider uppercase flex-none" style={{ background: t.badgeBg, borderColor: t.badgeLine, color: t.headText }}>Report card</span>
      </div>
      <div className="p-3 text-[12px]">
        <div className="grid grid-cols-[1fr_auto_auto] gap-x-6 px-2.5 py-1.5 rounded-md font-semibold" style={{ background: t.th, color: t.ink }}>
          <span>Subject</span><span>Total</span><span>Grade</span>
        </div>
        {[['Mathematics', 86, 'A'], ['English Language', 64, 'B']].map(([sub, n, g], i) => (
          <div key={sub} className="grid grid-cols-[1fr_auto_auto] gap-x-6 items-center px-2.5 py-1.5" style={{ background: i % 2 ? t.zebra : '#FFFFFF' }}>
            <span>{sub}</span>
            <b className="text-center w-8" style={{ color: t.ink }}>{n}</b>
            <span className={`inline-block px-2 rounded-full text-[10px] font-bold ${g === 'A' ? 'bg-[#DCFCE7] text-[#166534]' : ''}`} style={g === 'A' ? undefined : { background: t.tint, color: t.ink }}>{g}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// Early years skill ratings (Creche, Nursery, KG)
const EARLY_RATINGS = [
  ['Emerging', 'Just starting to show this skill', '#FFF6E5', '#8A5300'],
  ['Developing', 'Can do it with some help', '#EEF7FC', '#1B6FA3'],
  ['Achieved', 'Can do it confidently on their own', '#E9F8F5', '#0A6B5F']
];
function RatingDots({ rating }) {
  const at = EARLY_RATINGS.findIndex(r => r[0] === rating);
  return (
    <span className="inline-flex items-center gap-1" aria-label={rating || 'Not rated'}>
      {EARLY_RATINGS.map((r, i) => (
        <span key={r[0]} className="w-3.5 h-3.5 rounded-full border" style={i <= at ? { background: EARLY_RATINGS[at][3], borderColor: EARLY_RATINGS[at][3] } : { borderColor: '#CBD7E1' }} />
      ))}
    </span>
  );
}

const DEFAULT_GRADES = [
  ['A', 70, 'Excellent'], ['B', 60, 'Very good'], ['C', 50, 'Good'],
  ['D', 45, 'Fair'], ['E', 40, 'Pass'], ['F', 0, 'Fail']
];
const fmt = n => (n == null ? '—' : Number.isInteger(n) ? String(n) : Number(n).toFixed(1));
const shortTerm = l => String(l).split(',')[0];

function GradePill({ grade }) {
  const tone = grade === 'A' ? 'bg-[#DCFCE7] text-[#166534]' : grade === 'F' ? 'bg-[#FEE2E2] text-[#B91C1C]' : 'bg-(--rc-tint) text-(color:--rc-ink)';
  return <span className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold ${tone}`}>{grade}</span>;
}

function Stat({ label, value, tone = 'text-(color:--rc-ink)' }) {
  return (
    <div className="bg-white border border-(color:--rc-line) rounded-lg px-3 py-2 text-center">
      <div className="text-[11px] text-[#4A5C73]">{label}</div>
      <div className={`text-[15px] font-extrabold ${tone}`}>{value}</div>
    </div>
  );
}

const promotionText = p =>
  !p ? null : p.decision === 'graduate' ? 'Graduated' : p.decision === 'withdraw' ? 'Withdrawn' : p.decision === 'repeat' ? `To repeat ${p.to}` : `Promoted to ${p.to}`;

export function ReportCardSheet({ school, student, cls, term, report, colors }) {
  const t = reportTheme(school, colors);
  const grades = school?.settings?.grades || DEFAULT_GRADES;
  const displayCls = cls || student?.cls || '';
  const th = 'py-2 px-2.5 font-semibold text-center';
  const td = 'py-2 px-2.5 border-t border-(color:--rc-line) text-center';
  const cum = report.cum;
  const att = report.attendance;
  const promo = promotionText(report.promotion);
  // CA and exam marks come from the school's score setup; show them in the header when every subject uses the same
  const same = k => { const v = (report.rows || []).map(r => r[k]).filter(x => x != null); return v.length && v.every(x => x === v[0]) ? v[0] : null; };
  const caMax = same('caMax'), examMax = same('examMax');
  // lots of rows (e.g. many subjects plus the cumulative table): print tighter so it still fits one A4 page
  const dense = (report.rows?.length || 0) + (cum ? cum.subjects.length + 3 : 0) > 26;

  return (
    <div
      className={`sis-print-card rc-card ${dense ? 'rc-dense ' : ''}bg-white border border-(color:--rc-line) rounded-2xl overflow-hidden shadow-[0_6px_20px_rgba(11,37,69,0.08)]`}
      style={{ '--rc-ink': t.ink, '--rc-th': t.th, '--rc-zebra': t.zebra, '--rc-tint': t.tint, '--rc-line': t.line }}
    >
      {/* School header in the school's own colours */}
      <div
        className="rc-head px-7 py-6 max-sm:px-4 max-sm:py-4 flex items-center justify-between gap-4 flex-wrap border-b-4"
        style={{ background: t.head, color: t.headText, borderBottomColor: t.accent }}
      >
        <div className="flex items-center gap-4 min-w-0">
          <SchoolLogo school={school} size="lg" theme={t} />
          <div className="min-w-0">
            <h2 className="text-[22px] max-sm:text-[18px] leading-7 font-extrabold tracking-wide uppercase m-0" style={{ color: t.headText }}>
              {school?.name || 'School Information System'}
            </h2>
            {school?.motto ? <div className="text-[12px] italic mt-0.5" style={{ color: t.headSoft }}>&ldquo;{school.motto}&rdquo;</div> : null}
            <div className="text-[12px] mt-1" style={{ color: t.headSoft }}>
              {[school?.address, school?.phone, school?.email].filter(Boolean).join(' · ') || school?.city || ''}
            </div>
          </div>
        </div>
        <div className="text-right max-sm:text-left">
          <span className="inline-block px-3 py-1 rounded-md border text-[11px] font-bold tracking-wider uppercase" style={{ background: t.badgeBg, borderColor: t.badgeLine, color: t.headText }}>
            {report.early ? 'Early Years Report' : cum ? 'Cumulative Report Card' : 'Terminal Report Card'}
          </span>
          <div className="text-[14px] font-bold mt-1.5" style={{ color: t.headText }}>{term}</div>
        </div>
      </div>

      <div className="rc-body p-6 max-sm:p-4 flex flex-col gap-5">
        {/* Student and summary */}
        <div className="rc-student bg-(--rc-zebra) border border-(color:--rc-line) rounded-xl p-4 flex flex-col gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            {student?.photo ? (
              <img src={student.photo} alt={student.name} className="rc-photo w-14 h-16 rounded-lg object-cover border border-(color:--rc-line) flex-none" />
            ) : (
              <div className="rc-photo w-14 h-14 rounded-lg bg-(--rc-tint) text-(color:--rc-ink) font-bold text-[15px] flex items-center justify-center flex-none">
                {initials(student?.name || report.name || '')}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-[18px] font-bold text-(color:--rc-ink)">{student?.name || report.name}</div>
              <div className="text-[12px] text-[#4A5C73]">
                Admission No: <strong className="text-(color:--rc-ink)">{student?.id || report.id}</strong>
                {displayCls ? <> · Class: <strong className="text-(color:--rc-ink)">{displayCls}</strong></> : null}
                {report.formTeacher ? <> · Form teacher: <strong className="text-(color:--rc-ink)">{report.formTeacher}</strong></> : null}
              </div>
            </div>
          </div>
          {report.early ? (
          <div className="rc-stats grid grid-cols-4 max-md:grid-cols-2 gap-2.5">
            <Stat label="Achieved" value={`${report.counts.Achieved} of ${report.subjects}`} tone="text-[#0A6B5F]" />
            <Stat label="Developing" value={report.counts.Developing} />
            <Stat label="Emerging" value={report.counts.Emerging} />
            <Stat label="Attendance" value={att ? `${att.present} / ${att.opened}` : '—'} />
          </div>
          ) : (
          <div className="rc-stats grid grid-cols-6 max-md:grid-cols-3 max-sm:grid-cols-2 gap-2.5">
            <Stat label="Total score" value={`${fmt(report.total)} / ${report.max}`} />
            <Stat label="Average" value={`${fmt(report.avg)}%`} tone="text-(color:--rc-ink)" />
            <Stat label="Position" value={`${ordinal(report.pos)} of ${report.of}`} />
            <Stat label="Overall grade" value={report.grade} tone="text-[#166534]" />
            <Stat label="Class average" value={report.classAvg == null ? '—' : `${fmt(report.classAvg)}%`} />
            <Stat label="Attendance" value={att ? `${att.present} / ${att.opened}` : '—'} />
          </div>
          )}
        </div>

        {/* Learning areas (early years) */}
        {report.early ? (
        <div className="border border-(color:--rc-line) rounded-xl overflow-x-auto">
          <table className="rc-table w-full border-collapse text-[12.5px]">
            <thead>
              <tr className="bg-(--rc-th) text-(color:--rc-ink)">
                <th className="py-2 px-2.5 font-semibold text-left">Learning area</th>
                <th className="py-2 px-2.5 font-semibold text-left">Progress</th>
                <th className="py-2 px-2.5 font-semibold text-left">Rating</th>
                <th className="py-2 px-2.5 font-semibold text-left">Teacher&rsquo;s remark</th>
              </tr>
            </thead>
            <tbody>
              {(report.rows || []).map((r, idx) => {
                const k = EARLY_RATINGS.find(x => x[0] === r.rating);
                return (
                  <tr key={r.subject} className={idx % 2 ? 'bg-(--rc-zebra)' : 'bg-white'}>
                    <td className="py-2.5 px-2.5 border-t border-(color:--rc-line) font-medium">{r.subject}</td>
                    <td className="py-2.5 px-2.5 border-t border-(color:--rc-line)"><RatingDots rating={r.rating} /></td>
                    <td className="py-2.5 px-2.5 border-t border-(color:--rc-line)">
                      {k ? <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-bold" style={{ background: k[2], color: k[3] }}>{k[0]}</span> : '—'}
                    </td>
                    <td className="py-2.5 px-2.5 border-t border-(color:--rc-line) text-[#4A5C73]">{r.remark || '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        ) : (
        <div className="border border-(color:--rc-line) rounded-xl overflow-x-auto">
          <table className="rc-table w-full border-collapse text-[12.5px]">
            <thead>
              <tr className="bg-(--rc-th) text-(color:--rc-ink)">
                <th className="py-2 px-2.5 font-semibold text-left">Subject</th>
                <th className={th}>CA{caMax ? <div className="font-normal text-[10px]">{caMax}</div> : null}</th>
                <th className={th}>Exam{examMax ? <div className="font-normal text-[10px]">{examMax}</div> : null}</th>
                <th className={th}>Total<div className="font-normal text-[10px]">100</div></th>
                <th className={th}>Grade</th>
                <th className={th}>Class avg</th>
                <th className={th}>Highest</th>
                <th className={th}>Lowest</th>
                <th className={th}>Position</th>
                <th className="py-2 px-2.5 font-semibold text-left">Remark</th>
              </tr>
            </thead>
            <tbody>
              {(report.rows || []).map((r, idx) => (
                <tr key={r.subject} className={idx % 2 ? 'bg-(--rc-zebra)' : 'bg-white'}>
                  <td className="py-2 px-2.5 border-t border-(color:--rc-line) font-medium text-left">{r.subject}</td>
                  <td className={td}>{fmt(r.ca)}</td>
                  <td className={td}>{fmt(r.exam)}</td>
                  <td className={`${td} font-bold text-(color:--rc-ink)`}>{fmt(r.total)}</td>
                  <td className={td}><GradePill grade={r.grade} /></td>
                  <td className={td}>{fmt(r.classAvg)}</td>
                  <td className={td}>{fmt(r.high)}</td>
                  <td className={td}>{fmt(r.low)}</td>
                  <td className={td}>{ordinal(r.pos)} of {r.of}</td>
                  <td className="py-2 px-2.5 border-t border-(color:--rc-line) text-[#4A5C73] text-left">{r.remark || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        )}

        {/* Cumulative (session to date) */}
        {cum ? (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <strong className="text-(color:--rc-ink) text-[14px]">Cumulative result, {String(term).split(', ')[1]} session</strong>
              <span className="text-[12px] text-[#4A5C73]">
                Cumulative average <strong className="text-(color:--rc-ink)">{fmt(cum.avg)}%</strong> · Position{' '}
                <strong className="text-(color:--rc-ink)">{ordinal(cum.pos)} of {cum.of}</strong> · Grade <strong className="text-(color:--rc-ink)">{cum.grade}</strong>
              </span>
            </div>
            <div className="border border-(color:--rc-line) rounded-xl overflow-x-auto">
              <table className="rc-table w-full border-collapse text-[12.5px]">
                <thead>
                  <tr className="bg-(--rc-th) text-(color:--rc-ink)">
                    <th className="py-2 px-2.5 font-semibold text-left">Subject</th>
                    {cum.terms.map(t => <th key={t} className={th}>{shortTerm(t)}</th>)}
                    <th className={th}>Average</th>
                  </tr>
                </thead>
                <tbody>
                  {cum.subjects.map((r, idx) => (
                    <tr key={r.subject} className={idx % 2 ? 'bg-(--rc-zebra)' : 'bg-white'}>
                      <td className="py-2 px-2.5 border-t border-(color:--rc-line) font-medium text-left">{r.subject}</td>
                      {r.scores.map((v, i) => <td key={i} className={td}>{fmt(v)}</td>)}
                      <td className={`${td} font-bold text-(color:--rc-ink)`}>{fmt(r.avg)}</td>
                    </tr>
                  ))}
                  <tr className="bg-(--rc-th)">
                    <td className="py-2 px-2.5 border-t border-(color:--rc-line) font-semibold text-left">Term average</td>
                    {cum.termAvgs.map((v, i) => <td key={i} className={`${td} font-semibold`}>{v == null ? '—' : `${fmt(v)}%`}</td>)}
                    <td className={`${td} font-bold text-(color:--rc-ink)`}>{fmt(cum.avg)}%</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        ) : null}

        {/* Comments */}
        <div className="rc-comments grid grid-cols-2 max-sm:grid-cols-1 gap-3 text-[13px]">
          <div className="border border-(color:--rc-line) rounded-xl p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[#4A5C73] mb-1">Form teacher&rsquo;s comment</div>
            <div className="min-h-10">{report.comments?.teacher || <span className="text-[#94A3B8]">—</span>}</div>
          </div>
          <div className="border border-(color:--rc-line) rounded-xl p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[#4A5C73] mb-1">Principal&rsquo;s comment</div>
            <div className="min-h-10">{report.comments?.principal || <span className="text-[#94A3B8]">—</span>}</div>
          </div>
        </div>
        <div className="rc-info flex flex-wrap gap-x-6 gap-y-1 text-[13px]">
          {att ? <span>Days present: <strong>{att.present}</strong> of <strong>{att.opened}</strong> (absent {att.absent})</span> : null}
          {report.nextTermBegins ? <span>Next term begins: <strong>{fmtDay(report.nextTermBegins)}</strong></span> : null}
          {promo ? <span>Promotion status: <strong>{promo}</strong></span> : null}
        </div>

        {/* Grading key */}
        <div className="rc-key flex flex-wrap gap-2 items-center text-[11px]">
          <span className="font-semibold text-[#4A5C73]">{report.early ? 'Rating key:' : 'Grading key:'}</span>
          {report.early
            ? EARLY_RATINGS.map(r => (
              <span key={r[0]} className="px-2.5 py-0.5 rounded-md" style={{ background: r[2], color: r[3] }}><b>{r[0]}</b>: {r[1]}</span>
            ))
            : grades.map(g => (
              <span key={g[0]} className="bg-(--rc-zebra) border border-(color:--rc-line) px-2.5 py-0.5 rounded-md text-(color:--rc-ink)">
                <b>{g[0]}</b>: {g[1]}+ ({g[2]})
              </span>
            ))}
        </div>

        {/* Signatures */}
        <div className="rc-sign pt-4 border-t border-dashed border-[#C5CDD6] grid grid-cols-3 max-sm:grid-cols-1 gap-6 text-[12px] text-[#4A5C73]">
          <div>
            <div className="h-7 border-b border-[#94A3B8] mb-1.5" />
            Form Teacher Signature
          </div>
          <div>
            <div className="h-7 border-b border-[#94A3B8] mb-1.5" />
            Principal / Head Signature &amp; Stamp
          </div>
          <div>
            <div className="h-7 border-b border-[#94A3B8] mb-1.5 flex items-end font-semibold text-(color:--rc-ink)">
              {new Date().toLocaleDateString('en-GB')}
            </div>
            Date Issued
          </div>
        </div>
      </div>
    </div>
  );
}

/* Download the report card as a standalone HTML file that looks exactly like the on-screen card.
   It renders the same component and copies the app's stylesheet into the file. */
export async function downloadReportCardHtml({ school, student, cls, term, report }) {
  const { renderToStaticMarkup } = await import('react-dom/server');
  let body = renderToStaticMarkup(<ReportCardSheet school={school} student={student} cls={cls} term={term} report={report} />);
  // photos and logos are files on the server: put them inside the download so it works offline
  const srcs = [...new Set([...body.matchAll(/src="(\/uploads\/[^"]+)"/g)].map(m => m[1]))];
  for (const u of srcs) {
    try {
      const blob = await (await fetch(u, { credentials: 'same-origin' })).blob();
      const dataUrl = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); });
      body = body.split(`src="${u}"`).join(`src="${dataUrl}"`);
    } catch { /* leave the link as it is */ }
  }
  let css = '';
  for (const sheet of Array.from(document.styleSheets)) {
    try { css += Array.from(sheet.cssRules).map(r => r.cssText).join('\n'); } catch { /* cross-origin sheet */ }
  }
  const esc = v => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(school?.name || 'School')} — Report Card (${esc(student?.name || report?.name || '')})</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" />
<style>${css}</style></head>
<body style="background:#F3F7F9;padding:24px;margin:0"><div style="max-width:960px;margin:0 auto">${body}</div></body></html>`;
  const safe = s => String(s || '').replace(/[^a-zA-Z0-9_-]+/g, '-');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  a.download = `Report-Card-${safe(student?.id || report?.id)}-${safe(term)}.html`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
