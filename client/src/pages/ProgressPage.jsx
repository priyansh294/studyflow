import { useCallback, useEffect, useState } from 'react';
import {
  Plus,
  Download,
  FileText,
  Pencil,
  Trash2,
  ClipboardCheck,
} from 'lucide-react';
import { supabase } from '../supabaseClient.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../components/Toast.jsx';
import { Modal } from '../components/Modal.jsx';
import { SubjectBadge } from '../components/SubjectBadge.jsx';
import {
  MONTH_NAMES,
  formatHours,
  formatShortDate,
  getTodayISO,
} from '../utils/format.js';

function getWeekBounds(dateStr) {
  const d = new Date(`${dateStr}T00:00:00`);
  const day = d.getDay();
  const diffToMon = day === 0 ? -6 : 1 - day;
  const mon = new Date(d);
  mon.setDate(d.getDate() + diffToMon);
  const sun = new Date(mon);
  sun.setDate(mon.getDate() + 6);
  const fmt = (dt) =>
    `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
      dt.getDate()
    ).padStart(2, '0')}`;
  return { start: fmt(mon), end: fmt(sun) };
}

export function ProgressPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const now = new Date();
  const today = getTodayISO();

  const [filterMonth, setFilterMonth] = useState(now.getMonth() + 1);
  const [filterYear, setFilterYear] = useState(now.getFullYear());
  const [filterSubject, setFilterSubject] = useState('all');

  const [logs, setLogs] = useState([]);
  const [totals, setTotals] = useState(null);
  const [subjects, setSubjects] = useState([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingLog, setEditingLog] = useState(null);
  const [form, setForm] = useState({
    date: today,
    subject: '',
    hours_studied: 1.5,
    tasks_completed: 2,
    notes: '',
  });
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    try {
      const { data: allRows, error } = await supabase
        .from('study_logs')
        .select('*')
        .eq('user_id', user.id)
        .order('study_date', { ascending: false });

      if (error) throw error;

      const normalized = (allRows || []).map((row) => ({
        id: row.id,
        date: row.study_date,
        subject: row.topic,
        hours_studied: Number(row.hours || 0),
        tasks_completed: Number(row.tasks_completed || 0),
        notes: row.notes || '',
      }));

      // Unique subjects list
      const uniqueSubjects = Array.from(
        new Set(normalized.map((l) => l.subject).filter(Boolean))
      ).sort();
      setSubjects(uniqueSubjects);

      // Filtered logs for table
      const monthKey = `${filterYear}-${String(filterMonth).padStart(2, '0')}`;
      const filtered = normalized.filter((l) => {
        const matchesMonth = (l.date || '').startsWith(monthKey);
        const matchesSubject =
          filterSubject === 'all' || l.subject === filterSubject;
        return matchesMonth && matchesSubject;
      });
      setLogs(filtered);

      // Automatic Daily / Weekly / Monthly totals
      const dailyRows = normalized.filter((l) => l.date === today);
      const weekBounds = getWeekBounds(today);
      const weeklyRows = normalized.filter(
        (l) => l.date >= weekBounds.start && l.date <= weekBounds.end
      );
      const currentMonthKey = `${now.getFullYear()}-${String(
        now.getMonth() + 1
      ).padStart(2, '0')}`;
      const monthlyRows = normalized.filter((l) =>
        (l.date || '').startsWith(currentMonthKey)
      );

      setTotals({
        daily: {
          hours: dailyRows.reduce((s, l) => s + l.hours_studied, 0),
          tasks: dailyRows.reduce((s, l) => s + l.tasks_completed, 0),
          entries: dailyRows.length,
        },
        weekly: {
          hours: weeklyRows.reduce((s, l) => s + l.hours_studied, 0),
          tasks: weeklyRows.reduce((s, l) => s + l.tasks_completed, 0),
          start: weekBounds.start,
          end: weekBounds.end,
        },
        monthly: {
          hours: monthlyRows.reduce((s, l) => s + l.hours_studied, 0),
          tasks: monthlyRows.reduce((s, l) => s + l.tasks_completed, 0),
          month: now.getMonth() + 1,
          year: now.getFullYear(),
        },
      });
    } catch (err) {
      toast(err.message || 'Failed to load progress logs', 'error');
    } finally {
      setLoading(false);
    }
  }, [user?.id, filterMonth, filterYear, filterSubject, today, toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openAdd = () => {
    setEditingLog(null);
    setForm({
      date: today,
      subject: subjects[0] || '',
      hours_studied: 2,
      tasks_completed: 2,
      notes: '',
    });
    setModalOpen(true);
  };

  const openEdit = (log) => {
    setEditingLog(log);
    setForm({
      date: log.date,
      subject: log.subject,
      hours_studied: log.hours_studied,
      tasks_completed: log.tasks_completed,
      notes: log.notes || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        study_date: form.date,
        topic: form.subject.trim(),
        hours: Number(form.hours_studied) || 0,
        tasks_completed: Math.max(0, Math.round(Number(form.tasks_completed) || 0)),
        notes: form.notes.trim(),
      };
      if (editingLog) {
        const { error } = await supabase
          .from('study_logs')
          .update(payload)
          .eq('id', editingLog.id)
          .eq('user_id', user.id);
        if (error) throw error;
        toast('Progress log updated');
      } else {
        const { error } = await supabase
          .from('study_logs')
          .insert({ ...payload, user_id: user.id });
        if (error) throw error;
        toast('Study session logged');
      }
      setModalOpen(false);
      loadData();
    } catch (err) {
      toast(err.message || 'Could not save log', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    try {
      const { error } = await supabase
        .from('study_logs')
        .delete()
        .eq('id', id)
        .eq('user_id', user.id);
      if (error) throw error;
      toast('Progress log deleted');
      loadData();
    } catch (err) {
      toast(err.message || 'Could not delete log', 'error');
    }
  };

  const handleExportCSV = () => {
    const headers = ['Date', 'Subject', 'Hours', 'Tasks', 'Notes'];
    const rows = logs.map((l) => [
      l.date,
      `"${(l.subject || '').replace(/"/g, '""')}"`,
      l.hours_studied,
      l.tasks_completed,
      `"${(l.notes || '').replace(/"/g, '""')}"`,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `studyflow-progress-${filterYear}-${filterMonth}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const yearOptions = Array.from({ length: 5 }, (_, i) => now.getFullYear() - 2 + i);
  const filteredHours = logs.reduce((acc, l) => acc + Number(l.hours_studied || 0), 0);
  const filteredTasks = logs.reduce((acc, l) => acc + Number(l.tasks_completed || 0), 0);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Progress Log</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Record daily study hours, completed tasks, and short notes. Totals calculate automatically.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleExportCSV}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 focus-ring cursor-pointer"
          >
            <Download className="h-4 w-4 text-slate-500" />
            CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 focus-ring cursor-pointer"
          >
            <FileText className="h-4 w-4 text-slate-500" />
            PDF
          </button>
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-teal-800 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Log Study
          </button>
        </div>
      </div>

      {/* Automatic Daily / Weekly / Monthly Totals */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500">Daily Total (Today)</p>
          <p className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
            {totals ? formatHours(totals.daily.hours) : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {totals ? `${totals.daily.tasks} tasks · ${totals.daily.entries} sessions` : ''}
          </p>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500">Weekly Total (Mon–Sun)</p>
          <p className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
            {totals ? formatHours(totals.weekly.hours) : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {totals
              ? `${totals.weekly.tasks} tasks · ${formatShortDate(totals.weekly.start)} – ${formatShortDate(totals.weekly.end)}`
              : ''}
          </p>
        </div>
        <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500">Monthly Total (Current Month)</p>
          <p className="mt-1.5 text-2xl font-bold text-teal-800 tabular-nums">
            {totals ? formatHours(totals.monthly.hours) : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {totals
              ? `${totals.monthly.tasks} tasks · ${MONTH_NAMES[totals.monthly.month - 1]} ${totals.monthly.year}`
              : ''}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-2xl bg-white border border-slate-200 p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={filterMonth}
            onChange={(e) => setFilterMonth(Number(e.target.value))}
            aria-label="Filter by month"
            className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs sm:text-sm font-medium text-slate-700 outline-none focus:border-teal-600"
          >
            {MONTH_NAMES.map((mName, idx) => (
              <option key={mName} value={idx + 1}>
                {mName}
              </option>
            ))}
          </select>
          <select
            value={filterYear}
            onChange={(e) => setFilterYear(Number(e.target.value))}
            aria-label="Filter by year"
            className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs sm:text-sm font-medium text-slate-700 outline-none focus:border-teal-600"
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
          <select
            value={filterSubject}
            onChange={(e) => setFilterSubject(e.target.value)}
            aria-label="Filter by subject"
            className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs sm:text-sm font-medium text-slate-700 outline-none focus:border-teal-600"
          >
            <option value="all">All Subjects</option>
            {subjects.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <p className="text-xs text-slate-600 tabular-nums">
          Showing <strong className="text-slate-900">{logs.length}</strong> entries ·{' '}
          <strong className="text-slate-900">{formatHours(filteredHours)}</strong> ·{' '}
          <strong className="text-slate-900">{filteredTasks}</strong> tasks
        </p>
      </div>

      {/* Logs Table */}
      <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-400">Loading logs…</div>
        ) : logs.length === 0 ? (
          <div className="p-10 text-center">
            <ClipboardCheck className="h-9 w-9 text-slate-300 mx-auto mb-3" />
            <h3 className="text-sm font-semibold text-slate-800">No logs for this selection</h3>
            <p className="text-xs text-slate-500 mt-1 mb-4">
              Record your study sessions to update totals and power your monthly growth graphs.
            </p>
            <button
              type="button"
              onClick={openAdd}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Log First Session
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto subtle-scroll">
            <table className="w-full text-left border-collapse min-w-[600px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Subject</th>
                  <th className="px-4 py-3 text-right">Hours</th>
                  <th className="px-4 py-3 text-right">Tasks</th>
                  <th className="px-4 py-3">Notes</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 text-xs font-medium text-slate-700 tabular-nums whitespace-nowrap">
                      {log.date}
                    </td>
                    <td className="px-4 py-3">
                      <SubjectBadge subject={log.subject} />
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {log.hours_studied} h
                    </td>
                    <td className="px-4 py-3 text-right text-slate-700 tabular-nums">
                      {log.tasks_completed}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 max-w-xs truncate">
                      {log.notes || <span className="text-slate-300">—</span>}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(log)}
                          aria-label={`Edit log from ${log.date}`}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700 cursor-pointer"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(log.id)}
                          aria-label={`Delete log from ${log.date}`}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add/Edit Progress Log Modal */}
      <Modal
        open={modalOpen}
        title={editingLog ? 'Edit Progress Log' : 'Log Study Progress'}
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="lg-date" className="block text-xs font-semibold text-slate-700 mb-1">
                Date
              </label>
              <input
                id="lg-date"
                type="date"
                required
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 outline-none"
              />
            </div>
            <div>
              <label htmlFor="lg-subject" className="block text-xs font-semibold text-slate-700 mb-1">
                Subject
              </label>
              <input
                id="lg-subject"
                type="text"
                required
                list="progress-subjects"
                value={form.subject}
                onChange={(e) => setForm({ ...form, subject: e.target.value })}
                placeholder="e.g., Computer Science"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 outline-none"
              />
              <datalist id="progress-subjects">
                {subjects.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="lg-hours" className="block text-xs font-semibold text-slate-700 mb-1">
                Hours Studied
              </label>
              <input
                id="lg-hours"
                type="number"
                required
                min="0"
                max="24"
                step="0.25"
                value={form.hours_studied}
                onChange={(e) => setForm({ ...form, hours_studied: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 outline-none"
              />
            </div>
            <div>
              <label htmlFor="lg-tasks" className="block text-xs font-semibold text-slate-700 mb-1">
                Tasks Completed
              </label>
              <input
                id="lg-tasks"
                type="number"
                min="0"
                max="200"
                step="1"
                value={form.tasks_completed}
                onChange={(e) => setForm({ ...form, tasks_completed: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 outline-none"
              />
            </div>
          </div>
          <div>
            <label htmlFor="lg-notes" className="block text-xs font-semibold text-slate-700 mb-1">
              Short Notes (optional)
            </label>
            <textarea
              id="lg-notes"
              rows={2}
              maxLength={500}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="What did you finish or want to revisit?"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Saving…' : editingLog ? 'Save Changes' : 'Save Log'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}