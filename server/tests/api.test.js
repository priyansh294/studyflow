import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createDatabase } from '../src/db.js';
import { createApp } from '../src/app.js';

function startTestServer() {
  const db = createDatabase(':memory:');
  const app = createApp(db, { disableRateLimit: true });
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, db, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function req(baseUrl, path, { method = 'GET', body, cookie } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.getSetCookie?.() || [];
  const nextCookie = setCookie.length ? setCookie[0].split(';')[0] : cookie;
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await res.json()
    : await res.text();
  return { status: res.status, data, cookie: nextCookie, headers: res.headers };
}

describe('Study Routine & Growth Tracker API', () => {
  let ctx;
  let userACookie;
  let userBCookie;

  before(async () => {
    ctx = await startTestServer();
  });

  after(() => {
    ctx.server.close();
  });

  it('rejects unauthenticated requests to protected endpoints', async () => {
    const res = await req(ctx.baseUrl, '/api/routines?date=2026-12-22');
    assert.equal(res.status, 401);
  });

  it('registers, fetches profile, updates profile, logs out, and logs back in (FR-1, FR-2, FR-4)', async () => {
    const regA = await req(ctx.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { name: 'Alice', email: 'alice@example.com', password: 'Password123!' },
    });
    assert.equal(regA.status, 201);
    assert.equal(regA.data.user.email, 'alice@example.com');
    assert.ok(regA.cookie);
    userACookie = regA.cookie;

    // Duplicate email rejected
    const dup = await req(ctx.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { name: 'Alice 2', email: 'alice@example.com', password: 'Password123!' },
    });
    assert.equal(dup.status, 409);

    // Edit profile
    const upd = await req(ctx.baseUrl, '/api/auth/profile', {
      method: 'PUT',
      cookie: userACookie,
      body: { name: 'Alice Kumar', email: 'alice@example.com' },
    });
    assert.equal(upd.status, 200);
    assert.equal(upd.data.user.name, 'Alice Kumar');
    userACookie = upd.cookie;

    // Register User B for isolation checks
    const regB = await req(ctx.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { name: 'Bob', email: 'bob@example.com', password: 'Password123!' },
    });
    assert.equal(regB.status, 201);
    userBCookie = regB.cookie;

    // Login check
    const login = await req(ctx.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'alice@example.com', password: 'Password123!' },
    });
    assert.equal(login.status, 200);
    assert.equal(login.data.user.name, 'Alice Kumar');
  });

  it('supports password reset token flow (FR-3)', async () => {
    const forgot = await req(ctx.baseUrl, '/api/auth/forgot-password', {
      method: 'POST',
      body: { email: 'bob@example.com' },
    });
    assert.equal(forgot.status, 200);
    assert.ok(forgot.data.devResetToken);

    const reset = await req(ctx.baseUrl, '/api/auth/reset-password', {
      method: 'POST',
      body: { token: forgot.data.devResetToken, newPassword: 'NewPassword456!' },
    });
    assert.equal(reset.status, 200);

    // Old password fails
    const badLogin = await req(ctx.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'bob@example.com', password: 'Password123!' },
    });
    assert.equal(badLogin.status, 401);

    // New password succeeds
    const goodLogin = await req(ctx.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'bob@example.com', password: 'NewPassword456!' },
    });
    assert.equal(goodLogin.status, 200);
    userBCookie = goodLogin.cookie;
  });

  it('manages routines, done toggles, templates, and enforces user isolation (FR-5..FR-8)', async () => {
    const create = await req(ctx.baseUrl, '/api/routines', {
      method: 'POST',
      cookie: userACookie,
      body: {
        date: '2026-12-22',
        title: 'Calculus Study Block',
        start_time: '09:00',
        end_time: '11:00',
        category: 'study',
      },
    });
    assert.equal(create.status, 201);
    const itemId = create.data.item.id;

    // Invalid time range rejected
    const badTime = await req(ctx.baseUrl, '/api/routines', {
      method: 'POST',
      cookie: userACookie,
      body: {
        date: '2026-12-22',
        title: 'Bad Time',
        start_time: '12:00',
        end_time: '10:00',
        category: 'study',
      },
    });
    assert.equal(badTime.status, 400);

    // Toggle done
    const done = await req(ctx.baseUrl, `/api/routines/${itemId}/done`, {
      method: 'PATCH',
      cookie: userACookie,
      body: { is_done: true },
    });
    assert.equal(done.status, 200);
    assert.equal(done.data.item.is_done, true);

    // Isolation: User B cannot modify or delete Alice's routine item
    const bobPatch = await req(ctx.baseUrl, `/api/routines/${itemId}/done`, {
      method: 'PATCH',
      cookie: userBCookie,
      body: { is_done: false },
    });
    assert.equal(bobPatch.status, 404);

    const bobDelete = await req(ctx.baseUrl, `/api/routines/${itemId}`, {
      method: 'DELETE',
      cookie: userBCookie,
    });
    assert.equal(bobDelete.status, 404);

    // Save template & apply to another day
    const tpl = await req(ctx.baseUrl, '/api/routines/templates', {
      method: 'POST',
      cookie: userACookie,
      body: { name: 'My Weekday', sourceDate: '2026-12-22' },
    });
    assert.equal(tpl.status, 201);
    assert.equal(tpl.data.template.items.length, 1);

    const apply = await req(
      ctx.baseUrl,
      `/api/routines/templates/${tpl.data.template.id}/apply`,
      {
        method: 'POST',
        cookie: userACookie,
        body: { date: '2026-12-23', mode: 'replace' },
      }
    );
    assert.equal(apply.status, 200);
    assert.equal(apply.data.items.length, 1);
    assert.equal(apply.data.items[0].is_done, false);
  });

  it('creates monthly plans, topics, progress logs, totals, growth graphs, and exports (FR-9..FR-25)', async () => {
    const plan = await req(ctx.baseUrl, '/api/plans', {
      method: 'PUT',
      cookie: userACookie,
      body: {
        month: 12,
        year: 2026,
        monthly_goal: 'Complete finals prep',
        goal_hours: 40,
        goal_topics: 2,
      },
    });
    assert.equal(plan.status, 201);
    const planId = plan.data.plan.id;

    const topic = await req(ctx.baseUrl, `/api/plans/${planId}/topics`, {
      method: 'POST',
      cookie: userACookie,
      body: {
        subject: 'Math',
        topic: 'Linear Algebra',
        target_hours: 20,
        deadline: '2026-12-28',
        status: 'in progress',
      },
    });
    assert.equal(topic.status, 201);

    const statusUpd = await req(
      ctx.baseUrl,
      `/api/plans/topics/${topic.data.topic.id}/status`,
      {
        method: 'PATCH',
        cookie: userACookie,
        body: { status: 'completed' },
      }
    );
    assert.equal(statusUpd.status, 200);
    assert.equal(statusUpd.data.topic.status, 'completed');

    // Progress logs: Nov 10h, Dec 15h => +50% MoM growth
    await req(ctx.baseUrl, '/api/progress', {
      method: 'POST',
      cookie: userACookie,
      body: { date: '2026-11-15', subject: 'Math', hours_studied: 10, tasks_completed: 4, notes: 'Basics' },
    });
    await req(ctx.baseUrl, '/api/progress', {
      method: 'POST',
      cookie: userACookie,
      body: { date: '2026-12-22', subject: 'Math', hours_studied: 15, tasks_completed: 6, notes: '=SUM(A1:A2)' },
    });

    const totals = await req(ctx.baseUrl, '/api/progress/totals?date=2026-12-22', {
      cookie: userACookie,
    });
    assert.equal(totals.status, 200);
    assert.equal(totals.data.daily.hours, 15);
    assert.equal(totals.data.weekly.hours, 15);
    assert.equal(totals.data.monthly.hours, 15);

    const growth = await req(ctx.baseUrl, '/api/analytics/growth?year=2026&month=12', {
      cookie: userACookie,
    });
    assert.equal(growth.status, 200);
    assert.equal(growth.data.summary.hoursGrowth.percent, 50);
    assert.equal(growth.data.bySubject[0].subject, 'Math');
    assert.equal(growth.data.bySubject[0].plannedHours, 20);
    assert.equal(growth.data.bySubject[0].actualHours, 15);

    const dash = await req(ctx.baseUrl, '/api/analytics/dashboard?date=2026-12-22', {
      cookie: userACookie,
    });
    assert.equal(dash.status, 200);
    assert.equal(dash.data.routineStats.done, 1);
    assert.equal(dash.data.goalProgress.completedTopics, 1);

    // CSV export escapes formula injection
    const csv = await req(ctx.baseUrl, '/api/export/csv?year=2026&month=12', {
      cookie: userACookie,
    });
    assert.equal(csv.status, 200);
    assert.match(csv.data, /'=SUM\(A1:A2\)/);

    // PDF export returns valid PDF header
    const pdfRes = await fetch(`${ctx.baseUrl}/api/export/pdf?year=2026&month=12`, {
      headers: { Cookie: userACookie },
    });
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers.get('content-type'), 'application/pdf');
    const buf = Buffer.from(await pdfRes.arrayBuffer());
    assert.equal(buf.subarray(0, 4).toString('ascii'), '%PDF');
  });

  it('tracks focus mode sessions, auto-logs progress, and ranks friends & study rooms', async () => {
    // Alice starts and completes a 30-min Pomodoro session (1800s = 0.5h)
    const start = await req(ctx.baseUrl, '/api/focus/start', {
      method: 'POST',
      cookie: userACookie,
      body: {
        subject: 'Math',
        mode: 'pomodoro',
        planned_minutes: 30,
        date: '2026-12-22',
      },
    });
    assert.equal(start.status, 201);
    const sessionId = start.data.session.id;

    // Active session lookup works
    const active = await req(ctx.baseUrl, '/api/focus/active', { cookie: userACookie });
    assert.equal(active.status, 200);
    assert.equal(active.data.session.id, sessionId);

    // Bob cannot complete Alice's focus session (isolation)
    const bobHijack = await req(ctx.baseUrl, `/api/focus/${sessionId}/complete`, {
      method: 'POST',
      cookie: userBCookie,
      body: { duration_seconds: 1800, auto_log: true },
    });
    assert.equal(bobHijack.status, 404);

    // Alice completes session with auto_log = true
    const done = await req(ctx.baseUrl, `/api/focus/${sessionId}/complete`, {
      method: 'POST',
      cookie: userACookie,
      body: { duration_seconds: 1800, notes: 'Focused sprint', tasks_completed: 2, auto_log: true },
    });
    assert.equal(done.status, 200);
    assert.equal(done.data.session.status, 'completed');
    assert.equal(done.data.progressLog.hours_studied, 0.5);

    // Bob logs 20 hours this week so Bob leads Alice (15.5h)
    await req(ctx.baseUrl, '/api/progress', {
      method: 'POST',
      cookie: userBCookie,
      body: { date: '2026-12-22', subject: 'Physics', hours_studied: 20, tasks_completed: 8, notes: 'Big week' },
    });

    // Alice adds Bob by email
    const addFriend = await req(ctx.baseUrl, '/api/friends/add', {
      method: 'POST',
      cookie: userACookie,
      body: { email: 'bob@example.com' },
    });
    assert.equal(addFriend.status, 201);

    // Weekly Friends Leaderboard ranks Bob #1 (20h), Alice #2 (15.5h)
    const lb = await req(ctx.baseUrl, '/api/friends/leaderboard?period=weekly&scope=friends&date=2026-12-22', {
      cookie: userACookie,
    });
    assert.equal(lb.status, 200);
    assert.equal(lb.data.entries.length, 2);
    assert.equal(lb.data.entries[0].name, 'Bob');
    assert.equal(lb.data.entries[0].rank, 1);
    assert.equal(lb.data.entries[0].totalHours, 20);
    assert.equal(lb.data.entries[1].name, 'Alice Kumar');
    assert.equal(lb.data.entries[1].totalHours, 15.5);
    assert.equal(lb.data.entries[1].focusSessions, 1);

    // Study Room create + join via invite code
    const room = await req(ctx.baseUrl, '/api/friends/rooms', {
      method: 'POST',
      cookie: userACookie,
      body: { name: 'Finals Squad' },
    });
    assert.equal(room.status, 201);
    assert.match(room.data.room.invite_code, /^SF-/);

    // Bob cannot view room leaderboard before joining
    const forbidden = await req(
      ctx.baseUrl,
      `/api/friends/leaderboard?period=monthly&scope=room&roomId=${room.data.room.id}&date=2026-12-22`,
      { cookie: userBCookie }
    );
    assert.equal(forbidden.status, 403);

    // Bob joins with invite code
    const join = await req(ctx.baseUrl, '/api/friends/rooms/join', {
      method: 'POST',
      cookie: userBCookie,
      body: { invite_code: room.data.room.invite_code.toLowerCase() },
    });
    assert.equal(join.status, 200);
    assert.equal(join.data.room.member_count, 2);

    // Monthly room leaderboard works for Bob
    const roomLb = await req(
      ctx.baseUrl,
      `/api/friends/leaderboard?period=monthly&scope=room&roomId=${room.data.room.id}&date=2026-12-22`,
      { cookie: userBCookie }
    );
    assert.equal(roomLb.status, 200);
    assert.equal(roomLb.data.entries.length, 2);
  });
});
