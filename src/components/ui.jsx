import React, { useEffect, useRef } from 'react';
import QRCode from 'qrcode';
import { initials, pwChecklist } from '../lib/format';

export const CH = {
  Present: ['ok', 'circle'], Approved: ['ok', 'circle'], Published: ['ok', 'circle'],
  Delivered: ['ok', 'circle'], Success: ['ok', 'circle'], Sent: ['ok', 'circle'],
  Active: ['ok', 'circle'], Operational: ['ok', 'circle'], Paid: ['ok', 'circle'],
  Live: ['ok', 'circle'], Yes: ['ok', 'circle'], Marked: ['ok', 'circle'],
  Ready: ['ok', 'circle'], Generated: ['ok', 'circle'], Released: ['ok', 'circle'],
  'Open exam': ['ok', 'circle'], 'Open CA test': ['ok', 'circle'],
  Late: ['warn', 'tri'], Pending: ['warn', 'tri'], Queued: ['warn', 'tri'],
  Degraded: ['warn', 'tri'], 'Needs marking': ['warn', 'tri'], Due: ['warn', 'tri'], Open: ['ok', 'circle'],
  'Upcoming CA test': ['warn', 'tri'], 'CA Test': ['warn', 'tri'],
  Absent: ['bad', 'sq'], Rejected: ['bad', 'sq'], Failed: ['bad', 'sq'],
  Returned: ['bad', 'sq'], Overdue: ['bad', 'sq'], Suspended: ['bad', 'sq'],
  Outage: ['bad', 'sq'], Deactivated: ['bad', 'sq'], Offline: ['bad', 'sq'],
  'Not allowed': ['bad', 'sq'], No: ['neutral', 'sq'],
  Info: ['info', 'circle'], Submitted: ['info', 'circle'], Retrying: ['info', 'circle'],
  Departed: ['info', 'circle'], Arrival: ['info', 'circle'], 'Late arrival': ['warn', 'tri'],
  Departure: ['info', 'circle'], 'Early release': ['info', 'circle'], Scheduled: ['info', 'circle'],
  'Upcoming exam': ['info', 'circle'], Exam: ['info', 'circle'],
  Invited: ['info', 'circle'], Trial: ['info', 'circle'], 'Own classes': ['info', 'circle'],
  'Own school': ['info', 'circle'], 'In progress': ['info', 'circle'],
  'Not arrived': ['neutral', 'sq'], Draft: ['neutral', 'sq'], Manual: ['neutral', 'sq'],
  'Not issued': ['neutral', 'sq'], Closed: ['neutral', 'sq'], 'Not started': ['neutral', 'sq'],
  Resolved: ['neutral', 'sq'], Graduated: ['info', 'circle'], Answered: ['info', 'circle'], 'New reply': ['info', 'circle'], Withdrawn: ['neutral', 'sq'], Imported: ['info', 'circle'],
  Promote: ['ok', 'circle'], Repeat: ['warn', 'tri'], Graduate: ['info', 'circle'], Withdraw: ['neutral', 'sq'], Error: ['bad', 'sq']
};

const CHIP_TONE = {
  ok: 'bg-[#D3F2EC] text-[#0A6B5F]',
  warn: 'bg-[#FFF0D1] text-[#8A5300]',
  bad: 'bg-[#FDE3E1] text-[#B42318]',
  info: 'bg-sis-tint text-[#12408F]',
  neutral: 'bg-[#F0F3F8] text-[#4B5A6D] border border-[#D5DCE8]'
};

export function Marker({ shape = 'sq', className = '' }) {
  if (shape === 'tri') {
    return (
      <span
        aria-hidden="true"
        className={`inline-block w-2.5 h-2.25 bg-current ${className}`}
        style={{ clipPath: 'polygon(50% 0, 100% 100%, 0 100%)' }}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`inline-block w-2 h-2 bg-current ${shape === 'circle' ? 'rounded-full' : ''} ${className}`}
    />
  );
}

export function Chip({ label, big = false, kindOverride }) {
  const [tone, shape] = kindOverride ? CH[kindOverride] : CH[label] || ['neutral', 'sq'];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full font-semibold whitespace-nowrap leading-4 ${CHIP_TONE[tone]} ${
        big ? 'text-[14px] px-4 py-2' : 'text-[12px] px-2.5 py-1'
      }`}
    >
      <Marker shape={shape} />
      {label}
    </span>
  );
}

const ALERT_TONE = {
  ok: { wrap: 'bg-[#D3F2EC]', title: 'text-[#0A6B5F]', shape: 'circle' },
  warn: { wrap: 'bg-[#FFF0D1]', title: 'text-[#8A5300]', shape: 'tri' },
  bad: { wrap: 'bg-[#FDE3E1]', title: 'text-[#B42318]', shape: 'sq' },
  info: { wrap: 'bg-sis-tint', title: 'text-[#12408F]', shape: 'circle' }
};

export function AlertBox({ kind = 'info', title, children }) {
  const cfg = ALERT_TONE[kind] || ALERT_TONE.info;
  return (
    <div
      role={kind === 'bad' ? 'alert' : 'status'}
      className={`flex items-start gap-3 p-4 rounded-xl text-left w-full ${cfg.wrap}`}
    >
      <Marker shape={cfg.shape} className={`mt-1.5 flex-none w-3 h-3 ${cfg.title}`} />
      <div className="min-w-0">
        <strong className={`block mb-0.5 ${cfg.title}`}>{title}</strong>
        {children ? <div className="text-[#0F1B2D]">{children}</div> : null}
      </div>
    </div>
  );
}

const BTN_VARIANTS = {
  primary: 'bg-sis-blue hover:bg-sis-blue-hover text-white border-transparent shadow-xs',
  secondary: 'bg-white hover:bg-[#F0F3F8] text-[#0F1B2D] border-[#C5CDD6]',
  ghost: 'bg-transparent hover:bg-sis-tint text-sis-blue border-transparent',
  danger: 'bg-[#D92D20] hover:bg-[#B42318] text-white border-transparent'
};

const BTN_SIZES = {
  sm: 'px-3 py-1.5 text-[13px] min-h-8',
  md: 'px-4 py-2.5 text-[14px] min-h-9.5',
  lg: 'px-7 py-4 text-[18px]'
};

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  disabled = false,
  type = 'button',
  children,
  ...props
}) {
  return (
    <button
      type={type}
      disabled={disabled}
      className={`inline-flex items-center justify-center gap-2 rounded-lg border font-semibold leading-5 transition-colors active:translate-y-px disabled:bg-[#E1E7EF] disabled:text-[#6F7C8D] disabled:border-transparent disabled:shadow-none disabled:cursor-not-allowed ${BTN_VARIANTS[variant] || BTN_VARIANTS.primary} ${BTN_SIZES[size] || BTN_SIZES.md} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export function Card({ title, action, children, className = '' }) {
  return (
    <section className={`bg-white border border-sis-border rounded-xl p-5 flex flex-col gap-4 min-w-0 shadow-[0_1px_3px_rgba(15,42,92,0.07)] ${className}`}>
      {title ? (
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h3 className="text-[16px] leading-6 font-semibold flex items-center gap-2">
            <span aria-hidden="true" className="w-1 h-4.5 rounded-xs bg-sis-blue flex-none" />
            {title}
          </h3>
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function StatCard({ label, value, sub }) {
  return (
    <div className="bg-white border border-sis-border border-t-4 border-t-sis-blue rounded-xl px-5 py-4 flex flex-col gap-0.5 min-w-0 shadow-[0_1px_3px_rgba(15,42,92,0.07)]">
      <div className="text-[12px] font-semibold text-[#4B5A6D] tracking-[0.01em]">{label}</div>
      <div className="text-[28px] max-sm:text-[22px] leading-9 max-sm:leading-7.5 font-bold text-[#12408F]">
        {value}
      </div>
      {sub ? <div className="text-[12px] leading-4.5 text-[#4B5A6D]">{sub}</div> : null}
    </div>
  );
}

export function PageHead({ title, sub, actions, crumbs }) {
  return (
    <div className="flex justify-between items-start gap-4 flex-wrap max-md:flex-col">
      <div>
        {crumbs ? <div className="text-[13px] text-[#4B5A6D] mb-1">{crumbs}</div> : null}
        <h1 className="text-[26px] max-sm:text-[22px] leading-8 max-sm:leading-7 font-bold tracking-[-0.01em] text-[#12408F]">
          {title}
        </h1>
        {sub ? <p className="text-[12px] leading-4.5 text-[#4B5A6D] mt-0.5">{sub}</p> : null}
      </div>
      {actions ? <div className="flex items-center gap-3 flex-wrap no-print">{actions}</div> : null}
    </div>
  );
}

export function DataTable({ heads, children, empty }) {
  const rows = React.Children.toArray(children).filter(Boolean);
  return (
    <div className="overflow-x-auto border border-sis-border rounded-lg">
      <table className="w-full min-w-130 border-collapse">
        <thead>
          <tr>
            {heads.map((h, i) => {
              const isNum = typeof h === 'object' && h.num;
              const label = typeof h === 'object' ? h.label : h;
              return (
                <th
                  key={i}
                  className={`bg-sis-th text-[#12408F] text-[12px] font-semibold px-3 py-2.5 whitespace-nowrap tracking-[0.02em] ${isNum ? 'text-center' : 'text-left'}`}
                >
                  {label}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="[&>tr:nth-child(even)]:bg-sis-zebra [&>tr:hover]:bg-sis-tint [&>tr>td]:px-3 [&>tr>td]:py-2.5 [&>tr>td]:border-t [&>tr>td]:border-[#E1E7EF] [&>tr>td]:align-middle">
          {rows.length ? (
            rows
          ) : (
            <tr>
              <td colSpan={heads.length} className="bg-white!">
                {empty || <EmptyBox title="Nothing here yet" />}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export function Tabs({ items, active, onChange }) {
  return (
    <div className="flex gap-1 border-b border-[#C5CDD6] overflow-x-auto" role="tablist">
      {items.map(([v, label]) => {
        const sel = v === active;
        return (
          <button
            key={v}
            role="tab"
            type="button"
            aria-selected={sel}
            onClick={() => onChange(v)}
            className={`px-4 py-3 border-b-[3px] -mb-px whitespace-nowrap transition-colors ${
              sel
                ? 'border-b-sis-blue text-[#12408F] font-bold'
                : 'border-b-transparent text-[#4B5A6D] font-medium hover:text-[#0F1B2D]'
            }`}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

export function EmptyBox({ title, msg, action, denied = false }) {
  return (
    <div className={`text-center p-8 text-[#4B5A6D] ${denied ? 'border border-dashed border-[#C5CDD6] rounded-xl' : ''}`}>
      <div
        aria-hidden="true"
        className={`w-12 h-12 rounded-full mx-auto mb-3 flex items-center justify-center font-extrabold text-[22px] ${
          denied ? 'bg-[#FFF0D1] text-[#8A5300]' : 'bg-sis-tint'
        }`}
      >
        {denied ? '!' : ''}
      </div>
      <strong className="block text-[16px] text-[#0F1B2D] mb-1">{title}</strong>
      {msg ? <div className="text-[12px] leading-4.5">{msg}</div> : null}
      {action ? <div className="mt-3">{action}</div> : null}
    </div>
  );
}

export function DeniedBox({ msg, action }) {
  return (
    <Card>
      <EmptyBox title="You don't have permission to open this page" msg={msg} action={action} denied />
    </Card>
  );
}

export function Skeleton({ rows = 4 }) {
  return (
    <div aria-busy="true" role="status" aria-label="Loading" className="flex flex-col gap-3">
      {Array.from({ length: rows }, (_, i) => (
        <div
          key={i}
          className="h-5 rounded-md bg-sis-tint"
          style={{ width: `${100 - i * 8}%` }}
        />
      ))}
    </div>
  );
}

export function DefinitionList({ items }) {
  return (
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4 m-0">
      {items.map(([k, v]) => (
        <div key={k}>
          <dt className="text-[12px] font-semibold text-[#4B5A6D]">{k}</dt>
          <dd className="mt-0.5">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Field({ label, id, error, help, children }) {
  return (
    <div className="flex flex-col gap-2 min-w-0">
      {label ? (
        <label htmlFor={id} className="text-[12px] font-semibold text-[#4B5A6D]">
          {label}
        </label>
      ) : null}
      {children}
      {error ? (
        <span className="text-[12px] text-[#B42318] font-medium" id={`${id}-e`}>
          {error}
        </span>
      ) : help ? (
        <span className="text-[12px] text-[#4B5A6D]">{help}</span>
      ) : null}
    </div>
  );
}

export const inputCls = hasErr =>
  `w-full rounded-lg bg-white text-[#0F1B2D] text-[14px] disabled:bg-[#E1E7EF] disabled:text-[#6F7C8D] ${
    hasErr
      ? 'border-2 border-[#D92D20] p-2.75'
      : 'border border-[#C5CDD6] p-3 focus:border-2 focus:border-[#3B82F6] focus:p-2.75 focus:outline-none'
  }`;

export function Switch({ label, checked, onChange }) {
  return (
    <label className="flex items-center gap-3 cursor-pointer relative select-none">
      <input
        type="checkbox"
        role="switch"
        checked={!!checked}
        onChange={e => onChange(e.target.checked)}
        className="sr-only peer"
      />
      <span
        className={`w-11 h-6 rounded-full relative flex-none transition-colors peer-focus-visible:outline-[3px] peer-focus-visible:outline-[#3B82F6] peer-focus-visible:outline-offset-2 ${
          checked ? 'bg-sis-blue' : 'bg-[#C5CDD6]'
        }`}
      >
        <span
          className={`absolute top-0.75 left-0.75 w-4.5 h-4.5 rounded-full bg-white transition-transform ${
            checked ? 'translate-x-5' : ''
          }`}
        />
      </span>
      <span>{label}</span>
    </label>
  );
}

export function PasswordRules({ pw, pw2 }) {
  const rules = pwChecklist(pw, pw2);
  return (
    <ul className="list-none m-0 p-0 flex flex-col gap-1.5 text-[13px] text-[#4B5A6D]" aria-live="polite">
      {rules.map(([text, ok]) => (
        <li key={text} className={`flex items-center gap-2 ${ok ? 'text-[#0A6B5F] font-semibold' : ''}`}>
          <span
            aria-hidden="true"
            className={`inline-block w-2.5 h-2.5 ${ok ? 'bg-[#0A6B5F] rounded-full' : 'bg-[#6F7C8D]'}`}
          />
          {text}
          <span className="sr-only"> — {ok ? 'met' : 'not met'}</span>
        </li>
      ))}
    </ul>
  );
}

export function Modal({ open, onClose, title, maxWidth = 'max-w-125', children }) {
  const panelRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement;
    const onKey = e => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    const el = panelRef.current?.querySelector('input:not([readonly]):not([disabled]),select,textarea,button');
    if (el) el.focus();
    return () => {
      window.removeEventListener('keydown', onKey);
      if (prev && document.contains(prev)) prev.focus();
    };
  }, [open]);

  if (!open) return null;
  return (
    <div
      className="sis-modal-backdrop fixed inset-0 bg-[#0F1B2D]/50 backdrop-blur-[2px] flex items-center justify-center p-4 z-50"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? 'mtitle' : undefined}
        className={`sis-modal-panel bg-white rounded-2xl shadow-[0_12px_32px_rgba(15,27,45,0.18)] p-6 w-full ${maxWidth} flex flex-col gap-4 max-h-[90vh] overflow-auto`}
      >
        {title ? (
          <h2 id="mtitle" className="no-print text-[20px] leading-7 font-semibold -mb-1">
            {title}
          </h2>
        ) : null}
        {children}
      </div>
    </div>
  );
}

export function ConfirmModal({ open, title, msg, label = 'Confirm', tone = 'primary', busy = false, onCancel, onConfirm }) {
  return (
    <Modal open={open} onClose={onCancel} title={title}>
      <div className="text-[#4B5A6D]">{msg}</div>
      <div className="flex justify-end gap-3 flex-wrap">
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button variant={tone === 'danger' ? 'danger' : 'primary'} onClick={onConfirm} disabled={busy}>
          {busy ? 'Working…' : label}
        </Button>
      </div>
    </Modal>
  );
}

export function Toast({ message }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed bottom-6 left-1/2 -translate-x-1/2 bg-[#0F1B2D] text-white px-5 py-3 rounded-lg z-60 max-w-[90vw] pointer-events-none transition-all duration-200 ${
        message ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-10'
      }`}
    >
      {message}
    </div>
  );
}

export function QrCode({ text }) {
  const qr = QRCode.create(String(text || 'SIS'), { errorCorrectionLevel: 'M' });
  const size = qr.modules.size;
  const cells = [];
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (qr.modules.data[r * size + c]) {
        cells.push(`M${c + 2},${r + 2}h1v1h-1z`);
      }
    }
  }
  const vb = size + 4;
  return (
    <svg
      className="block w-20 h-20 mx-auto bg-white"
      viewBox={`0 0 ${vb} ${vb}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={`QR code ${text}`}
    >
      <rect width={vb} height={vb} fill="#fff" />
      <path d={cells.join('')} fill="#000" />
    </svg>
  );
}

export function IdCard({ student, schoolName, schoolLogo, termLabel }) {
  const c = student.card;
  const dead = c === 'Deactivated';
  const dim = dead || c === 'Not issued';
  const validSession = (termLabel && termLabel.split(', ')[1]) || '';
  return (
    <div className="w-65 border border-[#C5CDD6] rounded-xl overflow-hidden bg-white relative flex flex-col flex-none">
      <div className={`bg-sis-navy text-white p-3 flex items-center gap-2 text-[13px] ${dim ? 'opacity-45' : ''}`}>
        {schoolLogo ? (
          <img src={schoolLogo} alt="" className="w-6 h-6 rounded bg-white object-contain p-0.5 flex-none" />
        ) : (
          <span className="font-bold text-[16px]">SIS</span>
        )}
        <b className="truncate">{schoolName}</b>
      </div>
      <div className={`flex gap-3 px-3 pt-3 ${dim ? 'opacity-45' : ''}`}>
        {student.photo ? (
          <img
            src={student.photo}
            alt={student.name}
            className="w-19 h-23 rounded-lg object-cover border border-sis-border flex-none"
          />
        ) : (
          <div className="w-19 h-23 rounded-lg bg-sis-tint text-[#12408F] font-bold text-[12px] flex items-center justify-center flex-none">
            {initials(student.name)}
          </div>
        )}
        <div className="min-w-0">
          <strong className="block truncate">{student.name}</strong>
          <div className="text-[12px]">{student.id}</div>
          <div className="text-[12px]">{student.cls}</div>
          <div className="text-[12px] text-[#4B5A6D]">
            Valid {validSession}
            {student.cardVer > 1 ? ` · v${student.cardVer}` : ''}
          </div>
        </div>
      </div>
      <div className={`flex flex-col items-stretch gap-1 p-3 text-[#0F1B2D] ${dim ? 'opacity-45' : ''}`}>
        {c === 'Not issued' ? null : <QrCode text={student.code} />}
        <span className="text-[12px] text-center tracking-[1px]">{student.code}</span>
      </div>
      {dead || c === 'Not issued' ? (
        <div className="absolute inset-x-0 bottom-[40%] text-center font-extrabold text-[22px] tracking-widest text-[#B42318] border-[3px] border-[#B42318] bg-white/90 mx-5 py-1 -rotate-12">
          {dead ? 'DEACTIVATED' : 'NOT ISSUED'}
        </div>
      ) : null}
    </div>
  );
}
