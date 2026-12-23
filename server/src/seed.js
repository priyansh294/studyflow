import bcrypt from 'bcryptjs';
import { config } from './config.js';
import { createDatabase } from './db.js';
import { formatLocalDate, getMonthBounds, getPreviousMonth } from './utils/dates.js';
import { seedFriendsForDemo } from './seedFriends.js';

const db = createDatabase(config.dbPath);

const DEMO_EMAIL = 'demo@studyflow.app';
const DEMO_PASS = 'StudyPass123!';

async function seed() {
  let user = db.prepare('SELECT id FROM users WHERE email = ?').get(DEMO_EMAIL);
  if (user) {
    console.log(`[seed] Demo user (${DEMO_EMAIL}) already exists. Skipping duplicate seed.`);
    return;
  }

  const hash = await bcrypt.hash(DEMO_PASS, 10);
  const info = db
    .prepare('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)')
    .run('Aarav Mehta', DEMO_EMAIL, hash);
  const userId = Number(info.lastInsertRowid);

  const today = formatLocalDate();
  const now = new Date();
  const curYear = now.getFullYear();
  const curMonth = now.getMonth() + 1;

  // Today's routine items
  const routineItems = [
    ['06:30', '07:15', 'Morning run & mobility', 'exercise', 1],
    ['08:00', '10:00', 'Mathematics — Linear Algebra problem set', 'study', 1],
    ['10:00', '10:30', 'Coffee break & walk', 'rest', 1],
    ['10:30', '12:30', 'Computer Science — Algorithms & Graphs', 'study', 0],
    ['12:30', '14:00', 'Lunch & power nap', 'rest', 0],
    ['14:00', '16:00', 'Physics — Electromagnetism notes', 'study', 0],
    ['16:30', '17:30', 'English Literature — Essay draft', 'study', 0],
    ['18:00', '18:45', 'Strength training', 'exercise', 0],
    ['20:00', '21:00', 'Review flashcards & plan tomorrow', 'other', 0],
  ];
  const insertRoutine = db.prepare(
    'INSERT INTO routine_items (user_id, date, title, start_time, end_time, category, is_done) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  for (const [start, end, title, category, done] of routineItems) {
    insertRoutine.run(userId, today, title, start, end, category, done);
  }

  // Saved reusable templates
  const tpl1 = Number(
    db
      .prepare('INSERT INTO routine_templates (user_id, name) VALUES (?, ?)')
      .run(userId, 'Focused Weekday Schedule').lastInsertRowid
  );
  const insertTplItem = db.prepare(
    'INSERT INTO routine_template_items (template_id, title, start_time, end_time, category) VALUES (?, ?, ?, ?, ?)'
  );
  for (const [start, end, title, category] of routineItems) {
    insertTplItem.run(tpl1, title, start, end, category);
  }

  const tpl2 = Number(
    db
      .prepare('INSERT INTO routine_templates (user_id, name) VALUES (?, ?)')
      .run(userId, 'Weekend Deep Revision').lastInsertRowid
  );
  const weekendItems = [
    ['08:00', '08:45', 'Yoga & stretch', 'exercise'],
    ['09:30', '12:00', 'Mock exam practice', 'study'],
    ['12:00', '13:30', 'Lunch & rest', 'rest'],
    ['14:00', '16:30', 'Error review & weak topics', 'study'],
    ['17:00', '18:00', 'Weekly reflection & planning', 'other'],
  ];
  for (const [start, end, title, category] of weekendItems) {
    insertTplItem.run(tpl2, title, start, end, category);
  }

  // Subjects & multi-month progress data (trailing 12 months including current month)
  const subjects = ['Mathematics', 'Computer Science', 'Physics', 'Literature'];
  const notesBySubject = {
    Mathematics: ['Matrix eigenvalues', 'Vector spaces drill', 'Integration practice', 'Proof review'],
    'Computer Science': ['Dijkstra & BFS', 'Dynamic programming', 'SQL indexing lab', 'System design reading'],
    Physics: ['Gauss law problems', 'Faraday induction notes', 'Circuit lab report', 'Wave optics'],
    Literature: ['Thesis outline', 'Annotated bibliography', 'Chapter 4 analysis', 'Editing pass'],
  };

  // Build 12 months ending at current month
  const months = [];
  let y = curYear;
  let m = curMonth;
  for (let i = 0; i < 12; i++) {
    months.unshift({ year: y, month: m, idx: 11 - i });
    const p = getPreviousMonth(y, m);
    y = p.year;
    m = p.month;
  }

  const insertPlan = db.prepare(
    'INSERT INTO study_plans (user_id, month, year, monthly_goal, goal_hours, goal_topics) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const insertTopic = db.prepare(
    'INSERT INTO plan_topics (plan_id, user_id, subject, topic, target_hours, deadline, status) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  const insertLog = db.prepare(
    'INSERT INTO progress_logs (user_id, date, subject, hours_studied, tasks_completed, notes) VALUES (?, ?, ?, ?, ?, ?)'
  );

  const monthHourTargets = [58, 64, 62, 72, 78, 70, 82, 88, 92, 96, 102, 84];

  months.forEach((entry, i) => {
    const bounds = getMonthBounds(entry.year, entry.month);
    const targetHours = monthHourTargets[i] + 8;
    const isCurrent = entry.year === curYear && entry.month === curMonth;

    const goalText = isCurrent
      ? 'Finish core exam revision and maintain 3+ focused hours daily.'
      : `Build consistency and hit ${targetHours} study hours.`;

    const planId = Number(
      insertPlan.run(userId, entry.month, entry.year, goalText, targetHours, 8).lastInsertRowid
    );

    const mm = String(entry.month).padStart(2, '0');
    const topicTemplates = [
      ['Mathematics', 'Linear Algebra & Matrices', 24, `${entry.year}-${mm}-08`],
      ['Mathematics', 'Multivariable Calculus', 16, `${entry.year}-${mm}-18`],
      ['Computer Science', 'Graph Algorithms', 22, `${entry.year}-${mm}-12`],
      ['Computer Science', 'Dynamic Programming', 18, `${entry.year}-${mm}-24`],
      ['Physics', 'Electrostatics Review', 14, `${entry.year}-${mm}-15`],
      ['Physics', 'Electromagnetic Induction', 14, `${entry.year}-${mm}-27`],
      ['Literature', 'Modernist Fiction Essay', 10, `${entry.year}-${mm}-20`],
      ['Literature', 'Critical Reading Notes', 8, `${entry.year}-${mm}-28`],
    ];

    topicTemplates.forEach(([subject, topic, hrs, deadline], tIdx) => {
      let status = 'completed';
      if (isCurrent) {
        status = tIdx < 3 ? 'completed' : tIdx < 6 ? 'in progress' : 'not started';
      } else if (tIdx === 7 && i % 3 === 0) {
        status = 'in progress';
      }
      const safeDay = Math.min(Number(deadline.slice(-2)), bounds.daysInMonth);
      const safeDeadline = `${entry.year}-${mm}-${String(safeDay).padStart(2, '0')}`;
      insertTopic.run(planId, userId, subject, topic, Math.round((hrs / 126) * targetHours), safeDeadline, status);
    });

    // Generate deterministic, realistic progress logs across each month
    const maxDay = isCurrent ? Math.max(1, now.getDate()) : bounds.daysInMonth;
    const totalBudget = monthHourTargets[i];
    const logCount = Math.min(maxDay, isCurrent ? 16 : 22);
    const basePerLog = totalBudget / logCount;

    for (let d = 0; d < logCount; d++) {
      const dayNum = Math.min(maxDay, Math.max(1, Math.round(((d + 0.5) / logCount) * maxDay)));
      const dateStr = `${entry.year}-${mm}-${String(dayNum).padStart(2, '0')}`;
      const subject = subjects[(i + d) % subjects.length];
      const variance = ((d * 7 + i * 3) % 5) * 0.25 - 0.5;
      const hrs = Math.max(0.75, Math.round((basePerLog + variance) * 4) / 4);
      const tasks = Math.max(1, Math.round(hrs / 1.2));
      const notesList = notesBySubject[subject];
      const note = notesList[(d + i) % notesList.length];
      insertLog.run(userId, dateStr, subject, hrs, tasks, note);
    }
  });

  console.log(`[seed] Seeded demo account successfully!`);
  console.log(`[seed] Email: ${DEMO_EMAIL}`);
  console.log(`[seed] Password: ${DEMO_PASS}`);
  await seedFriendsForDemo(db);
}

seed().catch((err) => {
  console.error('[seed] Failed:', err);
  process.exit(1);
});
