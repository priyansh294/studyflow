import express from 'express';
import { z } from 'zod';
import {
  dateSchema,
  parsePositiveIntId,
  validateBody,
} from '../middleware/validate.js';
import { round2 } from '../utils/dates.js';

const statusEnum = z.enum(['not started', 'in progress', 'completed']);

const upsertPlanSchema = z.object({
  month: z.number().int().min(1).max(12),
  year: z.number().int().min(2000).max(2100),
  monthly_goal: z.string().trim().max(300).default(''),
  goal_hours: z.number().finite().min(0).max(744).default(0),
  goal_topics: z.number().int().min(0).max(500).default(0),
});

const topicCreateSchema = z.object({
  subject: z.string().trim().min(1, 'Subject is required').max(80),
  topic: z.string().trim().min(1, 'Topic is required').max(160),
  target_hours: z.number().finite().min(0).max(500).default(0),
  deadline: dateSchema.nullable().optional(),
  status: statusEnum.default('not started'),
});

const topicUpdateSchema = z.object({
  subject: z.string().trim().min(1).max(80).optional(),
  topic: z.string().trim().min(1).max(160).optional(),
  target_hours: z.number().finite().min(0).max(500).optional(),
  deadline: dateSchema.nullable().optional(),
  status: statusEnum.optional(),
});

const topicStatusSchema = z.object({
  status: statusEnum,
});

function serializePlanWithTopics(db, plan, userId) {
  if (!plan) return null;
  const topics = db
    .prepare(
      'SELECT * FROM plan_topics WHERE plan_id = ? AND user_id = ? ORDER BY COALESCE(deadline, \'9999-12-31\') ASC, subject ASC, id ASC'
    )
    .all(plan.id, userId);

  const totalTargetHours = round2(topics.reduce((acc, t) => acc + Number(t.target_hours || 0), 0));
  const completedCount = topics.filter((t) => t.status === 'completed').length;
  const inProgressCount = topics.filter((t) => t.status === 'in progress').length;
  const notStartedCount = topics.filter((t) => t.status === 'not started').length;

  return {
    id: plan.id,
    month: plan.month,
    year: plan.year,
    monthly_goal: plan.monthly_goal,
    goal_hours: Number(plan.goal_hours || 0),
    goal_topics: Number(plan.goal_topics || 0),
    created_at: plan.created_at,
    topics,
    summary: {
      totalTopics: topics.length,
      completedTopics: completedCount,
      inProgressTopics: inProgressCount,
      notStartedTopics: notStartedCount,
      totalTargetHours,
    },
  };
}

export function createPlansRouter(db, requireAuth) {
  const router = express.Router();
  router.use(requireAuth);

  // FR-9 / FR-11: Get plan for a given month & year
  router.get('/', (req, res) => {
    const now = new Date();
    const month = req.query.month ? Number(req.query.month) : now.getMonth() + 1;
    const year = req.query.year ? Number(req.query.year) : now.getFullYear();

    if (
      !Number.isInteger(month) ||
      month < 1 ||
      month > 12 ||
      !Number.isInteger(year) ||
      year < 2000 ||
      year > 2100
    ) {
      return res.status(400).json({ error: 'Invalid month or year parameter' });
    }

    const plan = db
      .prepare('SELECT * FROM study_plans WHERE user_id = ? AND month = ? AND year = ?')
      .get(req.user.id, month, year);

    return res.json({
      month,
      year,
      plan: serializePlanWithTopics(db, plan, req.user.id),
    });
  });

  // List all months that have plans (for quick picker)
  router.get('/list', (req, res) => {
    const plans = db
      .prepare(
        'SELECT id, month, year, monthly_goal, goal_hours, goal_topics FROM study_plans WHERE user_id = ? ORDER BY year DESC, month DESC'
      )
      .all(req.user.id);
    return res.json({ plans });
  });

  // FR-9 / FR-12: Create or update plan & monthly goal
  router.put('/', validateBody(upsertPlanSchema), (req, res) => {
    const { month, year, monthly_goal, goal_hours, goal_topics } = req.validatedBody;
    const existing = db
      .prepare('SELECT id FROM study_plans WHERE user_id = ? AND month = ? AND year = ?')
      .get(req.user.id, month, year);

    if (existing) {
      db.prepare(
        'UPDATE study_plans SET monthly_goal = ?, goal_hours = ?, goal_topics = ? WHERE id = ? AND user_id = ?'
      ).run(monthly_goal, goal_hours, goal_topics, existing.id, req.user.id);
    } else {
      db.prepare(
        'INSERT INTO study_plans (user_id, month, year, monthly_goal, goal_hours, goal_topics) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(req.user.id, month, year, monthly_goal, goal_hours, goal_topics);
    }

    const plan = db
      .prepare('SELECT * FROM study_plans WHERE user_id = ? AND month = ? AND year = ?')
      .get(req.user.id, month, year);

    return res.status(existing ? 200 : 201).json({
      plan: serializePlanWithTopics(db, plan, req.user.id),
    });
  });

  // FR-10: Add topic to plan
  router.post('/:planId/topics', validateBody(topicCreateSchema), (req, res) => {
    const planId = parsePositiveIntId(req.params.planId);
    if (!planId) return res.status(400).json({ error: 'Invalid plan ID' });

    const plan = db
      .prepare('SELECT id FROM study_plans WHERE id = ? AND user_id = ?')
      .get(planId, req.user.id);
    if (!plan) {
      return res.status(404).json({ error: 'Study plan not found' });
    }

    const { subject, topic, target_hours, deadline, status } = req.validatedBody;
    const info = db
      .prepare(
        'INSERT INTO plan_topics (plan_id, user_id, subject, topic, target_hours, deadline, status) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run(planId, req.user.id, subject, topic, target_hours, deadline ?? null, status);

    const created = db
      .prepare('SELECT * FROM plan_topics WHERE id = ? AND user_id = ?')
      .get(Number(info.lastInsertRowid), req.user.id);
    return res.status(201).json({ topic: created });
  });

  // FR-10 / FR-13: Update topic
  router.put('/topics/:topicId', validateBody(topicUpdateSchema), (req, res) => {
    const topicId = parsePositiveIntId(req.params.topicId);
    if (!topicId) return res.status(400).json({ error: 'Invalid topic ID' });

    const existing = db
      .prepare('SELECT * FROM plan_topics WHERE id = ? AND user_id = ?')
      .get(topicId, req.user.id);
    if (!existing) {
      return res.status(404).json({ error: 'Topic not found' });
    }

    const next = {
      subject: req.validatedBody.subject ?? existing.subject,
      topic: req.validatedBody.topic ?? existing.topic,
      target_hours: req.validatedBody.target_hours ?? existing.target_hours,
      deadline:
        req.validatedBody.deadline !== undefined
          ? req.validatedBody.deadline
          : existing.deadline,
      status: req.validatedBody.status ?? existing.status,
    };

    db.prepare(
      'UPDATE plan_topics SET subject = ?, topic = ?, target_hours = ?, deadline = ?, status = ? WHERE id = ? AND user_id = ?'
    ).run(
      next.subject,
      next.topic,
      next.target_hours,
      next.deadline,
      next.status,
      topicId,
      req.user.id
    );

    const updated = db
      .prepare('SELECT * FROM plan_topics WHERE id = ? AND user_id = ?')
      .get(topicId, req.user.id);
    return res.json({ topic: updated });
  });

  // FR-13: Quick status change
  router.patch('/topics/:topicId/status', validateBody(topicStatusSchema), (req, res) => {
    const topicId = parsePositiveIntId(req.params.topicId);
    if (!topicId) return res.status(400).json({ error: 'Invalid topic ID' });

    const info = db
      .prepare('UPDATE plan_topics SET status = ? WHERE id = ? AND user_id = ?')
      .run(req.validatedBody.status, topicId, req.user.id);
    if (info.changes === 0) {
      return res.status(404).json({ error: 'Topic not found' });
    }
    const updated = db
      .prepare('SELECT * FROM plan_topics WHERE id = ? AND user_id = ?')
      .get(topicId, req.user.id);
    return res.json({ topic: updated });
  });

  // Delete topic
  router.delete('/topics/:topicId', (req, res) => {
    const topicId = parsePositiveIntId(req.params.topicId);
    if (!topicId) return res.status(400).json({ error: 'Invalid topic ID' });

    const info = db
      .prepare('DELETE FROM plan_topics WHERE id = ? AND user_id = ?')
      .run(topicId, req.user.id);
    if (info.changes === 0) {
      return res.status(404).json({ error: 'Topic not found' });
    }
    return res.json({ ok: true });
  });

  return router;
}
