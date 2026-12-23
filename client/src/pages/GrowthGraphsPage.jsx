import { useCallback, useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import {
  TrendingUp,
  TrendingDown,
  Minus,
  BarChart3,
  Download,
  FileText,
} from 'lucide-react';
import { api, buildExportUrl } from '../api/client.js';
import { useToast } from '../components/Toast.jsx';
import { getSubjectColor } from '../utils/colors.js';
import { MONTH_NAMES, formatHours } from '../utils/format.js';

export function GrowthGraphsPage() {
  const { toast } = useToast();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [subject, setSubject] = useState('all');
  const [compareMetric, setCompareMetric] = useState('hours'); // 'hours' | 'tasks'

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadGrowth = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        year: String(year),
        month: String(month),
      });
      if (subject !== 'all') qs.set('subject', subject);
      const res = await api.get(`/analytics/growth?${qs.toString()}`);
      setData(res);
    } catch (err) {
      toast(err.message || 'Failed to load growth graphs', 'error');
    } finally {
      setLoading(false);
    }
  }, [year, month, subject, toast]);

  useEffect(() => {
    loadGrowth();
  }, [loadGrowth]);

  const growthPill = (g) => {
    const Icon =
      g.direction === 'up' ? TrendingUp : g.direction === 'down' ? TrendingDown : Minus;
    const cls =
      g.direction === 'up'
        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
        : g.direction === 'down'
        ? 'bg-rose-50 text-rose-700 border-rose-200'
        : 'bg-slate-100 text-slate-600 border-slate-200';
    return (
      <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums ${cls}`}>
        <Icon className="h-3.5 w-3.5" />
        {g.isNew ? 'New activity' : `${g.percent > 0 ? '+' : ''}${g.percent}%`}
      </span>
    );
  };

  const availableYears = data?.filters.availableYears || [now.getFullYear()];
  const availableSubjects = data?.filters.availableSubjects || [];

  const csvUrl = buildExportUrl('csv', { year, subject });
  const pdfUrl = buildExportUrl('pdf', { year, subject });

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Growth Graphs</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Track monthly trends, subject focus, and planned versus actual study performance.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a
            href={csvUrl}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-4 w-4 text-slate-500" />
            Export CSV
          </a>
          <a
            href={pdfUrl}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <FileText className="h-4 w-4 text-slate-500" />
            Export PDF
          </a>
        </div>
      </div>

      {/* Filters (FR-20) */}
      <div className="rounded-2xl bg-white border border-slate-200 p-3 sm:p-4 flex flex-wrap items-center gap-3">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
          Filters
        </span>
        <select
          value={month}
          onChange={(e) => setMonth(Number(e.target.value))}
          aria-label="Filter graphs by month"
          className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 outline-none focus:border-teal-600"
        >
          {MONTH_NAMES.map((mName, idx) => (
            <option key={mName} value={idx + 1}>
              {mName}
            </option>
          ))}
        </select>
        <select
          value={year}
          onChange={(e) => setYear(Number(e.target.value))}
          aria-label="Filter graphs by year"
          className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 outline-none focus:border-teal-600"
        >
          {availableYears.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
        <select
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          aria-label="Filter graphs by subject"
          className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 outline-none focus:border-teal-600"
        >
          <option value="all">All Subjects</option>
          {availableSubjects.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      {loading || !data ? (
        <div className="space-y-4 animate-pulse">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-24 rounded-2xl bg-white border border-slate-200" />
            ))}
          </div>
          <div className="h-80 rounded-2xl bg-white border border-slate-200" />
        </div>
      ) : (
        <>
          {/* Summary KPI + MoM Growth % (FR-21) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5">
              <p className="text-xs font-medium text-slate-500">
                {data.filters.monthName} {data.filters.year} Hours
              </p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
                {formatHours(data.summary.selectedMonthHours)}
              </p>
              <div className="mt-2 flex items-center gap-2 flex-wrap">
                {growthPill(data.summary.hoursGrowth)}
                <span className="text-xs text-slate-500">
                  vs {data.summary.previousMonthHours} h in {data.summary.previousMonthLabel.split(' ')[0]}
                </span>
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5">
              <p className="text-xs font-medium text-slate-500">
                {data.filters.monthName} {data.filters.year} Tasks
              </p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
                {data.summary.selectedMonthTasks}
              </p>
              <div className="mt-2 flex items-center gap-2 flex-wrap">
                {growthPill(data.summary.tasksGrowth)}
                <span className="text-xs text-slate-500">
                  vs {data.summary.previousMonthTasks} tasks prev mo
                </span>
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5">
              <p className="text-xs font-medium text-slate-500">
                {data.filters.year} Annual Total
              </p>
              <p className="mt-1.5 text-2xl font-bold text-teal-800 tabular-nums">
                {formatHours(data.summary.totalYearHours)}
              </p>
              <p className="mt-2 text-xs text-slate-500 tabular-nums">
                {data.summary.totalYearTasks} total tasks completed
                {subject !== 'all' ? ` in ${subject}` : ''}
              </p>
            </div>
          </div>

          {/* FR-17: Bar graph of study hours per month */}
          <section className="rounded-2xl bg-white border border-slate-200 p-5">
            <div className="mb-4">
              <h2 className="text-base font-semibold text-slate-900">
                Study Hours per Month ({year})
              </h2>
              <p className="text-xs text-slate-500">
                {subject === 'all' ? 'All subjects combined' : `Filtered to ${subject}`} · Hover bars for exact values
              </p>
            </div>
            <div className="h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={data.monthlySeries}
                  margin={{ top: 10, right: 12, left: -8, bottom: 20 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: '#475569', fontSize: 12 }}
                    axisLine={{ stroke: '#CBD5E1' }}
                    tickLine={false}
                    label={{ value: 'Month', position: 'insideBottom', offset: -12, fill: '#64748B', fontSize: 12 }}
                  />
                  <YAxis
                    tick={{ fill: '#475569', fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                    label={{ value: 'Study Hours', angle: -90, position: 'insideLeft', offset: 18, fill: '#64748B', fontSize: 12 }}
                  />
                  <Tooltip
                    cursor={{ fill: '#F1F5F9' }}
                    contentStyle={{
                      borderRadius: '12px',
                      border: '1px solid #E2E8F0',
                      boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
                      fontSize: '12px',
                    }}
                    formatter={(value, name) => [`${value} h`, name]}
                    labelFormatter={(_label, payload) => payload?.[0]?.payload?.fullLabel || _label}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '10px' }} />
                  <Bar
                    dataKey="actualHours"
                    name="Actual Hours"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={42}
                  >
                    {data.monthlySeries.map((entry) => (
                      <Cell
                        key={`cell-${entry.month}`}
                        fill={entry.month === month ? '#0F766E' : '#5EEAD4'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* FR-18: Study hours per subject for selected month */}
            <section className="rounded-2xl bg-white border border-slate-200 p-5">
              <div className="mb-4">
                <h2 className="text-base font-semibold text-slate-900">
                  Hours by Subject — {data.filters.monthName} {year}
                </h2>
                <p className="text-xs text-slate-500">
                  Consistent subject color coding across your workspace
                </p>
              </div>
              {data.bySubject.length === 0 ? (
                <div className="h-72 flex flex-col items-center justify-center text-center text-slate-400">
                  <BarChart3 className="h-8 w-8 mb-2 opacity-50" />
                  <p className="text-sm font-medium text-slate-600">No subject data for this month</p>
                </div>
              ) : (
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={data.bySubject}
                      margin={{ top: 10, right: 12, left: -10, bottom: 20 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis
                        dataKey="subject"
                        tick={{ fill: '#475569', fontSize: 11 }}
                        axisLine={{ stroke: '#CBD5E1' }}
                        tickLine={false}
                        label={{ value: 'Subject', position: 'insideBottom', offset: -12, fill: '#64748B', fontSize: 11 }}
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
                        formatter={(value) => [`${value} h`, 'Logged Hours']}
                      />
                      <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '10px' }} />
                      <Bar dataKey="actualHours" name="Logged Hours" radius={[6, 6, 0, 0]} maxBarSize={48}>
                        {data.bySubject.map((entry) => (
                          <Cell key={entry.subject} fill={getSubjectColor(entry.subject).hex} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>

            {/* FR-19: Planned vs Actual hours OR Completed tasks */}
            <section className="rounded-2xl bg-white border border-slate-200 p-5">
              <div className="flex items-start justify-between gap-2 mb-4 flex-wrap">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    {compareMetric === 'hours' ? 'Planned vs. Actual Hours' : 'Completed Tasks per Month'}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {compareMetric === 'hours'
                      ? `Study plan targets vs. logged hours (${year})`
                      : `Monthly planned vs. completed topics (${year})`}
                  </p>
                </div>
                <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5">
                  <button
                    type="button"
                    onClick={() => setCompareMetric('hours')}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                      compareMetric === 'hours' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                    }`}
                  >
                    Hours
                  </button>
                  <button
                    type="button"
                    onClick={() => setCompareMetric('tasks')}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                      compareMetric === 'tasks' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                    }`}
                  >
                    Tasks &amp; Topics
                  </button>
                </div>
              </div>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data.monthlySeries}
                    margin={{ top: 10, right: 12, left: -10, bottom: 20 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: '#475569', fontSize: 11 }}
                      axisLine={{ stroke: '#CBD5E1' }}
                      tickLine={false}
                      label={{ value: 'Month', position: 'insideBottom', offset: -12, fill: '#64748B', fontSize: 11 }}
                    />
                    <YAxis
                      tick={{ fill: '#475569', fontSize: 12 }}
                      axisLine={false}
                      tickLine={false}
                      label={{
                        value: compareMetric === 'hours' ? 'Hours' : 'Count',
                        angle: -90,
                        position: 'insideLeft',
                        offset: 18,
                        fill: '#64748B',
                        fontSize: 11,
                      }}
                    />
                    <Tooltip
                      cursor={{ fill: '#F1F5F9' }}
                      contentStyle={{
                        borderRadius: '12px',
                        border: '1px solid #E2E8F0',
                        boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
                        fontSize: '12px',
                      }}
                      labelFormatter={(_label, payload) => payload?.[0]?.payload?.fullLabel || _label}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '10px' }} />
                    {compareMetric === 'hours' ? (
                      <>
                        <Bar dataKey="plannedHours" name="Planned Hours" fill="#CBD5E1" radius={[4, 4, 0, 0]} maxBarSize={24} />
                        <Bar dataKey="actualHours" name="Actual Hours" fill="#4F46E5" radius={[4, 4, 0, 0]} maxBarSize={24} />
                      </>
                    ) : (
                      <>
                        <Bar dataKey="plannedTopics" name="Planned Topics" fill="#CBD5E1" radius={[4, 4, 0, 0]} maxBarSize={24} />
                        <Bar dataKey="completedTopics" name="Completed Topics" fill="#059669" radius={[4, 4, 0, 0]} maxBarSize={24} />
                        <Bar dataKey="tasksCompleted" name="Logged Tasks" fill="#0F766E" radius={[4, 4, 0, 0]} maxBarSize={24} />
                      </>
                    )}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
