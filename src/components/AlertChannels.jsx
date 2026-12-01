import React from 'react';
import { MessageSquare, Mail } from 'lucide-react';
import { AlertBox, Card } from './ui';

/* Settings → Notifications: choose SMS and/or email for each parent alert.
   Shows roughly how many SMS each student will get in a term with these choices. */
const ROWS = [
  ['arrival', 'Arrival', 'When the child is scanned in at the gate on time.'],
  ['late', 'Late arrival', 'Sent instead of the arrival message when the child is late.'],
  ['absent', 'Absent', 'When the child has not arrived by the time arrival closes.'],
  ['departure', 'Departure', 'When the child is scanned out at the gate.'],
  ['collected', 'Collected (safe pick-up)', 'Who collected the child, from the Safe pick-up screen.']
];

// school days (Mon–Fri) in a term, or 65 if the term dates are unknown
export function termSchoolDays(term) {
  const a = term && term.starts && new Date(term.starts + 'T00:00:00'), b = term && term.ends && new Date(term.ends + 'T00:00:00');
  if (!a || !b || isNaN(a) || isNaN(b) || b < a) return 65;
  let n = 0;
  for (const d = new Date(a); d <= b; d.setDate(d.getDate() + 1)) if (d.getDay() > 0 && d.getDay() < 6) n++;
  return Math.min(n, 120) || 65;
}

// rough SMS count per student per term: most days are on-time arrivals, about 1 in 10 late, about 1 in 20 absent
export function smsPerTerm(ch, days) {
  const arrive = (ch.arrival.sms ? 0.88 : 0) + (ch.late.sms ? 0.08 : 0), absent = ch.absent.sms ? 0.04 : 0, depart = ch.departure.sms ? 0.96 : 0;
  return Math.round(days * (arrive + absent + depart));
}

export function AlertChannelsCard({ value, onChange, showCollected, days, disabled }) {
  const rows = ROWS.filter(r => r[0] !== 'collected' || showCollected);
  const set = (k, c, v) => onChange({ ...value, [k]: { ...value[k], [c]: v } });
  const sms = smsPerTerm(value, days), pickupSms = value.collected?.sms ? Math.round(days * 0.96) : 0;
  const noChannel = rows.filter(([k]) => !value[k].sms && !value[k].email).map(r => r[1]);
  const box = 'w-5 h-5 accent-[#0F9DA8] cursor-pointer disabled:cursor-not-allowed';
  return (
    <Card title="Guardian notifications">
      <p className="text-[14px] text-[#4A5C73] -mt-1">Choose how each alert reaches parents. Email is free; SMS reaches parents who don&rsquo;t check email.</p>
      <div className="border border-sis-border rounded-xl overflow-hidden">
        <div className="grid grid-cols-[1fr_64px_64px] max-sm:grid-cols-[1fr_52px_52px] items-center bg-sis-th text-[#0B2545] text-[12px] font-semibold px-4 py-2.5">
          <span>Alert</span>
          <span className="flex items-center justify-center gap-1"><MessageSquare size={14} aria-hidden="true" />SMS</span>
          <span className="flex items-center justify-center gap-1"><Mail size={14} aria-hidden="true" />Email</span>
        </div>
        {rows.map(([k, label, hint], i) => (
          <div key={k} className={`grid grid-cols-[1fr_64px_64px] max-sm:grid-cols-[1fr_52px_52px] items-center px-4 py-3 ${i ? 'border-t border-sis-border' : ''}`}>
            <div className="min-w-0 pr-2">
              <div className="text-[14px] font-semibold text-sis-navy">{label}</div>
              <div className="text-[12px] text-[#4A5C73]">{hint}</div>
            </div>
            <label className="flex justify-center py-2"><span className="sr-only">{label} by SMS</span>
              <input type="checkbox" className={box} checked={!!value[k].sms} disabled={disabled} onChange={e => set(k, 'sms', e.target.checked)} />
            </label>
            <label className="flex justify-center py-2"><span className="sr-only">{label} by email</span>
              <input type="checkbox" className={box} checked={!!value[k].email} disabled={disabled} onChange={e => set(k, 'email', e.target.checked)} />
            </label>
          </div>
        ))}
      </div>
      <div className="text-[13px] text-[#33445A] bg-sis-zebra rounded-xl px-4 py-3">
        With these choices each student gets <b className="text-sis-navy">about {sms} SMS a term</b> ({days} school days)
        {showCollected && pickupSms ? <>, plus about {pickupSms} for children in safe pick-up classes</> : null}. Emails are not counted.
      </div>
      {noChannel.length ? (
        <AlertBox kind="warn" title={`${noChannel.join(', ')} ${noChannel.length === 1 ? 'is' : 'are'} turned off`}>
          Parents will not be told about {noChannel.length === 1 ? 'this' : 'these'}. Tick SMS or Email to turn {noChannel.length === 1 ? 'it' : 'them'} back on.
        </AlertBox>
      ) : null}
    </Card>
  );
}

// SMS pages a message will use (160 characters for one; 153 each after that)
export const smsPages = text => { const n = String(text || '').length; return n <= 160 ? 1 : Math.ceil(n / 153); };
