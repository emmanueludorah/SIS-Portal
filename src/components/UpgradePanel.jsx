import React from 'react';
import { Check, Lock } from 'lucide-react';
import { FEATURE_INFO, PLAN_LIST } from '../lib/plans';
import { naira } from '../lib/format';
import { Button, Modal } from './ui';

// Shown in place of a screen or action that isn't in the school's plan
export function UpgradePanel({ feature, current, onNav, compact = false }) {
  const [plan, title, desc] = FEATURE_INFO[feature] || ['Standard', 'This feature', ''];
  const p = PLAN_LIST.find(x => x.name === plan);
  return (
    <div className={`bg-white border border-sis-border rounded-2xl ${compact ? 'p-5' : 'p-8 max-sm:p-5'} flex flex-col gap-4 ${compact ? '' : 'max-w-160'}`}>
      <div className="flex items-start gap-4">
        <span className="w-11 h-11 rounded-xl bg-sis-navy text-white flex items-center justify-center flex-none"><Lock size={20} /></span>
        <div className="min-w-0">
          <div className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-sis-blue-hover">{plan} plan</div>
          <h2 className="text-[20px] font-bold text-sis-navy leading-7">{title} {/s$/.test(title) && !/import$/.test(title) ? 'are' : 'is'} not in your plan</h2>
          <p className="text-[14px] text-[#4A5C73] mt-1">{desc}</p>
        </div>
      </div>
      {p ? (
        <div className="bg-sis-zebra border border-sis-border rounded-xl p-4">
          <div className="flex items-baseline justify-between gap-3 flex-wrap">
            <b className="text-[15px] text-sis-navy">{p.name} · {naira(p.price)} per student per term</b>
            {current ? <span className="text-[12px] text-[#4A5C73]">You&rsquo;re on {current}</span> : null}
          </div>
          <ul className="mt-2.5 grid grid-cols-2 max-sm:grid-cols-1 gap-x-4 gap-y-1.5">
            {p.features.map(f => <li key={f} className="flex gap-2 text-[13px] text-[#0B2545]"><Check size={15} className="mt-0.5 flex-none text-sis-blue" />{f}</li>)}
          </ul>
        </div>
      ) : null}
      {onNav ? (
        <div className="flex gap-3 flex-wrap">
          <Button onClick={() => onNav('billing')}>See plans and upgrade</Button>
        </div>
      ) : <p className="text-[13px] text-[#4A5C73]">Ask your School Admin to change the plan.</p>}
    </div>
  );
}

export function UpgradeModal({ feature, current, onClose, onNav }) {
  return (
    <Modal open={!!feature} onClose={onClose} title="Upgrade needed">
      {feature ? <UpgradePanel compact feature={feature} current={current} onNav={k => { onClose(); onNav(k); }} /> : null}
    </Modal>
  );
}
