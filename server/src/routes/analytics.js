import express from 'express';
import {
  MONTH_NAMES,
  MONTH_SHORT,
  computePercentChange,
  formatLocalDate,
  getMonthBounds,
  getPreviousMonth,
  round2,
} from '../utils/dates.js';

export function createAnalyticsRouter(db, requireAuth) {
  const router = express.Router();
  router.use(requireAuth);

  // FR-23: Dashboard summary
  router.get('/dashboard', (req, res) => {
    const today =
      typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? req.query.date
        : formatLocalDate();

    const [year, month] = today.split('-').map(Number);
    const prev = getPreviousMonth(year, month);
    const currentBounds = getMonthBounds(year, month);
    const prevBounds = getMonthBounds(prev.year, prev.month);

    const todayRoutine = db
      .prepare(
        'SELECT * FROM routine_items WHERE user_id = ? AND date = ? ORDER BY start_time ASC, id ASC'
      )
      .all(req.user.id, today)
      .map((r) => ({ ...r, is_done: Boolean(r.is_done) }));

    const doneRoutineCount = todayRoutine.filter((r) => r.is_done).length;

    const currentTotals = db
      .prepare(
        'SELECT COALESCE(SUM(hours_studied), 0) AS hours, COALESCE(SUM(tasks_completed), 0) AS tasks FROM progress_logs WHERE user_id = ? AND date BETWEEN ? AND ?'
      )
      .get(req.user.id, currentBounds.start, currentBounds.end);

    const prevTotals = db
      .prepare(
        'SELECT COALESCE(SUM(hours_studied), 0) AS hours, COALESCE(SUM(tasks_completed), 0) AS tasks FROM progress_logs WHERE user_id = ? AND date BETWEEN ? AND ?'
      )
      .get(req.user.id, prevBounds.start, prevBounds.end);

    const todayTotals = db
      .prepare(
        'SELECT COALESCE(SUM(hours_studied), 0) AS hours, COALESCE(SUM(tasks_completed), 0) AS tasks FROM progress_logs WHERE user_id = ? AND date = ?'
      )
      .get(req.user.id, today);

    const plan = db
      .prepare('SELECT * FROM study_plans WHERE user_id = ? AND month = ? AND year = ?')
      .get(req.user.id, month, year);

    let goalProgress = {
      hasPlan: Boolean(plan),
      monthlyGoal: plan?.monthly_goal || '',
      goalHours: Number(plan?.goal_hours || 0),
      actualHours: round2(currentTotals.hours),
      hoursPercent: 0,
      goalTopics: Number(plan?.goal_topics || 0),
      totalTopics: 0,
      completedTopics: 0,
      topicsPercent: 0,
    };

    if (plan) {
      const topicCounts = db
        .prepare(
          `SELECT COUNT(*) AS total,
                  SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed,
                  COALESCE(SUM(target_hours), 0) AS planned_hours
           FROM plan_topics WHERE plan_id = ? AND user_id = ?`
        )
        .get(plan.id, req.user.id);

      const effectiveGoalHours =
        goalProgress.goalHours > 0
          ? goalProgress.goalHours
          : round2(topicCounts.planned_hours);
      const effectiveGoalTopics =
        goalProgress.goalTopics > 0
          ? goalProgress.goalTopics
          : Number(topicCounts.total || 0);

      goalProgress = {
        ...goalProgress,
        goalHours: effectiveGoalHours,
        goalTopics: effectiveGoalTopics,
        totalTopics: Number(topicCounts.total || 0),
        completedTopics: Number(topicCounts.completed || 0),
        hoursPercent:
          effectiveGoalHours > 0
            ? Math.min(100, round2((goalProgress.actualHours / effectiveGoalHours) * 100))
            : 0,
        topicsPercent:
          effectiveGoalTopics > 0
            ? Math.min(100, round2((Number(topicCounts.completed || 0) / effectiveGoalTopics) * 100))
            : 0,
      };
    }

    // Last 6 months summary bar graph
    const summaryMonths = [];
    let y = year;
    let m = month;
    const monthsList = [];
    for (let i = 0; i < 6; i++) {
      monthsList.unshift({ year: y, month: m });
      const p = getPreviousMonth(y, m);
      y = p.year;
      m = p.month;
    }

    const rangeSumStmt = db.prepare(
      'SELECT COALESCE(SUM(hours_studied), 0) AS hours, COALESCE(SUM(tasks_completed), 0) AS tasks FROM progress_logs WHERE user_id = ? AND date BETWEEN ? AND ?'
    );
    for (const item of monthsList) {
      const b = getMonthBounds(item.year, item.month);
      const r = rangeSumStmt.get(req.user.id, b.start, b.end);
      summaryMonths.push({
        label: `${MONTH_SHORT[item.month - 1]} ${String(item.year).slice(-2)}`,
        month: item.month,
        year: item.year,
        hours: round2(r.hours),
        tasks: Number(r.tasks),
      });
    }

    // Upcoming deadlines in next 14 days
    const upcomingDeadlines = db
      .prepare(
        `SELECT pt.id, pt.subject, pt.topic, pt.deadline, pt.status
         FROM plan_topics pt
         WHERE pt.user_id = ? AND pt.deadline IS NOT NULL AND pt.deadline >= ? AND pt.status != 'completed'
         ORDER BY pt.deadline ASC
         LIMIT 5`
      )
      .all(req.user.id, today);

    return res.json({
      today,
      todayRoutine,
      routineStats: {
        total: todayRoutine.length,
        done: doneRoutineCount,
      },
      todayStats: {
        hours: round2(todayTotals.hours),
        tasks: Number(todayTotals.tasks),
      },
      monthStats: {
        month,
        year,
        label: `${MONTH_NAMES[month - 1]} ${year}`,
        hours: round2(currentTotals.hours),
        tasks: Number(currentTotals.tasks),
        prevHours: round2(prevTotals.hours),
        growth: computePercentChange(currentTotals.hours, prevTotals.hours),
      },
      goalProgress,
      summaryChart: summaryMonths,
      upcomingDeadlines,
    });
  });

  // FR-17..FR-22: Full Growth Graphs analytics endpoint
  router.get('/growth', (req, res) => {
    const now = new Date();
    const year = req.query.year ? Number(req.query.year) : now.getFullYear();
    const month = req.query.month ? Number(req.query.month) : now.getMonth() + 1;
    const subjectFilter =
      typeof req.query.subject === 'string' && req.query.subject.trim() && req.query.subject !== 'all'
        ? req.query.subject.trim()
        : null;

    if (
      !Number.isInteger(year) ||
      year < 2000 ||
      year > 2100 ||
      !Number.isInteger(month) ||
      month < 1 ||
      month > 12
    ) {
      return res.status(400).json({ error: 'Invalid month or year filter' });
    }

    // Available years across user data
    const yearRows = db
      .prepare(
        `SELECT DISTINCT yr FROM (
          SELECT CAST(substr(date, 1, 4) AS INTEGER) AS yr FROM progress_logs WHERE user_id = ?
          UNION
          SELECT year AS yr FROM study_plans WHERE user_id = ?
        ) ORDER BY yr DESC`
      )
      .all(req.user.id, req.user.id);
    const availableYearsSet = new Set([now.getFullYear(), year, ...yearRows.map((r) => r.yr)]);
    const availableYears = Array.from(availableYearsSet).sort((a, b) => b - a);

    // Available subjects across user data
    const subjectRows = db
      .prepare(
        `SELECT DISTINCT subject FROM (
          SELECT subject FROM progress_logs WHERE user_id = ?
          UNION
          SELECT subject FROM plan_topics WHERE user_id = ?
        ) ORDER BY LOWER(subject) ASC`
      )
      .all(req.user.id, req.user.id);
    const availableSubjects = subjectRows.map((r) => r.subject);

    // FR-17: Study hours per month (for selected year, optionally filtered by subject)
    const monthlySeries = [];
    for (let m = 1; m <= 12; m++) {
      const bounds = getMonthBounds(year, m);
      const logRow = subjectFilter
        ? db
            .prepare(
              'SELECT COALESCE(SUM(hours_studied), 0) AS hours, COALESCE(SUM(tasks_completed), 0) AS tasks FROM progress_logs WHERE user_id = ? AND date BETWEEN ? AND ? AND LOWER(subject) = LOWER(?)'
            )
            .get(req.user.id, bounds.start, bounds.end, subjectFilter)
        : db
            .prepare(
              'SELECT COALESCE(SUM(hours_studied), 0) AS hours, COALESCE(SUM(tasks_completed), 0) AS tasks FROM progress_logs WHERE user_id = ? AND date BETWEEN ? AND ?'
            )
            .get(req.user.id, bounds.start, bounds.end);

      const plan = db
        .prepare('SELECT id, goal_hours FROM study_plans WHERE user_id = ? AND month = ? AND year = ?')
        .get(req.user.id, m, year);

      let plannedHours = 0;
      let plannedTopics = 0;
      let completedTopics = 0;

      if (plan) {
        const topicRow = subjectFilter
          ? db
              .prepare(
                `SELECT COALESCE(SUM(target_hours), 0) AS target_hours,
                        COUNT(*) AS total_topics,
                        SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed_topics
                 FROM plan_topics WHERE plan_id = ? AND user_id = ? AND LOWER(subject) = LOWER(?)`
              )
              .get(plan.id, req.user.id, subjectFilter)
          : db
              .prepare(
                `SELECT COALESCE(SUM(target_hours), 0) AS target_hours,
                        COUNT(*) AS total_topics,
                        SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed_topics
                 FROM plan_topics WHERE plan_id = ? AND user_id = ?`
              )
              .get(plan.id, req.user.id);

        plannedHours = round2(topicRow.target_hours);
        if (!subjectFilter && plannedHours === 0 && Number(plan.goal_hours || 0) > 0) {
          plannedHours = round2(plan.goal_hours);
        }
        plannedTopics = Number(topicRow.total_topics || 0);
        completedTopics = Number(topicRow.completed_topics || 0);
      }

      monthlySeries.push({
        month: m,
        label: MONTH_SHORT[m - 1],
        fullLabel: `${MONTH_NAMES[m - 1]} ${year}`,
        actualHours: round2(logRow.hours),
        plannedHours,
        tasksCompleted: Number(logRow.tasks),
        plannedTopics,
        completedTopics,
      });
    }

    // FR-18: Study hours per subject for selected month (plus planned hours per subject for comparison)
    const selBounds = getMonthBounds(year, month);
    const actualBySubject = db
      .prepare(
        `SELECT subject, COALESCE(SUM(hours_studied), 0) AS hours, COALESCE(SUM(tasks_completed), 0) AS tasks
         FROM progress_logs
         WHERE user_id = ? AND date BETWEEN ? AND ?
         GROUP BY LOWER(subject)
         ORDER BY hours DESC`
      )
      .all(req.user.id, selBounds.start, selBounds.end);

    const selPlan = db
      .prepare('SELECT id FROM study_plans WHERE user_id = ? AND month = ? AND year = ?')
      .get(req.user.id, month, year);

    const plannedBySubject = selPlan
      ? db
          .prepare(
            `SELECT subject, COALESCE(SUM(target_hours), 0) AS target_hours,
                    COUNT(*) AS planned_topics,
                    SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed_topics
             FROM plan_topics
             WHERE plan_id = ? AND user_id = ?
             GROUP BY LOWER(subject)`
          )
          .all(selPlan.id, req.user.id)
      : [];

    const subjectMap = new Map();
    for (const r of actualBySubject) {
      const key = r.subject.toLowerCase();
      subjectMap.set(key, {
        subject: r.subject,
        actualHours: round2(r.hours),
        plannedHours: 0,
        tasksCompleted: Number(r.tasks),
        plannedTopics: 0,
        completedTopics: 0,
      });
    }
    for (const p of plannedBySubject) {
      const key = p.subject.toLowerCase();
      const existing = subjectMap.get(key) || {
        subject: p.subject,
        actualHours: 0,
        plannedHours: 0,
        tasksCompleted: 0,
        plannedTopics: 0,
        completedTopics: 0,
      };
      existing.plannedHours = round2(p.target_hours);
      existing.plannedTopics = Number(p.planned_topics || 0);
      existing.completedTopics = Number(p.completed_topics || 0);
      subjectMap.set(key, existing);
    }

    let bySubject = Array.from(subjectMap.values()).sort(
      (a, b) => b.actualHours - a.actualHours || b.plannedHours - a.plannedHours
    );
    if (subjectFilter) {
      bySubject = bySubject.filter(
        (s) => s.subject.toLowerCase() === subjectFilter.toLowerCase()
      );
    }

    // FR-21: Percentage change compared to previous month
    const prev = getPreviousMonth(year, month);
    const prevBounds = getMonthBounds(prev.year, prev.month);
    const prevLog = subjectFilter
      ? db
          .prepare(
            'SELECT COALESCE(SUM(hours_studied), 0) AS hours, COALESCE(SUM(tasks_completed), 0) AS tasks FROM progress_logs WHERE user_id = ? AND date BETWEEN ? AND ? AND LOWER(subject) = LOWER(?)'
          )
          .get(req.user.id, prevBounds.start, prevBounds.end, subjectFilter)
      : db
          .prepare(
            'SELECT COALESCE(SUM(hours_studied), 0) AS hours, COALESCE(SUM(tasks_completed), 0) AS tasks FROM progress_logs WHERE user_id = ? AND date BETWEEN ? AND ?'
          )
          .get(req.user.id, prevBounds.start, prevBounds.end);

    const selectedEntry = monthlySeries[month - 1];
    const hoursGrowth = computePercentChange(selectedEntry.actualHours, prevLog.hours);
    const tasksGrowth = computePercentChange(selectedEntry.tasksCompleted, prevLog.tasks);

    const totalYearHours = round2(
      monthlySeries.reduce((acc, m) => acc + m.actualHours, 0)
    );
    const totalYearTasks = monthlySeries.reduce((acc, m) => acc + m.tasksCompleted, 0);

    return res.json({
      filters: {
        year,
        month,
        monthName: MONTH_NAMES[month - 1],
        subject: subjectFilter || 'all',
        availableYears,
        availableSubjects,
      },
      summary: {
        selectedMonthHours: selectedEntry.actualHours,
        selectedMonthPlannedHours: selectedEntry.plannedHours,
        selectedMonthTasks: selectedEntry.tasksCompleted,
        previousMonthLabel: `${MONTH_NAMES[prev.month - 1]} ${prev.year}`,
        previousMonthHours: round2(prevLog.hours),
        previousMonthTasks: Number(prevLog.tasks),
        hoursGrowth,
        tasksGrowth,
        totalYearHours,
        totalYearTasks,
      },
      monthlySeries,
      bySubject,
    });
  });

  return router;
}
