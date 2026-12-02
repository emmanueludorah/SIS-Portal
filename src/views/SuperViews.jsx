import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { api, downloadCsv, enc } from '../lib/api';
import { ROLE_LABEL, fmtDate, fmtDay, fmtStamp, isEmail, naira, plural } from '../lib/format';
import {
  AlertBox,
  Button,
  Card,
  Chip,
  ConfirmModal,
  DataTable,
  DefinitionList,
  EmptyBox,
  Field,
  Modal,
  PageHead,
  Pager,
  Skeleton,
  StatCard,
  Tabs,
  inputCls
} from '../components/ui';
import { LinkModal } from '../components/LinkModal';
import { BillingSettingsCard, InvoiceModal } from './BillingViews';
import { BankAccountCard, PaymentsToConfirmCard } from '../components/BankPayment';
import { fetchAll, usePaged } from '../lib/usePaged';
import { BackupsCard, DriveBackupCard, ExportDataButton } from '../components/DataTools';
import { AccountSecurityCard, TwoStepNudge } from '../components/AccountSecurity';

export const SUPER_NAV = [
  ['overview', 'Overview'],
  ['schools', 'Schools'],
  ['users', 'Users & roles'],
  ['billing', 'Billing'],
  ['support', 'Support'],
  ['updates', 'App updates'],
  ['audit', 'Audit logs'],
  ['health', 'Service health'],
  ['security', 'Account security']
];

export function SuperViews({ screen, data, onNav, onReload, onToast }) {
  const [sq, setSq] = useState('');
  const [sst, setSst] = useState('All');
  const [viewSchool, setViewSchool] = useState(null);
  const [onboardOpen, setOnboardOpen] = useState(false);
  const [obForm, setObForm] = useState({ sn: '', sc: '', se: '', sp: 'Standard' });
  const [obErrs, setObErrs] = useState({});
  const [userTab, setUserTab] = useState('users');
  const [roleFilter, setRoleFilter] = useState('All');
  const [aq, setAq] = useState('');
  const [health, setHealth] = useState(null);
  const [loadingHealth, setLoadingHealth] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [linkModal, setLinkModal] = useState(null);
  const [viewInv, setViewInv] = useState(null);
  const [schPage, setSchPage] = useState(1);
  const [userQ, setUserQ] = useState('');
  const [userPage, setUserPage] = useState(1);
  const [invQ, setInvQ] = useState('');
  const [invStatus, setInvStatus] = useState('All');
  const [invPage, setInvPage] = useState(1);
  const [auditPage, setAuditPage] = useState(1);

  // Lists load from the server 50 at a time, so the dashboard stays fast with hundreds of schools
  const schoolList = usePaged('/api/super/schools', screen === 'schools' ? { q: sq.trim(), status: sst, page: schPage } : null, data.now);
  const userList = usePaged('/api/super/users', screen === 'users' && userTab === 'users' ? { q: userQ.trim(), role: roleFilter, page: userPage } : null, data.now);
  const invList = usePaged('/api/super/invoices', screen === 'billing' ? { q: invQ.trim(), status: invStatus, page: invPage } : null, data.now);
  const [aFrom, setAFrom] = useState('');
  const [aTo, setATo] = useState('');
  const [exporting, setExporting] = useState('');
  const auditList = usePaged('/api/super/audit', screen === 'audit' ? { q: aq.trim(), from: aFrom, to: aTo, page: auditPage } : null, data.now);
  const listState = list => (list.error ? <AlertBox kind="bad" title="Could not load this list">{list.error}</AlertBox> : list.loading && !list.rows.length ? <Skeleton rows={6} /> : null);

  const runConfirm = async fn => {
    setBusy(true);
    try {
      await fn();
      setConfirm(null);
    } catch (e) {
      onToast(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (screen === 'schools') {
    const rows = schoolList.rows;
    const counts = schoolList.extra.counts || {};
    const submitOnboard = async e => {
      e.preventDefault();
      const err = {};
      if (!obForm.sn.trim()) err.sn = 'Enter the school name.';
      if (!isEmail(obForm.se.trim())) err.se = 'Enter a valid email address.';
      if (Object.keys(err).length) { setObErrs(err); return; }
      setBusy(true);
      try {
        const r = await api('POST', '/api/schools', {
          name: obForm.sn,
          city: obForm.sc,
          email: obForm.se,
          plan: obForm.sp || 'Standard'
        });
        const sentTo = obForm.se;
        setOnboardOpen(false);
        setObForm({ sn: '', sc: '', se: '', sp: 'Standard' });
        setObErrs({});
        await onReload();
        if (r.devLink) setLinkModal({ title: `Invitation sent to ${sentTo}`, link: r.devLink });
        else onToast(`Invitation sent to ${sentTo}`);
      } catch (err2) {
        if (err2.field) setObErrs({ [err2.field]: err2.message });
        else onToast(err2.message);
      } finally {
        setBusy(false);
      }
    };

    const confirmDeleteSchool = s => setConfirm({
      title: `Delete ${s.name}?`,
      msg: `Permanently delete ${s.name}, along with its ${plural(s.students, 'student')}, ${plural(s.staff, 'staff account')}, attendance logs, results, CBT exams, and invoices. This cannot be undone. If the school asked for a copy, export its data first (View → Export all data).`,
      label: 'Delete school permanently',
      tone: 'danger',
      run: () => runConfirm(async () => {
        await api('DELETE', `/api/schools/${s.id}`);
        if (viewSchool?.id === s.id) setViewSchool(null);
        await onReload();
        onToast(`${s.name} deleted.`);
      })
    });

    return (
      <>
        <PageHead
          title="Schools"
          sub="Onboard, review, suspend, and delete schools"
          actions={
            <Button onClick={() => { setObErrs({}); setOnboardOpen(true); }}>
              Onboard school
            </Button>
          }
        />
        <Card>
          <div className="flex gap-4 flex-wrap items-end">
            <div className="min-w-65 max-md:w-full">
              <Field label="Search schools" id="sq">
                <input
                  id="sq"
                  type="search"
                  className={inputCls(false)}
                  placeholder="Name, city or email"
                  value={sq}
                  onChange={e => { setSq(e.target.value); setSchPage(1); }}
                />
              </Field>
            </div>
            <div className="min-w-50 max-md:w-full">
              <Field label="Status" id="sst">
                <select id="sst" className={inputCls(false)} value={sst} onChange={e => { setSst(e.target.value); setSchPage(1); }}>
                  {['All', 'Active', 'Trial', 'Suspended'].map(o => (
                    <option key={o} value={o}>{o}{o === 'All' ? '' : ` (${(counts[o] || 0).toLocaleString()})`}</option>
                  ))}
                </select>
              </Field>
            </div>
          </div>

          {listState(schoolList)}
          {schoolList.loading && !rows.length ? null : (
          <DataTable
            heads={['School', 'City', 'Plan', { label: 'Students', num: true }, { label: 'Staff', num: true }, 'Status', 'Actions']}
            empty={
              <EmptyBox
                title="No schools match"
                msg="Try a different name or clear the filters."
                action={<Button variant="secondary" onClick={() => { setSq(''); setSst('All'); setSchPage(1); }}>Clear filters</Button>}
              />
            }
          >
            {rows.map(s => {
              const sus = s.status !== 'Suspended';
              return (
                <tr key={s.id}>
                  <td>
                    <strong>{s.name}</strong>
                    <div className="text-[12px] text-[#4A5C73]">{s.admin}</div>
                  </td>
                  <td>{s.city}</td>
                  <td>{s.plan}</td>
                  <td className="text-center">{s.students.toLocaleString()}</td>
                  <td className="text-center">{s.staff}</td>
                  <td>
                    <Chip label={s.status} />
                    {s.status === 'Trial' && s.trialEnds ? <div className="text-[11px] text-[#4A5C73] mt-1">Trial ends {fmtDay(s.trialEnds)}</div> : null}
                    {s.status === 'Suspended' && s.suspendedReason ? <div className="text-[11px] text-[#4A5C73] mt-1">{s.suspendedReason === 'trial' ? 'Trial ended, unpaid' : s.suspendedReason === 'billing' ? 'Unpaid invoice' : 'Suspended by you'}</div> : null}
                  </td>
                  <td>
                    <div className="flex gap-2">
                      <Button variant="secondary" size="sm" onClick={() => setViewSchool(s)}>View</Button>
                      {s.status === 'Trial' || s.suspendedReason === 'trial' ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setConfirm({
                              title: `Give ${s.name} 14 more trial days?`,
                              msg: s.suspendedReason === 'trial' ? 'Access is restored now and the unpaid trial invoice is cancelled.' : `The trial will end 14 days after ${fmtDay(s.trialEnds)}.`,
                              label: 'Extend trial',
                              tone: 'primary',
                              run: () => runConfirm(async () => {
                                const r = await api('POST', `/api/schools/${s.id}/trial`, { days: 14 });
                                await onReload();
                                onToast(`${s.name}'s trial now ends ${fmtDay(r.trialEnds)}.`);
                              })
                            })
                          }
                        >
                          Extend trial
                        </Button>
                      ) : null}
                      <Button
                        variant={sus ? 'dangerSoft' : 'secondary'}
                        size="sm"
                        onClick={() =>
                          setConfirm({
                            title: `${sus ? 'Suspend' : 'Reactivate'} ${s.name}?`,
                            msg: sus
                              ? 'Teachers, students and gate scanners are signed out and cannot sign in. School Admins can still sign in, but only Billing and Support are open to them. Data is kept. You can reactivate at any time.'
                              : 'Access is restored immediately for all users of this school.',
                            label: sus ? 'Suspend school' : 'Reactivate',
                            tone: sus ? 'danger' : 'primary',
                            run: () => runConfirm(async () => {
                              await api('POST', `/api/schools/${s.id}/status`, { status: sus ? 'Suspended' : 'Active' });
                              await onReload();
                              onToast(`${s.name} ${sus ? 'suspended.' : 'reactivated.'}`);
                            })
                          })
                        }
                      >
                        {sus ? 'Suspend' : 'Reactivate'}
                      </Button>
                      <button
                        type="button"
                        title={`Delete ${s.name}`}
                        aria-label={`Delete ${s.name}`}
                        onClick={() => confirmDeleteSchool(s)}
                        className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-sis-danger-tint text-sis-danger border border-[#FECACA] hover:bg-sis-danger hover:text-white hover:border-transparent transition-colors cursor-pointer flex-none"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </DataTable>
          )}
          <Pager page={schoolList.page} pages={schoolList.pages} total={schoolList.total} onPage={setSchPage} busy={schoolList.loading} noun="schools" />
        </Card>

        <Modal open={!!viewSchool} onClose={() => setViewSchool(null)} title={viewSchool?.name}>
          {viewSchool ? (
            <>
              <DefinitionList
                items={[
                  ['City', viewSchool.city],
                  ['Plan', (
                    <span key="pl" className="flex items-center gap-2">
                      <select aria-label="Plan" className={`${inputCls(false)} h-9! py-1! w-auto`} value={viewSchool.plan} disabled={busy}
                        onChange={async e => {
                          const plan = e.target.value;
                          setBusy(true);
                          try { await api('POST', `/api/schools/${viewSchool.id}/plan`, { plan }); setViewSchool(v => ({ ...v, plan })); onToast(`${viewSchool.name} is now on ${plan}.`); onReload(); }
                          catch (er) { onToast(er.message); } finally { setBusy(false); }
                        }}>
                        {data.constants.PLANS.map(p => <option key={p[0]} value={p[0]}>{p[0]} · ₦{p[1].toLocaleString('en-NG')}</option>)}
                      </select>
                    </span>
                  )],
                  ['Students', viewSchool.students.toLocaleString()],
                  ['Staff', viewSchool.staff],
                  ['School Admin', viewSchool.admin],
                  ['Status', <Chip key="st" label={viewSchool.status} />]
                ]}
              />
              <div className="flex justify-between gap-3 flex-wrap">
                <ExportDataButton url={`/api/super/schools/${viewSchool.id}/export`} onToast={onToast} variant="secondary" label="Export all data" />
                <Button variant="secondary" onClick={() => setViewSchool(null)}>Close</Button>
              </div>
            </>
          ) : null}
        </Modal>

        <Modal open={onboardOpen} onClose={() => setOnboardOpen(false)} title="Onboard a school">
          <p className="text-[12px] text-[#4A5C73]">
            The school starts on a {data.billingSettings?.trialDays || 30}-day free trial. Its School Admin receives an invitation email to activate the account.
          </p>
          <form onSubmit={submitOnboard} noValidate className="flex flex-col gap-4">
            <Field label="School name" id="sn" error={obErrs.sn}>
              <input id="sn" className={inputCls(obErrs.sn)} value={obForm.sn} onChange={e => setObForm(f => ({ ...f, sn: e.target.value }))} />
            </Field>
            <Field label="City" id="sc">
              <input id="sc" className={inputCls(false)} value={obForm.sc} onChange={e => setObForm(f => ({ ...f, sc: e.target.value }))} />
            </Field>
            <Field label="School Admin email" id="se" error={obErrs.se}>
              <input id="se" type="email" className={inputCls(obErrs.se)} value={obForm.se} onChange={e => setObForm(f => ({ ...f, se: e.target.value }))} />
            </Field>
            <Field label="Plan" id="sp">
              <select id="sp" className={inputCls(false)} value={obForm.sp} onChange={e => setObForm(f => ({ ...f, sp: e.target.value }))}>
                {data.constants.PLANS.map(p => (
                  <option key={p[0]} value={p[0]}>{p[0]}</option>
                ))}
              </select>
            </Field>
            <div className="flex justify-end gap-3">
              <Button variant="secondary" onClick={() => setOnboardOpen(false)} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send invitation'}</Button>
            </div>
          </form>
        </Modal>

        <ConfirmModal open={!!confirm} {...(confirm || {})} busy={busy} onCancel={() => setConfirm(null)} onConfirm={confirm?.run} />
        <LinkModal info={linkModal} onClose={() => setLinkModal(null)} onToast={onToast} />
      </>
    );
  }

  if (screen === 'users') {
    const rows = userList.rows;
    const caps = [
      ['Manage schools and billing', 'Yes', 'No', 'No', 'No'],
      ['Manage staff and students', 'No', 'Yes', 'No', 'No'],
      ['Approve and publish results', 'No', 'Yes', 'No', 'No'],
      ['Enter scores', 'No', 'No', 'Own classes', 'No'],
      ['Create and mark CBT exams', 'No', 'Yes', 'Own classes', 'No'],
      ['Take CBT exams', 'No', 'No', 'No', 'Yes'],
      ['View own results', 'No', 'No', 'No', 'Yes'],
      ['Correct attendance', 'No', 'Yes', 'No', 'No'],
      ['View audit logs', 'Yes', 'No', 'No', 'No']
    ];

    return (
      <>
        <PageHead title="Users & roles" sub="Staff accounts across all schools" />
        <Tabs items={[['users', 'Users'], ['roles', 'Roles & permissions']]} active={userTab} onChange={setUserTab} />
        {userTab === 'users' ? (
          <Card>
            <div className="flex gap-4 flex-wrap items-end">
              <div className="min-w-65 max-md:w-full">
                <Field label="Search users" id="uq">
                  <input id="uq" type="search" className={inputCls(false)} placeholder="Name, email or school" value={userQ} onChange={e => { setUserQ(e.target.value); setUserPage(1); }} />
                </Field>
              </div>
              <div className="min-w-50 max-md:w-full">
                <Field label="Role" id="ur">
                  <select id="ur" className={inputCls(false)} value={roleFilter} onChange={e => { setRoleFilter(e.target.value); setUserPage(1); }}>
                    {['All', 'Super Admin', 'School Admin', 'Teacher', 'Gate scanner'].map(o => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </select>
                </Field>
              </div>
            </div>
            {listState(userList)}
            {userList.loading && !rows.length ? null : (
            <DataTable
              heads={['Name', 'Role', 'School', 'Status', 'Last sign-in', 'Actions']}
              empty={<EmptyBox title="No users match" action={<Button variant="secondary" onClick={() => { setRoleFilter('All'); setUserQ(''); setUserPage(1); }}>Clear filters</Button>} />}
            >
              {rows.map(u => {
                const sus = u.status !== 'Suspended';
                return (
                  <tr key={u.id}>
                    <td>
                      <strong>{u.name}</strong>
                      <div className="text-[12px] text-[#4A5C73]">{u.email}</div>
                    </td>
                    <td>{ROLE_LABEL[u.role]}</td>
                    <td>{u.school || 'Platform'}</td>
                    <td>
                      <Chip label={u.status} />
                      {u.locked ? <span className="ml-1"><Chip label="Locked" kindOverride="Overdue" /></span> : null}
                      {u.twoStep ? <div className="text-[11px] text-[#0A6B5F] font-semibold mt-1">Two-step on</div> : null}
                    </td>
                    <td>{u.last_login ? fmtStamp(u.last_login) : 'Never'}</td>
                    <td>
                      <div className="flex gap-2 flex-wrap">
                        {u.locked ? (
                          <Button
                            size="sm"
                            onClick={async () => {
                              try {
                                await api('POST', `/api/users/${u.id}/unlock`);
                                await onReload();
                                onToast(`${u.name} can sign in again.`);
                              } catch (e) { onToast(e.message); }
                            }}
                          >
                            Unlock
                          </Button>
                        ) : null}
                        {u.twoStep && u.role !== 'super' ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              setConfirm({
                                title: `Turn off two-step verification for ${u.name}?`,
                                msg: 'Only do this if they lost their phone and their recovery codes, and you are sure it is really them. They are signed out and can sign in with their password, then turn it on again.',
                                label: 'Turn off two-step',
                                tone: 'danger',
                                run: () => runConfirm(async () => {
                                  await api('POST', `/api/users/${u.id}/2fa-reset`);
                                  await onReload();
                                  onToast(`Two-step verification turned off for ${u.name}.`);
                                })
                              })
                            }
                          >
                            Reset two-step
                          </Button>
                        ) : null}
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            setConfirm({
                              title: `Reset access for ${u.name}?`,
                              msg: 'They are signed out everywhere and receive a link to choose a new password.',
                              label: 'Send link',
                              run: () => runConfirm(async () => {
                                const r = await api('POST', `/api/users/${u.id}/reset`);
                                await onReload();
                                if (r.devLink) setLinkModal({ title: `Link sent to ${u.email}`, link: r.devLink });
                                else onToast(`Link sent to ${u.email}`);
                              })
                            })
                          }
                        >
                          {u.status === 'Invited' ? 'Resend invite' : 'Reset access'}
                        </Button>
                        {u.role === 'super' ? null : (
                          <Button
                            variant={sus ? 'dangerSoft' : 'secondary'}
                            size="sm"
                            onClick={() =>
                              setConfirm({
                                title: `${sus ? 'Suspend' : 'Restore'} ${u.name}?`,
                                msg: sus ? 'They are signed out and cannot sign in until restored.' : 'They can sign in again immediately.',
                                label: sus ? 'Suspend user' : 'Restore',
                                tone: sus ? 'danger' : 'primary',
                                run: () => runConfirm(async () => {
                                  await api('POST', `/api/users/${u.id}/status`, { status: sus ? 'Suspended' : 'Active' });
                                  await onReload();
                                  onToast(`User ${sus ? 'suspended.' : 'restored.'}`);
                                })
                              })
                            }
                          >
                            {sus ? 'Suspend' : 'Restore'}
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </DataTable>
            )}
            <Pager page={userList.page} pages={userList.pages} total={userList.total} onPage={setUserPage} busy={userList.loading} noun="users" />
          </Card>
        ) : (
          <Card>
            <p className="text-[12px] text-[#4A5C73]">
              Roles are fixed in this version and enforced by the server. Parents have no account and are only contacted by SMS and email.
            </p>
            <DataTable heads={['Capability', 'Super Admin', 'School Admin', 'Teacher', 'Student']}>
              {caps.map(r => (
                <tr key={r[0]}>
                  <td>{r[0]}</td>
                  {r.slice(1).map((v, idx) => (
                    <td key={idx}><Chip label={v} /></td>
                  ))}
                </tr>
              ))}
            </DataTable>
          </Card>
        )}
        <ConfirmModal open={!!confirm} {...(confirm || {})} busy={busy} onCancel={() => setConfirm(null)} onConfirm={confirm?.run} />
        <LinkModal info={linkModal} onClose={() => setLinkModal(null)} onToast={onToast} />
      </>
    );
  }

  if (screen === 'billing') {
    const invs = invList.rows;
    const tot = invList.extra.totals || data.billingTotals || { n: 0, billed: 0, outstanding: 0, unpaid: 0, overdue: 0, collected: 0 };
    return (
      <>
        <PageHead
          title="Billing"
          sub="Plans and invoices"
          actions={
            <Button
              variant="secondary"
              onClick={() =>
                setConfirm({
                  title: 'Generate invoices for this term?',
                  msg: `Invoices are made automatically when a school moves to a new term (and in the daily billing check). Use this to catch up now. Each active school without an invoice for its current term gets one: plan price × active students, plus students added after last term's invoice (late additions). Trial and suspended schools are skipped. Due in ${data.billingSettings.dueDays} days.`,
                  label: 'Generate invoices',
                  run: () => runConfirm(async () => {
                    const r = await api('POST', '/api/invoices/generate');
                    await onReload();
                    const late = r.made.reduce((a, m) => a + m.carried, 0);
                    onToast(r.n ? `${plural(r.n, 'invoice')} generated${late ? `, including ${plural(late, 'late addition')}` : ''}.` : 'No new invoices: every active school is already billed for its current term.');
                  })
                })
              }
            >
              Generate term invoices
            </Button>
          }
        />
        <div className="grid grid-cols-4 max-md:grid-cols-2 gap-4">
          <StatCard label="Billed" value={naira(tot.billed)} sub={plural(tot.n, 'invoice')} />
          <StatCard label="Outstanding" tone={tot.unpaid ? 'danger' : undefined} value={naira(tot.outstanding)} sub={`${tot.unpaid} unpaid`} />
          <StatCard label="Overdue" tone={tot.overdue ? 'danger' : undefined} value={tot.overdue} sub="Reminders available" />
          <StatCard label="Collected" value={naira(tot.collected)} sub="All time" />
        </div>

        <PaymentsToConfirmCard refreshKey={data.now} onReload={onReload} onToast={onToast} />

        <Card
          title="Invoices"
          action={
            <Button
              variant="ghost"
              size="sm"
              onClick={async () => {
                try {
                  const all = await fetchAll('/api/super/invoices', { q: invQ.trim(), status: invStatus });
                  downloadCsv(
                    'sis-invoices.csv',
                    [['Invoice', 'School', 'Term', 'Students', 'Late additions', 'Amount (NGN)', 'Due', 'Status', 'Paid on', 'Paid via']].concat(
                      all.map(i => [i.id, i.school, i.term, i.students ?? '', i.carried || 0, i.amount, i.due, i.status, i.paid_at ? i.paid_at.slice(0, 10) : '', i.paid_via || ''])
                    )
                  );
                } catch (e) { onToast(e.message); }
              }}
            >
              Export CSV
            </Button>
          }
        >
          <div className="flex gap-4 flex-wrap items-end">
            <div className="min-w-65 max-md:w-full">
              <Field label="Search invoices" id="iq">
                <input id="iq" type="search" className={inputCls(false)} placeholder="Invoice number, school or term" value={invQ} onChange={e => { setInvQ(e.target.value); setInvPage(1); }} />
              </Field>
            </div>
            <div className="min-w-50 max-md:w-full">
              <Field label="Status" id="ist">
                <select id="ist" className={inputCls(false)} value={invStatus} onChange={e => { setInvStatus(e.target.value); setInvPage(1); }}>
                  {['All', 'Unpaid', 'Due', 'Overdue', 'Paid'].map(o => <option key={o} value={o}>{o}</option>)}
                </select>
              </Field>
            </div>
          </div>
          {listState(invList)}
          {invList.loading && !invs.length ? null : (
          <DataTable
            heads={['Invoice', 'School', 'Term', { label: 'Amount', num: true }, 'Due', 'Status', 'Actions']}
            empty={<EmptyBox title={invQ || invStatus !== 'All' ? 'No invoices match' : 'No invoices yet'} />}
          >
            {invs.map(i => (
              <tr key={i.id}>
                <td>{i.id}</td>
                <td>{i.school}</td>
                <td>{i.term}{i.carried ? <span className="block text-[11px] text-[#4A5C73]">+{i.carried} late</span> : null}</td>
                <td className="text-center">{naira(i.amount)}</td>
                <td>{fmtDay(i.due)}</td>
                <td><Chip label={i.status} /></td>
                <td>
                  {i.status === 'Paid' ? (
                    <div className="flex gap-2 items-center">
                      <span className="text-[12px] text-[#4A5C73]">Settled{i.paid_via ? ` · ${i.paid_via}` : ''}</span>
                      <Button variant="ghost" size="sm" onClick={() => setViewInv(i.id)}>View</Button>
                    </div>
                  ) : (
                    <div className="flex gap-2">
                      <Button variant="ghost" size="sm" onClick={() => setViewInv(i.id)}>View</Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={async () => {
                          try {
                            const r = await api('POST', `/api/invoices/${enc(i.id)}/remind`);
                            await onReload();
                            onToast(r.to ? `Reminder emailed to ${r.to}.` : 'Reminder logged (no School Admin email on file).');
                          } catch (e) { onToast(e.message); }
                        }}
                      >
                        Send reminder
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setConfirm({
                            title: `Mark ${i.id} as paid?`,
                            msg: `${naira(i.amount)} from ${i.school}. This is recorded in the audit log.`,
                            label: 'Mark as paid',
                            run: () => runConfirm(async () => {
                              await api('POST', `/api/invoices/${enc(i.id)}/paid`);
                              await onReload();
                              onToast(`${i.id} marked as paid.`);
                            })
                          })
                        }
                      >
                        Mark as paid
                      </Button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </DataTable>
          )}
          <Pager page={invList.page} pages={invList.pages} total={invList.total} onPage={setInvPage} busy={invList.loading} noun="invoices" />
        </Card>

        <BankAccountCard key={JSON.stringify(data.bank || {})} bank={data.bank} onReload={onReload} onToast={onToast} />
        <BillingSettingsCard settings={data.billingSettings} paystackEnabled={data.paystackEnabled} cardCollected={data.cardCollected} onReload={onReload} onToast={onToast} />
        <InvoiceModal invoiceId={viewInv} onClose={() => setViewInv(null)} onToast={onToast} />

        <Card title="Plans">
          <DataTable heads={['Plan', 'Price per student / term', 'Includes']}>
            {data.constants.PLANS.map(r => (
              <tr key={r[0]}>
                <td><strong>{r[0]}</strong></td>
                <td>{naira(r[1])}</td>
                <td>{r[2]}</td>
              </tr>
            ))}
          </DataTable>
        </Card>

        <ConfirmModal open={!!confirm} {...(confirm || {})} busy={busy} onCancel={() => setConfirm(null)} onConfirm={confirm?.run} />
      </>
    );
  }

  if (screen === 'audit') {
    const rows = auditList.rows;
    return (
      <>
        <PageHead
          title="Audit logs"
          sub="Every change to attendance, results, cards and access is recorded"
          actions={
            <Button
              variant="secondary"
              disabled={!!exporting}
              onClick={async () => {
                // Export every matching entry in chunks of 20,000 (newest first), up to 200,000 per file
                const MAX = 200000, filters = { q: aq.trim(), from: aFrom, to: aTo, size: 'all' };
                const out = [];
                try {
                  for (let page = 1; ; page++) {
                    const r = await api('GET', `/api/super/audit?${new URLSearchParams({ ...filters, page })}`);
                    out.push(...r.rows);
                    setExporting(`Exporting ${out.length.toLocaleString('en-NG')} of ${Math.min(r.total, MAX).toLocaleString('en-NG')}…`);
                    if (page >= r.pages || out.length >= MAX) {
                      const rows = out.slice(0, MAX);
                      const name = `sis-audit-log${aFrom ? '-from-' + aFrom : ''}${aTo ? '-to-' + aTo : ''}.csv`;
                      downloadCsv(name, [['Time', 'Who', 'School', 'Action']].concat(rows.map(a => [a.at, a.who, a.school, a.msg])));
                      onToast(r.total > MAX
                        ? `Exported the newest ${MAX.toLocaleString('en-NG')} of ${r.total.toLocaleString('en-NG')} entries. Pick a date range to export the rest.`
                        : `Exported ${rows.length.toLocaleString('en-NG')} ${rows.length === 1 ? 'entry' : 'entries'}.`);
                      break;
                    }
                  }
                } catch (e) { onToast(e.message); } finally { setExporting(''); }
              }}
            >
              {exporting || 'Export CSV'}
            </Button>
          }
        />
        <Card>
          <div className="flex gap-4 flex-wrap items-end">
            <div className="min-w-65 max-md:w-full">
              <Field label="Search" id="aq">
                <input id="aq" type="search" className={inputCls(false)} placeholder="Action, person or school" value={aq} onChange={e => { setAq(e.target.value); setAuditPage(1); }} />
              </Field>
            </div>
            <div className="min-w-40 max-md:flex-1">
              <Field label="From" id="afrom"><input id="afrom" type="date" className={inputCls(false)} value={aFrom} max={aTo || undefined} onChange={e => { setAFrom(e.target.value); setAuditPage(1); }} /></Field>
            </div>
            <div className="min-w-40 max-md:flex-1">
              <Field label="To" id="ato"><input id="ato" type="date" className={inputCls(false)} value={aTo} min={aFrom || undefined} onChange={e => { setATo(e.target.value); setAuditPage(1); }} /></Field>
            </div>
            {aq || aFrom || aTo ? <Button variant="ghost" onClick={() => { setAq(''); setAFrom(''); setATo(''); setAuditPage(1); }}>Clear</Button> : null}
          </div>
          {listState(auditList)}
          {auditList.loading && !rows.length ? null : (
          <DataTable
            heads={['Time', 'Who', 'School', 'Action']}
            empty={<EmptyBox title="No log entries match" msg="Try a wider search." action={<Button variant="secondary" onClick={() => { setAq(''); setAFrom(''); setATo(''); setAuditPage(1); }}>Clear filters</Button>} />}
          >
            {rows.map(a => (
              <tr key={a.id}>
                <td className="whitespace-nowrap">{fmtStamp(a.at)}</td>
                <td>{a.who}</td>
                <td>{a.school}</td>
                <td>{a.msg}</td>
              </tr>
            ))}
          </DataTable>
          )}
          <Pager page={auditList.page} pages={auditList.pages} total={auditList.total} onPage={setAuditPage} busy={auditList.loading} noun="entries" />
        </Card>
      </>
    );
  }

  if (screen === 'security') {
    return (
      <>
        <PageHead title="Account security" sub="Two-step verification and your password" />
        <AccountSecurityCard onToast={onToast} />
      </>
    );
  }

  if (screen === 'health') {
    const h = health || data.health;
    const runCheck = async () => {
      setLoadingHealth(true);
      try {
        setHealth(await api('GET', '/api/health'));
        onToast('Health check complete.');
      } catch (e) {
        onToast(e.message);
      } finally {
        setLoadingHealth(false);
      }
    };
    return (
      <>
        <PageHead
          title="Service health"
          sub={`Last checked ${fmtStamp(h.checked)}`}
          actions={<Button onClick={runCheck} disabled={loadingHealth}>Run health check</Button>}
        />
        {loadingHealth ? (
          <Card><Skeleton rows={5} /></Card>
        ) : (
          <>
            <Card>
              <DataTable heads={['Service', 'Status', 'Details']}>
                {h.services.map(s => (
                  <tr key={s[0]}>
                    <td><strong>{s[0]}</strong></td>
                    <td><Chip label={s[1]} /></td>
                    <td>{s[2]}</td>
                  </tr>
                ))}
              </DataTable>
            </Card>
            <Card title="Notification delivery">
              <DefinitionList
                items={[
                  ['Delivery method', h.driver],
                  ['Unsent guardian notices (24 h)', h.pendingNotices],
                  ['Server uptime', `${Math.floor(h.uptime / 3600)} h ${Math.floor((h.uptime % 3600) / 60)} min`]
                ]}
              />
              {!h.emailReady ? (
                <AlertBox kind="info" title="Emails are not being sent yet">
                  Emails are only printed in the server log. To send real emails, add <code>BREVO_API_KEY</code> and <code>EMAIL_FROM</code> in Railway (see README → Email).
                </AlertBox>
              ) : null}
              <div className="mt-3"><TestEmailButton onToast={onToast} /></div>
            </Card>
            <DriveBackupCard onToast={onToast} />
            <BackupsCard onToast={onToast} />
          </>
        )}
      </>
    );
  }

  // Overview
  const ov = data.overview || { schools: 0, byStatus: {}, studentsBy: {}, students: 0, newest: [] };
  const total = ov.students;
  const actCount = ov.byStatus.Active || 0;
  const h = health || data.health;
  const bad = h.services.filter(s => s[1] !== 'Operational');

  return (
    <>
      <PageHead title="Platform overview" sub={`All schools on SIS · ${fmtDate(new Date())}`} />
      <TwoStepNudge onOpen={() => onNav('security')} />
      {data.pendingReceipts ? (
        <AlertBox kind="warn" label="Payments" title={`${data.pendingReceipts} payment receipt${data.pendingReceipts === 1 ? '' : 's'} to confirm`}>
          Schools have sent bank transfer receipts. Check your bank, then confirm or reject them.{' '}
          <button type="button" onClick={() => onNav('billing')} className="text-sis-azure hover:text-sis-azure-hover underline">
            Open Billing
          </button>
        </AlertBox>
      ) : null}
      {data.bank && !data.bank.accountNumber ? (
        <AlertBox kind="warn" label="Payments" title="Add your bank account so schools can pay">
          Schools see your bank details when they click Pay now.{' '}
          <button type="button" onClick={() => onNav('billing')} className="text-sis-azure hover:text-sis-azure-hover underline">
            Add it in Billing
          </button>
        </AlertBox>
      ) : null}
      {bad.length ? (
        <AlertBox kind="warn" label="Service status" title={`${bad.map(s => s[0]).join(', ')} ${bad.length > 1 ? 'are' : 'is'} ${bad[0][1].toLowerCase()}`}>
          Attendance records are unaffected.{' '}
          <button type="button" onClick={() => onNav('health')} className="text-sis-azure hover:text-sis-azure-hover underline">
            View service health
          </button>
        </AlertBox>
      ) : null}
      <div className="grid grid-cols-4 max-md:grid-cols-2 gap-4">
        <StatCard label="Schools" value={ov.schools.toLocaleString()} sub={`${actCount.toLocaleString()} active · ${(ov.byStatus.Trial || 0).toLocaleString()} on trial`} />
        <StatCard label="Students" value={total.toLocaleString()} sub="Across all schools" />
        <StatCard
          label="SMS this month"
          value={data.sms.n.toLocaleString()}
          sub={data.sms.n ? `${Math.round((data.sms.ok / data.sms.n) * 1000) / 10}% sent` : 'None yet'}
        />
        <StatCard
          label="Service issues"
          value={bad.length}
          sub={bad.length ? bad.map(s => s[0]).join(', ') : 'All operational'}
        />
      </div>
      <div className="grid grid-cols-[2fr_1fr] max-lg:grid-cols-1 gap-6">
        <div className="flex flex-col gap-6 min-w-0">
          <Card title="Schools by status" action={<Button variant="ghost" size="sm" onClick={() => onNav('schools')}>Manage schools</Button>}>
            <DataTable heads={['Status', { label: 'Schools', num: true }, { label: 'Active students', num: true }]}>
              {['Active', 'Trial', 'Suspended'].map(st => (
                <tr key={st}>
                  <td><Chip label={st} /></td>
                  <td className="text-center">{(ov.byStatus[st] || 0).toLocaleString()}</td>
                  <td className="text-center">{(ov.studentsBy[st] || 0).toLocaleString()}</td>
                </tr>
              ))}
            </DataTable>
          </Card>
          <Card title="Newest schools" action={<Button variant="ghost" size="sm" onClick={() => onNav('schools')}>All schools</Button>}>
            <DataTable heads={['School', 'Plan', { label: 'Students', num: true }, 'Status']} empty={<EmptyBox title="No schools yet" />}>
              {ov.newest.map(s => (
                <tr key={s.id}>
                  <td>{s.name}<div className="text-[12px] text-[#4A5C73]">{s.city}</div></td>
                  <td>{s.plan}</td>
                  <td className="text-center">{s.students.toLocaleString()}</td>
                  <td><Chip label={s.status} /></td>
                </tr>
              ))}
            </DataTable>
          </Card>
        </div>
        <Card title="Recent activity" action={<Button variant="ghost" size="sm" onClick={() => onNav('audit')}>Audit logs</Button>}>
          <div className="flex flex-col gap-3">
            {data.audit.slice(0, 6).map(a => (
              <div key={a.id}>
                <strong className="block">{a.msg}</strong>
                <div className="text-[12px] text-[#4A5C73]">{fmtStamp(a.at)} · {a.who}</div>
              </div>
            ))}
            {!data.audit.length ? <EmptyBox title="No activity yet" /> : null}
          </div>
        </Card>
      </div>
    </>
  );
}

/* Super Admin: send yourself a test email */
function TestEmailButton({ onToast }) {
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      const r = await api('POST', '/api/super/test-email');
      onToast(r.consoleOnly ? `No email service yet, so the test was only printed in the server log (${r.via}).` : `Test email sent to ${r.to}. Check your inbox (and spam).`);
    } catch (e) { onToast(e.message); } finally { setBusy(false); }
  };
  return <Button variant="secondary" disabled={busy} onClick={send}>{busy ? 'Sending…' : 'Send me a test email'}</Button>;
}
