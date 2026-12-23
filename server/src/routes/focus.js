import express from 'express';
import { z } from 'zod';
import {
  dateSchema,
  parsePositiveIntId,
  validateBody,
} from '../middleware/validate.js';
import { formatLocalDate, getWeekBounds, round2 } from '../utils/dates.js';

const startSessionSchema = z.object({
  subject: z.string().trim().min(1, 'Subject is required').max(80),
  mode: z.enum(['pomodoro', 'custom', 'stopwatch']),
  planned_minutes: z.number().int().min(1).max(360).nullable().optional(),
  date: dateSchema.optional(),
});

const completeSessionSchema = z.object({
  duration_seconds: z.number().int().min(1, 'Duration must be at least 1 second').max(86400),
  notes: z.string().trim().max(500).default(''),
  tasks_completed: z.number().int().min(0).max(200).default(0),
  auto_log: z.boolean().default(true),
  date: dateSchema.optional(),
});

export function createFocusRouter(db, requireAuth) {
  const router = express.Router();
  router.use(requireAuth);

  // Get currently active session (if any)
  router.get('/active', (req, res) => {
    const session = db
      .prepare(
        "SELECT * FROM focus_sessions WHERE user_id = ? AND status = 'active' ORDER BY id DESC LIMIT 1"
      )
      .get(req.user.id);
    return res.json({ session: session || null });
  });

  // Start a new focus session (cancels any prior active session)
  router.post('/start', validateBody(startSessionSchema), (req, res) => {
    const { subject, mode, planned_minutes, date } = req.validatedBody;
    const sessionDate = date || formatLocalDate();
    const nowIso = new Date().toISOString();

    db.prepare(
      "UPDATE focus_sessions SET status = 'cancelled', ended_at = ? WHERE user_id = ? AND status = 'active'"
    ).run(nowIso, req.user.id);

    const info = db
      .prepare(
        `INSERT INTO focus_sessions (user_id, subject, mode, planned_minutes, duration_seconds, started_at, date, status)
         VALUES (?, ?, ?, ?, 0, ?, ?, 'active')`
      )
      .run(
        req.user.id,
        subject,
        mode,
        mode === 'stopwatch' ? null : planned_minutes ?? 25,
        nowIso,
        sessionDate
      );

    const session = db
      .prepare('SELECT * FROM focus_sessions WHERE id = ? AND user_id = ?')
      .get(Number(info.lastInsertRowid), req.user.id);
    return res.status(201).json({ session });
  });

  // Complete a focus session (optionally auto-logging into progress_logs)
  router.post('/:id/complete', validateBody(completeSessionSchema), (req, res) => {
    const id = parsePositiveIntId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid session ID' });

    const existing = db
      .prepare('SELECT * FROM focus_sessions WHERE id = ? AND user_id = ?')
      .get(id, req.user.id);
    if (!existing) {
      return res.status(404).json({ error: 'Focus session not found' });
    }
    if (existing.status === 'completed') {
      return res.status(409).json({ error: 'Focus session is already completed' });
    }

    const { duration_seconds, notes, tasks_completed, auto_log, date } = req.validatedBody;
    const logDate = date || existing.date || formatLocalDate();
    const endedAt = new Date().toISOString();
    let loggedProgressId = null;
    let progressLog = null;

    if (auto_log) {
      const hours = Math.max(0.02, round2(duration_seconds / 3600));
      const modeLabel =
        existing.mode === 'pomodoro'
          ? 'Pomodoro focus'
          : existing.mode === 'custom'
          ? 'Focus timer'
          : 'Stopwatch focus';
      const mins = Math.max(1, Math.round(duration_seconds / 60));
      const finalNote = notes
        ? `${modeLabel} (${mins}m): ${notes}`
        : `${modeLabel} session (${mins}m)`;

      const logInfo = db
        .prepare(
          `INSERT INTO progress_logs (user_id, date, subject, hours_studied, tasks_completed, notes)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .run(req.user.id, logDate, existing.subject, hours, tasks_completed, finalNote.slice(0, 500));

      loggedProgressId = Number(logInfo.lastInsertRowid);
      progressLog = db
        .prepare('SELECT * FROM progress_logs WHERE id = ? AND user_id = ?')
        .get(loggedProgressId, req.user.id);
    }

    db.prepare(
      `UPDATE focus_sessions
       SET status = 'completed', duration_seconds = ?, ended_at = ?, date = ?, notes = ?, logged_progress_id = ?
       WHERE id = ? AND user_id = ?`
    ).run(duration_seconds, endedAt, logDate, notes, loggedProgressId, id, req.user.id);

    const session = db
      .prepare('SELECT * FROM focus_sessions WHERE id = ? AND user_id = ?')
      .get(id, req.user.id);

    return res.json({ session, progressLog });
  });

  // Cancel an active session
  router.post('/:id/cancel', (req, res) => {
    const id = parsePositiveIntId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid session ID' });

    const info = db
      .prepare(
        "UPDATE focus_sessions SET status = 'cancelled', ended_at = ? WHERE id = ? AND user_id = ? AND status = 'active'"
      )
      .run(new Date().toISOString(), id, req.user.id);

    if (info.changes === 0) {
      return res.status(404).json({ error: 'Active focus session not found' });
    }
    return res.json({ ok: true });
  });

  // History + today & week focus summary
  router.get('/history', (req, res) => {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
    const refDate =
      typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? req.query.date
        : formatLocalDate();
    const week = getWeekBounds(refDate);

    const sessions = db
      .prepare(
        `SELECT * FROM focus_sessions
         WHERE user_id = ? AND status = 'completed'
         ORDER BY id DESC
         LIMIT ?`
      )
      .all(req.user.id, limit);

    const todayRow = db
      .prepare(
        `SELECT COALESCE(SUM(duration_seconds), 0) AS seconds, COUNT(*) AS sessions
         FROM focus_sessions
         WHERE user_id = ? AND status = 'completed' AND date = ?`
      )
      .get(req.user.id, refDate);

    const weekRow = db
      .prepare(
        `SELECT COALESCE(SUM(duration_seconds), 0) AS seconds, COUNT(*) AS sessions
         FROM focus_sessions
         WHERE user_id = ? AND status = 'completed' AND date BETWEEN ? AND ?`
      )
      .get(req.user.id, week.start, week.end);

    return res.json({
      sessions,
      summary: {
        todayMinutes: Math.round(Number(todayRow.seconds) / 60),
        todaySessions: Number(todayRow.sessions),
        weekMinutes: Math.round(Number(weekRow.seconds) / 60),
        weekSessions: Number(weekRow.sessions),
      },
    });
  });

  // Delete a completed/cancelled focus session
  router.delete('/:id', (req, res) => {
    const id = parsePositiveIntId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid session ID' });

    const info = db
      .prepare('DELETE FROM focus_sessions WHERE id = ? AND user_id = ?')
      .run(id, req.user.id);
    if (info.changes === 0) {
      return res.status(404).json({ error: 'Focus session not found' });
    }
    return res.json({ ok: true });
  });

  return router;
}
