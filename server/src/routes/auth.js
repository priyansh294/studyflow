import crypto from 'node:crypto';
import express from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config.js';
import {
  clearSessionCookie,
  setSessionCookie,
  signSessionToken,
} from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  email: z.string().trim().email('Enter a valid email address').max(160),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

const profileSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  email: z.string().trim().email('Enter a valid email address').max(160),
});

const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128),
});

const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
});

const resetPasswordSchema = z.object({
  token: z.string().trim().min(16, 'Invalid reset token'),
  newPassword: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

function hashToken(raw) {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function createAuthRouter(db, requireAuth, { disableRateLimit = false } = {}) {
  const router = express.Router();

  const authLimiter = disableRateLimit
    ? (_req, _res, next) => next()
    : rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 40,
        standardHeaders: true,
        legacyHeaders: false,
        message: { error: 'Too many authentication attempts. Please try again later.' },
      });

  // FR-1: Register
  router.post('/register', authLimiter, validateBody(registerSchema), async (req, res) => {
    const { name, password } = req.validatedBody;
    const email = req.validatedBody.email.toLowerCase();

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const info = db
      .prepare('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)')
      .run(name, email, passwordHash);

    const user = db
      .prepare('SELECT id, name, email, created_at FROM users WHERE id = ?')
      .get(Number(info.lastInsertRowid));

    const token = signSessionToken(user);
    setSessionCookie(res, token);
    return res.status(201).json({ user });
  });

  // FR-2: Login
  router.post('/login', authLimiter, validateBody(loginSchema), async (req, res) => {
    const email = req.validatedBody.email.toLowerCase();
    const { password } = req.validatedBody;

    const userRow = db
      .prepare('SELECT id, name, email, password_hash, created_at FROM users WHERE email = ?')
      .get(email);
    if (!userRow) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const matches = await bcrypt.compare(password, userRow.password_hash);
    if (!matches) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const user = {
      id: userRow.id,
      name: userRow.name,
      email: userRow.email,
      created_at: userRow.created_at,
    };
    const token = signSessionToken(user);
    setSessionCookie(res, token);
    return res.json({ user });
  });

  // FR-2: Logout
  router.post('/logout', (_req, res) => {
    clearSessionCookie(res);
    return res.json({ ok: true });
  });

  // Current user session check
  router.get('/me', requireAuth, (req, res) => {
    return res.json({ user: req.user });
  });

  // FR-4: Edit profile
  router.put('/profile', requireAuth, validateBody(profileSchema), (req, res) => {
    const { name } = req.validatedBody;
    const email = req.validatedBody.email.toLowerCase();

    const conflict = db
      .prepare('SELECT id FROM users WHERE email = ? AND id != ?')
      .get(email, req.user.id);
    if (conflict) {
      return res.status(409).json({ error: 'That email is already used by another account' });
    }

    db.prepare('UPDATE users SET name = ?, email = ? WHERE id = ?').run(
      name,
      email,
      req.user.id
    );
    const updated = db
      .prepare('SELECT id, name, email, created_at FROM users WHERE id = ?')
      .get(req.user.id);

    const token = signSessionToken(updated);
    setSessionCookie(res, token);
    return res.json({ user: updated });
  });

  // Change password (authenticated)
  router.put(
    '/password',
    requireAuth,
    validateBody(passwordChangeSchema),
    async (req, res) => {
      const { currentPassword, newPassword } = req.validatedBody;
      const row = db
        .prepare('SELECT password_hash FROM users WHERE id = ?')
        .get(req.user.id);
      const ok = await bcrypt.compare(currentPassword, row.password_hash);
      if (!ok) {
        return res.status(400).json({ error: 'Current password is incorrect' });
      }
      const nextHash = await bcrypt.hash(newPassword, 10);
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
        nextHash,
        req.user.id
      );
      return res.json({ ok: true });
    }
  );

  // FR-3: Forgot password (email link flow; exposes devPreviewToken when not in production)
  router.post(
    '/forgot-password',
    authLimiter,
    validateBody(forgotPasswordSchema),
    (req, res) => {
      const email = req.validatedBody.email.toLowerCase();
      const user = db.prepare('SELECT id, email FROM users WHERE email = ?').get(email);

      let devResetUrl;
      let devResetToken;

      if (user) {
        const rawToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = hashToken(rawToken);
        const expiresAt = Date.now() + config.resetTokenTtlMs;

        // Invalidate previous unused tokens for this user
        db.prepare(
          'UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL'
        ).run(Date.now(), user.id);

        db.prepare(
          'INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)'
        ).run(user.id, tokenHash, expiresAt);

        const resetUrl = `${config.clientUrl}/reset-password?token=${rawToken}`;
        if (!config.isProd) {
          devResetUrl = resetUrl;
          devResetToken = rawToken;
          console.log(`[auth] Password reset link for ${user.email}: ${resetUrl}`);
        }
      }

      const payload = {
        message: 'If an account matches that email, a password reset link has been sent.',
      };
      if (devResetUrl) {
        payload.devResetUrl = devResetUrl;
        payload.devResetToken = devResetToken;
      }
      return res.json(payload);
    }
  );

  // FR-3: Reset password with token
  router.post(
    '/reset-password',
    authLimiter,
    validateBody(resetPasswordSchema),
    async (req, res) => {
      const { token, newPassword } = req.validatedBody;
      const tokenHash = hashToken(token);
      const record = db
        .prepare(
          'SELECT id, user_id, expires_at, used_at FROM password_reset_tokens WHERE token_hash = ?'
        )
        .get(tokenHash);

      if (!record || record.used_at !== null || record.expires_at < Date.now()) {
        return res.status(400).json({ error: 'Reset link is invalid or has expired' });
      }

      const nextHash = await bcrypt.hash(newPassword, 10);
      const now = Date.now();
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
        nextHash,
        record.user_id
      );
      db.prepare('UPDATE password_reset_tokens SET used_at = ? WHERE id = ?').run(
        now,
        record.id
      );
      clearSessionCookie(res);
      return res.json({ message: 'Password updated. You can now sign in.' });
    }
  );

  return router;
}
