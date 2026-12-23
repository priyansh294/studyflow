import express from 'express';
import { z } from 'zod';
import {
  dateSchema,
  parsePositiveIntId,
  timeSchema,
  validateBody,
} from '../middleware/validate.js';
import { formatLocalDate, isValidDateString, timeToMinutes } from '../utils/dates.js';

const categoryEnum = z.enum(['study', 'exercise', 'rest', 'other']);

const routineItemSchema = z
  .object({
    date: dateSchema,
    title: z.string().trim().min(1, 'Title is required').max(120),
    start_time: timeSchema,
    end_time: timeSchema,
    category: categoryEnum,
    is_done: z.boolean().optional(),
  })
  .refine((d) => timeToMinutes(d.end_time) > timeToMinutes(d.start_time), {
    message: 'End time must be after start time',
    path: ['end_time'],
  });

const routineUpdateSchema = z
  .object({
    date: dateSchema.optional(),
    title: z.string().trim().min(1).max(120).optional(),
    start_time: timeSchema.optional(),
    end_time: timeSchema.optional(),
    category: categoryEnum.optional(),
    is_done: z.boolean().optional(),
  });

const toggleDoneSchema = z.object({
  is_done: z.boolean(),
});

const createTemplateSchema = z.object({
  name: z.string().trim().min(1, 'Template name is required').max(80),
  sourceDate: dateSchema.optional(),
  items: z
    .array(
      z
        .object({
          title: z.string().trim().min(1).max(120),
          start_time: timeSchema,
          end_time: timeSchema,
          category: categoryEnum,
        })
        .refine((d) => timeToMinutes(d.end_time) > timeToMinutes(d.start_time), {
          message: 'End time must be after start time',
        })
    )
    .optional(),
});

const applyTemplateSchema = z.object({
  date: dateSchema,
  mode: z.enum(['replace', 'merge']).default('merge'),
});

function formatItem(row) {
  return {
    id: row.id,
    user_id: row.user_id,
    date: row.date,
    title: row.title,
    start_time: row.start_time,
    end_time: row.end_time,
    category: row.category,
    is_done: Boolean(row.is_done),
    created_at: row.created_at,
  };
}

export function createRoutinesRouter(db, requireAuth) {
  const router = express.Router();
  router.use(requireAuth);

  // FR-7: List templates (must be registered BEFORE /:id)
  router.get('/templates', (req, res) => {
    const templates = db
      .prepare('SELECT id, name, created_at FROM routine_templates WHERE user_id = ? ORDER BY created_at DESC')
      .all(req.user.id);

    const itemsStmt = db.prepare(
      'SELECT id, title, start_time, end_time, category FROM routine_template_items WHERE template_id = ? ORDER BY start_time ASC'
    );

    const result = templates.map((t) => ({
      id: t.id,
      name: t.name,
      created_at: t.created_at,
      items: itemsStmt.all(t.id),
    }));
    return res.json({ templates: result });
  });

  // FR-7: Save routine as template
  router.post('/templates', validateBody(createTemplateSchema), (req, res) => {
    const { name, sourceDate, items: suppliedItems } = req.validatedBody;
    let itemsToSave = suppliedItems;

    if (!itemsToSave || itemsToSave.length === 0) {
      if (!sourceDate) {
        return res.status(400).json({
          error: 'Provide either a source date with routine items or a list of items',
        });
      }
      itemsToSave = db
        .prepare(
          'SELECT title, start_time, end_time, category FROM routine_items WHERE user_id = ? AND date = ? ORDER BY start_time ASC'
        )
        .all(req.user.id, sourceDate);
    }

    if (!itemsToSave.length) {
      return res.status(400).json({ error: 'Cannot save an empty routine as a template' });
    }

    const tInfo = db
      .prepare('INSERT INTO routine_templates (user_id, name) VALUES (?, ?)')
      .run(req.user.id, name);
    const templateId = Number(tInfo.lastInsertRowid);

    const insertItem = db.prepare(
      'INSERT INTO routine_template_items (template_id, title, start_time, end_time, category) VALUES (?, ?, ?, ?, ?)'
    );
    for (const item of itemsToSave) {
      insertItem.run(templateId, item.title, item.start_time, item.end_time, item.category);
    }

    const savedItems = db
      .prepare(
        'SELECT id, title, start_time, end_time, category FROM routine_template_items WHERE template_id = ? ORDER BY start_time ASC'
      )
      .all(templateId);

    return res.status(201).json({
      template: { id: templateId, name, items: savedItems },
    });
  });

  // FR-7: Delete template
  router.delete('/templates/:templateId', (req, res) => {
    const templateId = parsePositiveIntId(req.params.templateId);
    if (!templateId) return res.status(400).json({ error: 'Invalid template ID' });

    const info = db
      .prepare('DELETE FROM routine_templates WHERE id = ? AND user_id = ?')
      .run(templateId, req.user.id);
    if (info.changes === 0) {
      return res.status(404).json({ error: 'Template not found' });
    }
    return res.json({ ok: true });
  });

  // FR-7: Apply template to another date
  router.post(
    '/templates/:templateId/apply',
    validateBody(applyTemplateSchema),
    (req, res) => {
      const templateId = parsePositiveIntId(req.params.templateId);
      if (!templateId) return res.status(400).json({ error: 'Invalid template ID' });

      const template = db
        .prepare('SELECT id, name FROM routine_templates WHERE id = ? AND user_id = ?')
        .get(templateId, req.user.id);
      if (!template) {
        return res.status(404).json({ error: 'Template not found' });
      }

      const templateItems = db
        .prepare(
          'SELECT title, start_time, end_time, category FROM routine_template_items WHERE template_id = ? ORDER BY start_time ASC'
        )
        .all(templateId);

      const { date, mode } = req.validatedBody;
      if (mode === 'replace') {
        db.prepare('DELETE FROM routine_items WHERE user_id = ? AND date = ?').run(
          req.user.id,
          date
        );
      }

      const insertStmt = db.prepare(
        'INSERT INTO routine_items (user_id, date, title, start_time, end_time, category, is_done) VALUES (?, ?, ?, ?, ?, ?, 0)'
      );
      for (const item of templateItems) {
        insertStmt.run(
          req.user.id,
          date,
          item.title,
          item.start_time,
          item.end_time,
          item.category
        );
      }

      const updated = db
        .prepare(
          'SELECT * FROM routine_items WHERE user_id = ? AND date = ? ORDER BY start_time ASC, id ASC'
        )
        .all(req.user.id, date)
        .map(formatItem);

      return res.json({ date, items: updated });
    }
  );

  // FR-6: List routine items for a date
  router.get('/', (req, res) => {
    const date = typeof req.query.date === 'string' ? req.query.date : formatLocalDate();
    if (!isValidDateString(date)) {
      return res.status(400).json({ error: 'Invalid date query parameter (expected YYYY-MM-DD)' });
    }
    const items = db
      .prepare(
        'SELECT * FROM routine_items WHERE user_id = ? AND date = ? ORDER BY start_time ASC, id ASC'
      )
      .all(req.user.id, date)
      .map(formatItem);

    return res.json({ date, items });
  });

  // FR-5: Create routine item
  router.post('/', validateBody(routineItemSchema), (req, res) => {
    const { date, title, start_time, end_time, category, is_done } = req.validatedBody;
    const info = db
      .prepare(
        'INSERT INTO routine_items (user_id, date, title, start_time, end_time, category, is_done) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run(req.user.id, date, title, start_time, end_time, category, is_done ? 1 : 0);

    const row = db
      .prepare('SELECT * FROM routine_items WHERE id = ? AND user_id = ?')
      .get(Number(info.lastInsertRowid), req.user.id);

    return res.status(201).json({ item: formatItem(row) });
  });

  // FR-5: Update routine item
  router.put('/:id', validateBody(routineUpdateSchema), (req, res) => {
    const id = parsePositiveIntId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid routine item ID' });

    const existing = db
      .prepare('SELECT * FROM routine_items WHERE id = ? AND user_id = ?')
      .get(id, req.user.id);
    if (!existing) {
      return res.status(404).json({ error: 'Routine item not found' });
    }

    const next = {
      date: req.validatedBody.date ?? existing.date,
      title: req.validatedBody.title ?? existing.title,
      start_time: req.validatedBody.start_time ?? existing.start_time,
      end_time: req.validatedBody.end_time ?? existing.end_time,
      category: req.validatedBody.category ?? existing.category,
      is_done:
        req.validatedBody.is_done !== undefined
          ? req.validatedBody.is_done
            ? 1
            : 0
          : existing.is_done,
    };

    if (timeToMinutes(next.end_time) <= timeToMinutes(next.start_time)) {
      return res.status(400).json({ error: 'End time must be after start time' });
    }

    db.prepare(
      'UPDATE routine_items SET date = ?, title = ?, start_time = ?, end_time = ?, category = ?, is_done = ? WHERE id = ? AND user_id = ?'
    ).run(
      next.date,
      next.title,
      next.start_time,
      next.end_time,
      next.category,
      next.is_done,
      id,
      req.user.id
    );

    const updated = db
      .prepare('SELECT * FROM routine_items WHERE id = ? AND user_id = ?')
      .get(id, req.user.id);
    return res.json({ item: formatItem(updated) });
  });

  // FR-8: Toggle done / not done
  router.patch('/:id/done', validateBody(toggleDoneSchema), (req, res) => {
    const id = parsePositiveIntId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid routine item ID' });

    const info = db
      .prepare('UPDATE routine_items SET is_done = ? WHERE id = ? AND user_id = ?')
      .run(req.validatedBody.is_done ? 1 : 0, id, req.user.id);
    if (info.changes === 0) {
      return res.status(404).json({ error: 'Routine item not found' });
    }
    const updated = db
      .prepare('SELECT * FROM routine_items WHERE id = ? AND user_id = ?')
      .get(id, req.user.id);
    return res.json({ item: formatItem(updated) });
  });

  // FR-5: Delete routine item
  router.delete('/:id', (req, res) => {
    const id = parsePositiveIntId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Invalid routine item ID' });

    const info = db
      .prepare('DELETE FROM routine_items WHERE id = ? AND user_id = ?')
      .run(id, req.user.id);
    if (info.changes === 0) {
      return res.status(404).json({ error: 'Routine item not found' });
    }
    return res.json({ ok: true });
  });

  return router;
}
