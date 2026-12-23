import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import { parsePositiveIntId, validateBody } from '../middleware/validate.js';
import {
  formatLocalDate,
  getMonthBounds,
  getWeekBounds,
  round2,
} from '../utils/dates.js';

const addFriendSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').max(160),
});

const createRoomSchema = z.object({
  name: z.string().trim().min(2, 'Room name must be at least 2 characters').max(60),
});

const joinRoomSchema = z.object({
  invite_code: z.string().trim().min(4, 'Enter a valid invite code').max(20),
});

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateInviteCode(db) {
  const existsStmt = db.prepare('SELECT id FROM study_rooms WHERE invite_code = ?');
  for (let attempt = 0; attempt < 20; attempt++) {
    const bytes = crypto.randomBytes(6);
    let suffix = '';
    for (let i = 0; i < 6; i++) {
      suffix += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length];
    }
    const code = `SF-${suffix}`;
    if (!existsStmt.get(code)) return code;
  }
  return `SF-${Date.now().toString(36).slice(-6).toUpperCase()}`;
}

export function createFriendsRouter(db, requireAuth) {
  const router = express.Router();
  router.use(requireAuth);

  // List current user's direct friends (privacy-safe: id & name only)
  router.get('/list', (req, res) => {
    const friends = db
      .prepare(
        `SELECT u.id, u.name, f.created_at AS added_at
         FROM friendships f
         JOIN users u ON u.id = f.friend_id
         WHERE f.user_id = ?
         ORDER BY LOWER(u.name) ASC`
      )
      .all(req.user.id);
    return res.json({ friends });
  });

  // Add friend mutually by email
  router.post('/add', validateBody(addFriendSchema), (req, res) => {
    const email = req.validatedBody.email.toLowerCase();
    const target = db
      .prepare('SELECT id, name, email FROM users WHERE email = ?')
      .get(email);

    if (!target) {
      return res.status(404).json({
        error: 'No StudyFlow account found with that email. Ask your friend to register first or share a Study Room invite code!',
      });
    }
    if (target.id === req.user.id) {
      return res.status(400).json({ error: 'You cannot add yourself as a friend.' });
    }

    const existing = db
      .prepare('SELECT id FROM friendships WHERE user_id = ? AND friend_id = ?')
      .get(req.user.id, target.id);
    if (existing) {
      return res.status(409).json({ error: `${target.name} is already in your friends list.` });
    }

    const insert = db.prepare(
      'INSERT OR IGNORE INTO friendships (user_id, friend_id) VALUES (?, ?)'
    );
    insert.run(req.user.id, target.id);
    insert.run(target.id, req.user.id);

    return res.status(201).json({
      friend: { id: target.id, name: target.name },
      message: `${target.name} added to your friends list!`,
    });
  });

  // Remove a mutual friend
  router.delete('/:friendId', (req, res) => {
    const friendId = parsePositiveIntId(req.params.friendId);
    if (!friendId) return res.status(400).json({ error: 'Invalid friend ID' });

    const del = db.prepare(
      'DELETE FROM friendships WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)'
    );
    const info = del.run(req.user.id, friendId, friendId, req.user.id);
    if (info.changes === 0) {
      return res.status(404).json({ error: 'Friend not found' });
    }
    return res.json({ ok: true });
  });

  // List study rooms the user belongs to
  router.get('/rooms', (req, res) => {
    const rooms = db
      .prepare(
        `SELECT r.id, r.name, r.invite_code, r.created_by, r.created_at,
                (SELECT COUNT(*) FROM study_room_members m2 WHERE m2.room_id = r.id) AS member_count
         FROM study_rooms r
         JOIN study_room_members m ON m.room_id = r.id
         WHERE m.user_id = ?
         ORDER BY r.created_at DESC`
      )
      .all(req.user.id)
      .map((r) => ({
        ...r,
        isOwner: r.created_by === req.user.id,
      }));
    return res.json({ rooms });
  });

  // Create a study room with an auto-generated invite code
  router.post('/rooms', validateBody(createRoomSchema), (req, res) => {
    const { name } = req.validatedBody;
    const inviteCode = generateInviteCode(db);

    const info = db
      .prepare('INSERT INTO study_rooms (name, invite_code, created_by) VALUES (?, ?, ?)')
      .run(name, inviteCode, req.user.id);
    const roomId = Number(info.lastInsertRowid);

    db.prepare('INSERT INTO study_room_members (room_id, user_id) VALUES (?, ?)').run(
      roomId,
      req.user.id
    );

    return res.status(201).json({
      room: {
        id: roomId,
        name,
        invite_code: inviteCode,
        created_by: req.user.id,
        member_count: 1,
        isOwner: true,
      },
    });
  });

  // Join a study room via invite code
  router.post('/rooms/join', validateBody(joinRoomSchema), (req, res) => {
    const code = req.validatedBody.invite_code.toUpperCase();
    const room = db
      .prepare('SELECT id, name, invite_code, created_by FROM study_rooms WHERE UPPER(invite_code) = ?')
      .get(code);

    if (!room) {
      return res.status(404).json({ error: 'No study room found with that invite code.' });
    }

    const existing = db
      .prepare('SELECT id FROM study_room_members WHERE room_id = ? AND user_id = ?')
      .get(room.id, req.user.id);
    if (existing) {
      return res.status(409).json({ error: `You are already a member of "${room.name}".` });
    }

    db.prepare('INSERT INTO study_room_members (room_id, user_id) VALUES (?, ?)').run(
      room.id,
      req.user.id
    );

    const countRow = db
      .prepare('SELECT COUNT(*) AS cnt FROM study_room_members WHERE room_id = ?')
      .get(room.id);

    return res.json({
      room: {
        ...room,
        member_count: Number(countRow.cnt),
        isOwner: room.created_by === req.user.id,
      },
    });
  });

  // Leave a study room
  router.post('/rooms/:roomId/leave', (req, res) => {
    const roomId = parsePositiveIntId(req.params.roomId);
    if (!roomId) return res.status(400).json({ error: 'Invalid room ID' });

    const info = db
      .prepare('DELETE FROM study_room_members WHERE room_id = ? AND user_id = ?')
      .run(roomId, req.user.id);
    if (info.changes === 0) {
      return res.status(404).json({ error: 'You are not a member of this room' });
    }

    const remaining = db
      .prepare('SELECT COUNT(*) AS cnt FROM study_room_members WHERE room_id = ?')
      .get(roomId);
    if (Number(remaining.cnt) === 0) {
      db.prepare('DELETE FROM study_rooms WHERE id = ?').run(roomId);
    }
    return res.json({ ok: true });
  });

  // Delete a study room (owner only)
  router.delete('/rooms/:roomId', (req, res) => {
    const roomId = parsePositiveIntId(req.params.roomId);
    if (!roomId) return res.status(400).json({ error: 'Invalid room ID' });

    const info = db
      .prepare('DELETE FROM study_rooms WHERE id = ? AND created_by = ?')
      .run(roomId, req.user.id);
    if (info.changes === 0) {
      return res.status(404).json({ error: 'Study room not found or you are not the owner' });
    }
    return res.json({ ok: true });
  });

  // Leaderboard: Weekly / Monthly / All-time ranked by study/focus hours
  router.get('/leaderboard', (req, res) => {
    const period = ['weekly', 'monthly', 'all'].includes(req.query.period)
      ? req.query.period
      : 'weekly';
    const scope = req.query.scope === 'room' ? 'room' : 'friends';
    const refDate =
      typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? req.query.date
        : formatLocalDate();

    let participantRows = [];
    let roomInfo = null;

    if (scope === 'room') {
      const roomId = parsePositiveIntId(req.query.roomId);
      if (!roomId) {
        return res.status(400).json({ error: 'Valid roomId is required for room leaderboard' });
      }
      const membership = db
        .prepare('SELECT id FROM study_room_members WHERE room_id = ? AND user_id = ?')
        .get(roomId, req.user.id);
      if (!membership) {
        return res.status(403).json({ error: 'You are not a member of this study room' });
      }
      roomInfo = db
        .prepare('SELECT id, name, invite_code FROM study_rooms WHERE id = ?')
        .get(roomId);
      participantRows = db
        .prepare(
          `SELECT u.id, u.name
           FROM study_room_members m
           JOIN users u ON u.id = m.user_id
           WHERE m.room_id = ?`
        )
        .all(roomId);
    } else {
      participantRows = db
        .prepare(
          `SELECT id, name FROM users WHERE id = ?
           UNION
           SELECT u.id, u.name
           FROM friendships f
           JOIN users u ON u.id = f.friend_id
           WHERE f.user_id = ?`
        )
        .all(req.user.id, req.user.id);
    }

    let rangeStart = null;
    let rangeEnd = null;
    let periodLabel = 'All Time';

    if (period === 'weekly') {
      const wb = getWeekBounds(refDate);
      rangeStart = wb.start;
      rangeEnd = wb.end;
      periodLabel = `${wb.start} to ${wb.end}`;
    } else if (period === 'monthly') {
      const [y, m] = refDate.split('-').map(Number);
      const mb = getMonthBounds(y, m);
      rangeStart = mb.start;
      rangeEnd = mb.end;
      periodLabel = `${mb.start.slice(0, 7)}`;
    }

    const logRangeStmt = db.prepare(
      `SELECT COALESCE(SUM(hours_studied), 0) AS hours,
              COALESCE(SUM(tasks_completed), 0) AS tasks
       FROM progress_logs
       WHERE user_id = ? AND date BETWEEN ? AND ?`
    );
    const logAllStmt = db.prepare(
      `SELECT COALESCE(SUM(hours_studied), 0) AS hours,
              COALESCE(SUM(tasks_completed), 0) AS tasks
       FROM progress_logs
       WHERE user_id = ?`
    );
    const focusRangeStmt = db.prepare(
      `SELECT COALESCE(SUM(duration_seconds), 0) AS seconds,
              COUNT(*) AS sessions
       FROM focus_sessions
       WHERE user_id = ? AND status = 'completed' AND date BETWEEN ? AND ?`
    );
    const focusAllStmt = db.prepare(
      `SELECT COALESCE(SUM(duration_seconds), 0) AS seconds,
              COUNT(*) AS sessions
       FROM focus_sessions
       WHERE user_id = ? AND status = 'completed'`
    );

    const entries = participantRows.map((p) => {
      const logStat =
        period === 'all'
          ? logAllStmt.get(p.id)
          : logRangeStmt.get(p.id, rangeStart, rangeEnd);
      const focusStat =
        period === 'all'
          ? focusAllStmt.get(p.id)
          : focusRangeStmt.get(p.id, rangeStart, rangeEnd);

      const totalHours = round2(logStat.hours);
      const focusMinutes = Math.round(Number(focusStat.seconds) / 60);
      const focusHours = round2(Number(focusStat.seconds) / 3600);

      return {
        userId: p.id,
        name: p.name,
        isCurrentUser: p.id === req.user.id,
        totalHours,
        tasksCompleted: Number(logStat.tasks),
        focusMinutes,
        focusHours,
        focusSessions: Number(focusStat.sessions),
      };
    });

    entries.sort(
      (a, b) =>
        b.totalHours - a.totalHours ||
        b.focusMinutes - a.focusMinutes ||
        b.focusSessions - a.focusSessions ||
        a.name.localeCompare(b.name)
    );

    const leaderHours = entries[0]?.totalHours || 0;
    const ranked = entries.map((entry, idx) => ({
      rank: idx + 1,
      ...entry,
      gapToLeader: round2(Math.max(0, leaderHours - entry.totalHours)),
      progressPct: leaderHours > 0 ? Math.round((entry.totalHours / leaderHours) * 100) : 0,
    }));

    return res.json({
      period,
      periodLabel,
      scope,
      room: roomInfo,
      rangeStart,
      rangeEnd,
      leaderHours,
      currentUserRank: ranked.find((r) => r.isCurrentUser)?.rank || null,
      entries: ranked,
    });
  });

  return router;
}
