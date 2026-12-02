import React, { useEffect } from 'react';
import { SisTile } from '../components/SisLogo';

/*
 * Public Privacy Policy (/privacy) and Terms of Service (/terms).
 * Shown without signing in. Keep the facts here in step with how SIS actually works
 * (prices, trial, billing, providers, retention) whenever those change.
 */

const COMPANY = 'SIS Portal by Tech Bridge Academy';
const EMAIL = 'hello@sisportal.com.ng';
const PLACE = 'Lagos, Nigeria';
const UPDATED = '2 December 2026';

const PRIVACY = [
  ['Who we are', [
    `SIS is a school information system run by ${COMPANY} ("SIS", "we", "us"), based in ${PLACE}. Schools use SIS to manage students, attendance, results, ID cards, safe pick-up, computer-based tests (CBT), messages to parents and their SIS subscription.`,
    `Questions about this policy or your data: ${EMAIL}.`
  ]],
  ['Our role: the school decides, we process', [
    'For information about students, parents, guardians, pick-up persons and school staff, the school is the data controller. It decides what to collect and why. SIS processes that information on the school\'s behalf and only to provide the service.',
    'For information about school administrators who sign up, about billing and payments, and about support conversations with us, SIS is the data controller.',
    'If you are a parent, guardian or student, please contact your school first about your information. We will help the school answer you.'
  ]],
  ['What information SIS holds', [
    'School details: name, address, logo, terms and classes, subjects and settings.',
    'Staff accounts: name, email address, phone number, role and sign-in history. If you choose "Continue with Google", we receive your name and email address from Google.',
    'Students: name, photo, admission number, class, date of birth and other details the school records, attendance and gate scans, scores, results and report-card comments, CBT answers, and ID-card information.',
    'Parents and guardians: name, phone number, email address and relationship to the student.',
    'Safe pick-up: names, phone numbers and photos of people allowed to collect a child, and a record of each pick-up.',
    'Billing: invoices, plan, number of students billed, payment records and any bank transfer receipts a school uploads. We do not see or store full card numbers; card payments are handled by Paystack.',
    'Support and records: messages you send us, and an activity log of important actions (for example who changed a setting) used for security and to resolve disputes.'
  ]],
  ['How we use it', [
    'To run SIS for the school: attendance and gate scanning, results and report cards, ID cards, safe pick-up, CBT and alerts to parents (for example arrival, late, absence and pick-up messages).',
    'To create and secure accounts, including sign-in with email or Google.',
    'To bill schools, confirm payments and send invoices, receipts and reminders.',
    'To give support, keep SIS secure, prevent misuse and fix problems.',
    'We do not sell personal information, and we do not use it for advertising.'
  ]],
  ['Legal basis', [
    'We process information to perform our contract with the school, to meet legal obligations, and for legitimate interests such as security and fraud prevention, in line with the Nigeria Data Protection Act 2023.',
    'Schools are responsible for having a lawful basis (for example consent from parents or guardians where required) for the student, parent and staff information they put into SIS.'
  ]],
  ['Who we share it with', [
    'We share information only with service providers that help us run SIS, and only what they need:',
    '• Railway: hosting of the SIS servers and database.',
    '• Brevo: sending emails (invoices, receipts, alerts and sign-in links).',
    '• A licensed SMS provider: sending text-message alerts to parents.',
    '• Paystack: card payments, when a school chooses to pay by card.',
    '• Google: only if you choose "Continue with Google" to sign in.',
    'We may also share information if the law requires it, or to protect the safety of a child or the security of SIS.'
  ]],
  ['Where the information is stored', [
    'SIS is hosted on Railway servers in the United States, and some providers process data outside Nigeria. We use reputable providers that protect data with security measures comparable to those required in Nigeria, as allowed by the Nigeria Data Protection Act 2023.'
  ]],
  ['How we protect it', [
    'Connections to SIS are encrypted (HTTPS). Passwords are stored only as secure hashes. Each user sees only what their role allows, and each school can see only its own data. Payment receipts can be opened only by that school\'s administrators and SIS staff. We keep nightly backups and record important actions in an activity log.',
    'No system is perfectly secure. If a data breach affects your information, we will tell the affected school, and the Nigeria Data Protection Commission where required, without undue delay.'
  ]],
  ['How long we keep it', [
    'While a school uses SIS, we keep its information so the school can use it, including past terms and results.',
    'A school can download all its data at any time (Settings → Data → Export all data). When a school stops using SIS, it can ask us for a copy within 90 days. After that, we delete the school\'s data.',
    'Backups are kept for up to 3 months and are then overwritten. Some billing records may be kept longer where the law requires it.'
  ]],
  ['Your rights', [
    'Under the Nigeria Data Protection Act 2023 you can ask to access, correct or delete your information, object to or restrict some processing, and receive a copy of your data. Students, parents and staff should usually ask their school; you can also write to us at ' + EMAIL + '.',
    'If you are not satisfied with our answer, you can complain to the Nigeria Data Protection Commission (NDPC).'
  ]],
  ['Children', [
    'SIS holds information about children because schools put it there to run the school. Students only see their own information. We do not market to children and we do not use their information for any purpose other than providing SIS to their school.'
  ]],
  ['Cookies', [
    'SIS uses one essential cookie to keep you signed in. During a CBT exam, the browser may save answers on the device so they are not lost if the connection drops. We do not use advertising or tracking cookies.'
  ]],
  ['Changes to this policy', [
    'If we make important changes, we will tell schools by email or in SIS at least 30 days before they take effect. The date at the top shows when this policy was last updated.'
  ]],
  ['Contact', [`${COMPANY}, ${PLACE}. Email: ${EMAIL}.`]]
];

const TERMS = [
  ['About these terms', [
    `These terms are an agreement between ${COMPANY} ("SIS", "we", "us") and the school that creates an SIS account ("the school", "you"). By creating an account or using SIS, the school agrees to these terms. The person who signs up confirms that they are allowed to accept them for the school.`
  ]],
  ['The service', [
    'SIS is an online school information system: students and classes, attendance and gate scanning, results and report cards, ID cards, safe pick-up, CBT, messages to parents and billing. Which features a school can use depends on its plan (Basic, Standard or Premium).',
    'We keep improving SIS and may add, change or remove features. We will not remove a core feature of a paid plan in the middle of a term the school has paid for.'
  ]],
  ['Accounts and security', [
    'The school chooses who gets an account and is responsible for what happens under its accounts. Keep passwords private and remove access for people who leave the school. Tell us at once at ' + EMAIL + ' if you think an account has been misused.'
  ]],
  ['School data and responsibilities', [
    'The school owns the information it puts into SIS. We use it only to provide SIS, as described in our Privacy Policy.',
    'The school is responsible for having the right to put student, parent and staff information into SIS, including any consent required under the Nigeria Data Protection Act 2023, and for keeping that information accurate.',
    'The school can download all its data at any time.'
  ]],
  ['Acceptable use', [
    'Do not use SIS to break the law, to send spam or unrelated messages to parents, to upload harmful files, to try to reach another school\'s data, or to interfere with SIS or its security. We may suspend accounts that do.'
  ]],
  ['Free trial', [
    'New schools get a free trial (currently 30 days). When the trial ends, access for teachers, students and gate scanners stops until the school chooses a plan and its payment is confirmed. School administrators can still sign in to Billing and Support. Data is kept.'
  ]],
  ['Plans and prices', [
    'Prices are per active student, per term: Basic ₦900, Standard ₦2,000 and Premium ₦2,500. Schools with many students get volume discounts (currently 5% from 500 students, 10% from 1,000 and 15% from 2,000), and schools that pay for the whole session at once save 10%.',
    'We may change prices with at least 30 days\' notice. A change applies from the next invoice, not to an invoice already issued.'
  ]],
  ['Invoices and payment', [
    'An invoice is made when a school moves to a new term (or when it first chooses a plan after the trial). It is based on the school\'s active students and plan. Students added after an invoice are added to the next one.',
    'Invoices are due within the time shown on the invoice (currently 14 days). Schools pay by bank transfer to the account shown in SIS and upload the transfer receipt, which we check before confirming, or by card through Paystack when available.',
    'If an invoice is not paid by the end of the grace period shown in SIS (currently 7 days after the due date), we may pause access for teachers, students and gate scanners until it is paid. Administrators can still reach Billing and Support, and no data is deleted.'
  ]],
  ['Changing plans', [
    'Upgrading: the school pays the difference between its current plan and the new plan for each student (for example ₦500 per student from Standard to Premium) for the current term, and for later terms it has already paid for. The new plan starts when the payment is confirmed.',
    'Moving to a cheaper plan applies straight away; the lower price applies from the next invoice. Features not included in the cheaper plan stop working, but the data is kept.'
  ]],
  ['Refunds', [
    'Fees for a term that has started are not refundable, including when a school moves to a cheaper plan or stops using SIS during the term. If we charged a school by mistake, we will correct or refund the error.'
  ]],
  ['Text messages', [
    'SMS alerts to parents for attendance and safety (arrival, late, absence and pick-up) are included in the plan price, within fair use. Message delivery depends on mobile networks, and we cannot guarantee that every message arrives.'
  ]],
  ['Suspension and ending the service', [
    'A school can stop using SIS at any time. We may suspend or close an account for unpaid invoices or a serious breach of these terms, and will tell the school why. During a suspension, school administrators can still sign in to Billing and Support.',
    'When a school leaves, it can download its data, or ask us for a copy within 90 days. After that, we delete the school\'s data, as described in the Privacy Policy.'
  ]],
  ['Availability', [
    'We work to keep SIS available and secure, and take nightly backups. SIS may sometimes be unavailable for maintenance or because of problems outside our control, such as hosting, internet or mobile network outages. SIS is provided "as is" and we do not promise it will be error-free or always available.'
  ]],
  ['Limits on our liability', [
    'To the extent the law allows, we are not liable for indirect losses (such as lost profits or lost opportunities), and our total liability for any claim is limited to the fees the school paid us in the 3 months before the claim. Nothing in these terms limits liability that cannot be limited by law.'
  ]],
  ['Changes to these terms', [
    'We may update these terms. For important changes we will give at least 30 days\' notice by email or in SIS. Continuing to use SIS after a change takes effect means the school accepts it.'
  ]],
  ['Law and disputes', [
    'These terms are governed by the laws of the Federal Republic of Nigeria. We will first try to settle any dispute by talking with the school. If that fails, the courts of Lagos State, Nigeria will decide.'
  ]],
  ['Contact', [`${COMPANY}, ${PLACE}. Email: ${EMAIL}.`]]
];

export const LEGAL_PATHS = { '/privacy': 'privacy', '/terms': 'terms' };

export function LegalPage({ page }) {
  const privacy = page === 'privacy';
  const title = privacy ? 'Privacy Policy' : 'Terms of Service';
  const sections = privacy ? PRIVACY : TERMS;
  useEffect(() => {
    document.title = `${title} · SIS`;
    window.scrollTo(0, 0);
  }, [title]);
  return (
    <div className="min-h-screen bg-[#F6F8FA] text-[#0B2545]">
      <header className="bg-white border-b border-[#E4EBF2]">
        <div className="max-w-200 mx-auto px-5 py-4 flex items-center justify-between gap-4">
          <a href="/" className="flex items-center gap-3 no-underline text-sis-navy"><SisTile size={34} tile="navy" radius={9} /><b className="text-[16px]">SIS</b></a>
          <nav className="flex gap-4 text-[14px]">
            <a href={privacy ? '/terms' : '/privacy'} className="text-[#1F6FB2] font-semibold">{privacy ? 'Terms of Service' : 'Privacy Policy'}</a>
            <a href="/" className="text-[#4A5C73]">Back to SIS</a>
          </nav>
        </div>
      </header>
      <main className="max-w-200 mx-auto px-5 py-8 max-sm:py-6">
        <h1 className="text-[32px] max-sm:text-[26px] font-extrabold leading-tight">{title}</h1>
        <p className="text-[14px] text-[#4A5C73] mt-2">{COMPANY} · Last updated {UPDATED}</p>
        <nav aria-label="Contents" className="mt-6 bg-white border border-[#E4EBF2] rounded-xl p-4">
          <b className="text-[13px] uppercase tracking-[0.08em] text-[#4A5C73]">Contents</b>
          <ol className="mt-2 grid grid-cols-2 max-sm:grid-cols-1 gap-x-6 gap-y-1 text-[14px] list-decimal pl-5">
            {sections.map(([h], i) => <li key={h}><a href={`#s${i + 1}`} className="text-[#1F6FB2]">{h}</a></li>)}
          </ol>
        </nav>
        {sections.map(([h, paras], i) => (
          <section key={h} id={`s${i + 1}`} className="mt-7 scroll-mt-4">
            <h2 className="text-[20px] font-bold">{i + 1}. {h}</h2>
            {paras.map(t => <p key={t} className={`text-[15px] leading-7 mt-2 ${t.startsWith('•') ? 'pl-4' : ''}`}>{t}</p>)}
          </section>
        ))}
        <p className="text-[13px] text-[#4A5C73] mt-10 border-t border-[#E4EBF2] pt-4">
          Questions? Email <a href={`mailto:${EMAIL}`} className="text-[#1F6FB2]">{EMAIL}</a>.
        </p>
      </main>
    </div>
  );
}
