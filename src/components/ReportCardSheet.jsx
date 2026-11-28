import React from 'react';
import { initials, ordinal } from '../lib/format';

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

function escapeHtml(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function downloadReportCardHtml({ school, student, cls, term, report }) {
  const safeId = String(student?.id || 'student').replace(/[^a-zA-Z0-9_-]+/g, '-');
  const safeTerm = String(term || 'term').replace(/[^a-zA-Z0-9_-]+/g, '-');
  const grades = school?.settings?.grades || [
    ['A', 70, 'Excellent'], ['B', 60, 'Very good'], ['C', 50, 'Good'],
    ['D', 45, 'Fair'], ['E', 40, 'Pass'], ['F', 0, 'Fail']
  ];
  const logoHtml = school?.logo
    ? `<img src="${escapeHtml(school.logo)}" alt="School logo" style="width:68px;height:68px;border-radius:12px;object-fit:contain;background:#fff;padding:4px;border:2px solid #facc15;" />`
    : `<div style="width:68px;height:68px;border-radius:12px;background:#fff;color:#0F2A5C;border:2px solid #facc15;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:20px;flex:none;">${escapeHtml(initials(school?.name || 'SIS'))}</div>`;

  const rowsHtml = (report?.rows || []).map((r, i) => `
    <tr style="background:${i % 2 ? '#F7FAFF' : '#FFFFFF'}">
      <td style="padding:10px 12px;border-bottom:1px solid #D9E2F1;font-weight:500;">${escapeHtml(r.subject)}</td>
      <td style="padding:10px 12px;border-bottom:1px solid #D9E2F1;text-align:center;">${escapeHtml(r.ca)}</td>
      <td style="padding:10px 12px;border-bottom:1px solid #D9E2F1;text-align:center;">${escapeHtml(r.exam)}</td>
      <td style="padding:10px 12px;border-bottom:1px solid #D9E2F1;text-align:center;font-weight:700;color:#0F2A5C;">${escapeHtml(r.total)}</td>
      <td style="padding:10px 12px;border-bottom:1px solid #D9E2F1;text-align:center;"><span style="display:inline-block;padding:2px 10px;border-radius:999px;font-weight:700;font-size:12px;background:${r.grade === 'A' ? '#DCFCE7' : r.grade === 'F' ? '#FEE2E2' : '#E3ECFC'};color:${r.grade === 'A' ? '#166534' : r.grade === 'F' ? '#B42318' : '#12408F'};">${escapeHtml(r.grade)}</span></td>
      <td style="padding:10px 12px;border-bottom:1px solid #D9E2F1;text-align:center;">${escapeHtml(ordinal(r.pos))} of ${escapeHtml(r.of)}</td>
      <td style="padding:10px 12px;border-bottom:1px solid #D9E2F1;color:#4B5A6D;">${escapeHtml(r.remark || '—')}</td>
    </tr>
  `).join('');

  const gradeKeyHtml = grades.map(g => `<span style="background:#F1F5FC;border:1px solid #D9E2F1;padding:4px 10px;border-radius:8px;font-size:12px;"><b>${escapeHtml(g[0])}</b>: ${escapeHtml(g[1])}+ (${escapeHtml(g[2])})</span>`).join(' ');

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(school?.name || 'School')} — Report Card (${escapeHtml(student?.name || '')})</title>
</head>
<body style="margin:0;padding:24px;background:#F1F5FC;font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#0F1B2D;">
  <div style="max-width:860px;margin:0 auto;background:#fff;border:1px solid #D9E2F1;border-radius:16px;overflow:hidden;box-shadow:0 8px 24px rgba(15,42,92,0.08);">
    <div style="background:linear-gradient(135deg,#0F2A5C,#1F5FD6);color:#fff;padding:24px 28px;display:flex;align-items:center;justify-content:space-between;gap:18px;flex-wrap:wrap;border-bottom:4px solid #FACC15;">
      <div style="display:flex;align-items:center;gap:16px;">
        ${logoHtml}
        <div>
          <h1 style="margin:0;font-size:22px;font-weight:800;letter-spacing:0.02em;text-transform:uppercase;">${escapeHtml(school?.name || 'School')}</h1>
          ${school?.motto ? `<div style="font-size:12px;font-style:italic;opacity:0.9;margin-top:2px;">"${escapeHtml(school.motto)}"</div>` : ''}
          <div style="font-size:12px;opacity:0.85;margin-top:4px;">${escapeHtml([school?.address, school?.phone, school?.email].filter(Boolean).join(' · '))}</div>
        </div>
      </div>
      <div style="text-align:right;">
        <div style="display:inline-block;background:rgba(255,255,255,0.16);border:1px solid rgba(255,255,255,0.3);padding:6px 12px;border-radius:8px;font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;">Terminal Report Card</div>
        <div style="font-size:14px;font-weight:700;margin-top:6px;">${escapeHtml(term)}</div>
      </div>
    </div>

    <div style="padding:24px 28px;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap;background:#F7FAFF;border:1px solid #D9E2F1;border-radius:12px;padding:16px 20px;margin-bottom:20px;">
        <div>
          <div style="font-size:18px;font-weight:700;color:#0F2A5C;">${escapeHtml(student?.name || '')}</div>
          <div style="font-size:13px;color:#4B5A6D;margin-top:2px;">Admission No: <b>${escapeHtml(student?.id || '')}</b> · Class: <b>${escapeHtml(cls || student?.cls || '')}</b></div>
        </div>
        <div style="display:flex;gap:16px;flex-wrap:wrap;">
          <div style="text-align:center;background:#fff;border:1px solid #D9E2F1;border-radius:10px;padding:8px 14px;">
            <div style="font-size:11px;color:#4B5A6D;">Total</div>
            <div style="font-size:16px;font-weight:800;color:#0F2A5C;">${escapeHtml(report?.total)} / ${escapeHtml(report?.max)}</div>
          </div>
          <div style="text-align:center;background:#fff;border:1px solid #D9E2F1;border-radius:10px;padding:8px 14px;">
            <div style="font-size:11px;color:#4B5A6D;">Average</div>
            <div style="font-size:16px;font-weight:800;color:#1F5FD6;">${escapeHtml(report?.avg)}%</div>
          </div>
          <div style="text-align:center;background:#fff;border:1px solid #D9E2F1;border-radius:10px;padding:8px 14px;">
            <div style="font-size:11px;color:#4B5A6D;">Position</div>
            <div style="font-size:16px;font-weight:800;color:#0F2A5C;">${escapeHtml(ordinal(report?.pos))} of ${escapeHtml(report?.of)}</div>
          </div>
          <div style="text-align:center;background:#fff;border:1px solid #D9E2F1;border-radius:10px;padding:8px 14px;">
            <div style="font-size:11px;color:#4B5A6D;">Overall Grade</div>
            <div style="font-size:16px;font-weight:800;color:#166534;">${escapeHtml(report?.grade)}</div>
          </div>
        </div>
      </div>

      <table style="width:100%;border-collapse:collapse;font-size:13px;border:1px solid #D9E2F1;border-radius:10px;overflow:hidden;">
        <thead>
          <tr style="background:#E6EEFB;color:#0F2A5C;text-align:left;">
            <th style="padding:10px 12px;">Subject</th>
            <th style="padding:10px 12px;text-align:center;">CA</th>
            <th style="padding:10px 12px;text-align:center;">Exam</th>
            <th style="padding:10px 12px;text-align:center;">Total /100</th>
            <th style="padding:10px 12px;text-align:center;">Grade</th>
            <th style="padding:10px 12px;text-align:center;">Position</th>
            <th style="padding:10px 12px;">Remark</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>

      <div style="margin-top:18px;display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <span style="font-size:12px;font-weight:600;color:#4B5A6D;">Grading key:</span>
        ${gradeKeyHtml}
      </div>

      <div style="margin-top:28px;padding-top:18px;border-top:1px dashed #C5CDD6;display:grid;grid-template-columns:repeat(3,1fr);gap:24px;font-size:12px;color:#4B5A6D;">
        <div><div style="height:28px;border-bottom:1px solid #94A3B8;margin-bottom:6px;"></div>Class Teacher Signature</div>
        <div><div style="height:28px;border-bottom:1px solid #94A3B8;margin-bottom:6px;"></div>Principal / Head Signature &amp; Stamp</div>
        <div><div style="height:28px;border-bottom:1px solid #94A3B8;margin-bottom:6px;display:flex;align-items:flex-end;color:#0F1B2D;font-weight:600;">${escapeHtml(new Date().toLocaleDateString('en-GB'))}</div>Date Issued</div>
      </div>
    </div>
  </div>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `Report-Card-${safeId}-${safeTerm}.html`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function ReportCardSheet({ school, student, cls, term, report }) {
  const grades = school?.settings?.grades || [
    ['A', 70, 'Excellent'], ['B', 60, 'Very good'], ['C', 50, 'Good'],
    ['D', 45, 'Fair'], ['E', 40, 'Pass'], ['F', 0, 'Fail']
  ];
  const displayCls = cls || student?.cls || '';

  return (
    <div className="sis-print-card bg-white border border-sis-border rounded-2xl overflow-hidden shadow-[0_6px_20px_rgba(15,42,92,0.08)]">
      {/* School Official Header */}
      <div className="bg-linear-to-r from-sis-navy to-sis-blue text-white px-7 py-6 max-sm:px-4 max-sm:py-4 flex items-center justify-between gap-4 flex-wrap border-b-4 border-[#FACC15]">
        <div className="flex items-center gap-4 min-w-0">
          <SchoolLogo school={school} size="lg" />
          <div className="min-w-0">
            <h2 className="text-[22px] max-sm:text-[18px] leading-7 font-extrabold tracking-wide uppercase text-white m-0">
              {school?.name || 'School Information System'}
            </h2>
            {school?.motto ? (
              <div className="text-[12px] italic text-white/90 mt-0.5">&ldquo;{school.motto}&rdquo;</div>
            ) : null}
            <div className="text-[12px] text-white/85 mt-1 truncate">
              {[school?.address, school?.phone, school?.email].filter(Boolean).join(' · ') || school?.city || ''}
            </div>
          </div>
        </div>
        <div className="text-right max-sm:text-left">
          <span className="inline-block px-3 py-1 rounded-md bg-white/15 border border-white/30 text-[11px] font-bold tracking-wider uppercase text-white">
            Terminal Report Card
          </span>
          <div className="text-[14px] font-bold text-white mt-1.5">{term}</div>
        </div>
      </div>

      <div className="p-6 max-sm:p-4 flex flex-col gap-5">
        {/* Student Identity & Summary */}
        <div className="bg-sis-zebra border border-sis-border rounded-xl p-4 flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-3.5 min-w-0">
            {student?.photo ? (
              <img src={student.photo} alt={student.name} className="w-14 h-16 rounded-lg object-cover border border-sis-border flex-none" />
            ) : (
              <div className="w-14 h-14 rounded-lg bg-sis-tint text-[#12408F] font-bold text-[15px] flex items-center justify-center flex-none">
                {initials(student?.name || '')}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-[18px] font-bold text-sis-navy truncate">{student?.name}</div>
              <div className="text-[12px] text-[#4B5A6D]">
                Admission No: <strong className="text-[#0F1B2D]">{student?.id}</strong>
                {displayCls ? <> · Class: <strong className="text-[#0F1B2D]">{displayCls}</strong></> : null}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-4 max-sm:grid-cols-2 gap-2.5">
            <div className="bg-white border border-sis-border rounded-lg px-3 py-2 text-center">
              <div className="text-[11px] text-[#4B5A6D]">Total Score</div>
              <div className="text-[15px] font-extrabold text-sis-navy">{report.total} / {report.max}</div>
            </div>
            <div className="bg-white border border-sis-border rounded-lg px-3 py-2 text-center">
              <div className="text-[11px] text-[#4B5A6D]">Average</div>
              <div className="text-[15px] font-extrabold text-sis-blue">{report.avg}%</div>
            </div>
            <div className="bg-white border border-sis-border rounded-lg px-3 py-2 text-center">
              <div className="text-[11px] text-[#4B5A6D]">Position</div>
              <div className="text-[15px] font-extrabold text-sis-navy">{ordinal(report.pos)} of {report.of}</div>
            </div>
            <div className="bg-white border border-sis-border rounded-lg px-3 py-2 text-center">
              <div className="text-[11px] text-[#4B5A6D]">Overall Grade</div>
              <div className="text-[15px] font-extrabold text-[#166534]">{report.grade}</div>
            </div>
          </div>
        </div>

        {/* Subjects Table */}
        <div className="border border-sis-border rounded-xl overflow-x-auto">
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr className="bg-sis-th text-sis-navy text-left">
                <th className="py-2.5 px-3 font-semibold">Subject</th>
                <th className="py-2.5 px-3 font-semibold text-center">CA</th>
                <th className="py-2.5 px-3 font-semibold text-center">Exam</th>
                <th className="py-2.5 px-3 font-semibold text-center">Total /100</th>
                <th className="py-2.5 px-3 font-semibold text-center">Grade</th>
                <th className="py-2.5 px-3 font-semibold text-center">Position</th>
                <th className="py-2.5 px-3 font-semibold">Remark</th>
              </tr>
            </thead>
            <tbody>
              {(report.rows || []).map((r, idx) => (
                <tr key={r.subject} className={idx % 2 ? 'bg-sis-zebra' : 'bg-white'}>
                  <td className="py-2.5 px-3 border-t border-sis-border font-medium">{r.subject}</td>
                  <td className="py-2.5 px-3 border-t border-sis-border text-center">{r.ca}</td>
                  <td className="py-2.5 px-3 border-t border-sis-border text-center">{r.exam}</td>
                  <td className="py-2.5 px-3 border-t border-sis-border text-center font-bold text-sis-navy">{r.total}</td>
                  <td className="py-2.5 px-3 border-t border-sis-border text-center">
                    <span
                      className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                        r.grade === 'A'
                          ? 'bg-[#DCFCE7] text-[#166534]'
                          : r.grade === 'F'
                            ? 'bg-[#FEE2E2] text-[#B42318]'
                            : 'bg-sis-tint text-[#12408F]'
                      }`}
                    >
                      {r.grade}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 border-t border-sis-border text-center">{ordinal(r.pos)} of {r.of}</td>
                  <td className="py-2.5 px-3 border-t border-sis-border text-[#4B5A6D]">{r.remark || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Grading Key */}
        <div className="flex flex-wrap gap-2 items-center text-[11px]">
          <span className="font-semibold text-[#4B5A6D]">Grading key:</span>
          {grades.map(g => (
            <span key={g[0]} className="bg-sis-bg border border-sis-border px-2.5 py-0.5 rounded-md text-[#0F1B2D]">
              <b>{g[0]}</b>: {g[1]}+ ({g[2]})
            </span>
          ))}
        </div>

        {/* Official Signatures */}
        <div className="pt-4 border-t border-dashed border-[#C5CDD6] grid grid-cols-3 max-sm:grid-cols-1 gap-6 text-[12px] text-[#4B5A6D]">
          <div>
            <div className="h-7 border-b border-[#94A3B8] mb-1.5" />
            Class Teacher Signature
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
