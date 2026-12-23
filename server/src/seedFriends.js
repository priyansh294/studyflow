import { pathToFileURL } from 'node:url';
import bcrypt from 'bcryptjs';
import { config } from './config.js';
import { createDatabase } from './db.js';
import { formatLocalDate, getWeekBounds } from './utils/dates.js';

const DEMO_EMAIL = 'demo@studyflow.app';
const FRIEND_PASS = 'StudyPass123!';

const DEMO_FRIENDS = [
  {
    name: 'Maya Patel',
    email: 'maya@studyflow.app',
    weekHours: 14.5,
    monthExtra: 82,
    priorMonthExtra: 190,
    subjects: ['Computer Science', 'Mathematics'],
    sessions: [
      { subject: 'Computer Science', mode: 'pomodoro', mins: 50, notes: 'Graph traversal drills' },
      { subject: 'Mathematics', mode: 'pomodoro', mins: 50, notes: 'Linear transformations' },
      { subject: 'Computer Science', mode: 'custom', mins: 75, notes: 'DP problem set' },
      { subject: 'Mathematics', mode: 'stopwatch', mins: 45, notes: 'Mock quiz review' },
    ],
  },
  {
    name: 'Rohan Verma',
    email: 'rohan@studyflow.app',
    weekHours: 11.25,
    monthExtra: 64,
    priorMonthExtra: 140,
    subjects: ['Physics', 'Mathematics'],
    sessions: [
      { subject: 'Physics', mode: 'pomodoro', mins: 50, notes: 'Optics derivations' },
      { subject: 'Mathematics', mode: 'pomodoro', mins: 25, notes: 'Integration practice' },
      { subject: 'Physics', mode: 'custom', mins: 60, notes: 'Problem sheet 6' },
    ],
  },
  {
    name: 'Sofia Chen',
    email: 'sofia@studyflow.app',
    weekHours: 9.0,
    monthExtra: 55,
    priorMonthExtra: 215,
    subjects: ['Literature', 'Economics'],
    sessions: [
      { subject: 'Literature', mode: 'pomodoro', mins: 50, notes: 'Critical essay outline' },
      { subject: 'Economics', mode: 'stopwatch', mins: 40, notes: 'Macro policy summary' },
    ],
  },
];

export async function seedFriendsForDemo(db) {
  const demo = db.prepare('SELECT id, name FROM users WHERE email = ?').get(DEMO_EMAIL);
  if (!demo) {
    console.log('[seed-friends] Demo user not found. Run `npm run seed` first.');
    return;
  }

  const today = formatLocalDate();
  const week = getWeekBounds(today);
  const now = new Date();
  const curY = now.getFullYear();
  const curM = now.getMonth() + 1;
  const mm = String(curM).padStart(2, '0');
  const prevY = curM === 1 ? curY - 1 : curY;
  const prevM = curM === 1 ? 12 : curM - 1;
  const pmm = String(prevM).padStart(2, '0');

  // Ensure demo study room exists
  let room = db.prepare('SELECT id FROM study_rooms WHERE invite_code = ?').get('SF-DEMO26');
  if (!room) {
    const info = db
      .prepare('INSERT INTO study_rooms (name, invite_code, created_by) VALUES (?, ?, ?)')
      .run('Winter Exam Sprint', 'SF-DEMO26', demo.id);
    room = { id: Number(info.lastInsertRowid) };
  }
  db.prepare('INSERT OR IGNORE INTO study_room_members (room_id, user_id) VALUES (?, ?)').run(
    room.id,
    demo.id
  );

  // Give demo user a couple of focus sessions if they have none yet
  const demoFocusCount = Number(
    db.prepare('SELECT COUNT(*) AS c FROM focus_sessions WHERE user_id = ?').get(demo.id).c
  );
  if (demoFocusCount === 0) {
    const insDemoFocus = db.prepare(
      `INSERT INTO focus_sessions (user_id, subject, mode, planned_minutes, duration_seconds, started_at, ended_at, date, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?)`
    );
    const iso = new Date().toISOString();
    insDemoFocus.run(demo.id, 'Computer Science', 'pomodoro', 50, 3000, iso, iso, today, 'Graph algorithms focus block');
    insDemoFocus.run(demo.id, 'Mathematics', 'pomodoro', 25, 1500, iso, iso, week.start, 'Eigenvalue review');
    insDemoFocus.run(demo.id, 'Physics', 'custom', 45, 2700, iso, iso, week.start, 'Electromagnetism notes');
  }

  const hash = await bcrypt.hash(FRIEND_PASS, 10);

  for (const f of DEMO_FRIENDS) {
    let user = db.prepare('SELECT id FROM users WHERE email = ?').get(f.email);
    let created = false;
    if (!user) {
      const info = db
        .prepare('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)')
        .run(f.name, f.email, hash);
      user = { id: Number(info.lastInsertRowid) };
      created = true;
    }

    // Mutual friendship with demo user
    db.prepare('INSERT OR IGNORE INTO friendships (user_id, friend_id) VALUES (?, ?)').run(demo.id, user.id);
    db.prepare('INSERT OR IGNORE INTO friendships (user_id, friend_id) VALUES (?, ?)').run(user.id, demo.id);
    db.prepare('INSERT OR IGNORE INTO study_room_members (room_id, user_id) VALUES (?, ?)').run(room.id, user.id);

    if (created) {
      const insLog = db.prepare(
        `INSERT INTO progress_logs (user_id, date, subject, hours_studied, tasks_completed, notes)
         VALUES (?, ?, ?, ?, ?, ?)`
      );
      const insSession = db.prepare(
        `INSERT INTO focus_sessions (user_id, subject, mode, planned_minutes, duration_seconds, started_at, ended_at, date, status, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?)`
      );

      // Weekly entries (today + week start)
      const h1 = Math.round((f.weekHours * 0.55) * 4) / 4;
      const h2 = Math.round((f.weekHours - h1) * 4) / 4;
      insLog.run(user.id, today, f.subjects[0], h1, Math.max(1, Math.round(h1)), 'Focused sprint');
      if (week.start !== today) {
        insLog.run(user.id, week.start, f.subjects[1], h2, Math.max(1, Math.round(h2)), 'Problem solving');
      } else {
        insLog.run(user.id, today, f.subjects[1], h2, Math.max(1, Math.round(h2)), 'Problem solving');
      }

      // Spread monthly & prior-month entries realistically (never creating future dates)
      const spreadHours = (total, year, monthNum, noteText, maxDay = 27) => {
        const mStr = String(monthNum).padStart(2, '0');
        let remaining = total;
        let day = 1;
        while (remaining > 0.01 && day <= maxDay) {
          const chunk = Math.min(remaining, Math.round((3.0 + (day % 4) * 0.5) * 4) / 4);
          const dStr = `${year}-${mStr}-${String(day).padStart(2, '0')}`;
          const subj = f.subjects[day % f.subjects.length];
          insLog.run(user.id, dStr, subj, chunk, Math.max(1, Math.round(chunk / 1.2)), noteText);
          remaining = Math.round((remaining - chunk) * 100) / 100;
          day += 1;
        }
      };

      const maxCurrentDay = Math.max(1, Math.min(now.getDate() - 1, 27));
      // Subtract current week start offset so monthly total stays realistic without future-dated weekly inflation
      const pastMonthMax = Math.max(1, Math.min(maxCurrentDay, Number(week.start.slice(-2)) - 1 || 1));
      spreadHours(f.monthExtra, curY, curM, 'Monthly revision', pastMonthMax);
      spreadHours(f.priorMonthExtra, prevY, prevM, 'Previous month archive', 27);

      // Focus sessions
      const iso = new Date().toISOString();
      f.sessions.forEach((s, idx) => {
        const sDate = idx % 2 === 0 ? today : week.start;
        insSession.run(
          user.id,
          s.subject,
          s.mode,
          s.mode === 'stopwatch' ? null : s.mins,
          s.mins * 60,
          iso,
          iso,
          sDate,
          s.notes
        );
      });
    }
  }

  console.log('[seed-friends] Seeded demo friends & Study Room "Winter Exam Sprint" (invite code: SF-DEMO26)');
}

// Allow running directly via `node src/seedFriends.js`
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = createDatabase(config.dbPath);
  seedFriendsForDemo(db).catch((err) => {
    console.error('[seed-friends] Failed:', err);
    process.exit(1);
  });
}
