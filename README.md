# StudyFlow — Study Routine & Growth Tracker Website

A full-stack web application built from the **Study Routine & Growth Tracker SRS (v1.0 Draft)**. Plan daily time-blocked routines, create monthly study plans with calendar and list views, log daily study progress with automatic totals, analyze monthly growth with interactive bar graphs, and export progress reports as CSV or PDF.

## Tech Stack

- **Frontend:** React 19, Vite 6, Tailwind CSS v4, Recharts, Lucide Icons, React Router v7
- **Backend:** Node.js (v26+), Express 5, Zod validation, bcryptjs, JWT HTTP-only session cookies, Helmet, express-rate-limit, PDFKit
- **Database:** SQLite via Node's built-in `node:sqlite` (`DatabaseSync`) — zero external database server or native build tools required

## Quick Start

```bash
# 1. Install dependencies (if not already installed)
npm run install:all

# 2. (Optional) Seed demo data with 12 months of study history
npm run seed

# 3. Start both backend (port 4000) and frontend (port 5173)
npm run dev
```

Open **http://localhost:5173** in your browser.

### Seeded Demo Account

- **Email:** `demo@studyflow.app`
- **Password:** `StudyPass123!`

Or click **Create an account** to start fresh with your own private workspace.

## Production Build & Single-Server Start

```bash
npm run build
npm start
```

The Express server automatically serves the built React app from `client/dist` on `http://localhost:4000`.

## Running Tests

```bash
npm test
```

Integration tests (`server/tests/api.test.js`) verify authentication, password reset, strict per-user data isolation, routine CRUD & templates, monthly plans & topics, progress totals, growth graph analytics (MoM %), and CSV/PDF export safety.

## Environment Variables

See `.env.example`:
- `PORT` (default: `4000`)
- `NODE_ENV` (`development` | `production`)
- `JWT_SECRET` (optional in dev; auto-generated and saved to `server/data/.jwt_secret` if unset)
- `DB_PATH` (optional; default: `server/data/tracker.db`)
- `CLIENT_URL` (default: `http://localhost:5173`)

## API Overview

| Group | Endpoints |
|---|---|
| **Auth** | `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `PUT /api/auth/profile`, `PUT /api/auth/password`, `POST /api/auth/forgot-password`, `POST /api/auth/reset-password` |
| **Daily Routine** | `GET /api/routines?date=YYYY-MM-DD`, `POST /api/routines`, `PUT /api/routines/:id`, `PATCH /api/routines/:id/done`, `DELETE /api/routines/:id`, `GET/POST /api/routines/templates`, `DELETE /api/routines/templates/:id`, `POST /api/routines/templates/:id/apply` |
| **Monthly Plan** | `GET /api/plans?month=M&year=Y`, `GET /api/plans/list`, `PUT /api/plans`, `POST /api/plans/:planId/topics`, `PUT /api/plans/topics/:topicId`, `PATCH /api/plans/topics/:topicId/status`, `DELETE /api/plans/topics/:topicId` |
| **Progress** | `GET /api/progress`, `GET /api/progress/totals?date=YYYY-MM-DD`, `GET /api/progress/subjects`, `POST /api/progress`, `PUT /api/progress/:id`, `DELETE /api/progress/:id` |
| **Analytics** | `GET /api/analytics/dashboard?date=YYYY-MM-DD`, `GET /api/analytics/growth?year=Y&month=M&subject=S` |
| **Export (FR-25)** | `GET /api/export/csv`, `GET /api/export/pdf` (supports `month`, `year`, `subject`, `from`, `to` filters) |

## SRS Coverage

- **FR-1 to FR-4 (Auth & Profile):** Full registration, login/logout, password reset token flow (with local dev link preview), and profile/password editing.
- **FR-5 to FR-8 (Daily Routine):** CRUD routine items with categories (`study`, `exercise`, `rest`, `other`), proportional Timeline & List views, reusable templates (save/apply/delete), done toggles.
- **FR-9 to FR-13 (Monthly Study Plan):** Month plans, subjects/topics/target hours/deadlines, Calendar & List views, monthly goals, topic statuses (`not started`, `in progress`, `completed`).
- **FR-14 to FR-16 (Progress Logging):** Log hours per subject, tasks, notes; automatic daily/weekly/monthly totals.
- **FR-17 to FR-22 (Monthly Growth Monitoring):** Bar graphs for hours/month, hours/subject, planned vs. actual hours & completed tasks/topics, filters (month, year, subject), MoM % growth, labeled axes, hover tooltips, legends.
- **FR-23 (Dashboard):** Today's routine with quick toggles, monthly goal progress bars, 6-month summary bar graph, upcoming deadlines.
- **FR-25 (Data Export):** CSV (formula-injection protected) and PDF progress reports.
