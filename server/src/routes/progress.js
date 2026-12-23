import express from 'express';
import { z } from 'zod';
import {
  dateSchema,
  parsePositiveIntId,
  validateBody,
} from '../middleware/validate.js';
import {
  formatLocalDate,
  getMonthBounds,
  getWeekBounds,
  isValidDateString,
  round2,
} from '../utils/dates.js';

const logCreateSchema = z.object({
  date: dateSchema,
  subject: z.string().trim().min(1, 'Subject is required').max(80),
  hours_studied: z.number().finite().min(0).max(24),
  tasks_completed: z.number().int().min(0).max(200).default(0),
  notes: z.string().trim().max(500).default(''),
});

const logUpdateSchema = z.object({
  date: dateSchema.optional(),
  subject: z.string().trim().min(1).max(80).optional(),
  hours_studied: z.number().finite().min(0).max(24).optional(),
  tasks_completed: z.number().int().min(0).max(200).optional(),
  notes: z.string().trim().max(500).optional(),
});

export function createProgressRouter(db, requireAuth) {
  const router = express.Router();
  router.use(requireAuth);

  // FR-16: Automatic daily, weekly, and monthly totals
  router.get('/totals', (req, res) => {
    const refDate =
      typeof req.query.date === 'string' && isValidDateString(req.query.date)
        ? req.query.date
        : formatLocalDate();

    const [year, month] = refDate.split('-').map(Number);
    const week = getWeekBounds(refDate);
    const monthBounds = getMonthBounds(year, month);

    const sumQuery = db.prepare(
      'SELECT COALESCE(SUM(hours_studied), 0) AS hours, COALESCE(SUM(tasks_completed), 0) AS tasks, COUNT(*) AS entries FROM progress_logs WHERE user_id = ? AND date BETWEEN ? AND ?'
    );

    const daily = sumQuery.get(req.user.id, refDate, refDate);
    const weekly = sumQuery.get(req.user.id, week.start, week.end);
    const monthly = sumQuery.get(req.user.id, monthBounds.start, monthBounds.end);

    return res.json({
      referenceDate: refDate,
      daily: {
        date: refDate,
        hours: round2(daily.hours),
        tasks: Number(daily.tasks),
        entries: Number(daily.entries),
      },
      weekly: {
        start: week.start,
        end: week.end,
        hours: round2(weekly.hours),
        tasks: Number(weekly.tasks),
        entries: Number(weekly.entries),
      },
      monthly: {
        month,
        year,
        start: monthBounds.start,
        end: monthBounds.end,
        hours: round2(monthly.hours),
        tasks: Number(monthly.tasks),
        entries: Number(monthly.entries),
      },
    });
  });

  // Distinct subjects used across plans & logs (for consistent dropdowns & filters)
  router.get('/subjects', (req, res) => {
    const rows = db
      .prepare(
        `SELECT DISTINCT subject FROM (
          SELECT subject FROM progress_logs WHERE user_id = ?
          UNION
          SELECT subject FROM plan_topics WHERE user_id = ?
        ) ORDER BY LOWER(subject) ASC`
      )
      .all(req.user.id, req.user.id);
    return res.json({ subjects: rows.map((r) => r.subject) });
  });

  // FR-14 / FR-15: List progress logs with optional filters
  router.get('/', (req, res) => {
    const clauses = ['user_id = ?'];
    const params = [req.user.id];

    if (typeof req.query.subject === 'string' && req.query.subject.trim() && req.query.subject !== 'all') {
      clauses.push('LOWER(subject) = LOWER(?)');
      params.push(req.query.subject.trim());
    }

    if (req.query.month && req.query.year) {
      const m = Number(req.query.month);
      const y = Number(req.query.year);
      if (Number.isInteger(m) && m >= 1 && m <= 12 && Number.isInteger(y) && y >= 2000 && y <= 2100) {
        const bounds = getMonthBounds(y, m);
        clauses.push('date BETWEEN ? AND ?');
        params.push(bounds.start, bounds.end);
      }
    } else if (req.query.from && req.query.to && isValidDateString(req.query.from) && isValidDateString(req.query.to)) {
      clauses.push('date BETWEEN ? AND ?');
      params.push(req.query.from, req.query.to);
    }

    const sql = `SELECT * FROM progress_logs WHERE ${clauses.join(' AND ')} ORDER BY date DESC, id DESC`;
    const logs = db.prepare(sql).all(...params);
    return res.json({ logs });
  });

  // FR-14 / FR-15: Create progress log
  router.post('/', validateBody(logCreateSchema), (req, res) => {
    const { date, subject, hours_studied, tasks_completed, notes } = req.validatedBody;
    const info = db
      .prepare(
        'INSERT INTO progress_logs (user_id, date, subject, hours_studied, tasks_completed, notes) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(req.user.id, date, subject, round2(hours_studied), tasks_completed, notes);

    const created = db
      .prepare('SELECT * FROM progress_logs WHERE id = ? AND user_id = ?')
      .get(Number(info.lastInsertRowid), req.user.id);
    return res.status(201).json({ log: created });
  });

  // Update progress log
  router.put('/:id', validateBody(logUpdateSchema), (req, res) => {
    const id = parsePositiveIntId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid log ID' });

    const existing = db
      .prepare('SELECT * FROM progress_logs WHERE id = ? AND user_id = ?')
      .get(id, req.user.id);
    if (!existing) {
      return res.status(404).json({ error: 'Progress log not found' });
    }

    const next = {
      date: req.validatedBody.date ?? existing.date,
      subject: req.validatedBody.subject ?? existing.subject,
      hours_studied:
        req.validatedBody.hours_studied !== undefined
          ? round2(req.validatedBody.hours_studied)
          : existing.hours_studied,
      tasks_completed: req.validatedBody.tasks_completed ?? existing.tasks_completed,
      notes: req.validatedBody.notes ?? existing.notes,
    };

    db.prepare(
      'UPDATE progress_logs SET date = ?, subject = ?, hours_studied = ?, tasks_completed = ?, notes = ? WHERE id = ? AND user_id = ?'
    ).run(
      next.date,
      next.subject,
      next.hours_studied,
      next.tasks_completed,
      next.notes,
      id,
      req.user.id
    );

    const updated = db
      .prepare('SELECT * FROM progress_logs WHERE id = ? AND user_id = ?')
      .get(id, req.user.id);
    return res.json({ log: updated });
  });

  // Delete progress log
  router.delete('/:id', (req, res) => {
    const id = parsePositiveIntId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid log ID' });

    const info = db
      .prepare('DELETE FROM progress_logs WHERE id = ? AND user_id = ?')
      .run(id, req.user.id);
    if (info.changes === 0) {
      return res.status(404).json({ error: 'Progress log not found' });
    }
    return res.json({ ok: true });
  });

  return router;
}
