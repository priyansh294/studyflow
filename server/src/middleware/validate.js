import { z } from 'zod';
import { isValidDateString } from '../utils/dates.js';

export const dateSchema = z
  .string()
  .refine(isValidDateString, { message: 'Date must be a valid YYYY-MM-DD value' });

export const timeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'Time must be in HH:MM (24-hour) format' });

export function validateBody(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      const first = result.error.issues[0];
      return res.status(400).json({
        error: first ? `${first.path.join('.') || 'field'}: ${first.message}` : 'Invalid input',
        details: result.error.issues.map((i) => ({
          field: i.path.join('.'),
          message: i.message,
        })),
      });
    }
    req.validatedBody = result.data;
    return next();
  };
}

export function parsePositiveIntId(raw) {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

export function errorHandler(err, _req, res, _next) {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Malformed JSON request body' });
  }
  console.error('[server error]', err);
  return res.status(500).json({ error: 'Internal server error' });
}
