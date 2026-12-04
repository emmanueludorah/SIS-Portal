# SIS — School Information System

Full-stack School Information System web application built with **React.js**, **Tailwind CSS**, **JavaScript**, and a **Node.js + SQLite** backend (`node:http` and `node:sqlite`, zero database dependencies).

## Requirements

- **Node.js 22.13+** (tested on Node 24)

## Build & Run

```bash
npm install
npm run build
npm start
```

Then open [http://localhost:5173](http://localhost:5173) in your browser.

`npm start` runs the server in **production-safe mode**. To try the app locally with the demo accounts, invitation links and simulated Google sign-in, use **dev mode** instead:

```bash
npm run build
npm run demo        # same as npm start, with dev mode ON
```

> **Never use dev mode on a live server.** In dev mode, password-reset and invitation links are shown on screen (so anyone could reset any account) and Google sign-in is simulated. Dev mode is off unless you run `npm run demo` / `npm run dev:server` or set `DEV_MODE=1`, and it is always off when `NODE_ENV=production`.

For frontend hot-reload during development (runs Vite on port `5174` with `/api` proxied to `5173`):

```bash
npm run dev:server   # terminal 1
npm run dev          # terminal 2 -> http://localhost:5174
```

On first run (locally), `data/sis.db` is created and seeded with sample data automatically. On a live server it is not: see *Deploy on Railway*.

## Deploy on Railway (live server)

SIS is one Node server that also serves the screens, with a SQLite database and uploaded photos on disk. Vercel can only host the screens, so **sign-in does not work on Vercel**. Railway runs the whole app.

1. **New project → Deploy from GitHub repo →** pick this repo. Railway finds `railway.json` and builds with the `Dockerfile`.
2. **Add a volume** to the service with mount path **`/data`**. The database (`/data/sis.db`) and photos (`/data/uploads`) live there, so they survive every redeploy.
3. **Variables:**
   - `SUPER_ADMIN_EMAIL`: your email. On first start this becomes the Super Admin.
   - `SUPER_ADMIN_PASSWORD`: 10+ characters with letters and a number. Remove it after the first successful sign-in.
   - `PUBLIC_URL`: the site address, e.g. `https://sis-production.up.railway.app` or your own domain. It's used in emailed links and makes the sign-in cookie secure.
   - Optional: `PAYSTACK_SECRET_KEY`, `GOOGLE_CLIENT_ID`, `NOTIFY_WEBHOOK_URL` (see Environment variables).
   - `NODE_ENV=production` and `SIS_DB=/data/sis.db` are already set in the Dockerfile.
4. **Settings → Networking → Generate domain** (or add your own domain), then set `PUBLIC_URL` to it.
5. Open the site and sign in with the Super Admin details. Onboard schools from **Super Admin → Schools**.

Safety on a live server (`NODE_ENV=production`):
- The demo schools and the public `demo1234` accounts are **not** created. `SEED_DEMO=1` forces them, but only use it for a public demo site with nothing real on it.
- Dev mode is always off.
- Every merge to `main` redeploys automatically. Back up the `/data` volume regularly (Railway volume backups).

## Demo accounts (password: `demo1234`)

| Role | Email | Description |
|---|---|---|
| Super Admin | `super@sis.app` | Multi-school platform overview, schools, users, billing, audit logs, health |
| School Admin | `admin@greenfield.sch` | Students, ID cards, staff, classes/subjects, results approval, CBT, attendance, Gate scanner, reports, settings |
| Teacher | `teacher@greenfield.sch` | Assigned classes & rosters, score entry, CBT creation/monitoring/marking, class attendance |
| Student | `student@greenfield.sch` | Overview, published results, live CBT exams, attendance history, profile & ID card |

## Environment variables

- `TZ` — Time zone for school times: gate windows, late cut-off, absence alerts and "today" (default `Africa/Lagos`, whatever clock the server runs on)
- `PORT` — HTTP port (default `5173`)
- `HOST` — Bind address (default `127.0.0.1`)
- `PUBLIC_URL` — Base URL used in password reset and invitation links (default `http://localhost:5173`)
- `SIS_DB` — Path to the SQLite database file (default `data/sis.db`)
- `SUPER_ADMIN_EMAIL`, `SUPER_ADMIN_PASSWORD` — On a live server (`NODE_ENV=production`) with no Super Admin yet, this account is created on start. Demo data is never created there unless `SEED_DEMO=1`.
- `NOTIFY_WEBHOOK_URL` — Optional HTTP endpoint that receives `{ channel, to, subject, body }` JSON `POST` requests for SMS/email delivery. When unset, messages are printed to the server console and reset/invite links are shown in development mode.
- `DEV_MODE` — Set to `1` to turn on dev mode (see above). Off by default.
- `NODE_ENV` — Set to `production` on live servers. This also forces dev mode off.
- `UPLOAD_DIR` — Folder for uploaded photos and logos. Default: `data/uploads` next to the database.
- `PAYSTACK_SECRET_KEY` — Optional. Your Paystack secret key (`sk_live_...` or `sk_test_...`). Adds card payments next to bank transfer. Leave it unset to take bank transfers only.
- `BREVO_API_KEY`, `EMAIL_FROM` — Send emails through Brevo (see Email). Optional: `EMAIL_FROM_NAME`, `EMAIL_REPLY_TO`.
- `GOOGLE_CLIENT_ID` — Your Google OAuth Client ID. Turns on the real "Sign in with Google" button (see below).

## Support chat: help bot and read ticks

- **Help bot:** when a School Admin starts a conversation, the SIS Help Bot replies straight away with a ready-made answer if one matches (paying invoices, invites, passwords, results, report cards, CBT, ID cards, alerts…), with a **Yes, that solved it** button. If nothing matches it says a person will reply. It never makes things up (no AI), the SIS team still gets the email and sees the message as new, and the bot steps back once a person replies. While the school types a new message, matching answers also show as **These might answer your question**. Answers live in `server/helpbot.js`; add or edit entries there.
- **Ticks:** your own messages show grey ticks when sent and blue ticks once a person on the other side has opened the conversation (the bot never counts). Open chats refresh every 15 seconds.

## Security

- **Passwords** are stored as salted scrypt hashes. 5 wrong passwords lock an account for 15 minutes (and the owner is emailed).
- **Rate limits per network (IP):** 10 wrong passwords or codes for the *same email* from one network in 15 minutes pauses sign-in for that email there; 100 wrong tries of any kind from one network pauses the whole network (someone trying many accounts). Ordinary typos across a school lab stay far below both; new school accounts (10/hour), password-reset requests (10 per 15 minutes, and at most 3 reset emails an hour per address), public links and the whole API are also limited. Limits on successful use are generous because a whole school can share one IP. Over the limit: HTTP 429 with `Retry-After`.
- **Two-step verification** (School Admins and Super Admins): **Account security → Turn on two-step verification**, scan the QR code with an authenticator app (Google Authenticator, Microsoft Authenticator, Authy…), and save the 8 recovery codes. Sign-in then needs a 6-digit code; codes can't be reused. Turning it on signs out other devices. The Super Admin overview shows a reminder until it's on.
- **Unlocking:** a locked account shows **Locked**. School Admins can **Unlock** their staff (Staff page) and student portal logins (student profile); the Super Admin can unlock anyone (Users & roles) and **Reset two-step** for someone who lost their phone and recovery codes. The person is emailed.
- **Super Admin sign-in alerts:** every Super Admin sign-in is emailed to that Super Admin (time, device, IP).
- **Headers:** strict Content-Security-Policy, no framing, HSTS on the live site, camera allowed only for this site (gate scanner).
- Sessions: HttpOnly, SameSite, Secure cookie; 30 minutes idle, 12 hours at most. Cross-site form posts are refused.
- On Railway the visitor's IP is read from the proxy headers automatically; elsewhere set `TRUST_PROXY=1` when behind a proxy.

## Privacy Policy and Terms

Public pages at `/privacy` and `/terms` (no sign-in needed), linked from the site footer and the sign-up checkboxes. The text lives in `src/views/LegalPage.jsx`; keep it in step with prices, the trial, billing rules, providers and data retention when those change. Use `https://YOUR-DOMAIN/privacy` as the privacy policy URL in Google Cloud (Google Auth Platform → Branding).

## Email (Brevo)

SIS sends emails for payments, receipts, invoices, plan changes and parent alerts. Without an email service they're only printed in the server log. To send real emails with [Brevo](https://www.brevo.com) (free plan: 300 emails a day):

1. Create a Brevo account. Under **Senders, domains & dedicated IPs → Senders**, add the address you want to send from and click the link Brevo emails you to confirm it.
2. Under **SMTP & API → API keys**, create an API key.
3. In Railway → **SIS-Portal → Variables**, add:
   - `BREVO_API_KEY` — the API key (keep it secret)
   - `EMAIL_FROM` — the confirmed sender address
   - optional: `EMAIL_FROM_NAME` (default `SIS`) and `EMAIL_REPLY_TO`
4. After the restart, open **Super Admin → System health → Send me a test email**.

SMS still uses `NOTIFY_WEBHOOK_URL` (or the console). Once you own a domain (e.g. sisportal.com.ng), authenticate it in Brevo (SPF/DKIM records) so emails land in inboxes, not spam.

## Google sign-in

Schools can sign up and sign in with their Google account. Google shows its own account picker, and the server checks the sign-in with Google before letting anyone in.

1. Open [Google Cloud Console](https://console.cloud.google.com/) → **APIs & Services** → **Credentials**.
2. If asked, set up the **OAuth consent screen**: app name "SIS", your support email, then publish it.
3. Click **Create credentials** → **OAuth client ID** → type **Web application**.
4. Under **Authorized JavaScript origins**, add your site, e.g. `https://sis.yourdomain.com`, and `http://localhost:5173` for testing on your laptop. No redirect URI is needed.
5. Copy the **Client ID** (it ends in `.apps.googleusercontent.com`) and set it on the server as `GOOGLE_CLIENT_ID`. The client secret is not needed.
6. Restart the server. The Google buttons now open Google's account picker.

Without `GOOGLE_CLIENT_ID`, dev mode shows a simple form where you type a Gmail address, which is handy for testing. Live servers without it show a message asking people to use email instead.

## Photos and logos

Student photos and school logos are saved as image files in `data/uploads/` (or `UPLOAD_DIR`), not inside the database. That keeps the database small and pages fast. Files are named by a fingerprint of their content, so the names can't be guessed and they can be cached by browsers. Older databases are converted automatically the first time the new version starts.

**Backups:** back up the `data/uploads/` folder together with `data/sis.db`.

## Report cards

Admin → **Results → Report cards** (and **Report comments** for form teachers):

- Position in class (ties share a position), total, average and overall grade.
- Per subject: grade, class average, highest and lowest score, and position in the subject.
- **Cumulative result** from Term 2 onwards: each subject's score for every term of the session, cumulative average and cumulative position.
- Attendance (days present out of days the school opened), next term start date and, after promotion, the promotion status.
- **Comments:** the form teacher writes the teacher's comment; the School Admin writes the principal's comment. *Suggest comments* fills empty boxes from each student's average, ready to edit.
- Preview, download (a standalone HTML file), or **Print all report cards** for a class, one per page (use “Save as PDF” in the print dialog).
- Past results always use the class the student was in at the time, so they still show correctly after promotion.

## End-of-session promotion

Admin → **Promotion**:

1. SIS suggests where each class goes (JSS 1A → JSS 2A, JSS 3 → SS 1, Primary 6 → JSS 1, SS 3 → graduate). Change any of them; missing classes are created.
2. Students whose session average is below the pass mark are flagged. Mark them to **repeat**, or set individual students to **graduate** or **withdraw**.
3. Optionally set the new session's start date, then **Promote students**. The session is closed and the next session's Term 1 becomes active.

Graduated and withdrawn students keep their records but their ID cards are deactivated and they are not billed. A promotion can be **undone** until the new session has published results or invoices.

## Import students from Excel

Admin → **Students → Import from Excel**: download the template (`public/student-import-template.xlsx`, or CSV), fill one student per row and upload it. Every row is checked first (missing names, invalid phone numbers, unknown classes, duplicates, used admission numbers) and you import only the rows that are ready. Phone numbers that lost their leading 0 in Excel and DD/MM/YYYY dates are handled automatically. Re-uploading the same file does not create duplicates.

## Parent profile links

So big schools never type student profiles by hand:

1. Import the student list from Excel (names, class, parent phone are enough).
2. Admin → **Students → Parent links**: send each parent a private link by **SMS**, **email**, or create the links and download them as a spreadsheet. Filter by class and send only to students with missing details. Each student also has a green **WhatsApp** button: it opens WhatsApp on the parent's chat with a polite message and the private link already typed, and the admin just taps send (from the school's own WhatsApp, one parent at a time).
3. The parent opens the link on their phone (no account needed), sees their child's name and class already filled in, takes or uploads a photo and fills in date of birth, address, state of origin, blood group, genotype, their own details and an emergency contact.
4. The profile updates immediately. The school sees who has completed, who opened the link and who hasn't, plus a list of recent updates with exactly what changed and any note from the parent (e.g. a name correction).

Links last 30 days and can be reopened to correct mistakes. Sending a new link to a student cancels the old one.

## Parent alerts: SMS or email per alert

Settings → Notifications → **Guardian notifications** has an SMS and an Email tick box for each alert (arrival, late arrival,
absent, departure, collected from safe pick-up). Default: everything by SMS and email, except departure by email only, which
roughly halves SMS use. The card estimates SMS per student per term, and the templates warn when a message is over 160
characters (sent as 2 SMS). Schools saved before this setting keep their earlier on/off choices.

## Export and backups

- **Export all school data:** School Admin → Settings → Your data, or Super Admin → Schools → View → Export all data.
  Downloads one ZIP: an Excel workbook (Students first, in the same columns as the Excel student import, then staff, classes,
  attendance, scores, report comments, safe pick-up, CBT, messages, invoices…) and the school's photos. Allowed even while a
  school is locked for an unpaid invoice.
- **Nightly backups:** on the live site (`NODE_ENV=production`, not the demo) SIS saves a copy of the database every night after
  02:00 to `backups/` next to the database (e.g. `/data/backups`), keeping the last 3 (a full copy also goes to Google Drive weekly). Turn on elsewhere with `BACKUPS=1`;
  change the folder with `BACKUP_DIR`.
- **Full backup:** Super Admin → Service health → Download full backup: the database plus every uploaded photo, as one ZIP.
  Keep a recent copy off the server (your computer or Google Drive). To restore, stop SIS, put `sis.db` where `SIS_DB` points
  and the `uploads` folder next to it, then start SIS.

### Google Drive backups (off-site)

Every week SIS uploads a full backup (database + photos, one ZIP) to a **SIS Portal backups** folder in the Super Admin's
Google Drive and keeps the newest 8 there. It uses Google's `drive.file` permission, so SIS can only see the files it made.
A failed upload is retried the next day and the Super Admins get one email. Super Admin → Service health → Google Drive backups
shows the last backup, with **Back up to Drive now**, **Open folder** and **Disconnect**.

One-time setup (uses the same Google project as "Sign in with Google"):

1. Google Cloud → APIs & Services → Library → turn on **Google Drive API**.
2. Credentials → your OAuth client → **Authorized redirect URIs** → add `<PUBLIC_URL>/api/drive/callback`
   (e.g. `https://sis-portal-production.up.railway.app/api/drive/callback`; add the new one too when you move to your own domain).
3. Google Auth Platform → Data access → **Add or remove scopes** → tick `.../auth/drive.file`.
4. Google Auth Platform → Audience → **Publish app**. While the app is in "Testing", Google cancels SIS's access after 7 days.
5. Railway → SIS-Portal → Variables → add `GOOGLE_CLIENT_SECRET` (from the OAuth client).
6. In SIS: Service health → **Connect Google Drive**, choose your Google account, tick the Drive box. The first backup uploads straight away.

The Google key SIS keeps is encrypted with `GOOGLE_CLIENT_SECRET`. If you change that secret, connect Google Drive again.
To restore from Drive, download a ZIP from the folder and follow the restore steps above.

## Public demo site

Run a second copy of SIS with `DEMO_SITE=1` (and `NODE_ENV=production`, no volume needed). It fills itself with the
sample school, shows one-tap demo sign-in buttons (School Admin, Teacher, Student) with the sample school on Premium on the sign-in page,
and resets to fresh sample data every night at 03:00 and on every restart. Never set `DEMO_SITE` on your real site:
it deletes the database on start.

The demo's Super Admin (`super@sis.app`) has no button and doesn't use the public `demo1234` password. Only the owner signs in,
with the password in `DEMO_SUPER_PASSWORD` (10+ characters, set in Railway → SIS-Demo → Variables). Without that variable,
Super Admin can't sign in on the demo at all.

## Score setup (CA and exam)

Each school decides how a subject's 100 marks are shared, under **Results → Grading setup → Score setup**:
up to 6 CA parts (tests, assignments, projects…) plus the exam, always adding up to exactly 100.
Quick setups are offered (CA 40 + Exam 60, CA 30 + Exam 70, 2 or 3 CAs, or the SIS standard).
Teachers' score sheets show one column per part; report cards show the CA total and the exam.
A new setup applies to score sheets with no marks yet; a sheet that already has marks keeps the setup it was marked with.

Report cards print on one A4 page each (compact print layout; very long cards with the cumulative table print tighter).

## Subjects and CBT

- **Custom subjects:** a School Admin can add any subject to a class (curriculum suggestions, or type a new name such as Robotics or Hausa). In the *Add subject* window, **Also add to other classes** adds the same subject to several classes at once (tick classes, or *All Primary*, *All JSS*…); classes that already have it are skipped. Teachers can't add subjects.
- **CBT** is for JSS and SS classes. A school can also turn it on for **Primary 2–6** in *Results → Grading setup → Results options*. Primary 1 and the early years never use CBT.

## Early years (Creche, Nursery, KG)

Classes whose name starts with Creche, Nursery or KG (e.g. `Nursery 1`, `KG 2`) are treated as early years.

- **Report cards with skill ratings.** Teachers rate each child per learning area as **Emerging**, **Developing** or **Achieved**, with a short remark. There are no scores, averages or class positions. The report card shows the ratings, a rating key, attendance and comments, in the school's colours. Approval and publishing work the same as other classes.
  A school that doesn't want early years report cards turns them off in *Results → Grading setup → Results options*: those classes then get no rating sheets or report cards (attendance, pick-up and everything else still work). Saved ratings are kept and come back if it's turned on again.
- **Class register.** A class's form teacher marks each child Present, Late or Absent from *Class register* (with "Mark everyone present"). Parents get the same arrival, late and absence SMS as a gate scan, never twice for the same child. Teachers can only mark their own form class.
- **Safe pick-up.** Parents add the people allowed to collect their child (name, relationship, phone and a face photo) from their private profile link, including "just for today" permissions. The main parent gets an SMS whenever the list changes. At home time staff open **Safe pick-up**, scan the adult's pick-up card or the child's ID card (or search by name), check the face against the photo and tap *Release*. The parent gets an SMS straight away ("Ada was collected by Chioma Obi (Aunty) at 2:41 PM"). Everything is logged with the staff member's name.
  - *Do-not-release* people are added by the school only and are never shown to parents. Releasing to them is blocked.
  - If someone who isn't on the list turns up, staff call the parent and use *Approved on the phone*, which is logged with a note.
  - A child can only be released once a day. A second attempt shows who collected them and when.
  - *Pick-up cards*: one printable QR card per approved adult, covering all their children. Removing someone from a child's list stops the card working for that child immediately.
  - *Settings* chooses which classes use safe pick-up (Creche, Nursery, KG and Primary by default). For those classes the Gate scanner won't record a departure and points staff to Safe pick-up instead.
  - Parents manage the list through the same private link as their profile, so it works for as long as that link is valid. Send a fresh link from *Students → Parent links* when needed.

## Free trial

- Every new school (self sign-up or onboarded by the Super Admin) gets a **30-day free trial**. The length is set in **Super Admin → Billing → Billing automation**.
- School Admins see a countdown banner and a **Free trial** card on the Billing page with **Activate now** (creates the first invoice so they can pay early and become Active straight away).
- Reminder emails go out **7 days** and **1 day** before the end.
- **On the last day** the first invoice is created automatically and the school is **suspended**: teachers and students can't sign in; School Admins can still sign in to the Billing page to pay. **As soon as the payment is confirmed the school becomes Active.**
- The Super Admin can **Extend trial** (+14 days) from the Schools list, even after it has ended; this restores access and cancels the unpaid trial invoice.

## Support and app updates

**Support (School Admins ↔ SIS team).** School Admins open **Support** to send a message or report (Problem / bug, Billing, Question, Feature request, Other) with an optional screenshot. The Super Admin gets an email and a red badge, and replies from **Super Admin → Support**. The School Admin gets an email and a badge on the bell. Conversations can be marked resolved and reopened. Teachers and students can't open support conversations. A school paused for an unpaid invoice or an ended trial can still contact support.

**App updates ("What's new").** The Super Admin posts updates from **Super Admin → App updates** and chooses who sees them (everyone, school admins, admins and teachers, teachers, or students). Each user sees a red number on the **notification bell** until they open it. The bell also shows new support replies (School Admins), new messages from schools (Super Admin) and school events (teachers and students).

## Billing (SaaS)

Schools pay their plan price for each active student, **once per term** or **once per session** (their choice).

| Plan | Price per student / term | Includes |
|---|---|---|
| Basic | ₦900 | Student, staff and class records; Excel bulk import; score entry and result approvals; report cards in school colours; early-years skill ratings; class register; student portal; calendar; promotion |
| Standard | ₦2,000 | Everything in Basic + QR ID cards and gate scanner, parent SMS and email alerts, CBT exams, parent profile links |
| Premium | ₦2,500 | Everything in Standard + safe pick-up, priority support |

- **Plan features are enforced.** Screens that aren't in a school's plan show a lock in the menu and an upgrade page; the server refuses those actions with a message naming the plan needed. On Basic no parent SMS or email is sent.
- **Changing plan:** the School Admin can upgrade or move down from **Billing → Your plan** (Super Admin can change it from the school's details). It applies straight away; the next invoice uses the new price. Moving down keeps all data.
- What each plan includes lives in one place: `FEATURES` in `server/db.js` (the rules) and `src/lib/plans.js` (the wording on the landing and Billing pages).

- **Volume discount:** the whole invoice gets the discount of the highest tier the school reaches (default: 500+ students 5%, 1,000+ 10%, 2,000+ 15%).
- **Pay per session:** a school can choose on its Billing page to pay for the rest of the session in one invoice, with a discount (default 10%). The page shows both prices and the saving. The change applies from the next invoice.
- Tiers and the per-session discount are set in **Super Admin → Billing → Billing automation → Discounts**.
- **Generate term invoices** (Super Admin → Billing) bills every *Active* school for its current term. Trial and suspended schools are skipped, and a term is never billed twice.
- Every billed student is recorded on the invoice. Students who become active **after** a term's invoice is generated are added to the **next** term's invoice as *Late additions from <previous term>*.
- A daily check (also available as **Run checks now**) does the rest automatically:
  - marks unpaid invoices **Overdue** the day after the due date;
  - emails the School Admin **reminders** (default: 3 days before, on the due date, 3 days after);
  - after the **grace period** (default 7 days), either keeps showing a **warning banner** or **suspends** the school, depending on the setting.
- When a school is suspended for an unpaid invoice, teachers and students cannot sign in, but School Admins can still sign in to the Billing page and pay. Access is restored automatically once the payment is confirmed.
- Due period (e.g. 14 or 30 days), grace period, reminder days and the grace action are set in **Super Admin → Billing → Billing automation**.

### Automatic term invoices

When a paying school moves to a new term (it closes the old term or chooses the current term in Settings), SIS makes that term's invoice straight away and emails the School Admins. The daily billing check does the same for any active school whose current term has no invoice yet, so nothing is missed. Trial and suspended schools are skipped. **Super Admin → Billing → Generate term invoices** still works for catching up by hand. Schools paying per session aren't billed again for terms their session invoice already covers.

### Free trial and changing plans

Nothing is free after the free trial, and a higher plan never turns on until its payment is confirmed.

- **Free trial ends**: access stops straight away for teachers and students. No invoice is made automatically. The School Admin signs in, sees **Choose your plan**, picks Basic, Standard or Premium and pays that plan's price (per term or per session, with the usual discounts). When the payment is confirmed, the school becomes **Active on the plan it paid for**. A school can also do this before the trial ends; a new choice replaces an unpaid one.
- **Upgrading (active school)**: the school pays the **balance** between its plan and the new one for each student: Basic → Standard ₦1,100, Basic → Premium ₦1,600, Standard → Premium ₦500. It stays on its plan until the payment is confirmed; then the new plan turns on and the school is emailed.
  - Example: 100 students, Standard → Premium: ₦500 × 100 = **₦50,000**.
  - If the term was already invoiced, the balance is for the students on that invoice. If not, it's for the active students, and the amount is taken off the term's invoice when it is made (so the school pays the Premium price once, not twice).
  - Schools that paid for the whole session also pay the balance for later terms already paid at the old price.
- **Moving to a cheaper plan**: applies straight away; the next invoice uses the lower price.
- An unpaid upgrade never triggers reminders, overdue status or suspension. The school can cancel it, and it lapses when the term ends.
- The Super Admin can still change any school's plan directly (Schools → school → Plan); that applies straight away.

### Bank transfer payments (default)

1. **Super Admin → Billing → Bank account for school payments**: enter the bank, account name and 10-digit account number.
2. A School Admin clicks **Pay now**. They see the amount, your bank details (with copy buttons) and the invoice number to use as the transfer note.
3. After paying, they tap **I've made the transfer** and upload the receipt (photo, screenshot or PDF up to 3 MB) with the sender's name and the transfer date. The invoice shows **Checking payment**.
4. Every Super Admin gets an email, and **Billing → Payments to confirm** (plus a note on the overview) lists the receipt.
5. Open the receipt, **check your bank app**, then:
   - **Money received: confirm** → the invoice is **Paid**, a trial or paused school becomes **Active**, and the school is emailed.
   - **Reject** with a reason → the school is emailed the reason and can pay again or send another receipt.

While a receipt is waiting, that invoice gets no reminders and the school is not suspended or paused for it. Receipts are private: only signed-in School Admins (their own) and Super Admins can open them. They are stored in the uploads folder, so they are included in full backups.

### Paystack (optional, off by default)

Card payments stay hidden unless `PAYSTACK_SECRET_KEY` is set. To turn them on:

1. Set `PAYSTACK_SECRET_KEY` and `PUBLIC_URL` (your live https address) on the server.
2. In the Paystack dashboard → Settings → API Keys & Webhooks, set the **Webhook URL** to `https://YOUR-DOMAIN/api/paystack/webhook`.
3. With a bank account also set, **Pay now** shows the bank details plus a **Pay with card** option. Paystack checkout is limited to **card only** (bank transfers go to your account with a receipt instead). Card payments are marked **Paid** automatically (confirmed on return and by the signed webhook).

**Card limit:** a Paystack Starter account stops taking payments after ₦8,000,000 in total. SIS keeps count of card payments, and the card option is hidden for any invoice bigger than what's left, so those schools pay by bank transfer. Change it in **Billing automation → Card payment limit**; set **0** once you're a Registered Business (no limit).

With neither set, live servers ask schools to contact support. In dev mode Pay now offers a simulated payment so you can test the flow.

## Running tests

```bash
npm run build
npm test
```
