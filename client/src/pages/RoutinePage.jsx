import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  ChevronLeft,
  ChevronRight,
  List,
  Clock,
  CheckCircle2,
  Circle,
  Pencil,
  Trash2,
  BookmarkPlus,
  Layers,
} from 'lucide-react';
import { supabase } from '../supabaseClient.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../components/Toast.jsx';
import { Modal } from '../components/Modal.jsx';
import { CategoryBadge } from '../components/SubjectBadge.jsx';
import { CATEGORY_STYLES } from '../utils/colors.js';
import {
  formatDuration,
  formatReadableDate,
  formatTime12,
  getTodayISO,
  shiftDate,
  timeToMinutes,
} from '../utils/format.js';

const EMPTY_FORM = {
  title: '',
  start_time: '09:00',
  end_time: '10:30',
  category: 'study',
};

const HOUR_HEIGHT = 56; // px per hour in timeline view

export function RoutinePage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [selectedDate, setSelectedDate] = useState(getTodayISO());
  const [items, setItems] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [view, setView] = useState('timeline'); // 'timeline' | 'list'
  const [loading, setLoading] = useState(true);

  // Add/Edit item modal
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  // Template modals
  const [saveTplOpen, setSaveTplOpen] = useState(false);
  const [tplName, setTplName] = useState('');
  const [tplModalOpen, setTplModalOpen] = useState(false);
  const [applyMode, setApplyMode] = useState('replace');

  const loadRoutine = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('routine_blocks')
        .select('*')
        .eq('user_id', user.id)
        .eq('block_date', selectedDate)
        .order('start_time', { ascending: true });

      if (error) throw error;
      setItems(data || []);
    } catch (err) {
      toast(err.message || 'Failed to load routine', 'error');
    } finally {
      setLoading(false);
    }
  }, [user?.id, selectedDate, toast]);

  const loadTemplates = useCallback(async () => {
    if (!user?.id) return;
    try {
      const { data, error } = await supabase
        .from('routine_templates')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setTemplates(data || []);
    } catch {
      // Non-critical
    }
  }, [user?.id]);

  useEffect(() => {
    loadRoutine();
  }, [loadRoutine]);

  useEffect(() => {
    loadTemplates();
  }, [loadTemplates]);

  const openAdd = () => {
    setEditingItem(null);
    setForm(EMPTY_FORM);
    setFormError('');
    setItemModalOpen(true);
  };

  const openEdit = (item) => {
    setEditingItem(item);
    setForm({
      title: item.title,
      start_time: item.start_time || '09:00',
      end_time: item.end_time || '10:30',
      category: item.category || 'study',
    });
    setFormError('');
    setItemModalOpen(true);
  };

  const handleSaveItem = async (e) => {
    e.preventDefault();
    setFormError('');
    if (timeToMinutes(form.end_time) <= timeToMinutes(form.start_time)) {
      setFormError('End time must be after start time.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        title: form.title.trim(),
        start_time: form.start_time,
        end_time: form.end_time,
        category: form.category,
        block_date: selectedDate,
      };
      if (editingItem) {
        const { error } = await supabase
          .from('routine_blocks')
          .update(payload)
          .eq('id', editingItem.id)
          .eq('user_id', user.id);
        if (error) throw error;
        toast('Routine block updated');
      } else {
        const { error } = await supabase
          .from('routine_blocks')
          .insert({ ...payload, user_id: user.id, is_done: false });
        if (error) throw error;
        toast('Routine block added');
      }
      setItemModalOpen(false);
      loadRoutine();
    } catch (err) {
      setFormError(err.message || 'Failed to save routine item');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    try {
      const { error } = await supabase
        .from('routine_blocks')
        .delete()
        .eq('id', id)
        .eq('user_id', user.id);
      if (error) throw error;
      setItems((prev) => prev.filter((i) => i.id !== id));
      toast('Routine block deleted');
    } catch (err) {
      toast(err.message || 'Failed to delete item', 'error');
    }
  };

  const toggleDone = async (item) => {
    const nextDone = !item.is_done;
    setItems((prev) =>
      prev.map((i) => (i.id === item.id ? { ...i, is_done: nextDone } : i))
    );
    try {
      const { error } = await supabase
        .from('routine_blocks')
        .update({ is_done: nextDone })
        .eq('id', item.id)
        .eq('user_id', user.id);
      if (error) throw error;
    } catch (err) {
      toast(err.message || 'Could not update status', 'error');
      loadRoutine();
    }
  };

  const handleSaveTemplate = async (e) => {
    e.preventDefault();
    if (!tplName.trim()) return;
    try {
      const snapshot = items.map((i) => ({
        title: i.title,
        start_time: i.start_time || '09:00',
        end_time: i.end_time || '10:30',
        category: i.category || 'study',
      }));
      const { error } = await supabase.from('routine_templates').insert({
        user_id: user.id,
        name: tplName.trim(),
        items: snapshot,
      });
      if (error) throw error;
      toast('Routine saved as template');
      setTplName('');
      setSaveTplOpen(false);
      loadTemplates();
    } catch (err) {
      toast(err.message || 'Could not save template', 'error');
    }
  };

  const handleApplyTemplate = async (templateId) => {
    const tpl = templates.find((t) => t.id === templateId);
    if (!tpl) return;
    try {
      if (applyMode === 'replace') {
        const { error: delError } = await supabase
          .from('routine_blocks')
          .delete()
          .eq('user_id', user.id)
          .eq('block_date', selectedDate);
        if (delError) throw delError;
      }

      const newBlocks = (tpl.items || []).map((b) => ({
        user_id: user.id,
        block_date: selectedDate,
        title: b.title,
        start_time: b.start_time || '09:00',
        end_time: b.end_time || '10:30',
        category: b.category || 'study',
        is_done: false,
      }));

      if (newBlocks.length > 0) {
        const { error: insError } = await supabase
          .from('routine_blocks')
          .insert(newBlocks);
        if (insError) throw insError;
      }

      setTplModalOpen(false);
      toast(`Template applied to ${selectedDate}`);
      loadRoutine();
    } catch (err) {
      toast(err.message || 'Could not apply template', 'error');
    }
  };

  const handleDeleteTemplate = async (templateId) => {
    try {
      const { error } = await supabase
        .from('routine_templates')
        .delete()
        .eq('id', templateId)
        .eq('user_id', user.id);
      if (error) throw error;
      setTemplates((prev) => prev.filter((t) => t.id !== templateId));
      toast('Template deleted');
    } catch (err) {
      toast(err.message || 'Could not delete template', 'error');
    }
  };

  const { startHour, endHour } = useMemo(() => {
    if (items.length === 0) return { startHour: 6, endHour: 22 };
    const minM = Math.min(...items.map((i) => timeToMinutes(i.start_time || '09:00')));
    const maxM = Math.max(...items.map((i) => timeToMinutes(i.end_time || '10:30')));
    return {
      startHour: Math.max(0, Math.min(6, Math.floor(minM / 60))),
      endHour: Math.min(24, Math.max(22, Math.ceil(maxM / 60))),
    };
  }, [items]);

  const hoursList = useMemo(() => {
    const arr = [];
    for (let h = startHour; h <= endHour; h++) arr.push(h);
    return arr;
  }, [startHour, endHour]);

  const doneCount = items.filter((i) => i.is_done).length;
  const totalStudyMins = items
    .filter((i) => i.category === 'study')
    .reduce(
      (acc, i) =>
        acc +
        Math.max(
          0,
          timeToMinutes(i.end_time || '10:30') - timeToMinutes(i.start_time || '09:00')
        ),
      0
    );

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Daily Routine</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Plan your time-blocked schedule, check off items, and reuse templates.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setTplModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 focus-ring cursor-pointer"
          >
            <Layers className="h-4 w-4 text-slate-500" />
            Templates ({templates.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setTplName('');
              setSaveTplOpen(true);
            }}
            disabled={items.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-45 focus-ring cursor-pointer"
          >
            <BookmarkPlus className="h-4 w-4 text-slate-500" />
            Save Template
          </button>
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-teal-800 focus-ring cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Add Block
          </button>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="rounded-2xl bg-white border border-slate-200 p-3 sm:p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50 p-0.5">
            <button
              type="button"
              onClick={() => setSelectedDate((d) => shiftDate(d, -1))}
              aria-label="Previous day"
              className="rounded-lg p-1.5 text-slate-600 hover:bg-white hover:shadow-xs focus-ring cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
              aria-label="Select routine date"
              className="bg-transparent px-2 text-sm font-medium text-slate-800 outline-none tabular-nums"
            />
            <button
              type="button"
              onClick={() => setSelectedDate((d) => shiftDate(d, 1))}
              aria-label="Next day"
              className="rounded-lg p-1.5 text-slate-600 hover:bg-white hover:shadow-xs focus-ring cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          {selectedDate !== getTodayISO() && (
            <button
              type="button"
              onClick={() => setSelectedDate(getTodayISO())}
              className="rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 cursor-pointer"
            >
              Today
            </button>
          )}
          <span className="text-xs text-slate-500 hidden sm:inline">
            {formatReadableDate(selectedDate)}
          </span>
        </div>

        <div className="flex items-center justify-between md:justify-end gap-4">
          <div className="text-xs text-slate-600 tabular-nums flex items-center gap-3">
            <span>
              <strong className="text-slate-900">{doneCount}/{items.length}</strong> done
            </span>
            <span>
              <strong className="text-indigo-700">
                {(totalStudyMins / 60).toFixed(1).replace(/\.0$/, '')} h
              </strong>{' '}
              study
            </span>
          </div>

          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={view === 'timeline'}
              onClick={() => setView('timeline')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                view === 'timeline'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              Timeline
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'list'}
              onClick={() => setView('list')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                view === 'list'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <List className="h-3.5 w-3.5" />
              List
            </button>
          </div>
        </div>
      </div>

      {/* Category Legend */}
      <div className="flex items-center gap-3 flex-wrap text-xs text-slate-600">
        {Object.entries(CATEGORY_STYLES).map(([key, st]) => (
          <span key={key} className="inline-flex items-center gap-1.5">
            <span className={`h-2.5 w-2.5 rounded-full ${st.dot}`} />
            {st.label}
          </span>
        ))}
      </div>

      {/* Main Routine Content */}
      <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-400">Loading routine…</div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center">
            <Clock className="h-9 w-9 text-slate-300 mx-auto mb-3" />
            <h3 className="text-sm font-semibold text-slate-800">
              No routine items for {formatReadableDate(selectedDate)}
            </h3>
            <p className="text-xs text-slate-500 mt-1 mb-4 max-w-sm mx-auto">
              Start building your day block by block, or apply a saved template to fill it instantly.
            </p>
            <div className="flex items-center justify-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={openAdd}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                Add First Block
              </button>
              {templates.length > 0 && (
                <button
                  type="button"
                  onClick={() => setTplModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Layers className="h-4 w-4" />
                  Apply Template
                </button>
              )}
            </div>
          </div>
        ) : view === 'list' ? (
          <div className="divide-y divide-slate-100">
            {items.map((item) => (
              <div
                key={item.id}
                className={`flex items-center gap-3 px-4 py-3.5 hover:bg-slate-50/70 transition-colors ${
                  item.is_done ? 'bg-slate-50/50' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleDone(item)}
                  aria-label={item.is_done ? `Mark ${item.title} as not done` : `Mark ${item.title} as done`}
                  className="shrink-0 focus-ring rounded-full cursor-pointer"
                >
                  {item.is_done ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                  ) : (
                    <Circle className="h-5 w-5 text-slate-300 hover:text-teal-600" />
                  )}
                </button>
                <div className="w-24 sm:w-36 shrink-0 text-xs tabular-nums text-slate-600">
                  <div className="font-semibold text-slate-800">{formatTime12(item.start_time || '09:00')}</div>
                  <div className="text-[11px] text-slate-500">
                    {formatTime12(item.end_time || '10:30')} · {formatDuration(item.start_time || '09:00', item.end_time || '10:30')}
                  </div>
                </div>
                <div className="min-w-0 flex-1">
                  <p
                    className={`text-sm font-medium truncate ${
                      item.is_done ? 'line-through text-slate-500' : 'text-slate-900'
                    }`}
                  >
                    {item.title}
                  </p>
                  <div className="mt-1 sm:hidden">
                    <CategoryBadge category={item.category || 'study'} />
                  </div>
                </div>
                <div className="hidden sm:block shrink-0">
                  <CategoryBadge category={item.category || 'study'} />
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEdit(item)}
                    aria-label={`Edit ${item.title}`}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700 focus-ring cursor-pointer"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(item.id)}
                    aria-label={`Delete ${item.title}`}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 focus-ring cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto subtle-scroll p-3 sm:p-5">
            <div
              className="relative min-w-[300px]"
              style={{ height: `${(endHour - startHour) * HOUR_HEIGHT + 24}px` }}
            >
              {hoursList.map((hour) => {
                const top = (hour - startHour) * HOUR_HEIGHT;
                const label = `${hour % 12 === 0 ? 12 : hour % 12} ${hour >= 12 && hour < 24 ? 'PM' : 'AM'}`;
                return (
                  <div
                    key={hour}
                    className="absolute left-0 right-0 flex items-start pointer-events-none"
                    style={{ top: `${top}px` }}
                  >
                    <span className="w-14 sm:w-16 pr-2.5 text-right text-[11px] font-medium text-slate-400 tabular-nums -mt-2 shrink-0">
                      {label}
                    </span>
                    <div className="flex-1 border-t border-slate-100" />
                  </div>
                );
              })}

              <div className="absolute top-0 bottom-0 left-14 sm:left-16 right-0">
                {items.map((item) => {
                  const startTime = item.start_time || '09:00';
                  const endTime = item.end_time || '10:30';
                  const sMin = timeToMinutes(startTime);
                  const eMin = timeToMinutes(endTime);
                  const top = ((sMin - startHour * 60) / 60) * HOUR_HEIGHT;
                  const height = Math.max(30, ((eMin - sMin) / 60) * HOUR_HEIGHT - 2);
                  const cat = CATEGORY_STYLES[item.category] || CATEGORY_STYLES.other;
                  const compact = height < 44;

                  return (
                    <div
                      key={item.id}
                      style={{ top: `${top}px`, height: `${height}px` }}
                      className={`absolute left-1 right-1 rounded-xl px-2.5 sm:px-3 py-1.5 flex items-center justify-between gap-2 shadow-xs overflow-hidden transition-opacity ${
                        cat.block
                      } ${item.is_done ? 'opacity-65' : ''}`}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1 h-full">
                        <button
                          type="button"
                          onClick={() => toggleDone(item)}
                          aria-label={item.is_done ? 'Mark not done' : 'Mark done'}
                          className="shrink-0 focus-ring rounded-full cursor-pointer"
                        >
                          {item.is_done ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                          ) : (
                            <Circle className="h-4 w-4 opacity-50 hover:opacity-100" />
                          )}
                        </button>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <p
                              className={`text-xs sm:text-sm font-semibold truncate ${
                                item.is_done ? 'line-through' : ''
                              }`}
                            >
                              {item.title}
                            </p>
                            {compact && (
                              <span className="hidden sm:inline text-[11px] opacity-70 tabular-nums shrink-0">
                                {formatTime12(startTime)}–{formatTime12(endTime)}
                              </span>
                            )}
                          </div>
                          {!compact && (
                            <p className="text-[11px] opacity-75 tabular-nums truncate">
                              {formatTime12(startTime)} – {formatTime12(endTime)} ·{' '}
                              {formatDuration(startTime, endTime)} · {cat.label}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEdit(item)}
                          aria-label={`Edit ${item.title}`}
                          className="rounded-lg p-1 opacity-65 hover:opacity-100 hover:bg-black/5 cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(item.id)}
                          aria-label={`Delete ${item.title}`}
                          className="rounded-lg p-1 opacity-65 hover:opacity-100 hover:bg-rose-500/15 hover:text-rose-700 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Add / Edit Routine Item Modal */}
      <Modal
        open={itemModalOpen}
        title={editingItem ? 'Edit Routine Block' : 'Add Routine Block'}
        subtitle={`Scheduled for ${formatReadableDate(selectedDate)}`}
        onClose={() => setItemModalOpen(false)}
      >
        <form onSubmit={handleSaveItem} className="space-y-4">
          {formError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {formError}
            </div>
          )}
          <div>
            <label htmlFor="rt-title" className="block text-xs font-semibold text-slate-700 mb-1">
              Activity Title
            </label>
            <input
              id="rt-title"
              type="text"
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="e.g., Physics — Thermodynamics practice"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="rt-start" className="block text-xs font-semibold text-slate-700 mb-1">
                Start Time
              </label>
              <input
                id="rt-start"
                type="time"
                required
                value={form.start_time}
                onChange={(e) => setForm({ ...form, start_time: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 outline-none"
              />
            </div>
            <div>
              <label htmlFor="rt-end" className="block text-xs font-semibold text-slate-700 mb-1">
                End Time
              </label>
              <input
                id="rt-end"
                type="time"
                required
                value={form.end_time}
                onChange={(e) => setForm({ ...form, end_time: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 outline-none"
              />
            </div>
          </div>
          <div>
            <label htmlFor="rt-cat" className="block text-xs font-semibold text-slate-700 mb-1">
              Category
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {Object.entries(CATEGORY_STYLES).map(([key, st]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setForm({ ...form, category: key })}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
                    form.category === key
                      ? `${st.bg} ${st.border} ${st.text} ring-2 ring-offset-1 ring-teal-600/30`
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <span className={`h-2 w-2 rounded-full ${st.dot}`} />
                  {st.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setItemModalOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Saving…' : editingItem ? 'Save Changes' : 'Add Block'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Save as Template Modal */}
      <Modal
        open={saveTplOpen}
        title="Save Routine as Template"
        subtitle={`Saves all ${items.length} blocks from ${selectedDate} for reuse on any other day.`}
        onClose={() => setSaveTplOpen(false)}
      >
        <form onSubmit={handleSaveTemplate} className="space-y-4">
          <div>
            <label htmlFor="tpl-name" className="block text-xs font-semibold text-slate-700 mb-1">
              Template Name
            </label>
            <input
              id="tpl-name"
              type="text"
              required
              value={tplName}
              onChange={(e) => setTplName(e.target.value)}
              placeholder="e.g., Focused Exam Weekday"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 outline-none"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setSaveTplOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              Save Template
            </button>
          </div>
        </form>
      </Modal>

      {/* Apply / Manage Templates Modal */}
      <Modal
        open={tplModalOpen}
        title="Routine Templates"
        subtitle={`Apply a saved template to ${formatReadableDate(selectedDate)}`}
        onClose={() => setTplModalOpen(false)}
      >
        <div className="space-y-4">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-semibold text-slate-600">When applying:</span>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="radio"
                name="applyMode"
                value="replace"
                checked={applyMode === 'replace'}
                onChange={() => setApplyMode('replace')}
              />
              Replace existing blocks
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="radio"
                name="applyMode"
                value="merge"
                checked={applyMode === 'merge'}
                onChange={() => setApplyMode('merge')}
              />
              Append to existing
            </label>
          </div>

          {templates.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-xs text-slate-500">
              No saved templates yet. Create a daily routine and click &ldquo;Save Template&rdquo;.
            </div>
          ) : (
            <ul className="space-y-2.5">
              {templates.map((tpl) => (
                <li
                  key={tpl.id}
                  className="rounded-xl border border-slate-200 p-3.5 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">{tpl.name}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {(tpl.items || []).length} time block{(tpl.items || []).length === 1 ? '' : 's'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleApplyTemplate(tpl.id)}
                      className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
                    >
                      Apply
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteTemplate(tpl.id)}
                      aria-label={`Delete template ${tpl.name}`}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Modal>
    </div>
  );
}