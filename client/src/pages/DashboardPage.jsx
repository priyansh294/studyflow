import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import {
  Clock,
  Target,
  CheckCircle2,
  Circle,
  TrendingUp,
  TrendingDown,
  Minus,
  ArrowRight,
  Calendar,
  BookOpen,
} from 'lucide-react';
import { supabase } from '../supabaseClient.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../components/Toast.jsx';
import { ProgressBar } from '../components/ProgressBar.jsx';
import { CategoryBadge, SubjectBadge } from '../components/SubjectBadge.jsx';
import {
  formatHours,
  formatReadableDate,
  formatShortDate,
  formatTime12,
  getTodayISO,
} from '../utils/format.js';

function getLast6Months() {
  const months = [];
  const now = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleString('en-US', { month: 'short', year: '2-digit' });
    months.push({ key, label, hours: 0 });
  }
  return months;
}

export function DashboardPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const today = getTodayISO();

  const loadDashboard = useCallback(async () => {
    if (!user?.id) return;
    try {
      const [logsRes, routineRes] = await Promise.all([
        supabase
          .from('study_logs')
          .select('*')
          .eq('user_id', user.id)
          .order('study_date', { ascending: true }),
        supabase
          .from('routine_blocks')
          .select('*')
          .eq('user_id', user.id)
          .eq('block_date', today),
      ]);

      if (logsRes.error) throw logsRes.error;
      if (routineRes.error) throw routineRes.error;

      const logs = logsRes.data || [];
      const todayRoutine = routineRes.data || [];

      const now = new Date();
      const thisMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      const lastMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const lastMonthKey = `${lastMonthDate.getFullYear()}-${String(lastMonthDate.getMonth() + 1).padStart(2, '0')}`;
      const monthLabel = now.toLocaleString('en-US', { month: 'long', year: 'numeric' });

      const todayLogs = logs.filter((l) => l.study_date === today);
      const todayHours = todayLogs.reduce((sum, l) => sum + Number(l.hours || 0), 0);

      const thisMonthHours = logs
        .filter((l) => (l.study_date || '').startsWith(thisMonthKey))
        .reduce((sum, l) => sum + Number(l.hours || 0), 0);

      const lastMonthHours = logs
        .filter((l) => (l.study_date || '').startsWith(lastMonthKey))
        .reduce((sum, l) => sum + Number(l.hours || 0), 0);

      let growth = { direction: 'flat', percent: 0, isNew: false };
      if (lastMonthHours === 0 && thisMonthHours > 0) {
        growth = { direction: 'up', percent: 100, isNew: true };
      } else if (lastMonthHours > 0) {
        const pct = Math.round(((thisMonthHours - lastMonthHours) / lastMonthHours) * 100);
        growth = {
          direction: pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat',
          percent: pct,
          isNew: false,
        };
      }

      const summaryChart = getLast6Months();
      const chartMap = Object.fromEntries(summaryChart.map((m) => [m.key, m]));
      logs.forEach((l) => {
        const key = (l.study_date || '').slice(0, 7);
        if (chartMap[key]) {
          chartMap[key].hours = Number((chartMap[key].hours + Number(l.hours || 0)).toFixed(1));
        }
      });

      const goalHours = Number(user?.monthly_target_hours ?? 92);
      const hoursPercent = goalHours > 0 ? Math.min(100, Math.round((thisMonthHours / goalHours) * 100)) : 0;

      setData({
        todayRoutine,
        routineStats: {
          total: todayRoutine.length,
          done: todayRoutine.filter((r) => r.is_done).length,
        },
        todayStats: {
          hours: Number(todayHours.toFixed(1)),
          tasks: todayLogs.length,
        },
        monthStats: {
          label: monthLabel,
          hours: Number(thisMonthHours.toFixed(1)),
          growth,
        },
        goalProgress: {
          hasPlan: goalHours > 0,
          monthlyGoal: '',
          goalHours,
          actualHours: Number(thisMonthHours.toFixed(1)),
          hoursPercent,
          goalTopics: 0,
          completedTopics: 0,
          topicsPercent: 0,
        },
        summaryChart,
        upcomingDeadlines: [],
      });
    } catch (err) {
      toast(err.message || 'Failed to load dashboard', 'error');
    } finally {
      setLoading(false);
    }
  }, [user?.id, user?.monthly_target_hours, today, toast]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const toggleRoutineItem = async (item) => {
    const nextDone = !item.is_done;
    setData((prev) => {
      if (!prev) return prev;
      const nextRoutine = prev.todayRoutine.map((r) =>
        r.id === item.id ? { ...r, is_done: nextDone } : r
      );
      return {
        ...prev,
        todayRoutine: nextRoutine,
        routineStats: {
          total: nextRoutine.length,
          done: nextRoutine.filter((r) => r.is_done).length,
        },
      };
    });
    try {
      const { error } = await supabase
        .from('routine_blocks')
        .update({ is_done: nextDone })
        .eq('id', item.id)
        .eq('user_id', user.id);
      if (error) throw error;
    } catch (err) {
      toast(err.message || 'Could not update item', 'error');
      loadDashboard();
    }
  };

  if (loading) {
    return (
      <div className="space-y-5 animate-pulse">
        <div className="h-14 rounded-2xl bg-slate-200/70 w-72" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-2xl bg-white border border-slate-200" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
          <div className="lg:col-span-3 h-80 rounded-2xl bg-white border border-slate-200" />
          <div className="lg:col-span-2 h-80 rounded-2xl bg-white border border-slate-200" />
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { todayRoutine, routineStats, todayStats, monthStats, goalProgress, summaryChart, upcomingDeadlines } = data;
  const growth = monthStats.growth;
  const GrowthIcon =
    growth.direction === 'up' ? TrendingUp : growth.direction === 'down' ? TrendingDown : Minus;
  const growthBadgeClass =
    growth.direction === 'up'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : growth.direction === 'down'
      ? 'bg-rose-50 text-rose-700 border-rose-200'
      : 'bg-slate-100 text-slate-600 border-slate-200';

  const firstName = (user?.name || '').split(' ')[0] || 'there';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-teal-700 uppercase tracking-wider">
            {formatReadableDate(today)}
          </p>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight mt-0.5">
            Good to see you, {firstName}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to="/progress"
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-teal-800 transition-colors focus-ring"
          >
            Log Progress
            <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            to="/routine"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors focus-ring"
          >
            Plan Routine
          </Link>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Today&apos;s Study</span>
            <BookOpen className="h-4 w-4 text-teal-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
            {formatHours(todayStats.hours)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {todayStats.tasks} tasks logged
          </p>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">This Month</span>
            <TrendingUp className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
            {formatHours(monthStats.hours)}
          </p>
          <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${growthBadgeClass}`}
            >
              <GrowthIcon className="h-3 w-3" />
              {growth.isNew ? 'New' : `${growth.percent > 0 ? '+' : ''}${growth.percent}%`}
            </span>
            <span className="text-[11px] text-slate-500">vs last mo</span>
          </div>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Today&apos;s Routine</span>
            <Clock className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
            {routineStats.done}/{routineStats.total}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {routineStats.total === 0
              ? 'No blocks scheduled'
              : `${Math.round((routineStats.done / routineStats.total) * 100)}% completed`}
          </p>
        </div>

        <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Monthly Goal</span>
            <Target className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
            {goalProgress.goalHours > 0 ? `${Math.round(goalProgress.hoursPercent)}%` : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {goalProgress.goalHours > 0
              ? `${goalProgress.actualHours} / ${goalProgress.goalHours} h target`
              : 'Set goal in Monthly Plan'}
          </p>
        </div>
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        {/* Left: Summary Bar Graph */}
        <section className="lg:col-span-3 rounded-2xl bg-white border border-slate-200 p-5 flex flex-col">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                6-Month Study Summary
              </h2>
              <p className="text-xs text-slate-500">
                Total logged study hours per month
              </p>
            </div>
            <Link
              to="/graphs"
              className="text-xs font-semibold text-teal-700 hover:text-teal-800 inline-flex items-center gap-1 shrink-0"
            >
              All graphs <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={summaryChart} margin={{ top: 8, right: 8, left: -12, bottom: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#475569', fontSize: 12 }}
                  axisLine={{ stroke: '#CBD5E1' }}
                  tickLine={false}
                  label={{ value: 'Month', position: 'insideBottom', offset: -10, fill: '#64748B', fontSize: 11 }}
                />
                <YAxis
                  tick={{ fill: '#475569', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                  label={{ value: 'Hours', angle: -90, position: 'insideLeft', offset: 18, fill: '#64748B', fontSize: 11 }}
                />
                <Tooltip
                  cursor={{ fill: '#F1F5F9' }}
                  contentStyle={{
                    borderRadius: '12px',
                    border: '1px solid #E2E8F0',
                    boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
                    fontSize: '12px',
                  }}
                  formatter={(value) => [`${value} hours`, 'Study Hours']}
                />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                <Bar
                  dataKey="hours"
                  name="Study Hours"
                  fill="#0F766E"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={48}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Right: Monthly Goal Progress Card */}
        <section className="lg:col-span-2 rounded-2xl bg-white border border-slate-200 p-5 flex flex-col justify-between gap-5">
          <div>
            <div className="flex items-start justify-between gap-2 mb-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  {monthStats.label} Goal
                </h2>
                <p className="text-xs text-slate-500">Monthly target progress</p>
              </div>
              <Link
                to="/plan"
                className="text-xs font-semibold text-teal-700 hover:text-teal-800 shrink-0"
              >
                Edit plan
              </Link>
            </div>

            {goalProgress.hasPlan ? (
              <div className="space-y-4">
                {goalProgress.monthlyGoal && (
                  <p className="text-sm text-slate-700 bg-slate-50 border border-slate-200/80 rounded-xl px-3.5 py-2.5 leading-relaxed">
                    {goalProgress.monthlyGoal}
                  </p>
                )}

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-slate-700">Study Hours</span>
                    <span className="text-slate-600 tabular-nums font-semibold">
                      {goalProgress.actualHours} / {goalProgress.goalHours} h
                    </span>
                  </div>
                  <ProgressBar
                    value={goalProgress.hoursPercent}
                    color="#0F766E"
                    height="h-2.5"
                    label="Monthly study hours goal progress"
                  />
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    {goalProgress.hoursPercent}% of monthly target reached
                  </p>
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-slate-700">Topics Completed</span>
                    <span className="text-slate-600 tabular-nums font-semibold">
                      {goalProgress.completedTopics} / {goalProgress.goalTopics} topics
                    </span>
                  </div>
                  <ProgressBar
                    value={goalProgress.topicsPercent}
                    color="#4F46E5"
                    height="h-2.5"
                    label="Monthly topics completed progress"
                  />
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    {goalProgress.topicsPercent}% of topics marked completed
                  </p>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 text-center">
                <Target className="h-7 w-7 text-slate-400 mx-auto mb-2" />
                <p className="text-sm font-medium text-slate-700">No plan for {monthStats.label} yet</p>
                <p className="text-xs text-slate-500 mt-1 mb-3">
                  Set target study hours and topics to track your monthly goal here.
                </p>
                <Link
                  to="/plan"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  Create Monthly Plan
                </Link>
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-slate-100">
            <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2.5">
              Upcoming Deadlines
            </h3>
            {upcomingDeadlines.length === 0 ? (
              <p className="text-xs text-slate-500">No pending topic deadlines.</p>
            ) : (
              <ul className="space-y-2">
                {upcomingDeadlines.slice(0, 3).map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 flex items-center gap-2">
                      <Calendar className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      <span className="truncate font-medium text-slate-800">{d.topic}</span>
                    </div>
                    <span className="text-slate-500 shrink-0 tabular-nums">
                      {formatShortDate(d.deadline)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>

      {/* Bottom: Today's Routine List */}
      <section className="rounded-2xl bg-white border border-slate-200 p-5">
        <div className="flex items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Today&apos;s Routine</h2>
            <p className="text-xs text-slate-500">
              Click any block to mark it done or not done
            </p>
          </div>
          <Link
            to="/routine"
            className="text-xs font-semibold text-teal-700 hover:text-teal-800 inline-flex items-center gap-1 shrink-0"
          >
            Manage routine <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {todayRoutine.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center">
            <Clock className="h-7 w-7 text-slate-400 mx-auto mb-2" />
            <p className="text-sm font-medium text-slate-700">Your schedule for today is empty</p>
            <p className="text-xs text-slate-500 mt-1 mb-3">
              Add time-blocked activities or apply a saved routine template.
            </p>
            <Link
              to="/routine"
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              Build Today&apos;s Routine
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {todayRoutine.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => toggleRoutineItem(item)}
                className={`w-full text-left flex items-center gap-3 rounded-xl border p-3 transition-all cursor-pointer focus-ring ${
                  item.is_done
                    ? 'bg-slate-50 border-slate-200/80 opacity-75'
                    : 'bg-white border-slate-200 hover:border-teal-300 hover:bg-teal-50/20'
                }`}
              >
                {item.is_done ? (
                  <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                ) : (
                  <Circle className="h-5 w-5 text-slate-300 shrink-0" />
                )}
                <div className="min-w-0 flex-1">
                  <p
                    className={`text-sm font-medium truncate ${
                      item.is_done ? 'line-through text-slate-500' : 'text-slate-900'
                    }`}
                  >
                    {item.title}
                  </p>
                  {(item.start_time || item.end_time) && (
                    <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                      {formatTime12(item.start_time)} – {formatTime12(item.end_time)}
                    </p>
                  )}
                </div>
                {item.category && <CategoryBadge category={item.category} />}
              </button>
            ))}
          </div>
        )}

        {upcomingDeadlines.length > 0 && (
          <div className="mt-4 pt-3 border-t border-slate-100 flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-medium text-slate-400">Active subjects:</span>
            {Array.from(new Set(upcomingDeadlines.map((d) => d.subject))).map((subj) => (
              <SubjectBadge key={subj} subject={subj} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}