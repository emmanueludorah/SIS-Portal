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
- `NODE_ENV` — Set to `production` to hide dev-mode reset/invite links in the UI.

## Running tests

```bash
npm run build
npm test
```
