import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  List,
  Target,
  Pencil,
  Trash2,
} from 'lucide-react';
import { api } from '../api/client.js';
import { useToast } from '../components/Toast.jsx';
import { Modal } from '../components/Modal.jsx';
import { SubjectBadge } from '../components/SubjectBadge.jsx';
import { ProgressBar } from '../components/ProgressBar.jsx';
import { STATUS_STYLES, getSubjectColor } from '../utils/colors.js';
import { MONTH_NAMES, formatShortDate } from '../utils/format.js';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function MonthlyPlanPage() {
  const { toast } = useToast();
  const now = new Date();
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [plan, setPlan] = useState(null);
  const [subjects, setSubjects] = useState([]);
  const [view, setView] = useState('calendar'); // 'calendar' | 'list'
  const [loading, setLoading] = useState(true);

  // Goal modal
  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [goalForm, setGoalForm] = useState({
    monthly_goal: '',
    goal_hours: 60,
    goal_topics: 8,
  });

  // Topic modal
  const [topicModalOpen, setTopicModalOpen] = useState(false);
  const [editingTopic, setEditingTopic] = useState(null);
  const [topicForm, setTopicForm] = useState({
    subject: '',
    topic: '',
    target_hours: 5,
    deadline: '',
    status: 'not started',
  });

  const loadPlan = useCallback(async () => {
    setLoading(true);
    try {
      const [planRes, subjRes] = await Promise.all([
        api.get(`/plans?month=${month}&year=${year}`),
        api.get('/progress/subjects'),
      ]);
      setPlan(planRes.plan);
      setSubjects(subjRes.subjects || []);
    } catch (err) {
      toast(err.message || 'Failed to load study plan', 'error');
    } finally {
      setLoading(false);
    }
  }, [month, year, toast]);

  useEffect(() => {
    loadPlan();
  }, [loadPlan]);

  const shiftMonth = (delta) => {
    let m = month + delta;
    let y = year;
    if (m < 1) {
      m = 12;
      y -= 1;
    } else if (m > 12) {
      m = 1;
      y += 1;
    }
    setMonth(m);
    setYear(y);
  };

  const openGoalModal = () => {
    setGoalForm({
      monthly_goal: plan?.monthly_goal || '',
      goal_hours: plan?.goal_hours || 60,
      goal_topics: plan?.goal_topics || 8,
    });
    setGoalModalOpen(true);
  };

  const handleSaveGoal = async (e) => {
    e.preventDefault();
    try {
      const res = await api.put('/plans', {
        month,
        year,
        monthly_goal: goalForm.monthly_goal.trim(),
        goal_hours: Number(goalForm.goal_hours) || 0,
        goal_topics: Math.max(0, Math.round(Number(goalForm.goal_topics) || 0)),
      });
      setPlan(res.plan);
      setGoalModalOpen(false);
      toast(plan ? 'Monthly goal updated' : 'Monthly study plan created');
    } catch (err) {
      toast(err.message || 'Failed to save plan', 'error');
    }
  };

  const openAddTopic = (defaultDeadline = '') => {
    if (!plan) {
      openGoalModal();
      toast('Create a monthly plan first, then add topics');
      return;
    }
    setEditingTopic(null);
    const mm = String(month).padStart(2, '0');
    setTopicForm({
      subject: subjects[0] || '',
      topic: '',
      target_hours: 6,
      deadline: defaultDeadline || `${year}-${mm}-15`,
      status: 'not started',
    });
    setTopicModalOpen(true);
  };

  const openEditTopic = (t) => {
    setEditingTopic(t);
    setTopicForm({
      subject: t.subject,
      topic: t.topic,
      target_hours: t.target_hours,
      deadline: t.deadline || '',
      status: t.status,
    });
    setTopicModalOpen(true);
  };

  const handleSaveTopic = async (e) => {
    e.preventDefault();
    try {
      const payload = {
        subject: topicForm.subject.trim(),
        topic: topicForm.topic.trim(),
        target_hours: Number(topicForm.target_hours) || 0,
        deadline: topicForm.deadline || null,
        status: topicForm.status,
      };
      if (editingTopic) {
        await api.put(`/plans/topics/${editingTopic.id}`, payload);
        toast('Topic updated');
      } else {
        await api.post(`/plans/${plan.id}/topics`, payload);
        toast('Topic added to plan');
      }
      setTopicModalOpen(false);
      loadPlan();
    } catch (err) {
      toast(err.message || 'Failed to save topic', 'error');
    }
  };

  const handleStatusChange = async (topicId, status) => {
    try {
      await api.patch(`/plans/topics/${topicId}/status`, { status });
      loadPlan();
    } catch (err) {
      toast(err.message || 'Failed to update status', 'error');
    }
  };

  const handleDeleteTopic = async (topicId) => {
    try {
      await api.del(`/plans/topics/${topicId}`);
      toast('Topic removed');
      loadPlan();
    } catch (err) {
      toast(err.message || 'Failed to delete topic', 'error');
    }
  };

  // Calendar matrix (Mon-Sun)
  const calendarCells = useMemo(() => {
    const firstDay = new Date(year, month - 1, 1);
    const daysInMonth = new Date(year, month, 0).getDate();
    const startOffset = (firstDay.getDay() + 6) % 7; // Monday = 0
    const cells = [];
    for (let i = 0; i < startOffset; i++) cells.push(null);
    const mm = String(month).padStart(2, '0');
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        day: d,
        iso: `${year}-${mm}-${String(d).padStart(2, '0')}`,
      });
    }
    return cells;
  }, [month, year]);

  const topicsByDate = useMemo(() => {
    const map = new Map();
    if (!plan?.topics) return map;
    for (const t of plan.topics) {
      if (!t.deadline) continue;
      const arr = map.get(t.deadline) || [];
      arr.push(t);
      map.set(t.deadline, arr);
    }
    return map;
  }, [plan]);

  const unscheduledTopics = useMemo(
    () => (plan?.topics || []).filter((t) => !t.deadline),
    [plan]
  );

  const completionPct =
    plan && plan.summary.totalTopics > 0
      ? Math.round((plan.summary.completedTopics / plan.summary.totalTopics) * 100)
      : 0;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Monthly Study Plan</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Set monthly goals, add subjects and topics with deadlines, and track completion.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={openGoalModal}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Target className="h-4 w-4 text-teal-700" />
            {plan ? 'Edit Monthly Goal' : 'Create Plan'}
          </button>
          <button
            type="button"
            onClick={() => openAddTopic()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-teal-800 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Add Topic
          </button>
        </div>
      </div>

      {/* Month Controls + View Toggle */}
      <div className="rounded-2xl bg-white border border-slate-200 p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            aria-label="Previous month"
            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 cursor-pointer"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-[140px] text-center text-sm font-bold text-slate-900">
            {MONTH_NAMES[month - 1]} {year}
          </span>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            aria-label="Next month"
            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 cursor-pointer"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <div className="inline-flex self-start sm:self-auto rounded-xl border border-slate-200 bg-slate-100 p-0.5" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={view === 'calendar'}
            onClick={() => setView('calendar')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
              view === 'calendar' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <CalendarIcon className="h-3.5 w-3.5" />
            Calendar
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'list'}
            onClick={() => setView('list')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
              view === 'list' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <List className="h-3.5 w-3.5" />
            List
          </button>
        </div>
      </div>

      {/* Plan Summary Banner */}
      {loading ? (
        <div className="h-24 rounded-2xl bg-white border border-slate-200 animate-pulse" />
      ) : !plan ? (
        <div className="rounded-2xl bg-white border border-dashed border-slate-300 p-10 text-center">
          <Target className="h-9 w-9 text-slate-300 mx-auto mb-3" />
          <h2 className="text-base font-semibold text-slate-800">
            No study plan for {MONTH_NAMES[month - 1]} {year}
          </h2>
          <p className="text-xs text-slate-500 mt-1 mb-4 max-w-sm mx-auto">
            Create a monthly plan to set target study hours, add subjects &amp; topics, and view deadlines on your calendar.
          </p>
          <button
            type="button"
            onClick={openGoalModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Create {MONTH_NAMES[month - 1]} Plan
          </button>
        </div>
      ) : (
        <>
          <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
            <div className="md:col-span-2 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-teal-700">
                <Target className="h-3.5 w-3.5" />
                Monthly Goal
              </div>
              <p className="text-sm text-slate-800 font-medium">
                {plan.monthly_goal || 'No written goal summary added yet.'}
              </p>
              <div className="flex items-center gap-4 text-xs text-slate-500 tabular-nums pt-1 flex-wrap">
                <span>
                  Target hours: <strong className="text-slate-800">{plan.goal_hours} h</strong>
                </span>
                <span>
                  Planned topics: <strong className="text-slate-800">{plan.summary.totalTargetHours} h</strong> across{' '}
                  <strong className="text-slate-800">{plan.summary.totalTopics}</strong> topics
                </span>
              </div>
            </div>
            <div className="space-y-2">
              <div className="flex justify-between text-xs">
                <span className="font-medium text-slate-600">Topic Completion</span>
                <span className="font-bold text-slate-900 tabular-nums">
                  {plan.summary.completedTopics}/{plan.summary.totalTopics} ({completionPct}%)
                </span>
              </div>
              <ProgressBar value={completionPct} color="#0F766E" height="h-2.5" label="Topic completion" />
              <div className="flex justify-between text-[11px] text-slate-500 tabular-nums">
                <span>{plan.summary.inProgressTopics} in progress</span>
                <span>{plan.summary.notStartedTopics} not started</span>
              </div>
            </div>
          </div>

          {/* Calendar or List View (FR-11) */}
          {view === 'calendar' ? (
            <div className="space-y-4">
              <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
                <div className="overflow-x-auto subtle-scroll">
                  <div className="min-w-[640px]">
                    <div className="grid grid-cols-7 bg-slate-50 border-b border-slate-200">
                      {WEEKDAYS.map((wd) => (
                        <div
                          key={wd}
                          className="px-2 py-2.5 text-center text-[11px] font-semibold uppercase tracking-wider text-slate-500"
                        >
                          {wd}
                        </div>
                      ))}
                    </div>
                    <div className="grid grid-cols-7 divide-x divide-y divide-slate-100">
                      {calendarCells.map((cell, idx) => {
                        if (!cell) {
                          return <div key={`empty-${idx}`} className="min-h-[96px] bg-slate-50/50" />;
                        }
                        const dayTopics = topicsByDate.get(cell.iso) || [];
                        return (
                          <div
                            key={cell.iso}
                            className="min-h-[96px] p-1.5 flex flex-col gap-1 hover:bg-teal-50/20 transition-colors group"
                          >
                            <div className="flex items-center justify-between px-1">
                              <span className="text-xs font-semibold text-slate-700 tabular-nums">
                                {cell.day}
                              </span>
                              <button
                                type="button"
                                onClick={() => openAddTopic(cell.iso)}
                                aria-label={`Add topic due on ${cell.iso}`}
                                className="opacity-0 group-hover:opacity-100 focus:opacity-100 rounded p-0.5 text-slate-400 hover:text-teal-700 hover:bg-teal-50 cursor-pointer"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                            </div>
                            <div className="space-y-1">
                              {dayTopics.map((t) => {
                                const c = getSubjectColor(t.subject);
                                return (
                                  <button
                                    key={t.id}
                                    type="button"
                                    onClick={() => openEditTopic(t)}
                                    style={{
                                      backgroundColor: c.bg,
                                      borderColor: c.border,
                                      color: c.text,
                                    }}
                                    className={`w-full text-left rounded-md border px-1.5 py-1 text-[10px] font-medium leading-tight hover:brightness-95 cursor-pointer ${
                                      t.status === 'completed' ? 'line-through opacity-70' : ''
                                    }`}
                                    title={`${t.subject}: ${t.topic} (${t.target_hours}h) — ${t.status}`}
                                  >
                                    <span className="block truncate">{t.topic}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              {unscheduledTopics.length > 0 && (
                <div className="rounded-2xl bg-white border border-slate-200 p-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                    Topics Without Deadline
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {unscheduledTopics.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => openEditTopic(t)}
                        className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 hover:border-teal-300 cursor-pointer"
                      >
                        {t.subject}: {t.topic}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
              {plan.topics.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  No topics added yet. Click &ldquo;Add Topic&rdquo; to start populating this month.
                </div>
              ) : (
                <div className="overflow-x-auto subtle-scroll">
                  <table className="w-full text-left border-collapse min-w-[640px]">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        <th className="px-4 py-3">Subject</th>
                        <th className="px-4 py-3">Topic</th>
                        <th className="px-4 py-3 text-right">Target Hrs</th>
                        <th className="px-4 py-3">Deadline</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {plan.topics.map((t) => {
                        const st = STATUS_STYLES[t.status] || STATUS_STYLES['not started'];
                        return (
                          <tr key={t.id} className="hover:bg-slate-50/70">
                            <td className="px-4 py-3">
                              <SubjectBadge subject={t.subject} />
                            </td>
                            <td className="px-4 py-3 font-medium text-slate-900">{t.topic}</td>
                            <td className="px-4 py-3 text-right text-slate-700 tabular-nums">
                              {t.target_hours} h
                            </td>
                            <td className="px-4 py-3 text-slate-600 text-xs tabular-nums">
                              {t.deadline ? formatShortDate(t.deadline) : '—'}
                            </td>
                            <td className="px-4 py-3">
                              <select
                                value={t.status}
                                onChange={(e) => handleStatusChange(t.id, e.target.value)}
                                aria-label={`Status for ${t.topic}`}
                                className={`rounded-full border px-2.5 py-1 text-xs font-semibold outline-none cursor-pointer ${st.classes}`}
                              >
                                <option value="not started">Not Started</option>
                                <option value="in progress">In Progress</option>
                                <option value="completed">Completed</option>
                              </select>
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openEditTopic(t)}
                                  aria-label={`Edit ${t.topic}`}
                                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700 cursor-pointer"
                                >
                                  <Pencil className="h-4 w-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteTopic(t.id)}
                                  aria-label={`Delete ${t.topic}`}
                                  className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Create/Edit Monthly Goal Modal (FR-9 / FR-12) */}
      <Modal
        open={goalModalOpen}
        title={`${MONTH_NAMES[month - 1]} ${year} — Monthly Goal`}
        onClose={() => setGoalModalOpen(false)}
      >
        <form onSubmit={handleSaveGoal} className="space-y-4">
          <div>
            <label htmlFor="goal-text" className="block text-xs font-semibold text-slate-700 mb-1">
              Goal Summary
            </label>
            <textarea
              id="goal-text"
              rows={2}
              value={goalForm.monthly_goal}
              onChange={(e) => setGoalForm({ ...goalForm, monthly_goal: e.target.value })}
              placeholder="e.g., Complete all core chapters and practice 5 mock papers."
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="goal-hours" className="block text-xs font-semibold text-slate-700 mb-1">
                Target Study Hours
              </label>
              <input
                id="goal-hours"
                type="number"
                min="0"
                step="0.5"
                value={goalForm.goal_hours}
                onChange={(e) => setGoalForm({ ...goalForm, goal_hours: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 outline-none"
              />
            </div>
            <div>
              <label htmlFor="goal-topics" className="block text-xs font-semibold text-slate-700 mb-1">
                Target Topics Completed
              </label>
              <input
                id="goal-topics"
                type="number"
                min="0"
                step="1"
                value={goalForm.goal_topics}
                onChange={(e) => setGoalForm({ ...goalForm, goal_topics: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 outline-none"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setGoalModalOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              Save Plan Goal
            </button>
          </div>
        </form>
      </Modal>

      {/* Add/Edit Topic Modal (FR-10 / FR-13) */}
      <Modal
        open={topicModalOpen}
        title={editingTopic ? 'Edit Study Topic' : 'Add Study Topic'}
        subtitle={`${MONTH_NAMES[month - 1]} ${year}`}
        onClose={() => setTopicModalOpen(false)}
      >
        <form onSubmit={handleSaveTopic} className="space-y-4">
          <div>
            <label htmlFor="tp-subject" className="block text-xs font-semibold text-slate-700 mb-1">
              Subject
            </label>
            <input
              id="tp-subject"
              type="text"
              required
              list="subject-suggestions"
              value={topicForm.subject}
              onChange={(e) => setTopicForm({ ...topicForm, subject: e.target.value })}
              placeholder="e.g., Mathematics"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 outline-none"
            />
            <datalist id="subject-suggestions">
              {subjects.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </div>
          <div>
            <label htmlFor="tp-topic" className="block text-xs font-semibold text-slate-700 mb-1">
              Topic Name
            </label>
            <input
              id="tp-topic"
              type="text"
              required
              value={topicForm.topic}
              onChange={(e) => setTopicForm({ ...topicForm, topic: e.target.value })}
              placeholder="e.g., Eigenvalues & Matrix Diagonalization"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="tp-hours" className="block text-xs font-semibold text-slate-700 mb-1">
                Target Hours
              </label>
              <input
                id="tp-hours"
                type="number"
                min="0"
                step="0.5"
                value={topicForm.target_hours}
                onChange={(e) => setTopicForm({ ...topicForm, target_hours: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 outline-none"
              />
            </div>
            <div>
              <label htmlFor="tp-deadline" className="block text-xs font-semibold text-slate-700 mb-1">
                Deadline
              </label>
              <input
                id="tp-deadline"
                type="date"
                value={topicForm.deadline}
                onChange={(e) => setTopicForm({ ...topicForm, deadline: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 outline-none"
              />
            </div>
          </div>
          <div>
            <label htmlFor="tp-status" className="block text-xs font-semibold text-slate-700 mb-1">
              Status
            </label>
            <select
              id="tp-status"
              value={topicForm.status}
              onChange={(e) => setTopicForm({ ...topicForm, status: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 outline-none"
            >
              <option value="not started">Not Started</option>
              <option value="in progress">In Progress</option>
              <option value="completed">Completed</option>
            </select>
          </div>
          <div className="flex justify-between items-center pt-2">
            {editingTopic ? (
              <button
                type="button"
                onClick={() => {
                  handleDeleteTopic(editingTopic.id);
                  setTopicModalOpen(false);
                }}
                className="text-xs font-semibold text-rose-600 hover:text-rose-700 cursor-pointer"
              >
                Delete topic
              </button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setTopicModalOpen(false)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 cursor-pointer"
              >
                {editingTopic ? 'Save Topic' : 'Add Topic'}
              </button>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
}
