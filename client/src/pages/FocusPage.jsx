import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Play,
  Pause,
  RotateCcw,
  CheckCircle2,
  Maximize2,
  Minimize2,
  Volume2,
  VolumeX,
  Trophy,
  Trash2,
  Timer,
  Coffee,
} from 'lucide-react';
import { api } from '../api/client.js';
import { useToast } from '../components/Toast.jsx';
import { Modal } from '../components/Modal.jsx';
import { SubjectBadge } from '../components/SubjectBadge.jsx';
import { getSubjectColor } from '../utils/colors.js';
import { getTodayISO } from '../utils/format.js';

const POMODORO_PRESETS = [
  { id: 'classic', label: '25 / 5', focus: 25, breakMin: 5 },
  { id: 'deep', label: '50 / 10', focus: 50, breakMin: 10 },
  { id: 'sprint', label: '15 / 3', focus: 15, breakMin: 3 },
];

const RING_RADIUS = 112;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function formatClock(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function playGentleChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, ctx.currentTime + i * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.14, ctx.currentTime + i * 0.16 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.16 + 0.7);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.16);
      osc.stop(ctx.currentTime + i * 0.16 + 0.75);
    });
  } catch {
    // Ignore audio errors on restricted browsers
  }
}

export function FocusPage() {
  const { toast } = useToast();
  const today = getTodayISO();

  const [mode, setMode] = useState('pomodoro'); // 'pomodoro' | 'custom' | 'stopwatch'
  const [presetId, setPresetId] = useState('classic');
  const [phase, setPhase] = useState('focus'); // 'focus' | 'break'
  const [customMinutes, setCustomMinutes] = useState(40);
  const [subject, setSubject] = useState('Computer Science');
  const [subjects, setSubjects] = useState([]);
  const [soundOn, setSoundOn] = useState(true);
  const [zenOpen, setZenOpen] = useState(false);

  // Timer state
  const [running, setRunning] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [activeSessionId, setActiveSessionId] = useState(null);
  const tickRef = useRef(null);

  // Completion modal state
  const [completeOpen, setCompleteOpen] = useState(false);
  const [completeDuration, setCompleteDuration] = useState(0);
  const [notes, setNotes] = useState('');
  const [tasksCompleted, setTasksCompleted] = useState(1);
  const [autoLog, setAutoLog] = useState(true);
  const [savingComplete, setSavingComplete] = useState(false);

  // History & rank data
  const [history, setHistory] = useState([]);
  const [summary, setSummary] = useState({
    todayMinutes: 0,
    todaySessions: 0,
    weekMinutes: 0,
    weekSessions: 0,
  });
  const [rankInfo, setRankInfo] = useState(null);

  const selectedPreset = useMemo(
    () => POMODORO_PRESETS.find((p) => p.id === presetId) || POMODORO_PRESETS[0],
    [presetId]
  );

  const targetSeconds = useMemo(() => {
    if (mode === 'stopwatch') return null;
    if (mode === 'custom') return Math.max(1, Number(customMinutes) || 1) * 60;
    return (phase === 'break' ? selectedPreset.breakMin : selectedPreset.focus) * 60;
  }, [mode, customMinutes, phase, selectedPreset]);

  const loadSidebarData = useCallback(async () => {
    try {
      const [histRes, subjRes, lbRes] = await Promise.all([
        api.get(`/focus/history?date=${today}&limit=15`),
        api.get('/progress/subjects'),
        api.get(`/friends/leaderboard?period=weekly&scope=friends&date=${today}`),
      ]);
      setHistory(histRes.sessions || []);
      setSummary(histRes.summary);
      if (subjRes.subjects?.length) {
        setSubjects(subjRes.subjects);
        setSubject((prev) => prev || subjRes.subjects[0]);
      }
      setRankInfo({
        rank: lbRes.currentUserRank,
        total: lbRes.entries?.length || 1,
        leaderHours: lbRes.leaderHours,
      });
    } catch {
      // Non-critical initial load
    }
  }, [today]);

  useEffect(() => {
    loadSidebarData();
  }, [loadSidebarData]);

  // Restore active session on refresh if one exists
  useEffect(() => {
    api
      .get('/focus/active')
      .then((res) => {
        if (res.session) {
          setActiveSessionId(res.session.id);
          setSubject(res.session.subject);
          setMode(res.session.mode);
          if (res.session.mode === 'custom' && res.session.planned_minutes) {
            setCustomMinutes(res.session.planned_minutes);
          }
          const startedMs = new Date(res.session.started_at).getTime();
          const secs = Math.max(0, Math.floor((Date.now() - startedMs) / 1000));
          const maxSecs =
            res.session.planned_minutes ? res.session.planned_minutes * 60 : 86400;
          setElapsedSeconds(Math.min(secs, maxSecs));
        }
      })
      .catch(() => {});
  }, []);

  // Update browser tab title while timer runs
  useEffect(() => {
    if (!running && elapsedSeconds === 0) {
      document.title = 'StudyFlow — Routine & Growth Tracker';
      return;
    }
    const display =
      targetSeconds !== null
        ? formatClock(Math.max(0, targetSeconds - elapsedSeconds))
        : formatClock(elapsedSeconds);
    const label = phase === 'break' && mode === 'pomodoro' ? 'Break' : subject || 'Focus';
    document.title = `${display} · ${label} — StudyFlow`;
    return () => {
      document.title = 'StudyFlow — Routine & Growth Tracker';
    };
  }, [running, elapsedSeconds, targetSeconds, phase, mode, subject]);

  // Countdown / stopwatch interval
  useEffect(() => {
    if (!running) {
      clearInterval(tickRef.current);
      return;
    }
    tickRef.current = setInterval(() => {
      setElapsedSeconds((prev) => {
        const next = prev + 1;
        if (targetSeconds !== null && next >= targetSeconds) {
          clearInterval(tickRef.current);
          setRunning(false);
          if (soundOn) playGentleChime();
          if (mode === 'pomodoro' && phase === 'break') {
            toast('Break finished! Ready for your next focus session.');
            setPhase('focus');
            return 0;
          }
          setCompleteDuration(targetSeconds);
          setNotes('');
          setTasksCompleted(1);
          setAutoLog(true);
          setCompleteOpen(true);
          return targetSeconds;
        }
        return next;
      });
    }, 1000);
    return () => clearInterval(tickRef.current);
  }, [running, targetSeconds, soundOn, mode, phase, toast]);

  const handleStartPause = async () => {
    if (running) {
      setRunning(false);
      return;
    }
    if (phase === 'break' && mode === 'pomodoro') {
      setRunning(true);
      return;
    }
    const trimmedSubject = subject.trim();
    if (!trimmedSubject) {
      toast('Enter a subject before starting focus mode', 'error');
      return;
    }
    try {
      if (!activeSessionId) {
        const res = await api.post('/focus/start', {
          subject: trimmedSubject,
          mode,
          planned_minutes:
            mode === 'stopwatch'
              ? null
              : mode === 'custom'
              ? Math.max(1, Number(customMinutes) || 1)
              : selectedPreset.focus,
          date: today,
        });
        setActiveSessionId(res.session.id);
      }
      setRunning(true);
    } catch (err) {
      toast(err.message || 'Could not start focus session', 'error');
    }
  };

  const handleReset = async () => {
    setRunning(false);
    setElapsedSeconds(0);
    if (activeSessionId) {
      const prevId = activeSessionId;
      setActiveSessionId(null);
      try {
        await api.post(`/focus/${prevId}/cancel`);
      } catch {
        // Ignore if already gone
      }
    }
  };

  const openFinishNow = () => {
    if (elapsedSeconds < 10) {
      toast('Focus for at least 10 seconds to save a session', 'error');
      return;
    }
    setRunning(false);
    setCompleteDuration(elapsedSeconds);
    setNotes('');
    setTasksCompleted(1);
    setAutoLog(true);
    setCompleteOpen(true);
  };

  const handleCompleteSubmit = async (e) => {
    e.preventDefault();
    setSavingComplete(true);
    try {
      let sid = activeSessionId;
      if (!sid) {
        const started = await api.post('/focus/start', {
          subject: subject.trim() || 'General Study',
          mode,
          planned_minutes: mode === 'stopwatch' ? null : Math.round((targetSeconds || 1500) / 60),
          date: today,
        });
        sid = started.session.id;
      }
      await api.post(`/focus/${sid}/complete`, {
        duration_seconds: Math.max(1, Math.round(completeDuration)),
        notes: notes.trim(),
        tasks_completed: Math.max(0, Math.round(Number(tasksCompleted) || 0)),
        auto_log: autoLog,
        date: today,
      });

      toast(
        autoLog
          ? 'Session completed and logged to Progress & Leaderboard!'
          : 'Focus session saved!'
      );
      setActiveSessionId(null);
      setElapsedSeconds(0);
      setCompleteOpen(false);
      setZenOpen(false);
      if (mode === 'pomodoro') setPhase('break');
      loadSidebarData();
    } catch (err) {
      toast(err.message || 'Could not save session', 'error');
    } finally {
      setSavingComplete(false);
    }
  };

  const handleDeleteSession = async (id) => {
    try {
      await api.del(`/focus/${id}`);
      toast('Focus session deleted');
      loadSidebarData();
    } catch (err) {
      toast(err.message || 'Could not delete session', 'error');
    }
  };

  const switchMode = (nextMode) => {
    if (running) return;
    setMode(nextMode);
    setPhase('focus');
    setElapsedSeconds(0);
  };

  const displaySeconds =
    targetSeconds !== null ? Math.max(0, targetSeconds - elapsedSeconds) : elapsedSeconds;

  const progressRatio =
    targetSeconds !== null
      ? Math.min(1, elapsedSeconds / targetSeconds)
      : (elapsedSeconds % 3600) / 3600;

  const strokeDashoffset = RING_CIRCUMFERENCE * (1 - progressRatio);
  const subjectColor = getSubjectColor(subject);
  const isBreak = mode === 'pomodoro' && phase === 'break';
  const ringColor = isBreak ? '#D97706' : subjectColor.hex || '#0F766E';

  const TimerRing = ({ dark = false }) => (
    <div className="relative flex items-center justify-center my-2">
      <svg className="h-64 w-64 sm:h-72 sm:w-72 -rotate-90" viewBox="0 0 260 260">
        <circle
          cx="130"
          cy="130"
          r={RING_RADIUS}
          fill="none"
          stroke={dark ? 'rgba(255,255,255,0.12)' : '#E2E8F0'}
          strokeWidth="12"
        />
        <circle
          cx="130"
          cy="130"
          r={RING_RADIUS}
          fill="none"
          stroke={ringColor}
          strokeWidth="12"
          strokeLinecap="round"
          strokeDasharray={RING_CIRCUMFERENCE}
          strokeDashoffset={strokeDashoffset}
          className="transition-all duration-500"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6">
        <span
          className={`text-[11px] font-semibold uppercase tracking-widest mb-1.5 inline-flex items-center gap-1 ${
            dark ? 'text-teal-300' : isBreak ? 'text-amber-700' : 'text-teal-700'
          }`}
        >
          {isBreak ? (
            <>
              <Coffee className="h-3.5 w-3.5" />
              Short Break
            </>
          ) : (
            <>
              <Timer className="h-3.5 w-3.5" />
              {mode === 'stopwatch' ? 'Stopwatch' : 'Focus Mode'}
            </>
          )}
        </span>
        <span
          className={`text-5xl sm:text-6xl font-bold tracking-tight tabular-nums ${
            dark ? 'text-white' : 'text-slate-900'
          }`}
        >
          {formatClock(displaySeconds)}
        </span>
        <span
          className={`mt-2 text-xs font-medium truncate max-w-[170px] ${
            dark ? 'text-slate-300' : 'text-slate-500'
          }`}
        >
          {isBreak ? 'Recharge & stretch' : subject || 'Select subject'}
        </span>
      </div>
    </div>
  );

  const Controls = ({ dark = false }) => (
    <div className="flex items-center justify-center gap-2.5 flex-wrap">
      <button
        type="button"
        onClick={handleReset}
        disabled={elapsedSeconds === 0 && !activeSessionId}
        title="Reset timer"
        className={`rounded-xl p-3 border transition-colors disabled:opacity-40 cursor-pointer ${
          dark
            ? 'border-white/15 bg-white/5 text-white hover:bg-white/10'
            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
        }`}
      >
        <RotateCcw className="h-4 w-4" />
      </button>

      <button
        type="button"
        onClick={handleStartPause}
        className={`inline-flex items-center gap-2 rounded-xl px-7 py-3 text-sm font-semibold text-white shadow-sm transition-colors cursor-pointer ${
          isBreak
            ? 'bg-amber-600 hover:bg-amber-700'
            : 'bg-teal-700 hover:bg-teal-800'
        }`}
      >
        {running ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        {running ? 'Pause' : elapsedSeconds > 0 ? 'Resume' : isBreak ? 'Start Break' : 'Start Focus'}
      </button>

      {!isBreak && (
        <button
          type="button"
          onClick={openFinishNow}
          disabled={elapsedSeconds < 10}
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-3 text-xs font-semibold transition-colors disabled:opacity-40 cursor-pointer ${
            dark
              ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
          }`}
        >
          <CheckCircle2 className="h-4 w-4" />
          Finish &amp; Log
        </button>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Focus Mode</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Run deep study sessions that automatically log to your progress and friend leaderboard.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSoundOn((v) => !v)}
            aria-label={soundOn ? 'Mute timer chime' : 'Unmute timer chime'}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            {soundOn ? <Volume2 className="h-4 w-4 text-teal-700" /> : <VolumeX className="h-4 w-4 text-slate-400" />}
            {soundOn ? 'Chime On' : 'Muted'}
          </button>
          <button
            type="button"
            onClick={() => setZenOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            Zen Screen
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Main Timer Card */}
        <section className="lg:col-span-2 rounded-2xl bg-white border border-slate-200 p-5 sm:p-7 flex flex-col items-center gap-5">
          {/* Mode Switcher */}
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1" role="tablist">
            {[
              { id: 'pomodoro', label: 'Pomodoro' },
              { id: 'custom', label: 'Custom Timer' },
              { id: 'stopwatch', label: 'Stopwatch' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                role="tab"
                disabled={running}
                aria-selected={mode === m.id}
                onClick={() => switchMode(m.id)}
                className={`rounded-lg px-3 sm:px-4 py-1.5 text-xs font-semibold transition-all disabled:opacity-60 cursor-pointer ${
                  mode === m.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {/* Mode Sub-Options */}
          {mode === 'pomodoro' && (
            <div className="flex flex-wrap items-center justify-center gap-2">
              {POMODORO_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  disabled={running}
                  onClick={() => {
                    setPresetId(p.id);
                    setElapsedSeconds(0);
                  }}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold tabular-nums cursor-pointer ${
                    presetId === p.id
                      ? 'bg-teal-50 border-teal-300 text-teal-800'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {p.label} min
                </button>
              ))}
              <button
                type="button"
                disabled={running}
                onClick={() => {
                  setPhase((p) => (p === 'focus' ? 'break' : 'focus'));
                  setElapsedSeconds(0);
                }}
                className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
              >
                Switch to {phase === 'focus' ? 'Break' : 'Focus'}
              </button>
            </div>
          )}

          {mode === 'custom' && (
            <div className="flex items-center gap-2 text-sm">
              <label htmlFor="custom-mins" className="text-xs font-semibold text-slate-600">
                Duration (minutes):
              </label>
              <input
                id="custom-mins"
                type="number"
                min="1"
                max="240"
                disabled={running}
                value={customMinutes}
                onChange={(e) => {
                  setCustomMinutes(Math.max(1, Math.min(240, Number(e.target.value) || 1)));
                  setElapsedSeconds(0);
                }}
                className="w-20 rounded-xl border border-slate-300 px-3 py-1.5 text-center text-sm font-semibold tabular-nums outline-none focus:border-teal-600"
              />
            </div>
          )}

          {/* Subject Picker */}
          <div className="w-full max-w-xs">
            <label htmlFor="focus-subject" className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 text-center mb-1">
              Studying Subject
            </label>
            <input
              id="focus-subject"
              type="text"
              list="focus-subject-list"
              disabled={running}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g., Mathematics"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-center text-sm font-semibold text-slate-800 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 outline-none disabled:bg-slate-50"
            />
            <datalist id="focus-subject-list">
              {subjects.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </div>

          <TimerRing />
          <Controls />
        </section>

        {/* Right Column: Stats & Weekly Rank */}
        <div className="space-y-4">
          <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">Your Focus Totals</h2>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-slate-50 border border-slate-200/70 p-3">
                <p className="text-[11px] font-medium text-slate-500">Today</p>
                <p className="text-xl font-bold text-slate-900 tabular-nums mt-0.5">
                  {summary.todayMinutes}m
                </p>
                <p className="text-[11px] text-slate-500 tabular-nums">
                  {summary.todaySessions} session{summary.todaySessions === 1 ? '' : 's'}
                </p>
              </div>
              <div className="rounded-xl bg-teal-50/70 border border-teal-200/70 p-3">
                <p className="text-[11px] font-medium text-teal-800">This Week</p>
                <p className="text-xl font-bold text-teal-900 tabular-nums mt-0.5">
                  {summary.weekMinutes}m
                </p>
                <p className="text-[11px] text-teal-700 tabular-nums">
                  {summary.weekSessions} session{summary.weekSessions === 1 ? '' : 's'}
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-gradient-to-br from-teal-900 to-teal-800 text-white p-5 space-y-3">
            <div className="flex items-center gap-2 text-teal-200 text-xs font-semibold uppercase tracking-wider">
              <Trophy className="h-4 w-4 text-amber-300" />
              Weekly Friends Rank
            </div>
            <div>
              <p className="text-3xl font-bold tabular-nums">
                {rankInfo?.rank ? `#${rankInfo.rank}` : '—'}
                <span className="text-sm font-medium text-teal-200 ml-1.5">
                  of {rankInfo?.total || 1}
                </span>
              </p>
              <p className="text-xs text-teal-100/80 mt-1">
                Every completed focus session counts toward your weekly, monthly, and all-time ranking.
              </p>
            </div>
            <Link
              to="/friends"
              className="inline-flex items-center justify-center w-full rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 px-3.5 py-2 text-xs font-semibold text-white transition-colors"
            >
              Open Friends Leaderboard
            </Link>
          </div>
        </div>
      </div>

      {/* Recent Focus Sessions */}
      <section className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100">
          <h2 className="text-base font-semibold text-slate-900">Recent Focus Sessions</h2>
          <p className="text-xs text-slate-500">Your latest completed study timer logs</p>
        </div>
        {history.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No completed focus sessions yet. Start your first timer above!
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {history.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-slate-50/70"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <SubjectBadge subject={s.subject} />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">
                      {Math.max(1, Math.round(s.duration_seconds / 60))} min{' '}
                      <span className="text-xs font-normal text-slate-500 capitalize">
                        · {s.mode}
                      </span>
                    </p>
                    <p className="text-xs text-slate-500 truncate">
                      {s.date}
                      {s.notes ? ` — ${s.notes}` : ''}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteSession(s.id)}
                  aria-label="Delete focus session"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer shrink-0"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Fullscreen Zen Focus Overlay */}
      {zenOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950 text-white flex flex-col items-center justify-between p-6">
          <div className="w-full max-w-5xl flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-widest text-teal-300">
              Zen Focus · {subject}
            </span>
            <button
              type="button"
              onClick={() => setZenOpen(false)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/15 cursor-pointer"
            >
              <Minimize2 className="h-3.5 w-3.5" />
              Exit Zen
            </button>
          </div>
          <TimerRing dark />
          <Controls dark />
        </div>
      )}

      {/* Complete & Auto-Log Modal */}
      <Modal
        open={completeOpen}
        title="Complete Focus Session"
        subtitle={`Logged duration: ${Math.max(1, Math.round(completeDuration / 60))} min (${(
          completeDuration / 3600
        ).toFixed(2)} h) · ${subject}`}
        onClose={() => setCompleteOpen(false)}
      >
        <form onSubmit={handleCompleteSubmit} className="space-y-4">
          <label className="flex items-start gap-2.5 rounded-xl border border-teal-200 bg-teal-50/60 p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={autoLog}
              onChange={(e) => setAutoLog(e.target.checked)}
              className="mt-0.5 accent-teal-700"
            />
            <div className="text-xs">
              <p className="font-semibold text-teal-900">
                Auto-log to Progress &amp; Growth Graphs
              </p>
              <p className="text-teal-700/90 mt-0.5">
                Adds this session to your monthly totals and updates your rank on the Friends Leaderboard.
              </p>
            </div>
          </label>

          <div>
            <label htmlFor="fc-tasks" className="block text-xs font-semibold text-slate-700 mb-1">
              Tasks Completed
            </label>
            <input
              id="fc-tasks"
              type="number"
              min="0"
              max="200"
              value={tasksCompleted}
              onChange={(e) => setTasksCompleted(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 outline-none"
            />
          </div>

          <div>
            <label htmlFor="fc-notes" className="block text-xs font-semibold text-slate-700 mb-1">
              Session Notes (optional)
            </label>
            <textarea
              id="fc-notes"
              rows={2}
              maxLength={500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="What did you accomplish during this focus block?"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setCompleteOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Keep Going
            </button>
            <button
              type="submit"
              disabled={savingComplete}
              className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
            >
              {savingComplete ? 'Saving…' : 'Save Session'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
