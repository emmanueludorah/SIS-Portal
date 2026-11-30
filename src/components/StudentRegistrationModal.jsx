import React, { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { fmtDay, fmtStamp, isEmail, isPhone } from '../lib/format';
import {
  AlertBox, Button, Chip, DefinitionList, Field, Modal, inputCls
} from './ui';

const STEPS = [
  ['biodata', '1. Student Biodata'],
  ['admission', '2. Admission Details'],
  ['guardian', '3. Parent & Guardian'],
  ['medical', '4. Medical & Documents'],
  ['review', '5. Review & Submit']
];

const ERR_STEP = {
  fn: 0, ln: 0, gd: 0, dob: 0, ph: 0, nat: 0, st: 0, lga: 0, addr: 0,
  atype: 1, adate: 1, asess: 1, aterm: 1, asec: 1, acls: 1, aarm: 1, brd: 1, psch: 1,
  gn: 2, grel: 2, gp: 2, gap: 2, ge: 2, gocc: 2, gaddr: 2, emgn: 2, emgp: 2,
  mbg: 3, mgeno: 3, malg: 3, mcond: 3, mspn: 3, doc_pass: 3, doc_birth: 3, doc_prev: 3, doc_trans: 3,
  conf_acc: 4, conf_rules: 4, conf_data: 4, conf_name: 4
};

const PRIMARY_LEVELS = ['Primary 1', 'Primary 2', 'Primary 3', 'Primary 4', 'Primary 5', 'Primary 6'];
const GRADE_LEVELS = ['Grade 1', 'Grade 2', 'Grade 3', 'Grade 4', 'Grade 5', 'Grade 6'];
const CLASSES_BY_SECTION = {
  'Early Childhood': ['Creche', 'KG 1', 'KG 2', 'Nursery 1', 'Nursery 2'],
  Primary: PRIMARY_LEVELS,
  'Junior Secondary': ['JSS 1', 'JSS 2', 'JSS 3'],
  'Senior Secondary': ['SS 1', 'SS 2', 'SS 3']
};

function todayYmd() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function resizePhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const maxW = 300, maxH = 360;
        const scale = Math.min(maxW / img.width, maxH / img.height, 1);
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function buildInitialState(draft, data) {
  const activeTerm = data.terms?.find(t => t.status === 'Active') || data.terms?.[0];
  const defaultCls = data.classes?.[0]?.name || 'JSS 1A';
  const match = /^(Creche|KG\s*[12]|Nursery\s*[12]|(?:Primary|Grade|JSS|SS)\s*\d)\s*(.*)$/i.exec(draft?.cls || defaultCls);
  const rawLvl = match ? match[1].replace(/\s+/g, ' ').trim() : 'JSS 1';
  const classLevel = /^creche$/i.test(rawLvl)
    ? 'Creche'
    : /^kg/i.test(rawLvl)
      ? rawLvl.replace(/^kg/i, 'KG')
      : /^nursery/i.test(rawLvl)
        ? rawLvl.replace(/^nursery/i, 'Nursery')
        : rawLvl.replace(/^primary/i, 'Primary').replace(/^grade/i, 'Grade').replace(/^jss/i, 'JSS').replace(/^ss/i, 'SS');
  const arm = draft?.arm || (match && match[2] ? match[2].trim() : '');
  const section = draft?.section || (
    /^(Creche|KG|Nursery)/i.test(classLevel)
      ? 'Early Childhood'
      : /^SS/i.test(classLevel)
        ? 'Senior Secondary'
        : /^(Primary|Grade)/i.test(classLevel)
          ? 'Primary'
          : 'Junior Secondary'
  );

  return {
    firstName: draft?.firstName || '',
    middleName: draft?.middleName || '',
    surname: draft?.surname || '',
    gender: draft?.gender || '',
    dob: draft?.dob || '',
    photo: draft?.photo || '',
    nationality: draft?.nationality || 'Nigerian',
    stateOrigin: draft?.stateOrigin || '',
    lga: draft?.lga || '',
    address: draft?.address || '',

    admissionType: draft?.admissionType || 'New',
    admissionDate: draft?.enrolled || todayYmd(),
    session: draft?.session || activeTerm?.session || '2026/2027',
    term: draft?.term || activeTerm?.name || 'Term 1',
    section,
    classLevel,
    arm,
    boarding: draft?.boarding || 'Day',
    prevSchool: draft?.prevSchool || '',

    guardian: {
      name: draft?.guardian?.name || '',
      rel: draft?.guardian?.rel || 'Parent',
      phone: draft?.guardian?.phone || '',
      altPhone: draft?.guardian?.altPhone || '',
      email: draft?.guardian?.email || '',
      occupation: draft?.guardian?.occupation || '',
      address: draft?.guardian?.address || '',
      emergName: draft?.guardian?.emergName || '',
      emergPhone: draft?.guardian?.emergPhone || ''
    },

    medical: {
      bloodGroup: draft?.medical?.bloodGroup || '',
      genotype: draft?.medical?.genotype || '',
      allergies: draft?.medical?.allergies || '',
      conditions: draft?.medical?.conditions || '',
      specialNeeds: draft?.medical?.specialNeeds || ''
    },

    documents: {
      passport: draft?.documents?.passport || (draft?.photo ? 'Uploaded with photograph' : ''),
      birthCert: draft?.documents?.birthCert || '',
      prevResult: draft?.documents?.prevResult || '',
      transferCert: draft?.documents?.transferCert || ''
    },

    confirmation: {
      accurate: !!draft?.confirmation?.accurate,
      rules: !!draft?.confirmation?.rules,
      dataConsent: !!draft?.confirmation?.dataConsent,
      signerName: draft?.confirmation?.signerName || ''
    }
  };
}

export function StudentRegistrationModal({ open, draftStudent, data, onClose, onCompleted, onSavedDraft, onToast }) {
  const [step, setStep] = useState(0);
  const [form, setForm] = useState(() => buildInitialState(draftStudent, data));
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);

  const requireBirthCert = !!data.school?.settings?.requireBirthCert;

  useEffect(() => {
    if (open) {
      setStep(0);
      setForm(buildInitialState(draftStudent, data));
      setErrs({});
      setBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, draftStudent?.id]);

  const setG = (k, v) => setForm(f => ({ ...f, guardian: { ...f.guardian, [k]: v } }));
  const setMed = (k, v) => setForm(f => ({ ...f, medical: { ...f.medical, [k]: v } }));
  const setDoc = (k, v) => setForm(f => ({ ...f, documents: { ...f.documents, [k]: v } }));
  const setConf = (k, v) => setForm(f => ({ ...f, confirmation: { ...f.confirmation, [k]: v } }));

  const handlePhotoUpload = async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await resizePhoto(file);
      setForm(f => ({
        ...f,
        photo: dataUrl,
        documents: { ...f.documents, passport: file.name || 'Uploaded photograph' }
      }));
      setErrs(prev => {
        const next = { ...prev };
        delete next.ph;
        delete next.doc_pass;
        return next;
      });
    } catch (err) {
      onToast(err.message);
    }
  };

  const validateAll = () => {
    const e = {};
    if (!form.firstName.trim()) e.fn = 'Enter the first name.';
    if (!form.surname.trim()) e.ln = 'Enter the surname.';
    if (!['Male', 'Female'].includes(form.gender)) e.gd = 'Select gender.';
    if (!form.dob) e.dob = 'Enter date of birth.';
    if (!form.photo) e.ph = 'Upload a student photograph.';
    if (!form.nationality.trim()) e.nat = 'Enter nationality.';
    if (!form.stateOrigin.trim()) e.st = 'Enter state of origin.';
    if (!form.lga.trim()) e.lga = 'Enter LGA.';
    if (!form.address.trim()) e.addr = 'Enter residential address.';

    if (!form.admissionType) e.atype = 'Select admission type.';
    if (!form.admissionDate) e.adate = 'Enter admission date.';
    if (!form.session) e.asess = 'Select academic session.';
    if (!form.term) e.aterm = 'Select admission term.';
    if (!form.section) e.asec = 'Select school section.';
    if (!form.classLevel) e.acls = 'Select a class.';
    if (!form.boarding) e.brd = 'Select boarding status.';

    const g = form.guardian;
    if (!g.name.trim()) e.gn = "Enter the parent/guardian's full name.";
    if (!g.rel) e.grel = 'Select relationship to student.';
    if (!isPhone(g.phone)) e.gp = 'Enter a valid Nigerian mobile number, for example 08031234567.';
    if (g.altPhone && !isPhone(g.altPhone)) e.gap = 'Enter a valid Nigerian mobile number or leave blank.';
    if (!isEmail(g.email.trim())) e.ge = 'Enter a valid guardian email address.';
    if (!g.occupation.trim()) e.gocc = 'Enter occupation.';
    if (!g.address.trim()) e.gaddr = "Enter parent/guardian's residential address.";
    if (!g.emergName.trim()) e.emgn = 'Enter emergency contact name.';
    if (!isPhone(g.emergPhone)) e.emgp = 'Enter a valid emergency contact phone number.';

    const m = form.medical;
    if (!m.bloodGroup) e.mbg = 'Select blood group.';
    if (!m.genotype) e.mgeno = 'Select genotype.';
    if (!m.allergies.trim()) e.malg = 'Enter known allergies (or "None").';
    if (!m.conditions.trim()) e.mcond = 'Enter medical conditions (or "None").';
    if (!m.specialNeeds.trim()) e.mspn = 'Enter special medical needs (or "None").';

    if (!form.photo && !form.documents.passport) e.doc_pass = 'Passport photograph is required.';
    if (requireBirthCert && !form.documents.birthCert) e.doc_birth = 'Birth certificate is required by school policy.';
    if (form.admissionType === 'Transfer') {
      if (!form.documents.prevResult) e.doc_prev = 'Previous school result is required for transfer students.';
      if (!form.documents.transferCert) e.doc_trans = 'Transfer certificate is required for transfer students.';
    }

    if (!form.confirmation.accurate) e.conf_acc = 'Confirm that the information supplied is accurate.';
    if (!form.confirmation.rules) e.conf_rules = 'Confirm agreement to school rules and regulations.';
    if (!form.confirmation.dataConsent) e.conf_data = 'Confirm consent to applicable student data processing.';
    if (!form.confirmation.signerName.trim()) e.conf_name = 'Enter parent/guardian name to confirm registration.';
    return e;
  };

  const jumpToFirstError = e => {
    const firstKey = Object.keys(e)[0];
    if (firstKey && ERR_STEP[firstKey] !== undefined) setStep(ERR_STEP[firstKey]);
  };

  const submitRegistration = async asDraft => {
    if (asDraft) {
      if (!form.firstName.trim() && !form.surname.trim()) {
        setErrs({ fn: 'Enter at least the first name or surname to save a draft.' });
        setStep(0);
        return;
      }
    } else {
      const nextErr = validateAll();
      if (Object.keys(nextErr).length) {
        setErrs(nextErr);
        jumpToFirstError(nextErr);
        return;
      }
    }

    setBusy(true);
    try {
      const url = draftStudent?.id ? `/api/students/${encodeURIComponent(draftStudent.id)}` : '/api/students';
      const method = draftStudent?.id ? 'PUT' : 'POST';
      const r = await api(method, url, { ...form, draft: asDraft });
      if (asDraft) {
        await onSavedDraft(r);
      } else {
        await onCompleted(r);
      }
    } catch (err) {
      if (err.fields) {
        setErrs(err.fields);
        jumpToFirstError(err.fields);
      } else {
        onToast(err.message);
      }
    } finally {
      setBusy(false);
    }
  };

  const stepHasErr = idx => Object.keys(errs).some(k => ERR_STEP[k] === idx);
  const fullName = [form.firstName, form.middleName, form.surname].filter(Boolean).join(' ') || '—';
  const targetClass = form.arm.trim()
    ? (form.arm.trim().length === 1 ? `${form.classLevel}${form.arm.trim().toUpperCase()}` : `${form.classLevel} ${form.arm.trim()}`)
    : form.classLevel;
  const sessions = [...new Set((data.terms || []).map(t => t.session).concat(['2026/2027', '2027/2028']))];
  // Primary classes: use the school's own naming ("Primary 3" or "Grade 3"); offer both if it has neither yet
  const names = (data.classes || []).map(c => c.name);
  const hasPrimary = names.some(n => /^Primary/i.test(n)), hasGrade = names.some(n => /^Grade/i.test(n));
  const primaryOpts = hasGrade && !hasPrimary ? GRADE_LEVELS : hasPrimary && !hasGrade ? PRIMARY_LEVELS : [...PRIMARY_LEVELS, ...GRADE_LEVELS];
  const classOpts = form.section === 'Primary' ? primaryOpts : CLASSES_BY_SECTION[form.section] || ['JSS 1', 'JSS 2', 'JSS 3'];

  return (
    <Modal
      open={open}
      onClose={onClose}
      maxWidth="max-w-205"
      title={draftStudent?.id ? `Complete Student Registration · ${draftStudent.id}` : 'New Student Registration Form'}
    >
      <div className="flex flex-col gap-4">
        {/* 5-step horizontal tabs */}
        <div className="flex gap-1 border-b border-[#C5CDD6] overflow-x-auto" role="tablist">
          {STEPS.map(([k, label], idx) => {
            const active = step === idx;
            const hasErr = stepHasErr(idx);
            return (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setStep(idx)}
                className={`px-3 py-2.5 border-b-[3px] -mb-px whitespace-nowrap text-[13px] flex items-center gap-1.5 transition-colors ${
                  active
                    ? 'border-b-sis-blue text-[#0B2545] font-bold'
                    : 'border-b-transparent text-[#4A5C73] font-medium hover:text-[#0B2545]'
                }`}
              >
                <span>{label}</span>
                {hasErr ? <span aria-label="has errors" className="w-2 h-2 rounded-full bg-[#DC2626]" /> : null}
              </button>
            );
          })}
        </div>

        {Object.keys(errs).length ? (
          <AlertBox kind="bad" title="Please complete the highlighted required fields">
            Review the marked tabs before registering the student.
          </AlertBox>
        ) : null}

        {/* Step 1: Student Biodata */}
        {step === 0 ? (
          <div className="flex flex-col gap-4">
            <div className="flex items-start gap-4 flex-wrap p-3.5 rounded-xl bg-sis-bg border border-sis-border">
              {form.photo ? (
                <img
                  src={form.photo}
                  alt="Student"
                  className="w-24 h-28 rounded-lg object-cover border border-sis-border flex-none"
                />
              ) : (
                <div className="w-24 h-28 rounded-lg bg-sis-tint text-[#0B2545] text-[12px] font-semibold flex items-center justify-center text-center p-2 flex-none">
                  No photo
                </div>
              )}
              <div className="flex-1 min-w-55 flex flex-col gap-1.5">
                <label htmlFor="stu-photo" className="text-[12px] font-semibold text-[#4A5C73]">
                  Student Photograph <span className="text-[#B91C1C]">*</span> (Required by school policy)
                </label>
                <input
                  id="stu-photo"
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoUpload}
                  className="text-[13px] file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-[#C5CDD6] file:bg-white file:text-[13px] file:font-semibold"
                />
                <span className="text-[12px] text-[#4A5C73]">
                  Also serves as the Passport Photograph document. Resized automatically.
                </span>
                {errs.ph ? <span className="text-[12px] text-[#B91C1C] font-medium">{errs.ph}</span> : null}
              </div>
            </div>

            <div className="grid grid-cols-3 max-sm:grid-cols-1 gap-4">
              <Field label="First Name *" id="reg-fn" error={errs.fn}>
                <input id="reg-fn" className={inputCls(errs.fn)} value={form.firstName} onChange={e => setForm(f => ({ ...f, firstName: e.target.value }))} />
              </Field>
              <Field label="Middle Name (Optional)" id="reg-mn">
                <input id="reg-mn" className={inputCls(false)} value={form.middleName} onChange={e => setForm(f => ({ ...f, middleName: e.target.value }))} />
              </Field>
              <Field label="Surname *" id="reg-ln" error={errs.ln}>
                <input id="reg-ln" className={inputCls(errs.ln)} value={form.surname} onChange={e => setForm(f => ({ ...f, surname: e.target.value }))} />
              </Field>
            </div>

            <div className="grid grid-cols-3 max-sm:grid-cols-1 gap-4">
              <Field label="Gender *" id="reg-gd" error={errs.gd}>
                <select id="reg-gd" className={inputCls(errs.gd)} value={form.gender} onChange={e => setForm(f => ({ ...f, gender: e.target.value }))}>
                  <option value="">Select gender</option>
                  <option value="Female">Female</option>
                  <option value="Male">Male</option>
                </select>
              </Field>
              <Field label="Date of Birth *" id="reg-dob" error={errs.dob}>
                <input id="reg-dob" type="date" className={inputCls(errs.dob)} value={form.dob} onChange={e => setForm(f => ({ ...f, dob: e.target.value }))} />
              </Field>
              <Field label="Nationality *" id="reg-nat" error={errs.nat}>
                <input id="reg-nat" className={inputCls(errs.nat)} value={form.nationality} onChange={e => setForm(f => ({ ...f, nationality: e.target.value }))} />
              </Field>
            </div>

            <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-4">
              <Field label="State of Origin *" id="reg-state" error={errs.st}>
                <input id="reg-state" className={inputCls(errs.st)} value={form.stateOrigin} onChange={e => setForm(f => ({ ...f, stateOrigin: e.target.value }))} />
              </Field>
              <Field label="LGA *" id="reg-lga" error={errs.lga}>
                <input id="reg-lga" className={inputCls(errs.lga)} value={form.lga} onChange={e => setForm(f => ({ ...f, lga: e.target.value }))} />
              </Field>
            </div>

            <Field label="Residential Address *" id="reg-addr" error={errs.addr}>
              <input id="reg-addr" className={inputCls(errs.addr)} value={form.address} onChange={e => setForm(f => ({ ...f, address: e.target.value }))} />
            </Field>
          </div>
        ) : null}

        {/* Step 2: Admission Details */}
        {step === 1 ? (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-4">
              <Field label="Admission Number (Auto-generated)" id="reg-adm">
                <input id="reg-adm" className={inputCls(false)} disabled value={draftStudent?.id || 'Auto-generated upon registration'} />
              </Field>
              <Field label="Admission Status (System-managed)" id="reg-astat">
                <div className="h-11.5 flex items-center">
                  <Chip label={draftStudent?.status === 'Draft' ? 'Draft' : 'Draft'} kindOverride="Draft" />
                  <span className="text-[12px] text-[#4A5C73] ml-2">Becomes Active once registered</span>
                </div>
              </Field>
            </div>

            <div className="grid grid-cols-3 max-sm:grid-cols-1 gap-4">
              <Field label="Admission Type *" id="reg-atype" error={errs.atype}>
                <select id="reg-atype" className={inputCls(errs.atype)} value={form.admissionType} onChange={e => setForm(f => ({ ...f, admissionType: e.target.value }))}>
                  <option value="New">New</option>
                  <option value="Transfer">Transfer</option>
                  <option value="Returning">Returning</option>
                </select>
              </Field>
              <Field label="Admission Date *" id="reg-adate" error={errs.adate}>
                <input id="reg-adate" type="date" className={inputCls(errs.adate)} value={form.admissionDate} onChange={e => setForm(f => ({ ...f, admissionDate: e.target.value }))} />
              </Field>
              <Field label="Boarding Status *" id="reg-brd" error={errs.brd}>
                <select id="reg-brd" className={inputCls(errs.brd)} value={form.boarding} onChange={e => setForm(f => ({ ...f, boarding: e.target.value }))}>
                  <option value="Day">Day</option>
                  <option value="Boarding">Boarding</option>
                </select>
              </Field>
            </div>

            <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-4">
              <Field label="Academic Session *" id="reg-asess" error={errs.asess}>
                <select id="reg-asess" className={inputCls(errs.asess)} value={form.session} onChange={e => setForm(f => ({ ...f, session: e.target.value }))}>
                  {sessions.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </Field>
              <Field label="Admission Term *" id="reg-aterm" error={errs.aterm}>
                <select id="reg-aterm" className={inputCls(errs.aterm)} value={form.term} onChange={e => setForm(f => ({ ...f, term: e.target.value }))}>
                  {['Term 1', 'Term 2', 'Term 3'].map(t => <option key={t} value={t}>{t}</option>)}
                </select>
              </Field>
            </div>

            <div className="grid grid-cols-3 max-sm:grid-cols-1 gap-4">
              <Field label="School Section *" id="reg-asec" error={errs.asec}>
                <select
                  id="reg-asec"
                  className={inputCls(errs.asec)}
                  value={form.section}
                  onChange={e => {
                    const nextSec = e.target.value;
                    const nextClasses = nextSec === 'Primary' ? primaryOpts : CLASSES_BY_SECTION[nextSec] || ['JSS 1'];
                    setForm(f => ({ ...f, section: nextSec, classLevel: nextClasses[0] }));
                  }}
                >
                  <option value="Early Childhood">Early Childhood</option>
                  <option value="Primary">Primary / Grade</option>
                  <option value="Junior Secondary">Junior Secondary</option>
                  <option value="Senior Secondary">Senior Secondary</option>
                </select>
              </Field>
              <Field label="Class *" id="reg-acls" error={errs.acls}>
                <select id="reg-acls" className={inputCls(errs.acls)} value={form.classLevel} onChange={e => setForm(f => ({ ...f, classLevel: e.target.value }))}>
                  {classOpts.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </Field>
              <Field label="Class Arm (optional)" id="reg-aarm" error={errs.aarm}>
                <input
                  id="reg-aarm"
                  placeholder="e.g. A, B, Gold. Leave empty if none"
                  className={inputCls(errs.aarm)}
                  value={form.arm}
                  onChange={e => setForm(f => ({ ...f, arm: e.target.value }))}
                />
              </Field>
            </div>

            <Field label="Previous School (optional)" id="reg-psch" error={errs.psch}>
              <input id="reg-psch" className={inputCls(errs.psch)} value={form.prevSchool} onChange={e => setForm(f => ({ ...f, prevSchool: e.target.value }))} />
            </Field>
          </div>
        ) : null}

        {/* Step 3: Parent & Guardian */}
        {step === 2 ? (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-4">
              <Field label="Parent/Guardian Full Name *" id="reg-gn" error={errs.gn}>
                <input id="reg-gn" className={inputCls(errs.gn)} value={form.guardian.name} onChange={e => setG('name', e.target.value)} />
              </Field>
              <Field label="Relationship to Student *" id="reg-grel" error={errs.grel}>
                <select id="reg-grel" className={inputCls(errs.grel)} value={form.guardian.rel} onChange={e => setG('rel', e.target.value)}>
                  {['Parent', 'Mother', 'Father', 'Guardian', 'Relative'].map(r => <option key={r} value={r}>{r}</option>)}
                </select>
              </Field>
            </div>

            <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-4">
              <Field label="Phone Number *" id="reg-gp" error={errs.gp}>
                <input id="reg-gp" type="tel" placeholder="0803 123 4567" className={inputCls(errs.gp)} value={form.guardian.phone} onChange={e => setG('phone', e.target.value)} />
              </Field>
              <Field label="Alternative Phone Number (Optional)" id="reg-gap" error={errs.gap}>
                <input id="reg-gap" type="tel" placeholder="0803 123 4567" className={inputCls(errs.gap)} value={form.guardian.altPhone} onChange={e => setG('altPhone', e.target.value)} />
              </Field>
            </div>

            <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-4">
              <Field label="Email Address *" id="reg-ge" error={errs.ge}>
                <input id="reg-ge" type="email" className={inputCls(errs.ge)} value={form.guardian.email} onChange={e => setG('email', e.target.value)} />
              </Field>
              <Field label="Occupation *" id="reg-gocc" error={errs.gocc}>
                <input id="reg-gocc" className={inputCls(errs.gocc)} value={form.guardian.occupation} onChange={e => setG('occupation', e.target.value)} />
              </Field>
            </div>

            <Field label="Residential Address *" id="reg-gaddr" error={errs.gaddr}>
              <div className="flex gap-2">
                <input id="reg-gaddr" className={`${inputCls(errs.gaddr)} flex-1`} value={form.guardian.address} onChange={e => setG('address', e.target.value)} />
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setG('address', form.address)}
                  disabled={!form.address}
                >
                  Same as student
                </Button>
              </div>
            </Field>

            <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-4 pt-2 border-t border-sis-border">
              <Field label="Emergency Contact Name *" id="reg-emgn" error={errs.emgn}>
                <input id="reg-emgn" className={inputCls(errs.emgn)} value={form.guardian.emergName} onChange={e => setG('emergName', e.target.value)} />
              </Field>
              <Field label="Emergency Contact Phone *" id="reg-emgp" error={errs.emgp}>
                <input id="reg-emgp" type="tel" placeholder="0803 123 4567" className={inputCls(errs.emgp)} value={form.guardian.emergPhone} onChange={e => setG('emergPhone', e.target.value)} />
              </Field>
            </div>
          </div>
        ) : null}

        {/* Step 4: Medical & Documents */}
        {step === 3 ? (
          <div className="flex flex-col gap-5">
            <div>
              <h3 className="text-[15px] font-semibold mb-3">Medical Information (All fields required)</h3>
              <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-4">
                <Field label="Blood Group *" id="reg-bg" error={errs.mbg}>
                  <select id="reg-bg" className={inputCls(errs.mbg)} value={form.medical.bloodGroup} onChange={e => setMed('bloodGroup', e.target.value)}>
                    <option value="">Select blood group</option>
                    {['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'].map(b => <option key={b} value={b}>{b}</option>)}
                  </select>
                </Field>
                <Field label="Genotype *" id="reg-geno" error={errs.mgeno}>
                  <select id="reg-geno" className={inputCls(errs.mgeno)} value={form.medical.genotype} onChange={e => setMed('genotype', e.target.value)}>
                    <option value="">Select genotype</option>
                    {['AA', 'AS', 'AC', 'SS', 'SC'].map(g => <option key={g} value={g}>{g}</option>)}
                  </select>
                </Field>
              </div>
              <div className="grid grid-cols-1 gap-3 mt-3">
                <Field label="Known Allergies *" id="reg-alg" error={errs.malg}>
                  <input id="reg-alg" className={inputCls(errs.malg)} placeholder="e.g. Peanuts, or None" value={form.medical.allergies} onChange={e => setMed('allergies', e.target.value)} />
                </Field>
                <Field label="Medical Conditions *" id="reg-cond" error={errs.mcond}>
                  <input id="reg-cond" className={inputCls(errs.mcond)} placeholder="e.g. Asthma, or None" value={form.medical.conditions} onChange={e => setMed('conditions', e.target.value)} />
                </Field>
                <Field label="Special Medical Needs *" id="reg-spneed" error={errs.mspn}>
                  <input id="reg-spneed" className={inputCls(errs.mspn)} placeholder="Any regular medication/support, or None" value={form.medical.specialNeeds} onChange={e => setMed('specialNeeds', e.target.value)} />
                </Field>
              </div>
            </div>

            <div className="pt-3 border-t border-sis-border">
              <h3 className="text-[15px] font-semibold mb-3">Required Documents</h3>
              <div className="flex flex-col gap-3">
                <DocumentRow
                  id="doc-pass"
                  label="Passport Photograph * (Required by school policy)"
                  value={form.documents.passport || (form.photo ? 'Uploaded with Student Photograph' : '')}
                  error={errs.doc_pass}
                  accept="image/*"
                  onFile={name => setDoc('passport', name)}
                  onClear={() => setDoc('passport', '')}
                />
                <DocumentRow
                  id="doc-birth"
                  label={`Birth Certificate ${requireBirthCert ? '* (Required by school policy)' : '(Optional per school policy)'}`}
                  value={form.documents.birthCert}
                  error={errs.doc_birth}
                  accept=".pdf,image/*"
                  onFile={name => setDoc('birthCert', name)}
                  onClear={() => setDoc('birthCert', '')}
                />
                {form.admissionType === 'Transfer' ? (
                  <>
                    <DocumentRow
                      id="doc-prev"
                      label="Previous School Result * (Transfer students)"
                      value={form.documents.prevResult}
                      error={errs.doc_prev}
                      accept=".pdf,image/*"
                      onFile={name => setDoc('prevResult', name)}
                      onClear={() => setDoc('prevResult', '')}
                    />
                    <DocumentRow
                      id="doc-trans"
                      label="Transfer Certificate * (Transfer students)"
                      value={form.documents.transferCert}
                      error={errs.doc_trans}
                      accept=".pdf,image/*"
                      onFile={name => setDoc('transferCert', name)}
                      onClear={() => setDoc('transferCert', '')}
                    />
                  </>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}

        {/* Step 5: Review & Submit */}
        {step === 4 ? (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 max-sm:grid-cols-1 gap-3">
              <SummaryCard title="Student Biodata" onEdit={() => setStep(0)}>
                <div className="flex gap-3 items-center mb-2">
                  {form.photo ? (
                    <img src={form.photo} alt={fullName} className="w-12 h-14 rounded object-cover border border-sis-border flex-none" />
                  ) : null}
                  <div>
                    <strong className="block">{fullName}</strong>
                    <span className="text-[12px] text-[#4A5C73]">{form.gender || '—'} · DOB {form.dob || '—'}</span>
                  </div>
                </div>
                <div className="text-[12px] text-[#4A5C73]">
                  {form.nationality}{form.stateOrigin ? ` · ${form.stateOrigin}` : ''}{form.lga ? ` (${form.lga})` : ''}
                </div>
                <div className="text-[12px] text-[#4A5C73]">{form.address || '—'}</div>
              </SummaryCard>

              <SummaryCard title="Admission Details" onEdit={() => setStep(1)}>
                <div className="text-[13px]"><strong>{targetClass}</strong> ({form.section}) · {form.boarding}</div>
                <div className="text-[12px] text-[#4A5C73]">{form.session} · {form.term}</div>
                <div className="text-[12px] text-[#4A5C73]">Type: {form.admissionType} · Date: {form.admissionDate}</div>
                {form.prevSchool ? <div className="text-[12px] text-[#4A5C73]">Previous school: {form.prevSchool}</div> : null}
              </SummaryCard>

              <SummaryCard title="Parent & Guardian" onEdit={() => setStep(2)}>
                <div className="text-[13px]"><strong>{form.guardian.name || '—'}</strong> ({form.guardian.rel})</div>
                <div className="text-[12px] text-[#4A5C73]">{form.guardian.phone || '—'} · {form.guardian.email || '—'}</div>
                <div className="text-[12px] text-[#4A5C73]">Emergency: {form.guardian.emergName || '—'} ({form.guardian.emergPhone || '—'})</div>
              </SummaryCard>

              <SummaryCard title="Medical & Documents" onEdit={() => setStep(3)}>
                <div className="text-[12px] text-[#4A5C73]">
                  Blood: {form.medical.bloodGroup || '—'} · Genotype: {form.medical.genotype || '—'}
                </div>
                <div className="text-[12px] text-[#4A5C73]">
                  Passport: {form.documents.passport || (form.photo ? 'Attached' : 'Missing')} · Birth cert: {form.documents.birthCert || 'Not attached'}
                </div>
                {form.admissionType === 'Transfer' ? (
                  <div className="text-[12px] text-[#4A5C73]">
                    Prev result: {form.documents.prevResult || 'Missing'} · Transfer cert: {form.documents.transferCert || 'Missing'}
                  </div>
                ) : null}
              </SummaryCard>
            </div>

            <div className="p-4 rounded-xl bg-sis-bg border border-sis-border flex flex-col gap-3">
              <strong className="text-[14px]">Registration Confirmation &amp; Parent/Guardian Declaration</strong>
              <label className="flex gap-2 items-start cursor-pointer">
                <input type="checkbox" checked={form.confirmation.accurate} onChange={e => setConf('accurate', e.target.checked)} className="mt-1" />
                <span>I confirm that all information supplied in this registration is accurate and complete.</span>
              </label>
              {errs.conf_acc ? <span className="text-[12px] text-[#B91C1C] font-medium">{errs.conf_acc}</span> : null}

              <label className="flex gap-2 items-start cursor-pointer">
                <input type="checkbox" checked={form.confirmation.rules} onChange={e => setConf('rules', e.target.checked)} className="mt-1" />
                <span>I agree to the school&apos;s rules, regulations, and code of conduct.</span>
              </label>
              {errs.conf_rules ? <span className="text-[12px] text-[#B91C1C] font-medium">{errs.conf_rules}</span> : null}

              <label className="flex gap-2 items-start cursor-pointer">
                <input type="checkbox" checked={form.confirmation.dataConsent} onChange={e => setConf('dataConsent', e.target.checked)} className="mt-1" />
                <span>I consent to applicable student data processing for attendance, results, and school communications.</span>
              </label>
              {errs.conf_data ? <span className="text-[12px] text-[#B91C1C] font-medium">{errs.conf_data}</span> : null}

              <Field label="Parent/Guardian Name (Confirmation) *" id="reg-conf-name" error={errs.conf_name}>
                <div className="flex gap-2">
                  <input
                    id="reg-conf-name"
                    className={`${inputCls(errs.conf_name)} flex-1`}
                    value={form.confirmation.signerName}
                    onChange={e => setConf('signerName', e.target.value)}
                  />
                  {form.guardian.name ? (
                    <Button variant="secondary" size="sm" onClick={() => setConf('signerName', form.guardian.name)}>
                      Use guardian name
                    </Button>
                  ) : null}
                </div>
              </Field>
            </div>
          </div>
        ) : null}

        {/* Footer actions */}
        <div className="flex justify-between items-center flex-wrap gap-3 pt-3 border-t border-sis-border">
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" disabled={step === 0 || busy} onClick={() => setStep(s => s - 1)}>
              Previous
            </Button>
            {step < STEPS.length - 1 ? (
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => setStep(s => s + 1)}>
                Next
              </Button>
            ) : null}
          </div>

          <div className="flex gap-2 flex-wrap">
            <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button variant="secondary" size="sm" onClick={() => submitRegistration(true)} disabled={busy}>
              Save as Draft
            </Button>
            {step < 4 ? (
              <Button variant="secondary" size="sm" onClick={() => setStep(4)} disabled={busy}>
                Preview Details
              </Button>
            ) : null}
            <Button size="sm" onClick={() => submitRegistration(false)} disabled={busy}>
              {busy ? 'Registering…' : 'Register Student'}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function DocumentRow({ id, label, value, error, accept, onFile, onClear }) {
  return (
    <div className="flex justify-between items-center gap-3 flex-wrap p-3 rounded-lg border border-sis-border bg-white">
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className="block text-[13px] font-semibold">{label}</label>
        <div className="text-[12px] text-[#4A5C73]">{value || 'No file attached'}</div>
        {error ? <span className="text-[12px] text-[#B91C1C] font-medium">{error}</span> : null}
      </div>
      <div className="flex items-center gap-2">
        <input
          id={id}
          type="file"
          accept={accept}
          onChange={e => {
            const f = e.target.files?.[0];
            if (f) onFile(f.name);
          }}
          className="text-[12px] max-w-50 file:mr-2 file:py-1 file:px-2.5 file:rounded-md file:border file:border-[#C5CDD6] file:bg-white file:text-[12px] file:font-semibold"
        />
        {value ? <Button variant="dangerSoft" size="sm" onClick={onClear}>Clear</Button> : null}
      </div>
    </div>
  );
}

function SummaryCard({ title, onEdit, children }) {
  return (
    <div className="p-3.5 rounded-xl border border-sis-border bg-white flex flex-col gap-1.5">
      <div className="flex justify-between items-center gap-2">
        <strong className="text-[13px] text-[#0B2545]">{title}</strong>
        <button type="button" onClick={onEdit} className="text-[12px] text-sis-azure hover:text-sis-azure-hover underline">
          Edit
        </button>
      </div>
      {children}
    </div>
  );
}

export function RegistrationConfirmationModal({ confirmation, schoolName, onClose, onOpenProfile }) {
  if (!confirmation) return null;
  return (
    <Modal open={!!confirmation} onClose={onClose} maxWidth="max-w-140" title="Registration Confirmation">
      <AlertBox kind="ok" title="Student registered successfully">
        {confirmation.name} has been assigned admission number <strong>{confirmation.id}</strong>.
      </AlertBox>
      <DefinitionList
        items={[
          ['School', schoolName],
          ['Admission Number', confirmation.id],
          ['Student Name', confirmation.name],
          ['Class & Arm', `${confirmation.cls} (${confirmation.section})`],
          ['Session & Term', `${confirmation.session} · ${confirmation.term}`],
          ['Admission Type', `${confirmation.admissionType} · ${confirmation.boarding}`],
          ['Admission Date', fmtDay(confirmation.admissionDate)],
          ['Parent / Guardian', `${confirmation.guardianName} (${confirmation.guardianPhone})`],
          ['Registered At', fmtStamp(confirmation.registeredAt)]
        ]}
      />
      <div className="p-3 rounded-lg bg-sis-bg border border-sis-border text-[12px] text-[#4A5C73]">
        Profile created, assigned to {confirmation.cls}, linked to guardian, enrolled for {confirmation.term}, added to the class attendance register, and enabled for examination and result processing.
      </div>
      <div className="flex justify-end gap-2 flex-wrap no-print">
        <Button variant="secondary" onClick={() => window.print()}>Print Confirmation</Button>
        <Button variant="secondary" onClick={onClose}>Close</Button>
        <Button onClick={() => onOpenProfile(confirmation.id)}>Open Profile</Button>
      </div>
    </Modal>
  );
}
