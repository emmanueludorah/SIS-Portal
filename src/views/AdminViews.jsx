import React, { useEffect, useState } from 'react';
import { Lock, Trash2 } from 'lucide-react';
import { api, downloadCsv, enc } from '../lib/api';
import {
  fmtDate, fmtDay, fmtHM, fmtStamp, fmtWhen, gradeOf, isEmail, isPhone,
  minsOf, nowMins, ordinal, plural, ROLE_LABEL
} from '../lib/format';
import {
  AlertBox, Button, Card, Chip, ConfirmModal, DataTable, DefinitionList,
  EmptyBox, Field, IdCard, Modal, PageHead, Pager, Skeleton, StatCard, Switch, Tabs, inputCls
} from '../components/ui';
import { classRoster, useStudentDetail, useStudentPage } from '../lib/useStudents';
import { LinkModal } from '../components/LinkModal';
import {
  AddQuestionModal, ExamMonitorView, ExamRowActions, ScheduleExamModal, SubmissionsMarking
} from '../components/CbtShared';
import {
  RegistrationConfirmationModal, StudentRegistrationModal
} from '../components/StudentRegistrationModal';
import { GateView } from './GateView';
import { AccountSecurityCard } from '../components/AccountSecurity';
import { PickupPeopleCard, PickupView } from './PickupView';
import { UpgradeModal, UpgradePanel } from '../components/UpgradePanel';
import { SCREEN_FEATURE, canUse } from '../lib/plans';
import { prepareLogo } from '../lib/logo';
import { RC_DEFAULT, RC_PRESETS, ReportCardSheet, ReportColourPreview, SchoolLogo, coloursFromImage, downloadReportCardHtml, isHex } from '../components/ReportCardSheet';
import { ReportCardsPanel } from './ReportCardsPanel';
import { StudentImportModal } from './StudentImportModal';
import { ParentLinksModal } from './ParentLinksModal';
import { ParentAppModal } from './ParentAppModal';
import { SchoolCalendar } from '../components/SchoolCalendar';
import { ScoreSetupCard } from '../components/ScoreSetupCard';
import { ExportDataCard } from '../components/DataTools';
import { AlertChannelsCard, smsPages, termSchoolDays } from '../components/AlertChannels';

export const ADMIN_NAV = [
  ['dashboard', 'Dashboard'], ['students', 'Students'], ['staff', 'Staff'],
  ['classes', 'Classes & subjects'], ['results', 'Results'], ['cbt', 'CBT'],
  ['idcards', 'ID cards'], ['attendance', 'Attendance'], ['gate', 'Gate scanner'], ['pickup', 'Safe pick-up'],
  ['events', 'Calendar & events'], ['notifications', 'Notifications'], ['reports', 'Reports'], ['promotion', 'Promotion'], ['billing', 'Billing'], ['support', 'Support'], ['settings', 'Settings']
];

export function AdminViews({ screen, data, onNav, onReload, onToast }) {
  const stats = data.stats || { total: 0, active: 0, arrived: 0, late: 0, departed: 0, absent: 0, byHour: {}, cards: {}, missingCards: 0 };
  const teachers = data.staff.filter(s => s.role === 'teacher' && s.status !== 'Suspended');
  const allSubjects = [...new Set(data.constants.JUNIOR.concat(data.constants.SENIOR, data.assignments.map(a => a.subject)))];

  // shared modal/subview state
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [linkModal, setLinkModal] = useState(null);
  const [importOpen, setImportOpen] = useState(false);
  const [linksOpen, setLinksOpen] = useState(false);
  const [appOpen, setAppOpen] = useState(false);
  const [upgrade, setUpgrade] = useState(null); // feature the school's plan doesn't include

  // students
  const [stq, setStq] = useState('');
  const [stc, setStc] = useState('All classes');
  const [profileId, setProfileId] = useState(null);
  const [profileTab, setProfileTab] = useState('overview');
  const [stuDetail, setStuDetail] = useState(null);
  const [resModal, setResModal] = useState(null);
  const [regModal, setRegModal] = useState(null); // null | { draft: student | null }
  const [regConfirm, setRegConfirm] = useState(null);
  const [guardEdit, setGuardEdit] = useState(null);
  const [guardForm, setGuardForm] = useState({ gn: '', gp: '', ge: '', rel: 'Parent', altPhone: '', occupation: '', address: '', emergName: '', emergPhone: '' });
  const [guardErrs, setGuardErrs] = useState({});
  const [cardPreview, setCardPreview] = useState(null);
  const [portalModal, setPortalModal] = useState(null);
  const [portalEmail, setPortalEmail] = useState('');
  const [portalErr, setPortalErr] = useState('');

  // id cards
  const [cardFilter, setCardFilter] = useState('All');
  const [stPage, setStPage] = useState(1);
  const [cardPage, setCardPage] = useState(1);
  const [attPage, setAttPage] = useState(1);

  // staff
  const [staffRole, setStaffRole] = useState('All');
  const [staffAddOpen, setStaffAddOpen] = useState(false);
  const [staffForm, setStaffForm] = useState({ n: '', e: '', r: 'Teacher' });
  const [staffErrs, setStaffErrs] = useState({});

  // classes
  const [clsTab, setClsTab] = useState('classes');
  const [clsPick, setClsPick] = useState(data.classes[0]?.name || '');
  const [addClsOpen, setAddClsOpen] = useState(false);
  const [clsForm, setClsForm] = useState({ cn: '', ct: '', dept: '' });
  const [clsErr, setClsErr] = useState('');
  const [addSubjOpen, setAddSubjOpen] = useState(false);
  const [subjForm, setSubjForm] = useState({ sj: '', tid: '', more: [] });
  const [subjErr, setSubjErr] = useState('');
  const [assignModal, setAssignModal] = useState(null);
  const [assignTid, setAssignTid] = useState('');

  // results
  const [resTab, setResTab] = useState('queue');
  const [sheetPreview, setSheetPreview] = useState(null);
  const [returnSheet, setReturnSheet] = useState(null);
  const [returnComment, setReturnComment] = useState('');
  const [gradeInputs, setGradeInputs] = useState({});
  const [gradeErrs, setGradeErrs] = useState({});
  const [rcTerm, setRcTerm] = useState(data.resultTerms[0] || '');
  const [rcCls, setRcCls] = useState(data.classes[0]?.name || '');
  const [rcData, setRcData] = useState(null);
  const [rcLoading, setRcLoading] = useState(false);
  const [rcPreview, setRcPreview] = useState(null);

  // cbt
  const [cbtTab, setCbtTab] = useState('exams');
  const [monExamId, setMonExamId] = useState(null);
  const [schedExam, setSchedExam] = useState(null);
  const [markExamId, setMarkExamId] = useState('');
  const [qSubj, setQSubj] = useState('All subjects');
  const [qAddOpen, setQAddOpen] = useState(false);

  // attendance & notifications
  const [attTab, setAttTab] = useState('daily');
  const [attQ, setAttQ] = useState('');
  const [attCls, setAttCls] = useState('All classes');
  const [attStat, setAttStat] = useState('All');
  const [correctStu, setCorrectStu] = useState(null);
  const [correctForm, setCorrectForm] = useState({ status: 'Present', reason: '' });
  const [correctErr, setCorrectErr] = useState('');
  const [notifFilter, setNotifFilter] = useState('All');

  // reports
  const [repType, setRepType] = useState('Attendance summary');
  const [repCls, setRepCls] = useState(data.classes[0]?.name || '');
  const [repTerm, setRepTerm] = useState(data.resultTerms[0] || '');
  const [repResultData, setRepResultData] = useState(null);
  const [repLoading, setRepLoading] = useState(false);

  // settings
  const [setTab, setSetTab] = useState('school');
  const [schForm, setSchForm] = useState(null);
  const [schErrs, setSchErrs] = useState({});
  const [winForm, setWinForm] = useState(null);
  const [winErrs, setWinErrs] = useState({});
  const [notifCfg, setNotifCfg] = useState(null);
  const [tplErrs, setTplErrs] = useState({});

  // calendar events
  const [evOpen, setEvOpen] = useState(false);
  const [evForm, setEvForm] = useState({ title: '', category: 'General', eventDate: '', startTime: '09:00', endTime: '', location: '', audience: 'All', description: '' });
  const [evErrs, setEvErrs] = useState({});

  useEffect(() => {
    setProfileId(null);
    setMonExamId(null);
  }, [screen]);

  // Students load from the server 50 at a time (big schools stay fast)
  const listParams = screen === 'students' && !profileId ? { q: stq.trim(), cls: stc, status: 'All', page: stPage }
    : screen === 'idcards' ? { card: cardFilter, status: 'All', page: cardPage }
    : screen === 'attendance' ? { q: attQ.trim(), cls: attCls, att: attStat, status: 'Active', page: attPage }
    : null;
  const stuList = useStudentPage(listParams, data.now);
  const liveStats = stuList.stats || stats;
  const profile = useStudentDetail(screen === 'students' ? profileId : null, data.now);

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

  const openStudentProfile = async id => {
    setProfileId(id);
    setProfileTab('overview');
    setStuDetail(null);
    window.scrollTo(0, 0);
    try {
      const r = await api('GET', `/api/students/${enc(id)}/results`);
      setStuDetail({ id, ...r });
    } catch (e) {
      onToast(e.message);
    }
  };

  const openAddStudent = (draft = null) => {
    setRegModal({ draft });
  };

  const renderRegModals = () => (
    <>
      <StudentRegistrationModal
        open={!!regModal}
        draftStudent={regModal?.draft || null}
        data={data}
        onClose={() => setRegModal(null)}
        onSavedDraft={async r => {
          setRegModal(null);
          await onReload();
          onToast(`Registration saved as draft (${r.id}).`);
        }}
        onCompleted={async r => {
          setRegModal(null);
          await onReload();
          setRegConfirm(r.confirmation);
          onToast(`Student registered (${r.id}).`);
        }}
        onToast={onToast}
      />
      <RegistrationConfirmationModal
        confirmation={regConfirm}
        schoolName={data.school.name}
        onClose={() => setRegConfirm(null)}
        onOpenProfile={id => {
          setRegConfirm(null);
          onNav('students');
          openStudentProfile(id);
        }}
      />
    </>
  );

  const retryNotif = async id => {
    try {
      const r = await api('POST', `/api/notifications/${id}/retry`);
      await onReload();
      onToast(r.status === 'Delivered' ? 'Delivered to guardian.' : `Retry attempted (status: ${r.status}).`);
    } catch (e) {
      onToast(e.message);
    }
  };

  const cardAction = async (id, action) => {
    try {
      const r = await api('POST', `/api/cards/${enc(id)}`, { action });
      await onReload();
      if (action === 'generate') onToast('ID card generated and active at the gate.');
      else if (action === 'deactivate') onToast('Card deactivated.');
      else onToast(`New card issued (version ${r.ver}).`);
    } catch (e) {
      onToast(e.message);
    }
  };

  // screens that aren't in the school's plan show what the upgrade adds
  const screenFeature = SCREEN_FEATURE[screen];
  if (screenFeature && !canUse(data, screenFeature)) {
    return (
      <div className="flex flex-col gap-5">
        <PageHead title={(ADMIN_NAV.find(n => n[0] === screen) || [])[1] || 'Upgrade'} sub={`${data.school.name} · ${data.school.plan} plan`} />
        <UpgradePanel feature={screenFeature} current={data.school.plan} onNav={onNav} />
      </div>
    );
  }

  /* =================== DASHBOARD =================== */
  if (screen === 'dashboard') {
    const total = stats.active;
    const arrived = { length: stats.arrived };
    const late = stats.late;
    const departed = stats.departed;
    const absent = stats.absent;
    const pend = data.sheets.filter(q => q.status === 'Pending' || q.status === 'Approved');
    const failed = data.notifs.filter(n => n.status === 'Failed');
    const upcoming = data.exams.filter(x => x.status === 'Live' || x.status === 'Scheduled');

    const hours = ['6', '7', '8', '9', '10', '11'].map(h => [h, (stats.byHour || {})[h] || 0]);
    const hmax = Math.max(1, ...hours.map(x => x[1]));
    const pct = total ? Math.round((arrived.length / total) * 100) : 0;

    return (
      <>
        <PageHead
          title="Dashboard"
          sub={`${data.term ? data.term.label : 'No active term'} · ${fmtDate(new Date())}`}
          actions={<Button variant="secondary" onClick={() => openAddStudent()}>Register student</Button>}
        />
        <div className="grid grid-cols-6 max-xl:grid-cols-3 max-md:grid-cols-2 gap-4">
          <StatCard label="Students" value={total.toLocaleString()} sub="Active enrolled" />
          <StatCard label="Present today" value={arrived.length.toLocaleString()} sub={`${pct}% · ${arrived.length - late} on time + ${late} late`} />
          <StatCard label="Late" value={late} sub="Included in present" />
          <StatCard label="Not arrived / Absent" value={absent} sub={nowMins() < minsOf(data.school.settings.arrClose) ? 'Not yet scanned' : 'Absent today'} />
          <StatCard label="Departed" value={departed} sub="Scanned out" />
          <StatCard label="Staff" value={data.staff.filter(s => s.status !== 'Suspended').length} sub="Tracked separately" />
        </div>
        <p className="text-[12px] text-[#4A5C73]">
          {arrived.length} present + {absent} not arrived/absent = {total} active students. Staff are counted separately.
        </p>

        <div className="grid grid-cols-[2fr_1fr] max-lg:grid-cols-1 gap-6">
          <div className="flex flex-col gap-6 min-w-0">
            <Card title="Arrivals by hour" action={<Chip label="Live" />}>
              <div
                className="flex items-end gap-2 h-45 pt-6 mb-5"
                role="img"
                aria-label={`Arrivals by hour: ${hours.map(([h, v]) => `${h}:00 ${v}`).join(', ')}. Total ${arrived.length}.`}
              >
                {hours.map(([h, v]) => (
                  <div
                    key={h}
                    title={`${h}:00 to ${+h + 1}:00: ${v} students`}
                    className="flex-1 bg-sis-bar border border-sis-blue rounded-t-md relative"
                    style={{ height: `${Math.max(4, Math.round((v / hmax) * 85))}%` }}
                  >
                    <b className="absolute -top-5 inset-x-0 text-center text-[12px] font-bold text-[#0B2545]">{v}</b>
                    <span className="absolute -bottom-5.5 inset-x-0 text-center text-[12px] text-[#0B2545]">{h}:00</span>
                  </div>
                ))}
              </div>
              <p className="text-[12px] text-[#4A5C73]">Total arrivals recorded today: {arrived.length}.</p>
            </Card>

            <Card
              title={`Results awaiting action (${pend.length})`}
              action={<Button variant="ghost" size="sm" onClick={() => onNav('results')}>Open queue</Button>}
            >
              <DataTable
                heads={['Class', 'Subject', 'Teacher', 'Submitted', 'Status']}
                empty={<EmptyBox title="No score sheets submitted yet" />}
              >
                {data.sheets.slice(0, 6).map(q => (
                  <tr key={q.id}>
                    <td>{q.cls}</td>
                    <td>{q.subject}</td>
                    <td>{q.teacher}</td>
                    <td>{q.submitted ? fmtStamp(q.submitted) : '—'}</td>
                    <td><Chip label={q.status} /></td>
                  </tr>
                ))}
              </DataTable>
            </Card>
          </div>

          <div className="flex flex-col gap-6 min-w-0">
            <Card title="Upcoming & live exams" action={<Button variant="ghost" size="sm" onClick={() => onNav('cbt')}>CBT</Button>}>
              <div className="flex flex-col gap-3">
                {upcoming.slice(0, 4).map(x => (
                  <div key={x.id} className="flex justify-between items-center gap-3">
                    <div>
                      <strong className="block">{x.title}</strong>
                      <div className="text-[12px] text-[#4A5C73]">{fmtWhen(x.starts)} · {x.mins} min</div>
                    </div>
                    <Chip label={x.status} />
                  </div>
                ))}
                {!upcoming.length ? <div className="text-center p-4 text-[#4A5C73]">No live or scheduled exams.</div> : null}
              </div>
            </Card>

            <Card title="Notification failures">
              {failed.length ? (
                <div className="flex flex-col gap-3">
                  {failed.slice(0, 5).map(n => (
                    <div key={n.id} className="flex justify-between items-center gap-2">
                      <span className="truncate">{n.student || 'Student'} · {n.kind}</span>
                      <div className="flex items-center gap-2 flex-none">
                        <Chip label="Failed" />
                        <Button variant="secondary" size="sm" onClick={() => retryNotif(n.id)}>Retry</Button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-center p-4 text-[#4A5C73]">No failed notifications.</div>
              )}
            </Card>

            <Card title="Today at the gate">
              <p className="text-[12px] text-[#4A5C73]">
                Last scan: {data.recent[0] ? `${data.recent[0].name} · ${fmtStamp(data.recent[0].at)}` : 'No scans recorded today'}
              </p>
              <div>
                <Button variant="secondary" onClick={() => onNav('attendance')}>Open attendance</Button>
              </div>
            </Card>
          </div>
        </div>

        {renderRegModals()}
        <LinkModal info={linkModal} onClose={() => setLinkModal(null)} onToast={onToast} />
      </>
    );
  }

  /* =================== STUDENTS =================== */
  if (screen === 'students') {
    const profileStu = profileId ? profile.student : null;
    const confirmDeleteStudent = s => setConfirm({
      title: `Delete ${s.name}?`,
      msg: `Permanently remove ${s.name} (${s.id}, ${s.cls}) who is no longer in the school. This deletes their profile, ID card, attendance, and exam records and cannot be undone.`,
      label: 'Delete student',
      tone: 'danger',
      run: () => runConfirm(async () => {
        await api('DELETE', `/api/students/${enc(s.id)}`);
        if (profileId === s.id) setProfileId(null);
        await onReload();
        onToast(`${s.name} deleted.`);
      })
    });

    if (profileId && !profileStu) {
      return (
        <>
          <PageHead title="Student profile" crumbs={['Students']} actions={<Button variant="secondary" onClick={() => setProfileId(null)}>Back to list</Button>} />
          <Card>{profile.error ? <EmptyBox title="Could not open this student" msg={profile.error} /> : <Skeleton rows={6} />}</Card>
        </>
      );
    }

    if (profileId && profileStu) {
      const g = profileStu.guardian;
      const c = profileStu.card;
      const attRow = profileStu.att || {};
      const det = stuDetail && stuDetail.id === profileStu.id ? stuDetail : null;

      const saveGuardian = async e => {
        e.preventDefault();
        const err = {};
        if (!guardForm.gn.trim()) err.gn = "Enter the guardian's name.";
        if (!isPhone(guardForm.gp)) err.gp = 'Enter a valid Nigerian mobile number.';
        if (!isEmail(guardForm.ge.trim())) err.ge = 'Enter a valid guardian email address.';
        if (guardForm.altPhone && !isPhone(guardForm.altPhone)) err.gap = 'Enter a valid Nigerian mobile number or leave blank.';
        if (guardForm.emergPhone && !isPhone(guardForm.emergPhone)) err.emgp = 'Enter a valid emergency contact phone number.';
        if (Object.keys(err).length) { setGuardErrs(err); return; }
        setBusy(true);
        try {
          await api('PUT', `/api/students/${enc(profileStu.id)}/guardian`, guardForm);
          setGuardEdit(null);
          await onReload();
          onToast('Guardian contact updated.');
        } catch (err2) {
          if (err2.fields) setGuardErrs(err2.fields);
          else onToast(err2.message);
        } finally {
          setBusy(false);
        }
      };

      const submitPortalInvite = async e => {
        e.preventDefault();
        const email = portalEmail.trim().toLowerCase();
        if (!isEmail(email)) { setPortalErr('Enter a valid student or guardian email address.'); return; }
        setBusy(true);
        try {
          const r = await api('POST', `/api/students/${enc(profileStu.id)}/portal`, { email });
          setPortalModal(null);
          setPortalErr('');
          await onReload();
          if (r.devLink) setLinkModal({ title: `Student portal invite sent to ${r.email}`, link: r.devLink });
          else onToast(`Portal activation link sent to ${r.email}.`);
        } catch (err) {
          setPortalErr(err.message);
        } finally {
          setBusy(false);
        }
      };

      return (
        <>
          <PageHead
            title={profileStu.name}
            sub={`${profileStu.id} · ${profileStu.cls}`}
            crumbs={`Students / ${profileStu.name}`}
            actions={<Button variant="secondary" onClick={() => setProfileId(null)}>Back to list</Button>}
          />
          <Tabs
            items={[['overview', 'Overview'], ['guardians', 'Guardians'], ['card', 'ID card'], ['attendance', 'Attendance'], ['results', 'Results']]}
            active={profileTab}
            onChange={setProfileTab}
          />

          {profileTab === 'overview' ? (
            <>
              <Card
                title="Student biodata"
                action={profileStu.status === 'Draft' ? <Button size="sm" onClick={() => openAddStudent(profileStu)}>Resume registration</Button> : null}
              >
                <div className="flex items-start gap-5 flex-wrap">
                  {profileStu.photo ? (
                    <img src={profileStu.photo} alt={profileStu.name} className="w-24 h-28 rounded-lg object-cover border border-sis-border flex-none" />
                  ) : null}
                  <div className="flex-1 min-w-55">
                    <DefinitionList
                      items={[
                        ['Admission number', profileStu.id],
                        ['Class & arm', `${profileStu.cls} (${profileStu.section || 'Secondary'})`],
                        ['Gender', profileStu.gender || 'Not recorded'],
                        ['Date of birth', profileStu.dob ? fmtDay(profileStu.dob) : 'Not recorded'],
                        ['Nationality', `${profileStu.nationality || 'Nigerian'}${profileStu.stateOrigin ? ` · ${profileStu.stateOrigin}` : ''}${profileStu.lga ? ` (${profileStu.lga})` : ''}`],
                        ['Residential address', profileStu.address || 'Not recorded'],
                        ['Admission', `${profileStu.admissionType || 'New'} · ${profileStu.boarding || 'Day'} · ${profileStu.session || ''} ${profileStu.term || ''}`],
                        ['Enrolled', profileStu.enrolled ? fmtDay(profileStu.enrolled) : '—'],
                        ['Status', <Chip key="s" label={profileStu.status} />]
                      ]}
                    />
                  </div>
                </div>
              </Card>
              <Card title="Medical & documents">
                <DefinitionList
                  items={[
                    ['Blood group / Genotype', `${profileStu.medical?.bloodGroup || '—'} / ${profileStu.medical?.genotype || '—'}`],
                    ['Allergies', profileStu.medical?.allergies || 'None recorded'],
                    ['Medical conditions', profileStu.medical?.conditions || 'None recorded'],
                    ['Special medical needs', profileStu.medical?.specialNeeds || 'None recorded'],
                    ['Passport photograph', profileStu.documents?.passport || (profileStu.photo ? 'On file' : '—')],
                    ['Birth certificate', profileStu.documents?.birthCert || '—']
                  ]}
                />
              </Card>
              <Card
                title="Student portal access"
                action={
                  !profileStu.portal ? (
                    <Button
                      size="sm"
                      disabled={profileStu.status === 'Draft'}
                      onClick={() => {
                        setPortalEmail(profileStu.guardian?.email || '');
                        setPortalErr('');
                        setPortalModal(profileStu);
                      }}
                    >
                      Create portal login
                    </Button>
                  ) : (
                    <div className="flex gap-2 flex-wrap">
                      {profileStu.portal.locked ? (
                        <Button
                          size="sm"
                          onClick={async () => {
                            setBusy(true);
                            try {
                              await api('POST', `/api/students/${enc(profileStu.id)}/portal/unlock`);
                              await onReload();
                              onToast(`${profileStu.name} can sign in again.`);
                            } catch (e) { onToast(e.message); } finally { setBusy(false); }
                          }}
                        >
                          Unlock
                        </Button>
                      ) : null}
                      {profileStu.portal.status !== 'Suspended' ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={async () => {
                            setBusy(true);
                            try {
                              const r = await api('POST', `/api/students/${enc(profileStu.id)}/portal/resend`);
                              if (r.devLink) {
                                setLinkModal({
                                  title: r.kind === 'invite' ? `Portal invite resent to ${profileStu.portal.email}` : `Password reset link for ${profileStu.portal.email}`,
                                  link: r.devLink
                                });
                              } else {
                                onToast(r.kind === 'invite' ? 'Activation link resent.' : 'Password reset link sent.');
                              }
                            } catch (e) {
                              onToast(e.message);
                            } finally {
                              setBusy(false);
                            }
                          }}
                        >
                          {profileStu.portal.status === 'Invited' ? 'Resend invite' : 'Send password reset'}
                        </Button>
                      ) : null}
                      <Button
                        variant={profileStu.portal.status !== 'Suspended' ? 'dangerSoft' : 'secondary'}
                        size="sm"
                        onClick={() => {
                          const off = profileStu.portal.status !== 'Suspended';
                          setConfirm({
                            title: `${off ? 'Deactivate' : 'Reactivate'} portal access for ${profileStu.name}?`,
                            msg: off ? 'The student is signed out and cannot sign in to their portal.' : 'The student can sign in to their portal again.',
                            label: off ? 'Deactivate' : 'Reactivate',
                            tone: off ? 'danger' : 'primary',
                            run: () => runConfirm(async () => {
                              await api('POST', `/api/students/${enc(profileStu.id)}/portal/status`, { status: off ? 'Suspended' : 'Active' });
                              await onReload();
                              onToast(`Student portal ${off ? 'deactivated.' : 'reactivated.'}`);
                            })
                          });
                        }}
                      >
                        {profileStu.portal.status !== 'Suspended' ? 'Deactivate' : 'Reactivate'}
                      </Button>
                    </div>
                  )
                }
              >
                {profileStu.portal ? (
                  <DefinitionList
                    items={[
                      ['Portal email', profileStu.portal.email],
                      ['Account status', <Chip key="pst" label={profileStu.portal.status} />],
                      ['Last sign-in', profileStu.portal.lastLogin ? fmtStamp(profileStu.portal.lastLogin) : 'Not yet activated']
                    ]}
                  />
                ) : (
                  <p className="text-[13px] text-[#4A5C73] m-0">
                    {profileStu.status === 'Draft'
                      ? 'Complete student registration before inviting the student to the portal.'
                      : 'No portal account yet. Send an activation link using the student’s or guardian’s email so they can set their own password.'}
                  </p>
                )}
              </Card>
              <Card title="Remove student">
                <div className="flex items-center justify-between gap-4 flex-wrap">
                  <p className="text-[13px] text-[#4A5C73] m-0">
                    If this student has left the school, you can permanently delete their record.
                  </p>
                  <Button variant="danger" size="sm" onClick={() => confirmDeleteStudent(profileStu)}>
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                    Delete student
                  </Button>
                </div>
              </Card>
            </>
          ) : profileTab === 'guardians' ? (
            <div className="flex flex-col gap-4">
            <Card
              title="Guardian contacts"
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setGuardForm({
                      gn: g.name, gp: g.phone, ge: g.email, rel: g.rel || 'Parent',
                      altPhone: g.altPhone || '', occupation: g.occupation || '',
                      address: g.address || '', emergName: g.emergName || '', emergPhone: g.emergPhone || ''
                    });
                    setGuardErrs({});
                    setGuardEdit(profileStu.id);
                  }}
                >
                  Edit contact
                </Button>
              }
            >
              <DefinitionList
                items={[
                  ['Name', g.name || '—'],
                  ['Relationship', g.rel || 'Parent'],
                  ['Phone (SMS)', g.phone || '—'],
                  ['Alternative phone', g.altPhone || '—'],
                  ['Email', g.email || <span key="em" className="text-[#4A5C73]">Not provided</span>],
                  ['Occupation', g.occupation || '—'],
                  ['Residential address', g.address || '—'],
                  ['Emergency contact', g.emergName ? `${g.emergName} (${g.emergPhone || '—'})` : '—']
                ]}
              />
              <AlertBox kind="info" title="Guardians have no login">
                They are alerted in the parent app (free), or by SMS and email, on arrival, late arrival and departure.
              </AlertBox>
            </Card>
            <PickupPeopleCard studentId={profileStu.id} onOpen={() => onNav('pickup')} />
            </div>
          ) : profileTab === 'card' && !canUse(data, 'gate') ? (
            <UpgradePanel compact feature="gate" current={data.school.plan} onNav={onNav} />
          ) : profileTab === 'card' ? (
            <Card>
              <div className="flex items-start flex-wrap gap-6">
                <IdCard student={profileStu} schoolName={data.school.name} schoolLogo={data.school.logo} termLabel={data.term?.label} />
                <div className="flex flex-col gap-3 flex-1 min-w-55">
                  <div><Chip label={c} big /></div>
                  <p className="text-[12px] text-[#4A5C73]">
                    Version {profileStu.cardVer}. Deactivated cards are rejected at the gate immediately.
                  </p>
                  <div className="flex gap-3 flex-wrap">
                    {c === 'Not issued' ? (
                      <Button onClick={() => cardAction(profileStu.id, 'generate')}>Generate card</Button>
                    ) : c === 'Active' ? (
                      <>
                        <Button
                          variant="dangerSoft"
                          onClick={() =>
                            setConfirm({
                              title: `Deactivate card for ${profileStu.name}?`,
                              msg: 'The card is rejected at the gate straight away. Use this for lost or stolen cards.',
                              label: 'Deactivate card',
                              tone: 'danger',
                              run: () => runConfirm(() => cardAction(profileStu.id, 'deactivate'))
                            })
                          }
                        >
                          Deactivate
                        </Button>
                        <Button
                          variant="secondary"
                          onClick={() =>
                            setConfirm({
                              title: `Reissue card for ${profileStu.name}?`,
                              msg: 'A new card version is created and the old one stops working immediately.',
                              label: 'Reissue card',
                              run: () => runConfirm(() => cardAction(profileStu.id, 'reissue'))
                            })
                          }
                        >
                          Reissue
                        </Button>
                        <Button variant="ghost" onClick={() => setCardPreview(profileStu)}>Print preview</Button>
                      </>
                    ) : (
                      <Button
                        onClick={() =>
                          setConfirm({
                            title: `Reissue card for ${profileStu.name}?`,
                            msg: 'A new card version is created and becomes active immediately.',
                            label: 'Reissue card',
                            run: () => runConfirm(() => cardAction(profileStu.id, 'reissue'))
                          })
                        }
                      >
                        Reissue card
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </Card>
          ) : profileTab === 'attendance' ? (
            <>
              <Card title="Attendance today">
                <DataTable heads={['Arrival', 'Departure', 'Status', 'Guardian notice']}>
                  <tr>
                    <td>{fmtHM(attRow.arr)}</td>
                    <td>{fmtHM(attRow.dep)}</td>
                    <td>
                      <div className="flex gap-1.5 flex-wrap">
                        <Chip label={profileStu.attStatus} />
                        {attRow.edited ? <Chip label="Manual" /> : null}
                      </div>
                    </td>
                    <td>{attRow.notice ? <Chip label={attRow.notice} /> : '—'}</td>
                  </tr>
                </DataTable>
              </Card>
              <Card title="Recent history">
                {!det ? (
                  <Skeleton rows={4} />
                ) : (
                  <DataTable heads={['Date', 'Arrival', 'Departure', 'Status']} empty={<EmptyBox title="No recent attendance records" />}>
                    {det.days.map(d => (
                      <tr key={d.date}>
                        <td>{fmtDay(d.date)}</td>
                        <td>{fmtHM(d.arr)}</td>
                        <td>{fmtHM(d.dep)}</td>
                        <td><Chip label={d.status} /></td>
                      </tr>
                    ))}
                  </DataTable>
                )}
              </Card>
            </>
          ) : (
            <Card title="Published results">
              {!det ? (
                <Skeleton rows={4} />
              ) : (
                <DataTable heads={['Term', 'Average', 'Position', 'Grade', 'Action']} empty={<EmptyBox title="No published results for this student yet" />}>
                  {det.results.map(r => (
                    <tr key={r.term}>
                      <td>{r.term}</td>
                      <td>{r.early ? `Achieved ${r.counts.Achieved} of ${r.subjects}` : `${r.avg}%`}</td>
                      <td>{r.early ? '—' : `${ordinal(r.pos)} of ${r.of}`}</td>
                      <td>{r.early ? <Chip label="Early years" kindOverride="Info" /> : <Chip label={r.grade} kindOverride={r.grade === 'A' ? 'Published' : 'Info'} />}</td>
                      <td><Button variant="secondary" size="sm" onClick={() => setResModal(r)}>View breakdown</Button></td>
                    </tr>
                  ))}
                </DataTable>
              )}
            </Card>
          )}

          <Modal open={!!guardEdit} onClose={() => setGuardEdit(null)} title="Edit guardian contact">
            <form onSubmit={saveGuardian} noValidate className="flex flex-col gap-4">
              <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-4">
                <Field label="Guardian name" id="gn" error={guardErrs.gn}>
                  <input id="gn" className={inputCls(guardErrs.gn)} value={guardForm.gn} onChange={e => setGuardForm(f => ({ ...f, gn: e.target.value }))} />
                </Field>
                <Field label="Relationship" id="grel">
                  <select id="grel" className={inputCls(false)} value={guardForm.rel} onChange={e => setGuardForm(f => ({ ...f, rel: e.target.value }))}>
                    {['Parent', 'Mother', 'Father', 'Guardian', 'Relative'].map(r => <option key={r} value={r}>{r}</option>)}
                  </select>
                </Field>
              </div>
              <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-4">
                <Field label="Phone (SMS)" id="gp" error={guardErrs.gp}>
                  <input id="gp" type="tel" className={inputCls(guardErrs.gp)} value={guardForm.gp} onChange={e => setGuardForm(f => ({ ...f, gp: e.target.value }))} />
                </Field>
                <Field label="Alternative phone" id="gap" error={guardErrs.gap}>
                  <input id="gap" type="tel" className={inputCls(guardErrs.gap)} value={guardForm.altPhone} onChange={e => setGuardForm(f => ({ ...f, altPhone: e.target.value }))} />
                </Field>
              </div>
              <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-4">
                <Field label="Email" id="ge" error={guardErrs.ge}>
                  <input id="ge" type="email" className={inputCls(guardErrs.ge)} value={guardForm.ge} onChange={e => setGuardForm(f => ({ ...f, ge: e.target.value }))} />
                </Field>
                <Field label="Occupation" id="gocc">
                  <input id="gocc" className={inputCls(false)} value={guardForm.occupation} onChange={e => setGuardForm(f => ({ ...f, occupation: e.target.value }))} />
                </Field>
              </div>
              <Field label="Residential address" id="gaddr">
                <input id="gaddr" className={inputCls(false)} value={guardForm.address} onChange={e => setGuardForm(f => ({ ...f, address: e.target.value }))} />
              </Field>
              <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-4">
                <Field label="Emergency contact name" id="emgn">
                  <input id="emgn" className={inputCls(false)} value={guardForm.emergName} onChange={e => setGuardForm(f => ({ ...f, emergName: e.target.value }))} />
                </Field>
                <Field label="Emergency contact phone" id="emgp" error={guardErrs.emgp}>
                  <input id="emgp" type="tel" className={inputCls(guardErrs.emgp)} value={guardForm.emergPhone} onChange={e => setGuardForm(f => ({ ...f, emergPhone: e.target.value }))} />
                </Field>
              </div>
              <div className="flex justify-end gap-3">
                <Button variant="secondary" onClick={() => setGuardEdit(null)} disabled={busy}>Cancel</Button>
                <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
              </div>
            </form>
          </Modal>

          <Modal open={!!resModal} onClose={() => setResModal(null)} maxWidth="max-w-220" title={resModal ? `${resModal.name} · ${resModal.term}` : ''}>
            {resModal ? (
              <>
                <ReportCardSheet
                  school={data.school}
                  student={profileStu}
                  cls={resModal.cls || profileStu.cls}
                  term={resModal.term}
                  report={resModal}
                />
                <div className="flex justify-end gap-3 flex-wrap no-print">
                  <Button variant="secondary" onClick={() => setResModal(null)}>Close</Button>
                  <Button
                    variant="secondary"
                    onClick={() => downloadReportCardHtml({
                      school: data.school,
                      student: profileStu,
                      cls: resModal.cls || profileStu.cls,
                      term: resModal.term,
                      report: resModal
                    })}
                  >
                    Download result
                  </Button>
                  <Button onClick={() => window.print()}>Print / Save PDF</Button>
                </div>
              </>
            ) : null}
          </Modal>

          <Modal open={!!cardPreview} onClose={() => setCardPreview(null)} title="ID card preview">
            {cardPreview ? (
              <>
                <div className="flex justify-center">
                  <IdCard student={cardPreview} schoolName={data.school.name} schoolLogo={data.school.logo} termLabel={data.term?.label} />
                </div>
                <div className="flex justify-end gap-3 no-print">
                  <Button variant="secondary" onClick={() => setCardPreview(null)}>Close</Button>
                  <Button onClick={() => window.print()}>Print card</Button>
                </div>
              </>
            ) : null}
          </Modal>

          <Modal open={!!portalModal} onClose={() => setPortalModal(null)} title={portalModal ? `Create portal login · ${portalModal.name}` : ''}>
            <form onSubmit={submitPortalInvite} noValidate className="flex flex-col gap-4">
              <p className="text-[12px] text-[#4A5C73] m-0">
                An activation link will be sent to this email so the student can choose their own password and sign in to their portal (and change it anytime later).
              </p>
              <Field label="Student or guardian email" id="pe" error={portalErr}>
                <input
                  id="pe"
                  type="email"
                  placeholder="student@gmail.com or guardian@gmail.com"
                  className={inputCls(portalErr)}
                  value={portalEmail}
                  onChange={e => setPortalEmail(e.target.value)}
                />
              </Field>
              <div className="flex justify-end gap-3">
                <Button variant="secondary" onClick={() => setPortalModal(null)} disabled={busy}>Cancel</Button>
                <Button type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send activation link'}</Button>
              </div>
            </form>
          </Modal>

          <ConfirmModal open={!!confirm} {...(confirm || {})} busy={busy} onCancel={() => setConfirm(null)} onConfirm={confirm?.run} />
          <LinkModal info={linkModal} onClose={() => setLinkModal(null)} onToast={onToast} />
        </>
      );
    }

    const classes = ['All classes'].concat(data.classes.map(c => c.name));
    const rows = stuList.rows;

    return (
      <>
        <PageHead
          title="Students"
          sub={`${liveStats.active.toLocaleString('en-NG')} active students`}
          actions={
            <div className="flex gap-2 flex-wrap">
              <Button variant="secondary" onClick={() => (canUse(data, 'parentApp') ? setAppOpen(true) : setUpgrade('parentApp'))}>Parent app{canUse(data, 'parentApp') ? null : <Lock size={14} className="opacity-60" />}</Button>
              <Button variant="secondary" onClick={() => (canUse(data, 'parentLinks') ? setLinksOpen(true) : setUpgrade('parentLinks'))}>Parent links{canUse(data, 'parentLinks') ? null : <Lock size={14} className="opacity-60" />}</Button>
              <Button variant="secondary" onClick={() => setImportOpen(true)}>Import from Excel</Button>
              <Button onClick={() => openAddStudent()}>Register student</Button>
            </div>
          }
        />
        <ParentAppModal open={appOpen} onClose={() => setAppOpen(false)} onToast={onToast} />
        <ParentLinksModal open={linksOpen} onClose={() => setLinksOpen(false)} classes={data.classes.map(c => c.name)} onReload={onReload} onToast={onToast} />
        <UpgradeModal feature={upgrade} current={data.school.plan} onClose={() => setUpgrade(null)} onNav={onNav} />
        <StudentImportModal open={importOpen} onClose={() => setImportOpen(false)} classes={data.classes.map(c => c.name)} onReload={onReload} onToast={onToast} />
        <Card>
          <div className="flex gap-4 flex-wrap items-end">
            <div className="min-w-65 max-md:w-full">
              <Field label="Search students" id="stq">
                <input id="stq" type="search" className={inputCls(false)} placeholder="Name, ID or parent phone" value={stq} onChange={e => { setStq(e.target.value); setStPage(1); }} />
              </Field>
            </div>
            <div className="min-w-50 max-md:w-full">
              <Field label="Class" id="stc">
                <select id="stc" className={inputCls(false)} value={stc} onChange={e => { setStc(e.target.value); setStPage(1); }}>
                  {classes.map(o => <option key={o} value={o}>{o}</option>)}
                </select>
              </Field>
            </div>
          </div>

          {stuList.error ? <AlertBox kind="bad" title="Could not load students">{stuList.error}</AlertBox> : null}
          {stuList.loading && !rows.length ? <Skeleton rows={6} /> : (
          <DataTable
            heads={['Student', 'Class', 'Guardian', 'ID card', 'Action']}
            empty={<EmptyBox title="No students match" msg="Check the spelling or clear the class filter." action={<Button variant="secondary" onClick={() => { setStq(''); setStc('All classes'); setStPage(1); }}>Clear filters</Button>} />}
          >
            {rows.map(s => (
              <tr key={s.id}>
                <td><strong>{s.name}</strong><div className="text-[12px] text-[#4A5C73]">{s.id} {s.status === 'Draft' ? '· Draft' : ''}</div></td>
                <td>{s.cls}</td>
                <td>{s.guardian.name || '—'}<div className="text-[12px] text-[#4A5C73]">{s.guardian.phone || ''}</div></td>
                <td>{s.status === 'Draft' ? <Chip label="Draft" /> : <Chip label={s.card} />}</td>
                <td>
                  <div className="flex gap-2">
                    {s.status === 'Draft' ? (
                      <Button size="sm" onClick={() => openAddStudent(s)}>Resume</Button>
                    ) : null}
                    <Button variant="secondary" size="sm" onClick={() => openStudentProfile(s.id)}>Open profile</Button>
                    <button
                      type="button"
                      title={`Delete ${s.name}`}
                      aria-label={`Delete ${s.name}`}
                      onClick={() => confirmDeleteStudent(s)}
                      className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-sis-danger-tint text-sis-danger border border-[#FECACA] hover:bg-sis-danger hover:text-white hover:border-transparent transition-colors cursor-pointer flex-none"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </DataTable>
          )}
          <Pager page={stuList.page} pages={stuList.pages} total={stuList.total} onPage={setStPage} busy={stuList.loading} />
        </Card>

        {renderRegModals()}
        <ConfirmModal open={!!confirm} {...(confirm || {})} busy={busy} onCancel={() => setConfirm(null)} onConfirm={confirm?.run} />
        <LinkModal info={linkModal} onClose={() => setLinkModal(null)} onToast={onToast} />
      </>
    );
  }

  /* =================== ID CARDS =================== */
  if (screen === 'idcards') {
    const rows = stuList.rows;
    const cnt = k => (liveStats.cards || {})[k] || 0;
    const missing = liveStats.missingCards || 0;

    return (
      <>
        <PageHead
          title="ID cards"
          sub="Smart ID cards used at the gate"
          actions={
            <Button
              onClick={() => {
                if (!missing) { onToast('Every active student already has a card.', 'info'); return; }
                setConfirm({
                  title: `Generate ${plural(missing, 'missing card')}?`,
                  msg: 'Cards are created for every active student without one and become active at the gate immediately.',
                  label: `Generate ${missing} cards`,
                  run: () => runConfirm(async () => {
                    const r = await api('POST', '/api/cards/bulk');
                    await onReload();
                    onToast(`${plural(r.n, 'card')} generated.`);
                  })
                });
              }}
            >
              Generate missing cards
            </Button>
          }
        />
        <div className="grid grid-cols-4 max-md:grid-cols-2 gap-4">
          <StatCard label="Active" value={cnt('Active')} sub="Accepted at gate" />
          <StatCard label="Not issued" value={cnt('Not issued')} sub="No card yet" />
          <StatCard label="Deactivated" tone={cnt('Deactivated') ? 'danger' : undefined} value={cnt('Deactivated')} sub="Rejected at gate" />
          <StatCard label="Total students" value={liveStats.total} sub="In school" />
        </div>

        <Card>
          <div className="min-w-50 max-w-65">
            <Field label="Card status" id="cs">
              <select id="cs" className={inputCls(false)} value={cardFilter} onChange={e => { setCardFilter(e.target.value); setCardPage(1); }}>
                {['All', 'Active', 'Not issued', 'Deactivated'].map(o => <option key={o} value={o}>{o}</option>)}
              </select>
            </Field>
          </div>
          {stuList.error ? <AlertBox kind="bad" title="Could not load students">{stuList.error}</AlertBox> : null}
          {stuList.loading && !rows.length ? <Skeleton rows={6} /> : (
          <DataTable
            heads={['Student', 'Class', 'Card', 'Actions']}
            empty={<EmptyBox title="No cards with this status" action={<Button variant="secondary" onClick={() => { setCardFilter('All'); setCardPage(1); }}>Show all</Button>} />}
          >
            {rows.map(s => (
              <tr key={s.id}>
                <td><strong>{s.name}</strong><div className="text-[12px] text-[#4A5C73]">{s.id} · {s.code}</div></td>
                <td>{s.cls}</td>
                <td><Chip label={s.card} /></td>
                <td>
                  <div className="flex gap-2 flex-wrap">
                    {s.card === 'Not issued' ? (
                      <Button variant="secondary" size="sm" onClick={() => cardAction(s.id, 'generate')}>Generate</Button>
                    ) : (
                      <>
                        <Button variant="secondary" size="sm" onClick={() => setCardPreview(s)}>Preview</Button>
                        {s.card === 'Active' ? (
                          <Button
                            variant="dangerSoft"
                            size="sm"
                            onClick={() => setConfirm({
                              title: `Deactivate card for ${s.name}?`,
                              msg: 'The card is rejected at the gate straight away. Use this for lost or stolen cards.',
                              label: 'Deactivate card',
                              tone: 'danger',
                              run: () => runConfirm(() => cardAction(s.id, 'deactivate'))
                            })}
                          >
                            Deactivate
                          </Button>
                        ) : null}
                        <Button
                          variant={s.card === 'Active' ? 'ghost' : 'secondary'}
                          size="sm"
                          onClick={() => setConfirm({
                            title: `Reissue card for ${s.name}?`,
                            msg: 'A new card version is created and the old one stops working immediately.',
                            label: 'Reissue card',
                            run: () => runConfirm(() => cardAction(s.id, 'reissue'))
                          })}
                        >
                          Reissue
                        </Button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </DataTable>
          )}
          <Pager page={stuList.page} pages={stuList.pages} total={stuList.total} onPage={setCardPage} busy={stuList.loading} />
        </Card>

        <Modal open={!!cardPreview} onClose={() => setCardPreview(null)} title="ID card preview">
          {cardPreview ? (
            <>
              <div className="flex justify-center">
                <IdCard student={cardPreview} schoolName={data.school.name} termLabel={data.term?.label} />
              </div>
              <div className="flex justify-end gap-3 no-print">
                <Button variant="secondary" onClick={() => setCardPreview(null)}>Close</Button>
                <Button onClick={() => window.print()}>Print card</Button>
              </div>
            </>
          ) : null}
        </Modal>
        <ConfirmModal open={!!confirm} {...(confirm || {})} busy={busy} onCancel={() => setConfirm(null)} onConfirm={confirm?.run} />
      </>
    );
  }

  /* =================== STAFF =================== */
  if (screen === 'staff') {
    const rows = data.staff.filter(s => staffRole === 'All' || ROLE_LABEL[s.role] === staffRole);
    const confirmDeleteStaff = s => setConfirm({
      title: `Delete ${s.name}?`,
      msg: `Permanently delete ${s.name} (${s.email}, ${ROLE_LABEL[s.role]}) who is no longer in the school. They will lose access immediately and be unassigned from current classes and subjects.`,
      label: 'Delete staff member',
      tone: 'danger',
      run: () => runConfirm(async () => {
        await api('DELETE', `/api/staff/${s.id}`);
        await onReload();
        onToast(`${s.name} deleted.`);
      })
    });
    const submitStaff = async e => {
      e.preventDefault();
      const err = {};
      if (!staffForm.n.trim()) err.n = 'Enter the full name.';
      if (!isEmail(staffForm.e.trim())) err.e = 'Enter a valid email address.';
      if (Object.keys(err).length) { setStaffErrs(err); return; }
      setBusy(true);
      try {
        const r = await api('POST', '/api/staff', { name: staffForm.n, email: staffForm.e, role: staffForm.r });
        const sentTo = staffForm.e;
        setStaffAddOpen(false);
        setStaffForm({ n: '', e: '', r: 'Teacher' });
        setStaffErrs({});
        await onReload();
        if (r.devLink) setLinkModal({ title: `Invitation sent to ${sentTo}`, link: r.devLink });
        else onToast(`Invitation sent to ${sentTo}`);
      } catch (err2) {
        if (err2.fields) setStaffErrs(err2.fields);
        else onToast(err2.message);
      } finally {
        setBusy(false);
      }
    };

    return (
      <>
        <PageHead title="Staff" sub={`${data.staff.length} staff accounts`} actions={<Button onClick={() => { setStaffErrs({}); setStaffAddOpen(true); }}>Invite staff</Button>} />
        <Card>
          <div className="min-w-50 max-w-65">
            <Field label="Role" id="sr">
              <select id="sr" className={inputCls(false)} value={staffRole} onChange={e => setStaffRole(e.target.value)}>
                {['All', 'School Admin', 'Teacher'].map(o => <option key={o} value={o}>{o}</option>)}
              </select>
            </Field>
          </div>
          <DataTable
            heads={['Name', 'Role', 'Subjects', 'Status', 'Actions']}
            empty={<EmptyBox title="No staff with this role" action={<Button variant="secondary" onClick={() => setStaffRole('All')}>Show all</Button>} />}
          >
            {rows.map(s => {
              const off = s.status !== 'Suspended';
              return (
                <tr key={s.id}>
                  <td><strong>{s.name}</strong><div className="text-[12px] text-[#4A5C73]">{s.email}</div></td>
                  <td>{ROLE_LABEL[s.role]}</td>
                  <td>{s.subjects && s.subjects.length ? s.subjects.join(', ') : '—'}</td>
                  <td>
                    <Chip label={s.status} />
                    {s.locked ? <span className="ml-1"><Chip label="Locked" kindOverride="Overdue" /></span> : null}
                  </td>
                  <td>
                    {s.id === data.me.id ? (
                      <span className="text-[12px] text-[#4A5C73]">You</span>
                    ) : (
                      <div className="flex gap-2">
                        {s.locked ? (
                          <Button
                            size="sm"
                            onClick={async () => {
                              try {
                                await api('POST', `/api/staff/${s.id}/unlock`);
                                await onReload();
                                onToast(`${s.name} can sign in again.`);
                              } catch (e) { onToast(e.message); }
                            }}
                          >
                            Unlock
                          </Button>
                        ) : null}
                        {s.status === 'Invited' ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={async () => {
                              try {
                                const r = await api('POST', `/api/staff/${s.id}/resend`);
                                if (r.devLink) setLinkModal({ title: 'Invitation resent', link: r.devLink });
                                else onToast('Invitation resent.');
                              } catch (e) { onToast(e.message); }
                            }}
                          >
                            Resend invite
                          </Button>
                        ) : null}
                        <Button
                          variant={off ? 'dangerSoft' : 'secondary'}
                          size="sm"
                          onClick={() => setConfirm({
                            title: `${off ? 'Deactivate' : 'Reactivate'} ${s.name}?`,
                            msg: off ? 'They are signed out and cannot sign in. Their past records stay in the system.' : 'They can sign in again straight away.',
                            label: off ? 'Deactivate' : 'Reactivate',
                            tone: off ? 'danger' : 'primary',
                            run: () => runConfirm(async () => {
                              await api('POST', `/api/staff/${s.id}/status`, { status: off ? 'Suspended' : 'Active' });
                              await onReload();
                              onToast(`${s.name} ${off ? 'deactivated.' : 'reactivated.'}`);
                            })
                          })}
                        >
                          {off ? 'Deactivate' : 'Reactivate'}
                        </Button>
                        <button
                          type="button"
                          title={`Delete ${s.name}`}
                          aria-label={`Delete ${s.name}`}
                          onClick={() => confirmDeleteStaff(s)}
                          className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-sis-danger-tint text-sis-danger border border-[#FECACA] hover:bg-sis-danger hover:text-white hover:border-transparent transition-colors cursor-pointer flex-none"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </DataTable>
        </Card>

        <Modal open={staffAddOpen} onClose={() => setStaffAddOpen(false)} title="Invite staff member">
          <p className="text-[12px] text-[#4A5C73]">They receive an email to activate their account and choose a password.</p>
          <form onSubmit={submitStaff} noValidate className="flex flex-col gap-4">
            <Field label="Full name" id="stf-n" error={staffErrs.n}><input id="stf-n" className={inputCls(staffErrs.n)} value={staffForm.n} onChange={e => setStaffForm(f => ({ ...f, n: e.target.value }))} /></Field>
            <Field label="Email" id="stf-e" error={staffErrs.e}><input id="stf-e" type="email" className={inputCls(staffErrs.e)} value={staffForm.e} onChange={e => setStaffForm(f => ({ ...f, e: e.target.value }))} /></Field>
            <Field label="Role" id="stf-r">
              <select id="stf-r" className={inputCls(false)} value={staffForm.r} onChange={e => setStaffForm(f => ({ ...f, r: e.target.value }))}>
                {['Teacher', 'School Admin'].map(r => <option key={r} value={r}>{r}</option>)}
              </select>
            </Field>
            <div className="flex justify-end gap-3"><Button variant="secondary" onClick={() => setStaffAddOpen(false)} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send invitation'}</Button></div>
          </form>
        </Modal>
        <ConfirmModal open={!!confirm} {...(confirm || {})} busy={busy} onCancel={() => setConfirm(null)} onConfirm={confirm?.run} />
        <LinkModal info={linkModal} onClose={() => setLinkModal(null)} onToast={onToast} />
      </>
    );
  }

  /* =================== CLASSES & SUBJECTS =================== */
  if (screen === 'classes') {
    const cx = clsPick || data.classes[0]?.name || '';
    const activeClsObj = data.classes.find(c => c.name === cx);
    const subjRows = data.assignments.filter(a => a.cls === cx);
    const suggestedSubjects = (() => {
      const c = String(cx || '');
      const d = String(activeClsObj?.department || '').toLowerCase();
      if (/^(Creche|KG|Nursery)/i.test(c)) return data.constants.EARLY_CHILDHOOD || [];
      if (/^(Primary|Grade)/i.test(c)) return data.constants.PRIMARY || [];
      if (/^SS/i.test(c)) {
        if (d === 'science' || /science/i.test(c)) return data.constants.SS_SCIENCE || data.constants.SENIOR;
        if (d === 'arts' || /arts|humanities/i.test(c)) return data.constants.SS_ARTS || data.constants.SENIOR;
        if (d === 'commercial' || /commercial|business/i.test(c)) return data.constants.SS_COMMERCIAL || data.constants.SENIOR;
        return data.constants.SENIOR;
      }
      return data.constants.JUNIOR;
    })().filter(s => !subjRows.some(a => a.subject.toLowerCase() === s.toLowerCase()));

    const submitClass = async e => {
      e.preventDefault();
      if (!clsForm.cn.trim()) { setClsErr('Enter a class name.'); return; }
      setBusy(true);
      try {
        await api('POST', '/api/classes', {
          name: clsForm.cn,
          teacherId: clsForm.ct ? +clsForm.ct : null,
          department: /^ss\b/i.test(clsForm.cn.trim()) ? clsForm.dept : ''
        });
        setAddClsOpen(false);
        setClsForm({ cn: '', ct: '', dept: '' });
        setClsErr('');
        await onReload();
        onToast('Class added.');
      } catch (err) {
        setClsErr(err.message);
      } finally {
        setBusy(false);
      }
    };

    const submitAddSubject = async e => {
      e.preventDefault();
      const sj = subjForm.sj.trim();
      if (sj.length < 2) { setSubjErr('Enter a subject name.'); return; }
      setBusy(true);
      try {
        const r = await api('POST', '/api/assignments', {
          classes: [cx, ...subjForm.more],
          subject: sj,
          teacherId: subjForm.tid ? +subjForm.tid : null
        });
        setAddSubjOpen(false);
        setSubjForm({ sj: '', tid: '', more: [] });
        setSubjErr('');
        await onReload();
        const where = r.added.length > 3 ? `${r.added.length} classes` : r.added.join(', ');
        onToast(`${sj} added to ${where}.${r.skipped.length ? ` Already in ${r.skipped.join(', ')}.` : ''}`);
      } catch (err) {
        setSubjErr(err.message);
      } finally {
        setBusy(false);
      }
    };

    const confirmDeleteSubject = a => setConfirm({
      title: `Delete ${a.subject} from ${a.cls}?`,
      msg: `Remove ${a.subject} from ${a.cls}. Active draft sheets for this subject will be cleared; published historical results remain preserved.`,
      label: 'Delete subject',
      tone: 'danger',
      run: () => runConfirm(async () => {
        await api('DELETE', '/api/assignments', { cls: a.cls, subject: a.subject });
        await onReload();
        onToast(`${a.subject} deleted from ${a.cls}.`);
      })
    });

    const submitAssign = async e => {
      e.preventDefault();
      if (!assignTid) return;
      setBusy(true);
      try {
        await api('PUT', '/api/assignments', { cls: assignModal.cls, subject: assignModal.sj, teacherId: +assignTid });
        setAssignModal(null);
        await onReload();
        onToast('Teacher reassigned.');
      } catch (err) {
        onToast(err.message);
      } finally {
        setBusy(false);
      }
    };

    return (
      <>
        <PageHead
          title="Classes & subjects"
          sub="Form teachers and subject assignments"
          actions={
            clsTab === 'classes' ? (
              <Button onClick={() => { setClsForm({ cn: '', ct: teachers[0]?.id ? String(teachers[0].id) : '', dept: '' }); setClsErr(''); setAddClsOpen(true); }}>
                Add class
              </Button>
            ) : (
              <Button
                disabled={!cx}
                onClick={() => {
                  setSubjForm({ sj: suggestedSubjects[0] || '', tid: teachers[0]?.id ? String(teachers[0].id) : '', more: [] });
                  setSubjErr('');
                  setAddSubjOpen(true);
                }}
              >
                Add subject
              </Button>
            )
          }
        />
        <Tabs items={[['classes', 'Classes'], ['subjects', 'Subject teachers']]} active={clsTab} onChange={setClsTab} />
        {clsTab === 'classes' ? (
          <Card>
            <DataTable heads={['Class', 'Class teacher', { label: 'Students', num: true }, { label: 'Subjects', num: true }, 'Status']}>
              {data.classes.map(c => (
                <tr key={c.id}>
                  <td>
                    <strong>{c.name}</strong>
                    {c.department ? <div className="text-[12px] text-[#4A5C73]">{c.department} Department</div> : null}
                  </td>
                  <td>{c.teacher}<div className="text-[12px] text-[#4A5C73]">Form teacher</div></td>
                  <td className="text-center">{c.n}</td>
                  <td className="text-center">{data.assignments.filter(a => a.cls === c.name).length}</td>
                  <td><Chip label={c.n ? 'Active' : 'No students yet'} kindOverride={c.n ? 'Active' : 'Draft'} /></td>
                </tr>
              ))}
            </DataTable>
          </Card>
        ) : (
          <Card>
            <div className="flex justify-between items-end gap-4 flex-wrap">
              <div className="min-w-50 max-w-65">
                <Field label="Class" id="clx">
                  <select id="clx" className={inputCls(false)} value={cx} onChange={e => setClsPick(e.target.value)}>
                    {data.classes.map(c => (
                      <option key={c.id} value={c.name}>
                        {c.name}{c.department ? ` (${c.department})` : ''}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <Button
                variant="secondary"
                size="sm"
                disabled={!cx}
                onClick={() => {
                  setSubjForm({ sj: suggestedSubjects[0] || '', tid: teachers[0]?.id ? String(teachers[0].id) : '', more: [] });
                  setSubjErr('');
                  setAddSubjOpen(true);
                }}
              >
                Add subject
              </Button>
            </div>
            <p className="text-[12px] text-[#4A5C73]">
              {cx}{activeClsObj?.department ? ` (${activeClsObj.department} Department)` : ''} takes {subjRows.length} subjects. Each subject has its own teacher, separate from the form teacher.
            </p>
            <DataTable heads={['Subject', 'Teacher', 'Action']} empty={<EmptyBox title="No subjects in this class" action={<Button onClick={() => setAddSubjOpen(true)}>Add subject</Button>} />}>
              {subjRows.map(a => (
                <tr key={a.subject}>
                  <td>{a.subject}</td>
                  <td>{a.teacher || 'Unassigned'}</td>
                  <td>
                    <div className="flex items-center gap-3">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setAssignModal({ cls: a.cls, sj: a.subject });
                          setAssignTid(String(a.teacherId || teachers[0]?.id || ''));
                        }}
                      >
                        Reassign
                      </Button>
                      <button
                        type="button"
                        title={`Delete ${a.subject}`}
                        aria-label={`Delete ${a.subject}`}
                        onClick={() => confirmDeleteSubject(a)}
                        className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-sis-danger-tint text-sis-danger border border-[#FECACA] hover:bg-sis-danger hover:text-white hover:border-transparent transition-colors cursor-pointer flex-none"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </DataTable>
          </Card>
        )}

        <Modal open={addClsOpen} onClose={() => setAddClsOpen(false)} title="Add class">
          <form onSubmit={submitClass} noValidate className="flex flex-col gap-4">
            <Field label="Class name" id="cn" error={clsErr}>
              <input id="cn" placeholder="e.g. SS 1 Science or JSS 1B" className={inputCls(clsErr)} value={clsForm.cn} onChange={e => setClsForm(f => ({ ...f, cn: e.target.value }))} />
            </Field>
            {/^ss\b/i.test(clsForm.cn.trim()) ? (
              <Field label="Senior Secondary Department" id="cdept">
                <select id="cdept" className={inputCls(false)} value={clsForm.dept} onChange={e => setClsForm(f => ({ ...f, dept: e.target.value }))}>
                  <option value="">All SS Departments</option>
                  <option value="Science">Science</option>
                  <option value="Arts">Arts / Humanities</option>
                  <option value="Commercial">Commercial / Business</option>
                </select>
              </Field>
            ) : null}
            <Field label="Form teacher" id="ct">
              <select id="ct" className={inputCls(false)} value={clsForm.ct} onChange={e => setClsForm(f => ({ ...f, ct: e.target.value }))}>
                <option value="">Unassigned</option>
                {teachers.map(t => <option key={t.id} value={String(t.id)}>{t.name}</option>)}
              </select>
            </Field>
            <div className="flex justify-end gap-3"><Button variant="secondary" onClick={() => setAddClsOpen(false)} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button></div>
          </form>
        </Modal>

        <Modal open={addSubjOpen} onClose={() => setAddSubjOpen(false)} title={`Add subject to ${cx}`}>
          <form onSubmit={submitAddSubject} noValidate className="flex flex-col gap-4">
            <Field label="Subject name" id="sj-name" error={subjErr} help="Pick a curriculum subject or type a custom subject name.">
              <input
                id="sj-name"
                list="sj-list"
                placeholder="e.g. Further Mathematics"
                className={inputCls(subjErr)}
                value={subjForm.sj}
                onChange={e => setSubjForm(f => ({ ...f, sj: e.target.value }))}
              />
              <datalist id="sj-list">
                {suggestedSubjects.map(s => <option key={s} value={s} />)}
              </datalist>
            </Field>
            <AlsoAddClasses
              classes={data.classes.map(c => c.name).filter(n => n !== cx)}
              value={subjForm.more}
              onChange={more => setSubjForm(f => ({ ...f, more }))}
            />
            <Field label="Subject teacher (optional)" id="sj-tid" help={subjForm.more.length ? 'The same teacher takes it in every class you ticked. You can change this per class later.' : ''}>
              <select id="sj-tid" className={inputCls(false)} value={subjForm.tid} onChange={e => setSubjForm(f => ({ ...f, tid: e.target.value }))}>
                <option value="">Unassigned</option>
                {teachers.map(t => <option key={t.id} value={String(t.id)}>{t.name}</option>)}
              </select>
            </Field>
            <div className="flex justify-end gap-3">
              <Button variant="secondary" onClick={() => setAddSubjOpen(false)} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy ? 'Adding…' : subjForm.more.length ? `Add to ${subjForm.more.length + 1} classes` : 'Add subject'}</Button>
            </div>
          </form>
        </Modal>

        <Modal open={!!assignModal} onClose={() => setAssignModal(null)} title={assignModal ? `Reassign ${assignModal.sj} · ${assignModal.cls}` : ''}>
          <form onSubmit={submitAssign} className="flex flex-col gap-4">
            <Field label="Teacher" id="as-t">
              <select id="as-t" className={inputCls(false)} value={assignTid} onChange={e => setAssignTid(e.target.value)}>
                {teachers.map(t => <option key={t.id} value={String(t.id)}>{t.name}</option>)}
              </select>
            </Field>
            <div className="flex justify-end gap-3"><Button variant="secondary" onClick={() => setAssignModal(null)} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button></div>
          </form>
        </Modal>

        <ConfirmModal open={!!confirm} {...(confirm || {})} busy={busy} onCancel={() => setConfirm(null)} onConfirm={confirm?.run} />
      </>
    );
  }

  /* =================== RESULTS =================== */
  if (screen === 'results') {
    const saveGrades = async () => {
      const grades = {};
      data.school.settings.grades.forEach(x => {
        if (x[0] !== 'F') grades[x[0]] = Number(gradeInputs[x[0]] ?? x[1]);
      });
      setBusy(true);
      try {
        await api('PUT', '/api/settings/grading', { grades });
        setGradeErrs({});
        await onReload();
        onToast('Grade boundaries saved.');
      } catch (e) {
        if (e.fields) setGradeErrs(e.fields);
        else onToast(e.message);
      } finally {
        setBusy(false);
      }
    };

    const submitReturn = async e => {
      e.preventDefault();
      setBusy(true);
      try {
        await api('POST', `/api/sheets/${returnSheet.id}/return`, { comment: returnComment });
        setReturnSheet(null);
        setReturnComment('');
        await onReload();
        onToast('Returned to teacher.');
      } catch (err) {
        onToast(err.message);
      } finally {
        setBusy(false);
      }
    };

    return (
      <>
        <PageHead
          title="Results"
          sub={resTab === 'queue' ? 'Review, approve and publish submitted results' : resTab === 'grading' ? 'Grade boundaries for this school' : 'Preview and print published report cards'}
          crumbs={`Results / ${resTab === 'queue' ? 'Approval queue' : resTab === 'grading' ? 'Grading setup' : 'Report cards'}`}
        />
        <Tabs items={[['queue', 'Approval queue'], ['grading', 'Grading setup'], ['cards', 'Report cards']]} active={resTab} onChange={setResTab} />

        {resTab === 'queue' ? (
          <Card>
            <DataTable
              heads={['Class', 'Subject', 'Teacher', 'Submitted', 'Status', 'Actions']}
              empty={<EmptyBox title="No submitted score sheets yet" msg="Sheets appear here once a teacher submits them for review." />}
            >
              {data.sheets.map(q => (
                <tr key={q.id}>
                  <td>{q.cls}</td>
                  <td>{q.subject}</td>
                  <td>{q.teacher}</td>
                  <td>{q.submitted ? fmtStamp(q.submitted) : '—'}</td>
                  <td><Chip label={q.status} /></td>
                  <td>
                    <div className="flex gap-2 items-center flex-wrap">
                      <Button variant="secondary" size="sm" onClick={() => setSheetPreview(q)}>Scores</Button>
                      {q.status === 'Pending' ? (
                        <>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={async () => {
                              try {
                                await api('POST', `/api/sheets/${q.id}/approve`);
                                await onReload();
                                onToast('Results approved. Publish when ready.');
                              } catch (e) {
                                onToast(e.message);
                              }
                            }}
                          >
                            Approve
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => { setReturnSheet(q); setReturnComment(''); }}>Return</Button>
                        </>
                      ) : q.status === 'Approved' ? (
                        <>
                          <Button size="sm" onClick={() => setConfirm({
                            title: 'Publish results?',
                            msg: `${q.cls} ${q.subject} results will be visible to students immediately and cannot be unpublished.`,
                            label: 'Publish',
                            run: () => runConfirm(async () => { await api('POST', `/api/sheets/${q.id}/publish`); await onReload(); onToast('Results published.'); })
                          })}>Publish</Button>
                          <Button variant="ghost" size="sm" onClick={() => { setReturnSheet(q); setReturnComment(''); }}>Return</Button>
                        </>
                      ) : q.status === 'Returned' ? (
                        <span className="text-[12px] text-[#4A5C73]">{q.comment || ''}</span>
                      ) : (
                        <span className="text-[12px] text-[#4A5C73]">Visible to students</span>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </DataTable>
          </Card>
        ) : resTab === 'grading' ? (
          <>
            <ScoreSetupCard school={data.school} onSaved={onReload} onToast={onToast} />
            <ResultsOptionsCard settings={data.school.settings} onSaved={onReload} onToast={onToast} />
            <Card title="Grade boundaries">
              <DataTable heads={['Grade', 'Minimum score', 'Remark']}>
                {data.school.settings.grades.map(r => (
                  <tr key={r[0]}>
                    <td><strong>{r[0]}</strong></td>
                    <td className="w-40">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        disabled={r[0] === 'F'}
                        aria-label={`Minimum score for grade ${r[0]}`}
                        className={inputCls(gradeErrs['g_' + r[0]])}
                        value={gradeInputs[r[0]] ?? r[1]}
                        onChange={e => setGradeInputs(g => ({ ...g, [r[0]]: e.target.value }))}
                      />
                      {gradeErrs['g_' + r[0]] ? <span className="text-[12px] text-[#B91C1C] font-medium">{gradeErrs['g_' + r[0]]}</span> : null}
                    </td>
                    <td>{r[2]}</td>
                  </tr>
                ))}
              </DataTable>
              <div>
                <Button onClick={saveGrades} disabled={busy}>{busy ? 'Saving…' : 'Save grade boundaries'}</Button>
              </div>
            </Card>
          </>
        ) : (
          <ReportCardsPanel data={data} role="admin" onToast={onToast} />
        )}

        <Modal open={!!sheetPreview} onClose={() => setSheetPreview(null)} maxWidth="max-w-195" title={sheetPreview ? `${sheetPreview.cls} · ${sheetPreview.subject}` : ''}>
          {sheetPreview ? (
            <>
              <div className="flex items-center gap-2 text-[12px] text-[#4A5C73]">
                <span>{sheetPreview.teacher} · {sheetPreview.term}</span>
                <Chip label={sheetPreview.status} />
              </div>
              {sheetPreview.early ? (
                <DataTable heads={['Child', 'Rating', 'Remark']}>
                  {sheetPreview.scores.map(r => (
                    <tr key={r.adm}>
                      <td>{r.name}<div className="text-[12px] text-[#4A5C73]">{r.adm}</div></td>
                      <td>{r.rating ? <Chip label={r.rating} /> : '—'}</td>
                      <td className="text-[13px]">{r.remark || '—'}</td>
                    </tr>
                  ))}
                </DataTable>
              ) : (
              <DataTable heads={['Student', ...(sheetPreview.scheme || []).map(c => ({ label: `${c.label} /${c.max}`, num: true })), { label: 'Total', num: true }, { label: 'Grade', num: true }]}>
                {sheetPreview.scores.map(r => {
                  const sc = sheetPreview.scheme || [];
                  const tot = sc.reduce((a, c) => a + (+r[c.key] || 0), 0);
                  return (
                    <tr key={r.adm}>
                      <td>{r.name}<div className="text-[12px] text-[#4A5C73]">{r.adm}</div></td>
                      {sc.map(c => <td key={c.key} className="text-center">{r[c.key] ?? '—'}</td>)}
                      <td className="text-center"><strong>{tot}</strong></td>
                      <td className="text-center">{gradeOf(tot, data.school)}</td>
                    </tr>
                  );
                })}
              </DataTable>
              )}
              <div className="flex justify-end"><Button variant="secondary" onClick={() => setSheetPreview(null)}>Close</Button></div>
            </>
          ) : null}
        </Modal>

        <Modal open={!!returnSheet} onClose={() => setReturnSheet(null)} title="Return results to teacher">
          <form onSubmit={submitReturn} className="flex flex-col gap-4">
            <Field label="Comment for the teacher" id="rcm">
              <textarea id="rcm" rows={3} className={inputCls(false)} placeholder="Explain what needs correction" value={returnComment} onChange={e => setReturnComment(e.target.value)} />
            </Field>
            <div className="flex justify-end gap-3"><Button variant="secondary" onClick={() => setReturnSheet(null)} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Return results'}</Button></div>
          </form>
        </Modal>

        <ConfirmModal open={!!confirm} {...(confirm || {})} busy={busy} onCancel={() => setConfirm(null)} onConfirm={confirm?.run} />
      </>
    );
  }

  /* =================== CBT =================== */
  if (screen === 'cbt') {
    if (monExamId) {
      return <ExamMonitorView examId={monExamId} role="admin" exams={data.exams} onBack={() => setMonExamId(null)} onToast={onToast} />;
    }
    const subjs = ['All subjects'].concat([...new Set(data.questions.map(q => q.subject).concat(allSubjects))]);
    const qRows = data.questions.filter(b => qSubj === 'All subjects' || b.subject === qSubj);

    return (
      <>
        <PageHead
          title="CBT"
          sub="Exams, question bank and marking"
          actions={cbtTab === 'bank' ? <Button onClick={() => setQAddOpen(true)}>Add question</Button> : null}
        />
        <Tabs items={[['exams', 'Exams'], ['bank', 'Question bank'], ['marking', 'Submissions & marking']]} active={cbtTab} onChange={setCbtTab} />

        {cbtTab === 'exams' ? (
          <Card>
            <DataTable heads={['Exam', 'Class', 'When', 'Duration', 'Status', 'Actions']} empty={<EmptyBox title="No exams created yet" />}>
              {data.exams.map(x => (
                <tr key={x.id}>
                  <td><strong>{x.title}</strong><div className="text-[12px] text-[#4A5C73]">{x.q} questions · {x.teacher}</div></td>
                  <td>{x.cls}</td>
                  <td>{fmtWhen(x.starts)}</td>
                  <td>{x.mins} min</td>
                  <td><div className="flex gap-1.5 flex-wrap"><Chip label={x.status} />{x.status === 'Closed' && x.released ? <Chip label="Published" /> : null}</div></td>
                  <td>
                    <ExamRowActions
                      x={x}
                      onMonitor={id => setMonExamId(id)}
                      onSchedule={ex => setSchedExam(ex)}
                      onOpenNow={ex => setConfirm({ title: `Open "${ex.title}" now?`, msg: `Students in ${ex.cls} can start immediately.`, label: 'Open now', run: () => runConfirm(async () => { await api('POST', `/api/exams/${ex.id}/open`); await onReload(); onToast('Exam is now live.'); }) })}
                      onCloseExam={ex => setConfirm({ title: `Close "${ex.title}"?`, msg: 'Any in-progress attempts will be submitted automatically.', label: 'Close exam', tone: 'danger', run: () => runConfirm(async () => { await api('POST', `/api/exams/${ex.id}/close`); await onReload(); onToast('Exam closed.'); }) })}
                      onCancel={ex => setConfirm({ title: `Cancel "${ex.title}"?`, msg: 'The exam returns to Draft and students no longer see it.', label: 'Cancel exam', tone: 'danger', run: () => runConfirm(async () => { await api('POST', `/api/exams/${ex.id}/cancel`); await onReload(); onToast('Exam moved back to Draft.'); }) })}
                      onMark={id => { setMarkExamId(String(id)); setCbtTab('marking'); }}
                    />
                  </td>
                </tr>
              ))}
            </DataTable>
          </Card>
        ) : cbtTab === 'bank' ? (
          <Card>
            <div className="min-w-50 max-w-65">
              <Field label="Subject" id="qs">
                <select id="qs" className={inputCls(false)} value={qSubj} onChange={e => setQSubj(e.target.value)}>
                  {subjs.map(o => <option key={o} value={o}>{o}</option>)}
                </select>
              </Field>
            </div>
            <DataTable
              heads={['Question', 'Subject', 'Topic', 'Type']}
              empty={<EmptyBox title={`No ${qSubj} questions yet`} msg="Teachers or admins can add questions here." action={<Button onClick={() => setQAddOpen(true)}>Add question</Button>} />}
            >
              {qRows.map(b => (
                <tr key={b.id}>
                  <td>{b.text}</td>
                  <td>{b.subject}</td>
                  <td>{b.topic}</td>
                  <td>{b.type}</td>
                </tr>
              ))}
            </DataTable>
          </Card>
        ) : (
          <SubmissionsMarking
            exams={data.exams}
            selectedId={markExamId}
            onSelect={setMarkExamId}
            onReload={onReload}
            onToast={onToast}
          />
        )}

        <AddQuestionModal open={qAddOpen} subjects={allSubjects} defaultSubject={qSubj !== 'All subjects' ? qSubj : null} onClose={() => setQAddOpen(false)} onSaved={onReload} onToast={onToast} />
        <ScheduleExamModal exam={schedExam} onClose={() => setSchedExam(null)} onSaved={onReload} onToast={onToast} />
        <ConfirmModal open={!!confirm} {...(confirm || {})} busy={busy} onCancel={() => setConfirm(null)} onConfirm={confirm?.run} />
      </>
    );
  }

  /* =================== GATE SCANNER =================== */
  if (screen === 'gate') {
    return <GateView embedded data={data} onReload={onReload} onToast={onToast} onOpenPickup={() => onNav('pickup')} />;
  }

  if (screen === 'pickup') {
    return <PickupView data={data} onToast={onToast} />;
  }

  /* =================== CALENDAR & EVENTS =================== */
  if (screen === 'events') {
    const openCreateEvent = () => {
      setEvForm({
        title: '',
        category: 'General',
        eventDate: data.today || '',
        startTime: '09:00',
        endTime: '',
        location: '',
        audience: 'All',
        description: ''
      });
      setEvErrs({});
      setEvOpen(true);
    };

    const submitEvent = async e => {
      e.preventDefault();
      const err = {};
      if (evForm.title.trim().length < 2) err.et = 'Enter an event title.';
      if (!evForm.eventDate) err.ed = 'Choose the event date.';
      if (evForm.description.trim().length < 3) err.edesc = 'Enter event details for students and teachers.';
      if (Object.keys(err).length) { setEvErrs(err); return; }
      setBusy(true);
      try {
        await api('POST', '/api/events', evForm);
        setEvOpen(false);
        await onReload();
        onToast('School event posted to teacher and student portals.');
      } catch (err2) {
        if (err2.fields) setEvErrs(err2.fields);
        else onToast(err2.message);
      } finally {
        setBusy(false);
      }
    };

    const confirmDeleteEvent = ev => setConfirm({
      title: `Delete "${ev.title}"?`,
      msg: `Remove ${ev.title} (${fmtDay(ev.eventDate)}) from the school calendar?`,
      label: 'Delete event',
      tone: 'danger',
      run: () => runConfirm(async () => {
        await api('DELETE', `/api/events/${ev.id}`);
        await onReload();
        onToast('Event deleted.');
      })
    });

    return (
      <>
        <PageHead
          title="Calendar & events"
          sub="Post school events so teachers and students receive calendar alerts"
          actions={<Button onClick={openCreateEvent}>Post event</Button>}
        />
        <SchoolCalendar events={data.events || []} canDelete onDeleteEvent={confirmDeleteEvent} />

        <Modal open={evOpen} onClose={() => setEvOpen(false)} title="Post school event">
          <form onSubmit={submitEvent} noValidate className="flex flex-col gap-3.5">
            <Field label="Event title *" id="evt-t" error={evErrs.et}>
              <input id="evt-t" placeholder="e.g. Inter-House Sports Day" className={inputCls(evErrs.et)} value={evForm.title} onChange={e => setEvForm(f => ({ ...f, title: e.target.value }))} />
            </Field>
            <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-3">
              <Field label="Date *" id="evt-d" error={evErrs.ed}>
                <input id="evt-d" type="date" className={inputCls(evErrs.ed)} value={evForm.eventDate} onChange={e => setEvForm(f => ({ ...f, eventDate: e.target.value }))} />
              </Field>
              <Field label="Category" id="evt-c">
                <select id="evt-c" className={inputCls(false)} value={evForm.category} onChange={e => setEvForm(f => ({ ...f, category: e.target.value }))}>
                  {['General', 'Academic', 'Examination', 'Sports', 'PTA / Meeting', 'Holiday'].map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </Field>
            </div>
            <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-3">
              <Field label="Start time" id="evt-st">
                <input id="evt-st" type="time" className={inputCls(false)} value={evForm.startTime} onChange={e => setEvForm(f => ({ ...f, startTime: e.target.value }))} />
              </Field>
              <Field label="End time" id="evt-et">
                <input id="evt-et" type="time" className={inputCls(false)} value={evForm.endTime} onChange={e => setEvForm(f => ({ ...f, endTime: e.target.value }))} />
              </Field>
            </div>
            <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-3">
              <Field label="Location / Venue" id="evt-loc">
                <input id="evt-loc" placeholder="e.g. Main School Hall" className={inputCls(false)} value={evForm.location} onChange={e => setEvForm(f => ({ ...f, location: e.target.value }))} />
              </Field>
              <Field label="Visible to" id="evt-aud">
                <select id="evt-aud" className={inputCls(false)} value={evForm.audience} onChange={e => setEvForm(f => ({ ...f, audience: e.target.value }))}>
                  <option value="All">Students &amp; Teachers</option>
                  <option value="Students">Students only</option>
                  <option value="Teachers">Teachers only</option>
                </select>
              </Field>
            </div>
            <Field label="Event details *" id="evt-desc" error={evErrs.edesc}>
              <textarea id="evt-desc" rows={3} placeholder="Describe what happens, what to bring, dress code, etc." className={inputCls(evErrs.edesc)} value={evForm.description} onChange={e => setEvForm(f => ({ ...f, description: e.target.value }))} />
            </Field>
            <div className="flex justify-end gap-3">
              <Button variant="secondary" onClick={() => setEvOpen(false)} disabled={busy}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy ? 'Posting…' : 'Post event'}</Button>
            </div>
          </form>
        </Modal>

        <ConfirmModal open={!!confirm} {...(confirm || {})} busy={busy} onCancel={() => setConfirm(null)} onConfirm={confirm?.run} />
      </>
    );
  }

  /* =================== ATTENDANCE =================== */
  if (screen === 'attendance') {
    const rows = stuList.rows;
    const openExc = data.exceptions.filter(x => x.status === 'Open').length;
    const failedNotifs = data.notifs.filter(n => n.status === 'Failed');

    const submitCorrect = async e => {
      e.preventDefault();
      if (!correctForm.reason.trim()) { setCorrectErr('Please give a reason for this correction.'); return; }
      setBusy(true);
      try {
        await api('POST', '/api/attendance/correct', { studentId: correctStu.id, status: correctForm.status, reason: correctForm.reason });
        setCorrectStu(null);
        await onReload();
        onToast('Attendance corrected and logged.');
      } catch (err) {
        setCorrectErr(err.message);
      } finally {
        setBusy(false);
      }
    };

    return (
      <>
        <PageHead
          title="Attendance"
          sub={attTab === 'daily' ? `${fmtDate(new Date())} · live from the gate scanner` : 'Gate exceptions and failed notices'}
          crumbs={`Attendance / ${attTab === 'daily' ? 'Daily view' : 'Exceptions'}`}
          actions={<Button variant="secondary" size="sm" onClick={() => onNav('gate')}>Open gate scanner</Button>}
        />
        <Tabs items={[['daily', 'Daily view'], ['exceptions', 'Exceptions']]} active={attTab} onChange={setAttTab} />

        {attTab === 'daily' ? (
          <Card>
            <div className="flex gap-4 flex-wrap items-end">
              <div className="min-w-60 max-md:w-full">
                <Field label="Search student" id="attq">
                  <input id="attq" type="search" className={inputCls(false)} placeholder="Name or admission number" value={attQ} onChange={e => { setAttQ(e.target.value); setAttPage(1); }} />
                </Field>
              </div>
              <div className="min-w-45 max-md:w-full">
                <Field label="Class" id="attc">
                  <select id="attc" className={inputCls(false)} value={attCls} onChange={e => { setAttCls(e.target.value); setAttPage(1); }}>
                    {['All classes'].concat(data.classes.map(c => c.name)).map(o => <option key={o} value={o}>{o}</option>)}
                  </select>
                </Field>
              </div>
              <div className="min-w-45 max-md:w-full">
                <Field label="Status" id="attf">
                  <select id="attf" className={inputCls(false)} value={attStat} onChange={e => { setAttStat(e.target.value); setAttPage(1); }}>
                    {['All', 'Present', 'Late', 'Not arrived', 'Absent', 'Departed', 'Early release'].map(o => <option key={o} value={o}>{o}</option>)}
                  </select>
                </Field>
              </div>
            </div>

            {stuList.error ? <AlertBox kind="bad" title="Could not load students">{stuList.error}</AlertBox> : null}
            {stuList.loading && !rows.length ? <Skeleton rows={6} /> : (
            <DataTable
              heads={['Student', 'Class', 'Arrival', 'Departure', 'Status', 'Guardian notice', 'Action']}
              empty={<EmptyBox title="No students match" msg="Try a different name or clear the filters." action={<Button variant="secondary" onClick={() => { setAttQ(''); setAttCls('All classes'); setAttStat('All'); setAttPage(1); }}>Clear filters</Button>} />}
            >
              {rows.map(s => {
                const a = s.att || {};
                const curStatus = s.attStatus;
                return (
                  <tr key={s.id}>
                    <td><strong>{s.name}</strong><div className="text-[12px] text-[#4A5C73]">{s.id}</div></td>
                    <td>{s.cls}</td>
                    <td>{fmtHM(a.arr)}</td>
                    <td>{fmtHM(a.dep)}</td>
                    <td><div className="flex gap-1.5 flex-wrap"><Chip label={curStatus} />{a.edited ? <Chip label="Manual" /> : null}</div></td>
                    <td>{a.notice ? <Chip label={a.notice} /> : <span className="text-[#4A5C73] text-[12px]">—</span>}</td>
                    <td>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setCorrectStu(s);
                          setCorrectForm({ status: ['Present', 'Late', 'Absent', 'Early release'].includes(curStatus) ? curStatus : 'Present', reason: '' });
                          setCorrectErr('');
                        }}
                      >
                        Correct
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </DataTable>
            )}
            <Pager page={stuList.page} pages={stuList.pages} total={stuList.total} onPage={setAttPage} busy={stuList.loading} />
          </Card>
        ) : (
          <>
            <Card title={`Gate exceptions (${openExc} open)`}>
              <DataTable heads={['Time', 'Type', 'Details', 'Status', 'Action']} empty={<EmptyBox title="No exceptions recorded" />}>
                {data.exceptions.map(x => (
                  <tr key={x.id}>
                    <td>{fmtStamp(x.at)}</td>
                    <td>{x.type}</td>
                    <td>{x.detail}</td>
                    <td><Chip label={x.status} /></td>
                    <td>
                      {x.status === 'Open' ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={async () => {
                            try {
                              await api('POST', `/api/exceptions/${x.id}/resolve`);
                              await onReload();
                              onToast('Marked as resolved.');
                            } catch (e) {
                              onToast(e.message);
                            }
                          }}
                        >
                          Mark resolved
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </DataTable>
            </Card>

            <Card title={`Failed guardian notices (${failedNotifs.length})`}>
              <DataTable heads={['Time', 'Student', 'Message', 'Action']} empty={<EmptyBox title="All notices delivered" />}>
                {failedNotifs.map(n => (
                  <tr key={n.id}>
                    <td>{fmtStamp(n.created)}</td>
                    <td>{n.student || '—'}</td>
                    <td>{n.kind}{n.error ? <span className="text-[12px] text-[#4A5C73] ml-1">({n.error})</span> : null}</td>
                    <td><Button variant="secondary" size="sm" onClick={() => retryNotif(n.id)}>Retry</Button></td>
                  </tr>
                ))}
              </DataTable>
            </Card>
          </>
        )}

        <Modal open={!!correctStu} onClose={() => setCorrectStu(null)} title="Correct attendance">
          {correctStu ? (
            <form onSubmit={submitCorrect} noValidate className="flex flex-col gap-4">
              <p className="text-[12px] text-[#4A5C73]">
                {correctStu.name} · currently <strong>{correctStu.attStatus}</strong>
              </p>
              <Field label="New status" id="cstatus">
                <select id="cstatus" className={inputCls(false)} value={correctForm.status} onChange={e => setCorrectForm(f => ({ ...f, status: e.target.value }))}>
                  {['Present', 'Late', 'Absent', 'Early release'].map(o => <option key={o} value={o}>{o}</option>)}
                </select>
              </Field>
              <Field label="Reason (required)" id="creason" error={correctErr}>
                <textarea id="creason" rows={3} className={inputCls(correctErr)} value={correctForm.reason} onChange={e => setCorrectForm(f => ({ ...f, reason: e.target.value }))} />
              </Field>
              <div className="flex justify-end gap-3"><Button variant="secondary" onClick={() => setCorrectStu(null)} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save correction'}</Button></div>
            </form>
          ) : null}
        </Modal>
      </>
    );
  }

  /* =================== NOTIFICATIONS =================== */
  if (screen === 'notifications') {
    const rows = data.notifs.filter(n => notifFilter === 'All' || n.status === notifFilter);
    return (
      <>
        <PageHead title="Notifications" sub="Parent app, SMS and email delivery to registered guardians" crumbs="Notifications / Delivery log" />
        <AlertBox kind="info" title="Attendance is always kept">
          If a message fails, the attendance record stays saved. Retry from here.
        </AlertBox>
        <Card>
          <div className="min-w-50 max-w-65">
            <Field label="Status" id="nf">
              <select id="nf" className={inputCls(false)} value={notifFilter} onChange={e => setNotifFilter(e.target.value)}>
                {['All', 'Delivered', 'Failed', 'Pending'].map(o => <option key={o} value={o}>{o}</option>)}
              </select>
            </Field>
          </div>
          <DataTable heads={['Time', 'Student', 'Message', 'Channels', 'Status', 'Action']} empty={<EmptyBox title="No notifications logged yet" />}>
            {rows.map(n => (
              <tr key={n.id}>
                <td>{fmtStamp(n.created)}</td>
                <td>{n.student || '—'}</td>
                <td>{n.kind}</td>
                <td>{n.channels || '—'}</td>
                <td><Chip label={n.status} />{n.error ? <div className="text-[12px] text-[#4A5C73]">{n.error}</div> : null}</td>
                <td>{n.status === 'Failed' ? <Button variant="secondary" size="sm" onClick={() => retryNotif(n.id)}>Retry</Button> : null}</td>
              </tr>
            ))}
          </DataTable>
        </Card>
      </>
    );
  }

  /* =================== REPORTS =================== */
  if (screen === 'reports') {
    const effectiveRepTerm = repTerm || data.resultTerms[0] || '';
    const generateReport = async () => {
      if (repType === 'Results summary') {
        if (!effectiveRepTerm) { onToast('No published terms available yet.', 'info'); return; }
        setRepLoading(true);
        try {
          const r = await api('GET', `/api/reportcards?term=${enc(effectiveRepTerm)}&cls=${enc(repCls)}`);
          setRepResultData({ type: repType, cls: repCls, term: effectiveRepTerm, students: r.students });
          onToast('Report ready.');
        } catch (e) { onToast(e.message); }
        finally { setRepLoading(false); }
        return;
      }
      if (repType === 'Attendance summary') {
        setRepLoading(true);
        try {
          setRepResultData({ type: repType, cls: repCls, rows: await classRoster(repCls) });
          onToast('Report ready.');
        } catch (e) { onToast(e.message); }
        finally { setRepLoading(false); }
        return;
      }
      setRepResultData({ type: repType, cls: repCls });
      onToast('Report ready.');
    };

    const exportRepCsv = () => {
      if (!repResultData) return;
      if (repResultData.type === 'Attendance summary') {
        const rows = repResultData.rows || [];
        downloadCsv(`attendance-${repResultData.cls}.csv`, [['ID', 'Student', 'Arrival', 'Departure', 'Status']].concat(rows.map(s => { const a = s.att || {}; return [s.id, s.name, a.arr || '', a.dep || '', s.attStatus]; })));
      } else if (repResultData.type === 'Results summary') {
        const st = repResultData.students || [];
        if (st.length && st[0].early) downloadCsv(`results-${repResultData.cls}.csv`, [['ID', 'Child', 'Achieved', 'Developing', 'Emerging']].concat(st.map(s => [s.id, s.name, s.counts.Achieved, s.counts.Developing, s.counts.Emerging])));
        else downloadCsv(`results-${repResultData.cls}.csv`, [['ID', 'Student', 'Average (%)', 'Position', 'Grade']].concat(st.map(s => [s.id, s.name, s.avg, s.pos, s.grade])));
      } else {
        downloadCsv('notifications.csv', [['Time', 'Student', 'Message', 'Channels', 'Status']].concat(data.notifs.map(n => [n.created, n.student || '', n.kind, n.channels || '', n.status])));
      }
    };

    const repActions = (
      <div className="flex gap-2 no-print">
        <Button variant="secondary" size="sm" onClick={() => window.print()}>Print</Button>
        <Button variant="secondary" size="sm" onClick={exportRepCsv}>Download CSV</Button>
      </div>
    );

    return (
      <>
        <div className="no-print"><PageHead title="Reports" sub="Generate summaries for a class and term" /></div>
        {/* Printed / PDF copy: a clean header instead of the page title and the report picker */}
        {repResultData ? (
          <div className="hidden print:flex items-center justify-between gap-4 border-b-2 border-sis-navy pb-3 mb-2">
            <div className="flex items-center gap-3">
              {data.school.logo ? <img src={data.school.logo} alt="" className="w-12 h-12 object-contain" /> : null}
              <div>
                <div className="text-[18px] font-bold text-sis-navy">{data.school.name}</div>
                <div className="text-[13px] text-[#4A5C73]">{repResultData.type}{repResultData.cls ? ` · ${repResultData.cls}` : ''}{repResultData.term ? ` · ${repResultData.term}` : ''}</div>
              </div>
            </div>
            <div className="text-[12px] text-[#4A5C73] text-right">Printed {new Date().toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' })}</div>
          </div>
        ) : null}
        <Card className="no-print">
          <div className="flex gap-4 flex-wrap items-end">
            <div className="min-w-50">
              <Field label="Report" id="rt">
                <select id="rt" className={inputCls(false)} value={repType} onChange={e => setRepType(e.target.value)}>
                  {['Attendance summary', 'Results summary', 'Notification delivery'].map(o => <option key={o} value={o}>{o}</option>)}
                </select>
              </Field>
            </div>
            {repType !== 'Notification delivery' ? (
              <div className="min-w-45">
                <Field label="Class" id="rcl">
                  <select id="rcl" className={inputCls(false)} value={repCls} onChange={e => setRepCls(e.target.value)}>
                    {data.classes.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
                  </select>
                </Field>
              </div>
            ) : null}
            {repType === 'Results summary' ? (
              <div className="min-w-50">
                <Field label="Term" id="rterm">
                  <select id="rterm" className={inputCls(false)} value={effectiveRepTerm} onChange={e => setRepTerm(e.target.value)}>
                    {data.resultTerms.length ? data.resultTerms.map(t => <option key={t} value={t}>{t}</option>) : <option value="">None</option>}
                  </select>
                </Field>
              </div>
            ) : null}
            <Button onClick={generateReport} disabled={repLoading}>Generate report</Button>
          </div>
        </Card>

        {repLoading ? (
          <Card><Skeleton rows={5} /></Card>
        ) : !repResultData ? (
          <Card><EmptyBox title="No report generated yet" msg="Choose a report type and class, then select Generate report." /></Card>
        ) : repResultData.type === 'Attendance summary' ? (() => {
          const rows = repResultData.rows || [];
          if (!rows.length) return <Card title={`Attendance summary · ${repResultData.cls}`} action={repActions}><EmptyBox title={`No active students in ${repResultData.cls}`} /></Card>;
          const p = rows.filter(s => ['Present', 'Departed', 'Early release'].includes(s.attStatus)).length;
          const l = rows.filter(s => s.attStatus === 'Late').length;
          const a = rows.length - p - l;
          return (
            <>
              <div className="grid grid-cols-4 max-md:grid-cols-2 gap-4">
                <StatCard label="On time" value={p} sub={`of ${rows.length}`} />
                <StatCard label="Late" value={l} sub={`After ${fmtHM(data.school.settings.lateAfter)}`} />
                <StatCard label="Not arrived / Absent" value={a} sub="No scan today" />
                <StatCard label="Attendance rate" value={`${Math.round(((p + l) / rows.length) * 100)}%`} sub="Today" />
              </div>
              <Card title={`Attendance summary · ${repResultData.cls}`} action={repActions}>
                <DataTable heads={['Student', 'Arrival', 'Departure', 'Status']}>
                  {rows.map(s => { const at = s.att || {}; return <tr key={s.id}><td>{s.name}</td><td>{fmtHM(at.arr)}</td><td>{fmtHM(at.dep)}</td><td><Chip label={s.attStatus} /></td></tr>; })}
                </DataTable>
              </Card>
            </>
          );
        })() : repResultData.type === 'Results summary' ? (() => {
          const list = repResultData.students || [];
          if (!list.length) return <Card title={`Results summary · ${repResultData.cls}`} action={repActions}><EmptyBox title={`No published results for ${repResultData.cls} in ${repResultData.term}`} /></Card>;
          if (list[0].early) {
            const tot = k => list.reduce((a, s) => a + (s.counts[k] || 0), 0), all = tot('Achieved') + tot('Developing') + tot('Emerging');
            return (
              <>
                <div className="grid grid-cols-3 max-md:grid-cols-1 gap-4">
                  {['Achieved', 'Developing', 'Emerging'].map(k => <StatCard key={k} label={k} value={`${all ? Math.round((tot(k) / all) * 100) : 0}%`} sub={`${tot(k)} of ${all} ratings`} />)}
                </div>
                <Card title={`Early years summary · ${repResultData.cls}`} action={repActions}>
                  <DataTable heads={['Child', { label: 'Achieved', num: true }, { label: 'Developing', num: true }, { label: 'Emerging', num: true }]}>
                    {list.map(s => <tr key={s.id}><td>{s.name}</td><td className="text-center">{s.counts.Achieved}</td><td className="text-center">{s.counts.Developing}</td><td className="text-center">{s.counts.Emerging}</td></tr>)}
                  </DataTable>
                </Card>
              </>
            );
          }
          const avg = Math.round(list.reduce((acc, s) => acc + s.avg, 0) / list.length);
          const pass = Math.round((list.filter(s => s.avg >= 40).length / list.length) * 100);
          const top = list.slice().sort((a, b) => b.avg - a.avg)[0];
          const low = list.slice().sort((a, b) => a.avg - b.avg)[0];
          return (
            <>
              <div className="grid grid-cols-4 max-md:grid-cols-2 gap-4">
                <StatCard label="Class average" value={`${avg}%`} sub={repResultData.term} />
                <StatCard label="Pass rate" value={`${pass}%`} sub="Average 40% and above" />
                <StatCard label="Highest" value={`${top.avg}%`} sub={top.name} />
                <StatCard label="Lowest" value={`${low.avg}%`} sub={low.name} />
              </div>
              <Card title={`Results summary · ${repResultData.cls}`} action={repActions}>
                <DataTable heads={['Student', { label: 'Subjects', num: true }, { label: 'Total', num: true }, { label: 'Average', num: true }, 'Position', 'Grade']}>
                  {list.map(s => <tr key={s.id}><td>{s.name}</td><td className="text-center">{s.rows.length}</td><td className="text-center">{s.total} / {s.max}</td><td className="text-center">{s.avg}%</td><td>{ordinal(s.pos)}</td><td>{s.grade}</td></tr>)}
                </DataTable>
              </Card>
            </>
          );
        })() : (() => {
          const ok = data.notifs.filter(n => n.status === 'Delivered').length;
          const bad = data.notifs.filter(n => n.status === 'Failed').length;
          return (
            <>
              <div className="grid grid-cols-4 max-md:grid-cols-2 gap-4">
                <StatCard label="Total logged" value={data.notifs.length} sub="SMS + email" />
                <StatCard label="Delivered" value={ok} sub="Confirmed" />
                <StatCard label="Failed" value={bad} sub="Retry available" />
                <StatCard label="Delivery rate" value={data.notifs.length ? `${Math.round((ok / data.notifs.length) * 100)}%` : '—'} sub="Logged" />
              </div>
              <Card title="Notification delivery · All classes" action={repActions}>
                <DataTable heads={['Time', 'Student', 'Message', 'Channels', 'Status']} empty={<EmptyBox title="No notifications yet" />}>
                  {data.notifs.map(n => <tr key={n.id}><td>{fmtStamp(n.created)}</td><td>{n.student || '—'}</td><td>{n.kind}</td><td>{n.channels || '—'}</td><td><Chip label={n.status} /></td></tr>)}
                </DataTable>
              </Card>
            </>
          );
        })()}
      </>
    );
  }

  /* =================== SETTINGS =================== */
  const schVal = schForm || {
    name: data.school.name,
    motto: data.school.motto || '',
    email: data.school.email || '',
    phone: data.school.phone || '',
    address: data.school.address || '',
    logo: data.school.logo || '',
    requireBirthCert: !!data.school.settings.requireBirthCert,
    reportColor: data.school.settings.reportColor || '',
    reportAccent: data.school.settings.reportAccent || ''
  };
  const winVal = winForm || {
    arrOpen: data.school.settings.arrOpen,
    lateAfter: data.school.settings.lateAfter,
    arrClose: data.school.settings.arrClose,
    depOpen: data.school.settings.depOpen
  };
  const nVal = notifCfg || {
    notify: { ...data.school.settings.notify },
    templates: { ...data.school.settings.templates },
    channels: JSON.parse(JSON.stringify(data.school.alertChannels || data.school.settings.channels))
  };

  const fillTpl = t => String(t || '').replace(/\{student\}/g, 'Tolu Adeyemi').replace(/\{school\}/g, data.school.name).replace(/\{time\}/g, '07:46 AM');
  const curTerm = data.terms.find(x => x.status === 'Active');

  const saveSchool = async () => {
    setBusy(true);
    try {
      await api('PUT', '/api/settings/school', schVal);
      setSchErrs({}); setSchForm(null);
      await onReload();
      onToast('School profile saved.');
    } catch (e) {
      if (e.fields) setSchErrs(e.fields); else onToast(e.message);
    } finally { setBusy(false); }
  };

  const saveWindows = async () => {
    setBusy(true);
    try {
      await api('PUT', '/api/settings/windows', winVal);
      setWinErrs({}); setWinForm(null);
      await onReload();
      onToast('Gate windows saved.');
    } catch (e) {
      if (e.fields) setWinErrs(e.fields); else onToast(e.message);
    } finally { setBusy(false); }
  };

  const saveNotifs = async () => {
    setBusy(true);
    try {
      await api('PUT', '/api/settings/notifications', nVal);
      setTplErrs({}); setNotifCfg(null);
      await onReload();
      onToast('Notification settings saved.');
    } catch (e) {
      if (e.fields) setTplErrs(e.fields); else onToast(e.message);
    } finally { setBusy(false); }
  };

  return (
    <>
      <PageHead title="Settings" sub="School profile, term dates, gate windows, notifications and your data" />
      <Tabs
        items={[['school', 'School profile'], ['session', 'Academic session'], ['attendance', 'Attendance windows'], ['templates', 'Notifications'], ['data', 'Your data'], ['security', 'Account security']]}
        active={setTab}
        onChange={setSetTab}
      />

      {setTab === 'school' ? (
        <Card title="School profile">
          <div className="grid grid-cols-2 max-md:grid-cols-1 gap-4">
            <Field label="School name" id="s-sn" error={schErrs.sn}><input id="s-sn" className={inputCls(schErrs.sn)} value={schVal.name} onChange={e => setSchForm({ ...schVal, name: e.target.value })} /></Field>
            <Field label="Motto" id="s-sm"><input id="s-sm" className={inputCls(false)} value={schVal.motto} onChange={e => setSchForm({ ...schVal, motto: e.target.value })} /></Field>
            <Field label="Contact email" id="s-sem" error={schErrs.sem}><input id="s-sem" type="email" className={inputCls(schErrs.sem)} value={schVal.email} onChange={e => setSchForm({ ...schVal, email: e.target.value })} /></Field>
            <Field label="Contact phone" id="s-sph" error={schErrs.sph}><input id="s-sph" type="tel" className={inputCls(schErrs.sph)} value={schVal.phone} onChange={e => setSchForm({ ...schVal, phone: e.target.value })} /></Field>
          </div>
          <Field label="Address" id="s-sad"><input id="s-sad" className={inputCls(false)} value={schVal.address} onChange={e => setSchForm({ ...schVal, address: e.target.value })} /></Field>
          <div className="flex items-center gap-4 flex-wrap p-3.5 rounded-xl border border-sis-border bg-sis-zebra">
            <div className="bg-sis-navy p-2 rounded-xl flex-none">
              <SchoolLogo school={{ name: schVal.name, logo: schVal.logo }} size="md" />
            </div>
            <div className="flex-1 min-w-50">
              <strong className="block text-[13px]">School logo (shown on report cards)</strong>
              <span className="text-[12px] text-[#4A5C73]">Upload a PNG/JPG crest or keep the default school emblem.</span>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <label className="inline-flex items-center px-3 py-1.5 rounded-lg border border-[#C5CDD6] bg-white hover:bg-[#F0F3F8] text-[13px] font-semibold cursor-pointer">
                Upload logo
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async e => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    try {
                      const dataUrl = await prepareLogo(file); // trimmed, sharp and a little bolder
                      const col = await coloursFromImage(dataUrl); // report card colours from the logo
                      setSchForm({ ...schVal, logo: dataUrl, ...(col ? { reportColor: col.main, reportAccent: col.accent } : {}) });
                      await api('PUT', '/api/settings/logo', { logo: dataUrl, ...(col ? { reportColor: col.main, reportAccent: col.accent } : {}) });
                      await onReload();
                      onToast(col ? 'School logo saved. Report card colours now match your logo.' : 'School logo saved.');
                    } catch (err) {
                      onToast(err.message);
                    }
                  }}
                />
              </label>
              {schVal.logo ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={async () => {
                    setSchForm({ ...schVal, logo: '' });
                    try {
                      await api('PUT', '/api/settings/logo', { logo: '' });
                      await onReload();
                      onToast('School logo removed.');
                    } catch (err) {
                      onToast(err.message);
                    }
                  }}
                >
                  Remove
                </Button>
              ) : null}
            </div>
          </div>
          {/* Report card colours */}
          {(() => {
            const main = schVal.reportColor || RC_DEFAULT.main, accent = schVal.reportAccent || RC_DEFAULT.accent;
            const setColours = (m, a) => setSchForm({ ...schVal, reportColor: m, reportAccent: a });
            const colourField = (key, label, id, val, err) => (
              <Field label={label} id={id} error={err}>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label={`${label} picker`}
                    value={isHex(val) ? val : key === 'reportColor' ? RC_DEFAULT.main : RC_DEFAULT.accent}
                    onChange={e => setSchForm({ ...schVal, [key]: e.target.value.toUpperCase() })}
                    className="w-12 h-12 p-1 rounded-lg border border-[#CBD7E1] bg-white cursor-pointer flex-none"
                  />
                  <input
                    id={id}
                    className={inputCls(err)}
                    value={schVal[key] || (key === 'reportColor' ? RC_DEFAULT.main : RC_DEFAULT.accent)}
                    maxLength={7}
                    onChange={e => setSchForm({ ...schVal, [key]: e.target.value.trim() })}
                  />
                </div>
              </Field>
            );
            return (
              <div className="flex flex-col gap-4 p-4 rounded-xl border border-sis-border bg-sis-zebra">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <strong className="block text-[14px] text-sis-navy">Report card colours</strong>
                    <span className="text-[12px] text-[#4A5C73]">Taken from your logo when you upload it. You can also pick a ready-made pair or choose exact colours.</span>
                  </div>
                  {schVal.logo ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={async () => {
                        const col = await coloursFromImage(schVal.logo);
                        if (col) { setColours(col.main, col.accent); onToast('Colours taken from your logo. Click Save changes to keep them.'); }
                        else onToast('Your logo has no clear colours (only black, white or grey), so the SIS colours are used.', 'info');
                      }}
                    >
                      Use colours from logo
                    </Button>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Colour pairs">
                  {RC_PRESETS.map(([name, m, a]) => {
                    const on = main.toUpperCase() === m && accent.toUpperCase() === a;
                    return (
                      <button
                        key={name}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setColours(name === 'SIS default' ? '' : m, name === 'SIS default' ? '' : a)}
                        className={`inline-flex items-center gap-2 pl-1.5 pr-3 py-1.5 rounded-full border text-[12px] font-semibold bg-white transition-all cursor-pointer ${on ? 'border-sis-blue ring-2 ring-sis-blue/30 text-sis-navy' : 'border-[#CBD7E1] text-[#4A5C73] hover:border-sis-blue/60'}`}
                      >
                        <span className="flex -space-x-1.5">
                          <span className="w-5 h-5 rounded-full border-2 border-white shadow-xs" style={{ background: m }} />
                          <span className="w-5 h-5 rounded-full border-2 border-white shadow-xs" style={{ background: a }} />
                        </span>
                        {name}
                      </button>
                    );
                  })}
                </div>
                <div className="grid grid-cols-[1fr_1fr_1.4fr] max-lg:grid-cols-2 max-sm:grid-cols-1 gap-4 items-start">
                  {colourField('reportColor', 'Main colour (header)', 's-rcm', schVal.reportColor, schErrs.rcMain)}
                  {colourField('reportAccent', 'Accent colour (stripe and logo frame)', 's-rca', schVal.reportAccent, schErrs.rcAccent)}
                  <div className="max-lg:col-span-2 max-sm:col-span-1">
                    <span className="block text-[13px] font-semibold mb-1.5">Preview</span>
                    <ReportColourPreview
                      school={{ name: schVal.name, motto: schVal.motto, logo: schVal.logo }}
                      colors={{ main: isHex(main) ? main : undefined, accent: isHex(accent) ? accent : undefined }}
                    />
                  </div>
                </div>
              </div>
            );
          })()}
          <Switch
            label="Require birth certificate during new student registration"
            checked={schVal.requireBirthCert}
            onChange={v => setSchForm({ ...schVal, requireBirthCert: v })}
          />
          <div><Button onClick={saveSchool} disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</Button></div>
        </Card>
      ) : setTab === 'security' ? (
        <AccountSecurityCard onToast={onToast} />
      ) : setTab === 'data' ? (
        <ExportDataCard onToast={onToast} />
      ) : setTab === 'session' ? (
        <Card title={`${(curTerm || data.terms[data.terms.length - 1] || {}).session || 'Academic'} session`}>
          {/* Current term picker */}
          {(() => {
            const session = (curTerm || data.terms[data.terms.length - 1] || {}).session;
            const sessionTerms = data.terms.filter(t => t.session === session);
            const activeIdx = sessionTerms.findIndex(t => t.status === 'Active');
            return sessionTerms.length ? (
              <div className="flex flex-col gap-3 p-4 rounded-xl border border-sis-border bg-sis-zebra">
                <div>
                  <strong className="block text-[14px] text-sis-navy">Current term</strong>
                  <span className="text-[12px] text-[#4A5C73]">Choose the term your school is in now. Results, report cards, attendance and billing use the current term.</span>
                </div>
                <div className="grid grid-cols-3 max-sm:grid-cols-1 gap-3" role="radiogroup" aria-label="Current term">
                  {sessionTerms.map((t, i) => {
                    const on = t.status === 'Active';
                    return (
                      <button
                        key={t.id}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        disabled={busy}
                        onClick={() => {
                          if (on) return;
                          const back = activeIdx >= 0 && i < activeIdx;
                          setConfirm({
                            title: `Make ${t.name} the current term?`,
                            msg: back
                              ? `${t.name} will open again and later terms go back to scheduled. Use this only to correct a mistake. Scores and published results are kept.`
                              : `${t.name}, ${session} becomes the current term.${i > 0 ? ' Earlier terms are closed, so their score entry is locked.' : ''} Scores and published results are kept. If this term hasn't been billed yet, its SIS invoice is made now.`,
                            label: `Make ${t.name} current`,
                            run: () => runConfirm(async () => {
                              const r = await api('POST', '/api/terms/current', { term: t.name });
                              await onReload();
                              onToast(`${t.name} is now the current term.${r.invoice ? ` Your SIS invoice ${r.invoice.id} (₦${Number(r.invoice.amount).toLocaleString('en-NG')}) is on the Billing page.` : ''}`);
                            })
                          });
                        }}
                        className={`relative text-left rounded-xl border-2 px-4 py-3.5 transition-all cursor-pointer disabled:cursor-wait ${on ? 'border-sis-blue bg-white shadow-[0_2px_6px_-3px_rgba(15,157,168,0.3)]' : 'border-sis-border bg-white hover:border-sis-blue/50'}`}
                      >
                        <span className="flex items-center justify-between gap-2">
                          <b className="text-[16px] text-sis-navy">{t.name}</b>
                          <span className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${on ? 'border-sis-blue bg-sis-blue' : 'border-[#CBD7E1]'}`}>
                            {on ? <span className="w-2 h-2 rounded-full bg-white" /> : null}
                          </span>
                        </span>
                        <span className="block text-[12px] text-[#4A5C73] mt-1">{on ? 'Current term' : t.status === 'Closed' ? 'Closed' : 'Scheduled'}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null;
          })()}
          <DataTable heads={['Term', 'Starts', 'Ends', 'Status']}>
            {data.terms.map(r => (
              <tr key={r.id}>
                <td>{r.name}</td>
                <td>{r.starts ? fmtDay(r.starts) : '—'}</td>
                <td>{r.ends ? fmtDay(r.ends) : '—'}</td>
                <td><Chip label={r.status} /></td>
              </tr>
            ))}
          </DataTable>
          <div>
            {curTerm ? (
              <Button
                variant="secondary"
                onClick={() => setConfirm({
                  title: `Close ${curTerm.name}?`,
                  msg: "Score entry for this term is locked and the next scheduled term becomes active. Published results remain visible. The new term's SIS invoice is made straight away.",
                  label: 'Close term',
                  tone: 'danger',
                  run: () => runConfirm(async () => {
                    const r = await api('POST', '/api/terms/close');
                    await onReload();
                    onToast(`${curTerm.name} closed.${r.invoice ? ` Your SIS invoice ${r.invoice.id} (₦${Number(r.invoice.amount).toLocaleString('en-NG')}) for ${r.invoice.term} is on the Billing page.` : ''}`);
                  })
                })}
              >
                Close {curTerm.name}
              </Button>
            ) : (
              <span className="text-[12px] text-[#4A5C73]">All terms closed.</span>
            )}
          </div>
          <p className="text-[12px] text-[#4A5C73]">
            Closing a term locks score entry for that term and advances to the next scheduled term.
          </p>
        </Card>
      ) : setTab === 'attendance' ? (
        <Card title="Gate attendance windows">
          <p className="text-[12px] text-[#4A5C73]">
            Scans outside these times need a manual entry. Changes apply to every gate scanner straight away.
          </p>
          <div className="grid grid-cols-2 max-md:grid-cols-1 gap-4">
            <Field label="Arrival opens" id="a1" error={winErrs.a1}><input id="a1" type="time" className={inputCls(winErrs.a1)} value={winVal.arrOpen} onChange={e => setWinForm({ ...winVal, arrOpen: e.target.value })} /></Field>
            <Field label="Late after" id="a2" error={winErrs.a2} help="Arrivals after this time are marked Late."><input id="a2" type="time" className={inputCls(winErrs.a2)} value={winVal.lateAfter} onChange={e => setWinForm({ ...winVal, lateAfter: e.target.value })} /></Field>
            <Field label="Arrival closes" id="a3" error={winErrs.a3}><input id="a3" type="time" className={inputCls(winErrs.a3)} value={winVal.arrClose} onChange={e => setWinForm({ ...winVal, arrClose: e.target.value })} /></Field>
            <Field label="Departure opens" id="a4" error={winErrs.a4}><input id="a4" type="time" className={inputCls(winErrs.a4)} value={winVal.depOpen} onChange={e => setWinForm({ ...winVal, depOpen: e.target.value })} /></Field>
          </div>
          <div><Button onClick={saveWindows} disabled={busy}>{busy ? 'Saving…' : 'Save windows'}</Button></div>
        </Card>
      ) : !canUse(data, 'alerts') ? (
        <UpgradePanel compact feature="alerts" current={data.school.plan} onNav={onNav} />
      ) : (
        <>
          {canUse(data, 'parentApp') ? (
            <AlertBox kind="info" title="Parents with the parent app get alerts free">
              Every alert that is on goes to the parent app first. When the parent&rsquo;s phone gets it, no SMS is sent, so you only pay for SMS to parents without the app. Send the app link from Students → Parent app.
            </AlertBox>
          ) : null}
          <AlertChannelsCard
            value={nVal.channels}
            onChange={c => setNotifCfg({ ...nVal, channels: c })}
            showCollected={canUse(data, 'pickup')}
            days={termSchoolDays(curTerm)}
            disabled={busy}
          />

          <Card title="Message templates">
            <p className="text-[12px] text-[#4A5C73]">
              Use {'{student}'}, {'{school}'} and {'{time}'}. Every template must include {'{student}'}.
            </p>
            {Object.keys(nVal.templates).map(k => {
              const v = nVal.templates[k];
              return (
                <div key={k} className="flex flex-col gap-1">
                  <Field
                    label={k === 'late' ? 'Late arrival' : k[0].toUpperCase() + k.slice(1)}
                    id={`tp-${k}`}
                    error={tplErrs['t_' + k]}
                  >
                    <textarea
                      id={`tp-${k}`}
                      rows={2}
                      className={inputCls(tplErrs['t_' + k])}
                      value={v}
                      onChange={e => setNotifCfg({ ...nVal, templates: { ...nVal.templates, [k]: e.target.value } })}
                    />
                  </Field>
                  <div className="text-[12px] text-[#4A5C73]">
                    {v.length}/320 characters · Preview: <em>{fillTpl(v)}</em>
                  </div>
                  {smsPages(fillTpl(v)) > 1 && nVal.channels[k] && nVal.channels[k].sms ? (
                    <div className="text-[12px] font-semibold text-[#9A5B00]">
                      This message is over 160 characters, so each one is sent as {smsPages(fillTpl(v))} SMS. Shorten it to keep it to 1.
                    </div>
                  ) : null}
                </div>
              );
            })}
            <div><Button onClick={saveNotifs} disabled={busy}>{busy ? 'Saving…' : 'Save notification settings'}</Button></div>
          </Card>
        </>
      )}

      <ConfirmModal open={!!confirm} {...(confirm || {})} busy={busy} onCancel={() => setConfirm(null)} onConfirm={confirm?.run} />
    </>
  );
}

/* "Also add to other classes" in the Add subject window: tick classes one by one, or a whole stage at once */
const STAGE_OF = c => { const m = /^(Creche|Nursery|KG|Primary|Grade|JSS|SS)/i.exec(String(c).trim()); return m ? (/^grade$/i.test(m[1]) ? 'Primary' : m[1].length <= 3 ? m[1].toUpperCase() : m[1][0].toUpperCase() + m[1].slice(1).toLowerCase()) : 'Other'; };
function AlsoAddClasses({ classes, value, onChange }) {
  const [open, setOpen] = useState(false);
  if (!classes.length) return null;
  const stages = [...new Set(classes.map(STAGE_OF))];
  const toggle = c => onChange(value.includes(c) ? value.filter(x => x !== c) : [...value, c]);
  const stage = st => {
    const list = classes.filter(c => STAGE_OF(c) === st), all = list.every(c => value.includes(c));
    onChange(all ? value.filter(c => !list.includes(c)) : [...new Set([...value, ...list])]);
  };
  if (!open && !value.length) {
    return <div><Button variant="ghost" size="sm" onClick={() => setOpen(true)}>+ Also add to other classes</Button></div>;
  }
  return (
    <fieldset className="flex flex-col gap-2.5">
      <legend className="text-[14px] font-semibold text-sis-navy mb-1">Also add to these classes</legend>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" onClick={() => onChange(value.length === classes.length ? [] : [...classes])}>{value.length === classes.length ? 'Clear all' : 'All classes'}</Button>
        {stages.length > 1 ? stages.map(st => (
          <Button key={st} variant="secondary" size="sm" onClick={() => stage(st)}>All {st}</Button>
        )) : null}
      </div>
      <div className="max-h-48 overflow-y-auto border border-sis-border rounded-lg p-2 grid grid-cols-2 gap-x-3 gap-y-1">
        {classes.map(c => (
          <label key={c} className="flex items-center gap-2 text-[14px] py-1 cursor-pointer">
            <input type="checkbox" className="w-4 h-4 accent-[#0E9AA7]" checked={value.includes(c)} onChange={() => toggle(c)} /> {c}
          </label>
        ))}
      </div>
      <p className="text-[12px] text-[#4A5C73]">{value.length ? `${value.length} more class${value.length === 1 ? '' : 'es'} ticked.` : 'Tick the classes that should also take this subject.'} Classes that already have it are skipped.</p>
    </fieldset>
  );
}

/* Results → Grading setup: CBT for Primary 2–6, and report cards for the early years */
function ResultsOptionsCard({ settings, onSaved, onToast }) {
  const [busy, setBusy] = useState('');
  const save = async (key, value, msg) => {
    setBusy(key);
    try { await api('PUT', '/api/settings/academic', { [key]: value }); await onSaved(); onToast(msg); } catch (e) { onToast(e.message); } finally { setBusy(''); }
  };
  const cbt = !!settings.cbtPrimary, early = settings.earlyReports !== false;
  return (
    <Card title="Results options">
      <div className="flex flex-col gap-1.5">
        <Switch label={<b className="text-sis-navy">CBT for Primary 2–6</b>} checked={cbt}
          onChange={v => !busy && save('cbtPrimary', v, v ? 'CBT turned on for Primary 2–6.' : 'CBT turned off for Primary classes.')} />
        <p className="text-[13px] text-[#4A5C73] pl-14">
          {cbt ? 'Teachers can set CBT exams and CA tests for Primary 2–6, JSS and SS classes.' : 'CBT exams and CA tests are for JSS and SS classes only.'} Primary 1 and the early years never use CBT.
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <Switch label={<b className="text-sis-navy">Report cards for Creche, Nursery and KG</b>} checked={early}
          onChange={v => !busy && save('earlyReports', v, v ? 'Early years report cards turned on.' : 'Early years report cards turned off.')} />
        <p className="text-[13px] text-[#4A5C73] pl-14">
          {early
            ? 'Teachers rate each child\u2019s skills (Emerging, Developing, Achieved) and SIS makes a report card for them.'
            : 'Off: teachers of Creche, Nursery and KG classes get no rating sheets, and those classes get no report cards. Attendance and everything else still work. Ratings already saved are kept, so turning this back on brings them back.'}
        </p>
      </div>
    </Card>
  );
}
