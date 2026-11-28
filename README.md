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

On first run, `data/sis.db` is created and seeded with sample data automatically.

## Demo accounts (password: `demo1234`)

| Role | Email | Description |
|---|---|---|
| Super Admin | `super@sis.app` | Multi-school platform overview, schools, users, billing, audit logs, health |
| School Admin | `admin@greenfield.sch` | Students, ID cards, staff, classes/subjects, results approval, CBT, attendance, Gate scanner, reports, settings |
| Teacher | `teacher@greenfield.sch` | Assigned classes & rosters, score entry, CBT creation/monitoring/marking, class attendance |
| Student | `student@greenfield.sch` | Overview, published results, live CBT exams, attendance history, profile & ID card |

## Environment variables

- `PORT` — HTTP port (default `5173`)
- `HOST` — Bind address (default `127.0.0.1`)
- `PUBLIC_URL` — Base URL used in password reset and invitation links (default `http://localhost:5173`)
- `SIS_DB` — Path to the SQLite database file (default `data/sis.db`)
- `NOTIFY_WEBHOOK_URL` — Optional HTTP endpoint that receives `{ channel, to, subject, body }` JSON `POST` requests for SMS/email delivery. When unset, messages are printed to the server console and reset/invite links are shown in development mode.
- `DEV_MODE` — Set to `1` to turn on dev mode (see above). Off by default.
- `NODE_ENV` — Set to `production` on live servers. This also forces dev mode off.
- `PAYSTACK_SECRET_KEY` — Your Paystack secret key (`sk_live_...` or `sk_test_...`). Turns on online invoice payments for schools.

## Billing (SaaS)

Schools are billed **once per term**: plan price × active students.

| Plan | Price per student / term |
|---|---|
| Basic | ₦900 |
| Standard | ₦1,500 |
| Premium | ₦1,800 |

- **Generate term invoices** (Super Admin → Billing) bills every *Active* school for its current term. Trial and suspended schools are skipped, and a term is never billed twice.
- Every billed student is recorded on the invoice. Students who become active **after** a term's invoice is generated are added to the **next** term's invoice as *Late additions from <previous term>*.
- A daily check (also available as **Run checks now**) does the rest automatically:
  - marks unpaid invoices **Overdue** the day after the due date;
  - emails the School Admin **reminders** (default: 3 days before, on the due date, 3 days after);
  - after the **grace period** (default 7 days), either keeps showing a **warning banner** or **suspends** the school, depending on the setting.
- When a school is suspended for an unpaid invoice, teachers and students cannot sign in, but School Admins can still sign in to the Billing page and pay. Access is restored automatically once the payment is confirmed.
- Due period (e.g. 14 or 30 days), grace period, reminder days and the grace action are set in **Super Admin → Billing → Billing automation**.

### Paystack setup

1. Set `PAYSTACK_SECRET_KEY` and `PUBLIC_URL` (your live https address) on the server.
2. In the Paystack dashboard → Settings → API Keys & Webhooks, set the **Webhook URL** to `https://YOUR-DOMAIN/api/paystack/webhook`.
3. School Admins click **Pay now** on the Billing page, pay with card, bank transfer or USSD, and are sent back to SIS. The invoice is marked **Paid** automatically (confirmed both on return and by the webhook, which is checked with Paystack's signature).

Without a Paystack key, **Pay now** is disabled on live servers. In dev mode it offers a simulated payment so you can test the whole flow.

## Running tests

```bash
npm run build
npm test
```
