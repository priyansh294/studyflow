import jwt from 'jsonwebtoken';
import { config } from '../config.js';

export function signSessionToken(user) {
  return jwt.sign(
    { sub: String(user.id), email: user.email },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn, algorithm: 'HS256' }
  );
}

export function setSessionCookie(res, token) {
  res.cookie(config.cookieName, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProd,
    maxAge: config.cookieMaxAgeMs,
    path: '/',
  });
}

export function clearSessionCookie(res) {
  res.clearCookie(config.cookieName, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProd,
    path: '/',
  });
}

export function createRequireAuth(db) {
  const findUserStmt = db.prepare(
    'SELECT id, name, email, created_at FROM users WHERE id = ?'
  );

  return function requireAuth(req, res, next) {
    try {
      let token = req.cookies?.[config.cookieName];
      if (!token) {
        const authHeader = req.headers.authorization;
        if (authHeader && authHeader.startsWith('Bearer ')) {
          token = authHeader.slice(7).trim();
        }
      }
      if (!token) {
        return res.status(401).json({ error: 'Authentication required' });
      }
      const payload = jwt.verify(token, config.jwtSecret, {
        algorithms: ['HS256'],
      });
      const userId = Number(payload.sub);
      if (!Number.isInteger(userId) || userId <= 0) {
        return res.status(401).json({ error: 'Invalid session token' });
      }
      const user = findUserStmt.get(userId);
      if (!user) {
        clearSessionCookie(res);
        return res.status(401).json({ error: 'Account no longer exists' });
      }
      req.user = user;
      return next();
    } catch {
      return res.status(401).json({ error: 'Session expired or invalid' });
    }
  };
}
