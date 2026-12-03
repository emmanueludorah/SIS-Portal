import React, { useEffect, useRef } from 'react';
import { AlertCircle, Check, Eye, EyeOff, Info, X } from 'lucide-react';
import QRCode from 'qrcode';
import { initials, pwChecklist } from '../lib/format';
import { SisMark } from './SisLogo';

export const CH = {
  Present: ['ok', 'circle'], Approved: ['ok', 'circle'], Published: ['ok', 'circle'],
  Delivered: ['ok', 'circle'], Success: ['ok', 'circle'], Sent: ['ok', 'circle'],
  Active: ['ok', 'circle'], Operational: ['ok', 'circle'], Paid: ['ok', 'circle'],
  Live: ['ok', 'circle'], Yes: ['ok', 'circle'], Marked: ['ok', 'circle'],
  Ready: ['ok', 'circle'], Generated: ['ok', 'circle'], Released: ['ok', 'circle'],
  'Open exam': ['ok', 'circle'], 'Open CA test': ['ok', 'circle'],
  Late: ['warn', 'circle'], Pending: ['warn', 'circle'], Queued: ['warn', 'circle'],
  Emerging: ['warn', 'circle'], Developing: ['info', 'circle'], Achieved: ['ok', 'circle'], Degraded: ['warn', 'circle'], 'Needs marking': ['warn', 'circle'], Due: ['bad', 'circle'], Unpaid: ['bad', 'circle'], Outstanding: ['bad', 'circle'], Open: ['ok', 'circle'],
  'Upcoming CA test': ['warn', 'circle'], 'CA Test': ['warn', 'circle'],
  Absent: ['bad', 'circle'], Rejected: ['bad', 'circle'], Failed: ['bad', 'circle'],
  Returned: ['bad', 'circle'], Overdue: ['bad', 'circle'], Suspended: ['bad', 'circle'],
  Outage: ['bad', 'circle'], Deactivated: ['bad', 'circle'], Offline: ['bad', 'circle'],
  'Not allowed': ['bad', 'circle'], No: ['neutral', 'circle'],
  Info: ['info', 'circle'], Submitted: ['info', 'circle'], Retrying: ['info', 'circle'],
  Departed: ['info', 'circle'], Arrival: ['info', 'circle'], Collected: ['info', 'circle'], 'Late arrival': ['warn', 'circle'],
  Departure: ['info', 'circle'], 'Early release': ['info', 'circle'], Scheduled: ['info', 'circle'],
  'Upcoming exam': ['info', 'circle'], Exam: ['info', 'circle'],
  Invited: ['info', 'circle'], Trial: ['info', 'circle'], 'Own classes': ['info', 'circle'],
  'Own school': ['info', 'circle'], 'In progress': ['info', 'circle'],
  'Not arrived': ['neutral', 'circle'], Draft: ['neutral', 'circle'], Manual: ['neutral', 'circle'],
  'Not issued': ['neutral', 'circle'], Closed: ['neutral', 'circle'], 'Not started': ['neutral', 'circle'],
  Resolved: ['neutral', 'circle'], Graduated: ['info', 'circle'], Answered: ['info', 'circle'], 'New reply': ['info', 'circle'], Withdrawn: ['neutral', 'circle'], Imported: ['info', 'circle'],
  Promote: ['ok', 'circle'], Repeat: ['warn', 'circle'], Graduate: ['info', 'circle'], Withdraw: ['neutral', 'circle'], Error: ['bad', 'circle']
};

const CHIP_TONE = {
  ok: 'bg-[#D3F2EC] text-[#0A6B5F] ring-1 ring-inset ring-[#0F9DA8]/20',
  warn: 'bg-[#FFF0D1] text-[#8A5300] ring-1 ring-inset ring-[#D97706]/20',
  bad: 'bg-[#FEE2E2] text-[#B91C1C] ring-1 ring-inset ring-[#DC2626]/25',
  info: 'bg-[#E6F3FB] text-[#1B6FA3] ring-1 ring-inset ring-[#2D9CDB]/25',
  neutral: 'bg-[#F1F5F8] text-[#4A5C73] ring-1 ring-inset ring-[#CBD7E1]'
};

// Small status dot. Every status uses a circle; the colour carries the meaning (with the label beside it).
export function Marker({ className = '' }) {
  return <span aria-hidden="true" className={`inline-block w-2 h-2 rounded-full bg-current flex-none ${className}`} />;
}

export function Chip({ label, big = false, kindOverride }) {
  const [tone, shape] = kindOverride ? CH[kindOverride] : CH[label] || ['neutral', 'circle'];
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

// Filled sign icons for alerts: warning triangle, stop octagon, info circle, check circle
export function AlertIcon({ kind = 'warn', size = 22 }) {
  const mark = { stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round' };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="flex-none">
      {kind === 'warn' ? (
        <><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" fill="#fff" /><path d="M12 9v4.5" {...mark} /><circle cx="12" cy="17.2" r="1.35" fill="currentColor" /></>
      ) : kind === 'bad' ? (
        <><path d="M7.9 2h8.2L22 7.9v8.2L16.1 22H7.9L2 16.1V7.9z" fill="#fff" /><path d="M12 7v6" {...mark} /><circle cx="12" cy="16.8" r="1.35" fill="currentColor" /></>
      ) : kind === 'ok' ? (
        <><circle cx="12" cy="12" r="10" fill="#fff" /><path d="m7.5 12.3 3 3 6-6.3" fill="none" {...mark} strokeLinejoin="round" /></>
      ) : (
        <><circle cx="12" cy="12" r="10" fill="#fff" /><path d="M12 11v5.5" {...mark} /><circle cx="12" cy="7.6" r="1.35" fill="currentColor" /></>
      )}
    </svg>
  );
}

const ALERT_TONE = {
  ok: { wrap: 'bg-[#EFFAF7] border-[#9FDCD0]', badge: 'bg-[#0F9DA8] text-[#0F9DA8]', title: 'text-[#0A6B5F]', label: null },
  warn: { wrap: 'bg-[#FFFAEB] border-[#F5C26B]', badge: 'bg-[#F59E0B] text-[#F59E0B]', title: 'text-[#8A4B00]', label: 'Warning' },
  bad: { wrap: 'bg-[#FEF3F2] border-[#F7A8A3]', badge: 'bg-[#DC2626] text-[#DC2626]', title: 'text-[#A61B1B]', label: 'Error' },
  info: { wrap: 'bg-[#F1F8FD] border-[#A9D4EF]', badge: 'bg-[#2D9CDB] text-[#2D9CDB]', title: 'text-[#1B6FA3]', label: null }
};

/*
 * Alert box: a tinted panel with a solid sign badge. Warnings and errors also carry a small
 * capital label ("WARNING", "ERROR", or your own via `label`; pass label={null} to hide it).
 */
export function AlertBox({ kind = 'info', title, label, children }) {
  const cfg = ALERT_TONE[kind] || ALERT_TONE.info;
  const over = label === undefined ? cfg.label : label;
  return (
    <div
      role={kind === 'bad' ? 'alert' : 'status'}
      className={`flex items-start gap-3.5 px-4 py-3.5 max-sm:px-3.5 rounded-xl border text-left w-full ${cfg.wrap}`}
    >
      <span className={`w-9 h-9 rounded-[10px] flex items-center justify-center flex-none ${cfg.badge}`}>
        <AlertIcon kind={kind in ALERT_TONE ? kind : 'info'} />
      </span>
      <div className="min-w-0 pt-px">
        {over ? <div className={`text-[11px] font-extrabold uppercase tracking-[0.12em] leading-4 ${cfg.title}`}>{over}</div> : null}
        <strong className={`block font-bold leading-5 ${over ? 'mt-0.5' : 'mt-2'} ${children ? 'mb-1' : over ? '' : 'mb-2'} ${cfg.title}`}>{title}</strong>
        {children ? <div className="text-[#0B2545] text-[14px] leading-5.5">{children}</div> : null}
      </div>
    </div>
  );
}

// Full-width warning strip (e.g. under a page header during an exam)
export function AlertStrip({ kind = 'warn', label, children }) {
  const cfg = ALERT_TONE[kind] || ALERT_TONE.warn;
  const over = label === undefined ? cfg.label : label;
  return (
    <div role="alert" className={`flex items-center gap-3 px-8 py-2.5 max-md:px-4 border-y ${cfg.wrap}`}>
      <span className={`w-7 h-7 rounded-lg flex items-center justify-center flex-none ${cfg.badge}`}><AlertIcon kind={kind} size={17} /></span>
      <div className="min-w-0 text-[14px] leading-5 text-[#0B2545]">
        {over ? <b className={`uppercase text-[11px] tracking-[0.12em] font-extrabold mr-2 ${cfg.title}`}>{over}</b> : null}
        <span className="font-semibold">{children}</span>
      </div>
    </div>
  );
}

const BTN_VARIANTS = {
  primary: 'bg-sis-blue hover:bg-sis-blue-hover text-white border-transparent shadow-[0_1px_2px_rgba(11,37,69,0.08)] hover:shadow-[0_3px_8px_-3px_rgba(15,157,168,0.35)]',
  secondary: 'bg-white hover:bg-sis-tint hover:border-sis-blue/50 text-sis-navy border-[#CBD7E1]',
  ghost: 'bg-transparent hover:bg-[#EEF7FC] text-sis-azure hover:text-sis-azure-hover border-transparent',
  navy: 'bg-sis-navy hover:bg-sis-navy-2 text-white border-transparent shadow-[0_1px_2px_rgba(11,37,69,0.12)]',
  danger: 'bg-sis-danger hover:bg-sis-danger-hover text-white border-transparent shadow-[0_1px_2px_rgba(11,37,69,0.08)]',
  dangerSoft: 'bg-sis-danger-tint hover:bg-sis-danger text-sis-danger hover:text-white border-[#FECACA] hover:border-transparent'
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
      className={`inline-flex items-center justify-center gap-2 rounded-lg border font-semibold leading-5 transition-all duration-150 active:translate-y-px disabled:bg-[#E1E7EF] disabled:text-[#6F7C8D] disabled:border-transparent disabled:shadow-none disabled:cursor-not-allowed ${BTN_VARIANTS[variant] || BTN_VARIANTS.primary} ${BTN_SIZES[size] || BTN_SIZES.md} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export function Card({ title, action, children, className = '' }) {
  return (
    <section className={`bg-white border border-sis-border rounded-2xl p-5 flex flex-col gap-4 min-w-0 shadow-[0_1px_2px_rgba(11,37,69,0.04),0_4px_12px_-8px_rgba(11,37,69,0.08)] ${className}`}>
      {title ? (
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h3 className="text-[16px] leading-6 font-bold text-sis-navy flex items-center gap-2.5 tracking-[-0.01em]">
            <span aria-hidden="true" className="w-1.5 h-5 rounded-full bg-linear-to-b from-sis-blue to-sis-azure flex-none" />
            {title}
          </h3>
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}

// tone="danger" turns the card red (money owed, overdue items)
export function StatCard({ label, value, sub, tone }) {
  const danger = tone === 'danger';
  return (
    <div className={`relative overflow-hidden bg-white border rounded-2xl px-5 py-4 flex flex-col gap-0.5 min-w-0 transition-all duration-200 hover:-translate-y-0.5 shadow-[0_1px_2px_rgba(11,37,69,0.04),0_4px_12px_-8px_rgba(11,37,69,0.08)] hover:shadow-[0_6px_16px_-10px_rgba(11,37,69,0.16)] ${danger ? 'border-[#FECACA]' : 'border-sis-border'}`}>
      <span aria-hidden="true" className={`absolute inset-x-0 top-0 h-1 ${danger ? 'bg-sis-danger' : 'bg-linear-to-r from-sis-blue to-sis-azure'}`} />
      <span aria-hidden="true" className={`absolute -right-6 -top-6 w-20 h-20 rounded-full ${danger ? 'bg-sis-danger-tint' : 'bg-sis-tint/70'}`} />
      <div className={`relative text-[11px] font-semibold uppercase tracking-[0.08em] ${danger ? 'text-sis-danger' : 'text-[#4A5C73]'}`}>{label}</div>
      <div className={`relative text-[28px] max-sm:text-[22px] leading-9 max-sm:leading-7.5 font-bold tracking-[-0.02em] ${danger ? 'text-sis-danger' : 'text-sis-navy'}`}>
        {value}
      </div>
      {sub ? <div className="relative text-[12px] leading-4.5 text-[#4A5C73]">{sub}</div> : null}
    </div>
  );
}

export function PageHead({ title, sub, actions, crumbs }) {
  return (
    <div className="flex justify-between items-start gap-4 flex-wrap max-md:flex-col">
      <div>
        {crumbs ? <div className="text-[13px] text-[#4A5C73] mb-1">{crumbs}</div> : null}
        <h1 className="text-[28px] max-sm:text-[22px] leading-9 max-sm:leading-7 font-extrabold tracking-[-0.025em] text-sis-navy">
          {title}
        </h1>
        {sub ? <p className="text-[12px] leading-4.5 text-[#4A5C73] mt-0.5">{sub}</p> : null}
      </div>
      {actions ? <div className="flex items-center gap-3 flex-wrap no-print">{actions}</div> : null}
    </div>
  );
}

export function DataTable({ heads, children, empty }) {
  const rows = React.Children.toArray(children).filter(Boolean);
  return (
    <div className="overflow-x-auto border border-sis-border rounded-xl">
      <table className="w-full min-w-130 border-collapse">
        <thead>
          <tr>
            {heads.map((h, i) => {
              const isNum = typeof h === 'object' && h.num;
              const label = typeof h === 'object' ? h.label : h;
              return (
                <th
                  key={i}
                  className={`bg-sis-th text-sis-navy text-[11px] uppercase font-bold px-3 py-3 whitespace-nowrap tracking-[0.06em] border-b border-sis-bar/60 ${isNum ? 'text-center' : 'text-left'}`}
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
                ? 'border-b-sis-blue text-sis-navy font-bold'
                : 'border-b-transparent text-[#4A5C73] font-medium hover:text-sis-navy hover:border-b-sis-bar'
            }`}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

/* "Showing 51–100 of 2,000" with Previous / Next, for lists that load in pages */
export function Pager({ page, pages, total, size = 50, onPage, busy = false, noun = 'students' }) {
  if (!total) return null;
  const from = (page - 1) * size + 1, to = Math.min(total, page * size);
  return (
    <div className="flex items-center justify-between gap-3 flex-wrap text-[13px] text-[#4A5C73]">
      <span aria-live="polite">
        Showing <b className="text-sis-navy">{from.toLocaleString('en-NG')}–{to.toLocaleString('en-NG')}</b> of <b className="text-sis-navy">{total.toLocaleString('en-NG')}</b> {noun}
      </span>
      {pages > 1 ? (
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" disabled={busy || page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
          <span className="px-1">Page {page} of {pages}</span>
          <Button variant="secondary" size="sm" disabled={busy || page >= pages} onClick={() => onPage(page + 1)}>Next</Button>
        </div>
      ) : null}
    </div>
  );
}

export function EmptyBox({ title, msg, action, denied = false }) {
  return (
    <div className={`text-center p-8 text-[#4A5C73] ${denied ? 'border border-dashed border-[#C5CDD6] rounded-xl' : ''}`}>
      <div
        aria-hidden="true"
        className={`w-12 h-12 rounded-full mx-auto mb-3 flex items-center justify-center font-extrabold text-[22px] ${
          denied ? 'bg-[#FFF0D1] text-[#8A5300]' : 'bg-linear-to-br from-sis-tint to-[#E6F3FB] ring-8 ring-sis-tint/40'
        }`}
      >
        {denied ? '!' : ''}
      </div>
      <strong className="block text-[16px] text-[#0B2545] mb-1">{title}</strong>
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
          <dt className="text-[12px] font-semibold text-[#4A5C73]">{k}</dt>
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
        <label htmlFor={id} className="text-[12px] font-semibold text-[#4A5C73]">
          {label}
        </label>
      ) : null}
      {children}
      {error ? (
        <span className="text-[12px] text-[#B91C1C] font-medium" id={`${id}-e`}>
          {error}
        </span>
      ) : help ? (
        <span className="text-[12px] text-[#4A5C73]">{help}</span>
      ) : null}
    </div>
  );
}

export const inputCls = hasErr =>
  `w-full rounded-lg bg-white text-[#0B2545] text-[14px] disabled:bg-[#E1E7EF] disabled:text-[#6F7C8D] ${
    hasErr
      ? 'border-2 border-[#DC2626] p-2.75'
      : 'border border-[#CBD7E1] p-3 hover:border-sis-bar focus:border-2 focus:border-sis-blue focus:p-2.75 focus:outline-none focus:shadow-[0_0_0_4px_rgba(15,157,168,0.12)]'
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
        className={`w-11 h-6 rounded-full relative flex-none transition-colors peer-focus-visible:outline-[3px] peer-focus-visible:outline-[#2D9CDB] peer-focus-visible:outline-offset-2 ${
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
    <ul className="list-none m-0 p-0 flex flex-col gap-1.5 text-[13px] text-[#4A5C73]" aria-live="polite">
      {rules.map(([text, ok]) => (
        <li key={text} className={`flex items-center gap-2 ${ok ? 'text-[#0A6B5F] font-semibold' : ''}`}>
          <span
            aria-hidden="true"
            className={`inline-block w-2.5 h-2.5 rounded-full flex-none ${ok ? 'bg-[#0A6B5F]' : 'border-2 border-[#9AA7B6]'}`}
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
      className="sis-modal-backdrop fixed inset-0 bg-[#0B2545]/55 backdrop-blur-[3px] flex items-center justify-center p-4 z-50"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? 'mtitle' : undefined}
        className={`sis-modal-panel bg-white rounded-2xl shadow-[0_16px_40px_-16px_rgba(11,37,69,0.25)] border-t-4 border-sis-blue p-6 w-full ${maxWidth} flex flex-col gap-4 max-h-[90vh] overflow-auto`}
      >
        {title ? (
          <h2 id="mtitle" className="no-print text-[20px] leading-7 font-bold text-sis-navy tracking-[-0.01em] -mb-1">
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
      <div className="text-[#4A5C73]">{msg}</div>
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

// Message cards (style A): white card, coloured icon, title and detail, close button and a bar that counts down
const TOAST_KIND = {
  success: { icon: Check, ring: 'bg-[#E3F6F1] text-[#0A7A5E]', bar: 'bg-sis-blue', label: 'Done' },
  error: { icon: AlertCircle, ring: 'bg-[#FDECEC] text-[#B42318]', bar: 'bg-[#D92D20]', label: 'Problem' },
  info: { icon: Info, ring: 'bg-[#E8F1FB] text-[#1D6FB8]', bar: 'bg-[#2E86DE]', label: 'Note' }
};
export function Toast({ toast, onClose }) {
  const t = toast || {};
  const k = TOAST_KIND[t.kind] || TOAST_KIND.success, Icon = k.icon;
  return (
    <div className="no-print fixed z-60 pointer-events-none left-3 right-3 top-[max(12px,env(safe-area-inset-top))] sm:top-auto sm:left-auto sm:right-6 sm:bottom-6 sm:w-95">
      <div
        role={t.kind === 'error' ? 'alert' : 'status'}
        aria-live={t.kind === 'error' ? 'assertive' : 'polite'}
        className={`bg-white border border-[#D5DEE8] rounded-2xl overflow-hidden shadow-[0_14px_34px_-14px_rgba(11,37,69,0.35)] transition-all duration-200 ${
          t.open ? 'opacity-100 translate-y-0 pointer-events-auto' : 'opacity-0 -translate-y-2 sm:translate-y-2'
        }`}
      >
        {t.title ? (
          <>
            <div className="flex gap-3 items-start p-3 pr-2">
              <span className={`w-9 h-9 rounded-full flex items-center justify-center flex-none ${k.ring}`}><Icon size={19} strokeWidth={2.4} aria-hidden="true" /></span>
              <div className="flex-1 min-w-0 pt-0.5">
                <div className="text-[14.5px] leading-5 font-bold text-sis-navy wrap-break-word"><span className="sr-only">{k.label}: </span>{t.title}</div>
                {t.body ? <div className="text-[13.5px] leading-5 text-[#4A5C73] mt-0.5 wrap-break-word">{t.body}</div> : null}
              </div>
              <button type="button" onClick={onClose} className="w-8 h-8 -mt-0.5 rounded-lg flex items-center justify-center text-[#8796A8] hover:bg-sis-bg hover:text-sis-navy flex-none" aria-label="Close message">
                <X size={17} aria-hidden="true" />
              </button>
            </div>
            <div className="h-0.75 bg-[#E8EEF4]">
              {t.open ? <div key={t.id} className={`h-full origin-left ${k.bar}`} style={{ animation: `sis-toast-bar ${t.ms}ms linear forwards` }} /> : null}
            </div>
          </>
        ) : null}
      </div>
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
          <img src={schoolLogo} alt="" className="w-9 h-9 rounded-md bg-white object-contain p-0.5 flex-none" />
        ) : (
          <SisMark size={24} tone="light" title="SIS" />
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
          <div className="w-19 h-23 rounded-lg bg-sis-tint text-[#0B2545] font-bold text-[12px] flex items-center justify-center flex-none">
            {initials(student.name)}
          </div>
        )}
        <div className="min-w-0">
          <strong className="block truncate">{student.name}</strong>
          <div className="text-[12px]">{student.id}</div>
          <div className="text-[12px]">{student.cls}</div>
          <div className="text-[12px] text-[#4A5C73]">
            Valid {validSession}
            {student.cardVer > 1 ? ` · v${student.cardVer}` : ''}
          </div>
        </div>
      </div>
      <div className={`flex flex-col items-stretch gap-1 p-3 text-[#0B2545] ${dim ? 'opacity-45' : ''}`}>
        {c === 'Not issued' ? null : <QrCode text={student.code} />}
        <span className="text-[12px] text-center tracking-[1px]">{student.code}</span>
      </div>
      {dead || c === 'Not issued' ? (
        <div className="absolute inset-x-0 bottom-[40%] text-center font-extrabold text-[22px] tracking-widest text-[#B91C1C] border-[3px] border-[#B91C1C] bg-white/90 mx-5 py-1 -rotate-12">
          {dead ? 'DEACTIVATED' : 'NOT ISSUED'}
        </div>
      ) : null}
    </div>
  );
}

// Password box with an eye button to show or hide what was typed
export function PasswordInput({ id, value, onChange, error, autoComplete = 'current-password', className = '', ...props }) {
  const [show, setShow] = React.useState(false);
  return (
    <div className="relative">
      <input
        id={id}
        type={show ? 'text' : 'password'}
        autoComplete={autoComplete}
        className={`${inputCls(error)} pr-13! ${className}`}
        value={value}
        onChange={onChange}
        {...props}
      />
      <button
        type="button"
        onClick={() => setShow(v => !v)}
        aria-label={show ? 'Hide password' : 'Show password'}
        aria-pressed={show}
        title={show ? 'Hide password' : 'Show password'}
        className="absolute right-1 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full flex items-center justify-center text-[#4A5C73] hover:text-sis-navy hover:bg-sis-tint cursor-pointer"
      >
        {show ? <EyeOff size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}
      </button>
    </div>
  );
}
