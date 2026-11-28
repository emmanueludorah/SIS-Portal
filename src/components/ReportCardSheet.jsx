import React from 'react';
import { fmtDay, initials, ordinal } from '../lib/format';

export function SchoolLogo({ school, size = 'md' }) {
  const dim = size === 'lg' ? 'w-16 h-16' : 'w-12 h-12';
  if (school?.logo) {
    return (
      <img
        src={school.logo}
        alt={`${school.name || 'School'} logo`}
        className={`${dim} rounded-xl object-contain bg-white p-1 border border-white/25 flex-none`}
      />
    );
  }
  const letters = initials(school?.name || 'SIS');
  return (
    <div
      aria-label={`${school?.name || 'School'} crest`}
      className={`${dim} rounded-xl bg-white text-sis-navy border-2 border-[#FACC15] flex flex-col items-center justify-center flex-none shadow-xs`}
    >
      <svg className="w-5 h-5 text-sis-blue" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
        <path d="M12 2L4 5.5v6.2c0 5.1 3.4 9.6 8 10.8 4.6-1.2 8-5.7 8-10.8V5.5L12 2z" />
        <path d="M8.5 11.5l2.3 2.3 4.7-4.8" />
      </svg>
      <span className="text-[10px] font-extrabold leading-none tracking-tight">{letters}</span>
    </div>
  );
}

const DEFAULT_GRADES = [
  ['A', 70, 'Excellent'], ['B', 60, 'Very good'], ['C', 50, 'Good'],
  ['D', 45, 'Fair'], ['E', 40, 'Pass'], ['F', 0, 'Fail']
];
const fmt = n => (n == null ? '—' : Number.isInteger(n) ? String(n) : Number(n).toFixed(1));
const shortTerm = l => String(l).split(',')[0];

function GradePill({ grade }) {
  const tone = grade === 'A' ? 'bg-[#DCFCE7] text-[#166534]' : grade === 'F' ? 'bg-[#FEE2E2] text-[#B42318]' : 'bg-sis-tint text-[#12408F]';
  return <span className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold ${tone}`}>{grade}</span>;
}

function Stat({ label, value, tone = 'text-sis-navy' }) {
  return (
    <div className="bg-white border border-sis-border rounded-lg px-3 py-2 text-center">
      <div className="text-[11px] text-[#4B5A6D]">{label}</div>
      <div className={`text-[15px] font-extrabold ${tone}`}>{value}</div>
    </div>
  );
}

const promotionText = p =>
  !p ? null : p.decision === 'graduate' ? 'Graduated' : p.decision === 'withdraw' ? 'Withdrawn' : p.decision === 'repeat' ? `To repeat ${p.to}` : `Promoted to ${p.to}`;

export function ReportCardSheet({ school, student, cls, term, report }) {
  const grades = school?.settings?.grades || DEFAULT_GRADES;
  const displayCls = cls || student?.cls || '';
  const th = 'py-2 px-2.5 font-semibold text-center';
  const td = 'py-2 px-2.5 border-t border-sis-border text-center';
  const cum = report.cum;
  const att = report.attendance;
  const promo = promotionText(report.promotion);

  return (
    <div className="sis-print-card bg-white border border-sis-border rounded-2xl overflow-hidden shadow-[0_6px_20px_rgba(15,42,92,0.08)]">
      {/* School header */}
      <div className="bg-linear-to-r from-sis-navy to-sis-blue text-white px-7 py-6 max-sm:px-4 max-sm:py-4 flex items-center justify-between gap-4 flex-wrap border-b-4 border-[#FACC15]">
        <div className="flex items-center gap-4 min-w-0">
          <SchoolLogo school={school} size="lg" />
          <div className="min-w-0">
            <h2 className="text-[22px] max-sm:text-[18px] leading-7 font-extrabold tracking-wide uppercase text-white m-0">
              {school?.name || 'School Information System'}
            </h2>
            {school?.motto ? <div className="text-[12px] italic text-white/90 mt-0.5">&ldquo;{school.motto}&rdquo;</div> : null}
            <div className="text-[12px] text-white/85 mt-1">
              {[school?.address, school?.phone, school?.email].filter(Boolean).join(' · ') || school?.city || ''}
            </div>
          </div>
        </div>
        <div className="text-right max-sm:text-left">
          <span className="inline-block px-3 py-1 rounded-md bg-white/15 border border-white/30 text-[11px] font-bold tracking-wider uppercase text-white">
            {cum ? 'Cumulative Report Card' : 'Terminal Report Card'}
          </span>
          <div className="text-[14px] font-bold text-white mt-1.5">{term}</div>
        </div>
      </div>

      <div className="p-6 max-sm:p-4 flex flex-col gap-5">
        {/* Student and summary */}
        <div className="bg-sis-zebra border border-sis-border rounded-xl p-4 flex flex-col gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            {student?.photo ? (
              <img src={student.photo} alt={student.name} className="w-14 h-16 rounded-lg object-cover border border-sis-border flex-none" />
            ) : (
              <div className="w-14 h-14 rounded-lg bg-sis-tint text-[#12408F] font-bold text-[15px] flex items-center justify-center flex-none">
                {initials(student?.name || report.name || '')}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-[18px] font-bold text-sis-navy">{student?.name || report.name}</div>
              <div className="text-[12px] text-[#4B5A6D]">
                Admission No: <strong className="text-[#0F1B2D]">{student?.id || report.id}</strong>
                {displayCls ? <> · Class: <strong className="text-[#0F1B2D]">{displayCls}</strong></> : null}
                {report.formTeacher ? <> · Form teacher: <strong className="text-[#0F1B2D]">{report.formTeacher}</strong></> : null}
              </div>
            </div>
          </div>
          <div className="grid grid-cols-6 max-md:grid-cols-3 max-sm:grid-cols-2 gap-2.5">
            <Stat label="Total score" value={`${fmt(report.total)} / ${report.max}`} />
            <Stat label="Average" value={`${fmt(report.avg)}%`} tone="text-sis-blue" />
            <Stat label="Position" value={`${ordinal(report.pos)} of ${report.of}`} />
            <Stat label="Overall grade" value={report.grade} tone="text-[#166534]" />
            <Stat label="Class average" value={report.classAvg == null ? '—' : `${fmt(report.classAvg)}%`} />
            <Stat label="Attendance" value={att ? `${att.present} / ${att.opened}` : '—'} />
          </div>
        </div>

        {/* Subjects */}
        <div className="border border-sis-border rounded-xl overflow-x-auto">
          <table className="w-full border-collapse text-[12.5px]">
            <thead>
              <tr className="bg-sis-th text-sis-navy">
                <th className="py-2 px-2.5 font-semibold text-left">Subject</th>
                <th className={th}>CA<div className="font-normal text-[10px]">50</div></th>
                <th className={th}>Exam<div className="font-normal text-[10px]">50</div></th>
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
                <tr key={r.subject} className={idx % 2 ? 'bg-sis-zebra' : 'bg-white'}>
                  <td className="py-2 px-2.5 border-t border-sis-border font-medium text-left">{r.subject}</td>
                  <td className={td}>{fmt(r.ca)}</td>
                  <td className={td}>{fmt(r.exam)}</td>
                  <td className={`${td} font-bold text-sis-navy`}>{fmt(r.total)}</td>
                  <td className={td}><GradePill grade={r.grade} /></td>
                  <td className={td}>{fmt(r.classAvg)}</td>
                  <td className={td}>{fmt(r.high)}</td>
                  <td className={td}>{fmt(r.low)}</td>
                  <td className={td}>{ordinal(r.pos)} of {r.of}</td>
                  <td className="py-2 px-2.5 border-t border-sis-border text-[#4B5A6D] text-left">{r.remark || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Cumulative (session to date) */}
        {cum ? (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <strong className="text-sis-navy text-[14px]">Cumulative result, {String(term).split(', ')[1]} session</strong>
              <span className="text-[12px] text-[#4B5A6D]">
                Cumulative average <strong className="text-[#0F1B2D]">{fmt(cum.avg)}%</strong> · Position{' '}
                <strong className="text-[#0F1B2D]">{ordinal(cum.pos)} of {cum.of}</strong> · Grade <strong className="text-[#0F1B2D]">{cum.grade}</strong>
              </span>
            </div>
            <div className="border border-sis-border rounded-xl overflow-x-auto">
              <table className="w-full border-collapse text-[12.5px]">
                <thead>
                  <tr className="bg-sis-th text-sis-navy">
                    <th className="py-2 px-2.5 font-semibold text-left">Subject</th>
                    {cum.terms.map(t => <th key={t} className={th}>{shortTerm(t)}</th>)}
                    <th className={th}>Average</th>
                  </tr>
                </thead>
                <tbody>
                  {cum.subjects.map((r, idx) => (
                    <tr key={r.subject} className={idx % 2 ? 'bg-sis-zebra' : 'bg-white'}>
                      <td className="py-2 px-2.5 border-t border-sis-border font-medium text-left">{r.subject}</td>
                      {r.scores.map((v, i) => <td key={i} className={td}>{fmt(v)}</td>)}
                      <td className={`${td} font-bold text-sis-navy`}>{fmt(r.avg)}</td>
                    </tr>
                  ))}
                  <tr className="bg-sis-th/60">
                    <td className="py-2 px-2.5 border-t border-sis-border font-semibold text-left">Term average</td>
                    {cum.termAvgs.map((v, i) => <td key={i} className={`${td} font-semibold`}>{v == null ? '—' : `${fmt(v)}%`}</td>)}
                    <td className={`${td} font-bold text-sis-navy`}>{fmt(cum.avg)}%</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        ) : null}

        {/* Comments */}
        <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-3 text-[13px]">
          <div className="border border-sis-border rounded-xl p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[#4B5A6D] mb-1">Form teacher&rsquo;s comment</div>
            <div className="min-h-10">{report.comments?.teacher || <span className="text-[#94A3B8]">—</span>}</div>
          </div>
          <div className="border border-sis-border rounded-xl p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[#4B5A6D] mb-1">Principal&rsquo;s comment</div>
            <div className="min-h-10">{report.comments?.principal || <span className="text-[#94A3B8]">—</span>}</div>
          </div>
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-[13px]">
          {att ? <span>Days present: <strong>{att.present}</strong> of <strong>{att.opened}</strong> (absent {att.absent})</span> : null}
          {report.nextTermBegins ? <span>Next term begins: <strong>{fmtDay(report.nextTermBegins)}</strong></span> : null}
          {promo ? <span>Promotion status: <strong>{promo}</strong></span> : null}
        </div>

        {/* Grading key */}
        <div className="flex flex-wrap gap-2 items-center text-[11px]">
          <span className="font-semibold text-[#4B5A6D]">Grading key:</span>
          {grades.map(g => (
            <span key={g[0]} className="bg-sis-bg border border-sis-border px-2.5 py-0.5 rounded-md text-[#0F1B2D]">
              <b>{g[0]}</b>: {g[1]}+ ({g[2]})
            </span>
          ))}
        </div>

        {/* Signatures */}
        <div className="pt-4 border-t border-dashed border-[#C5CDD6] grid grid-cols-3 max-sm:grid-cols-1 gap-6 text-[12px] text-[#4B5A6D]">
          <div>
            <div className="h-7 border-b border-[#94A3B8] mb-1.5" />
            Form Teacher Signature
          </div>
          <div>
            <div className="h-7 border-b border-[#94A3B8] mb-1.5" />
            Principal / Head Signature &amp; Stamp
          </div>
          <div>
            <div className="h-7 border-b border-[#94A3B8] mb-1.5 flex items-end font-semibold text-[#0F1B2D]">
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
<body style="background:#F1F5FC;padding:24px;margin:0"><div style="max-width:960px;margin:0 auto">${body}</div></body></html>`;
  const safe = s => String(s || '').replace(/[^a-zA-Z0-9_-]+/g, '-');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  a.download = `Report-Card-${safe(student?.id || report?.id)}-${safe(term)}.html`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
