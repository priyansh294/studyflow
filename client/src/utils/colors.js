// Consistent color coding for routine categories (SRS 4.1)
export const CATEGORY_STYLES = {
  study: {
    label: 'Study',
    dot: 'bg-indigo-600',
    bg: 'bg-indigo-50',
    border: 'border-indigo-200',
    text: 'text-indigo-700',
    block: 'bg-indigo-50 border-l-4 border-l-indigo-600 border border-indigo-200/80 text-indigo-950',
    hex: '#4F46E5',
  },
  exercise: {
    label: 'Exercise',
    dot: 'bg-emerald-600',
    bg: 'bg-emerald-50',
    border: 'border-emerald-200',
    text: 'text-emerald-700',
    block: 'bg-emerald-50 border-l-4 border-l-emerald-600 border border-emerald-200/80 text-emerald-950',
    hex: '#059669',
  },
  rest: {
    label: 'Rest',
    dot: 'bg-amber-500',
    bg: 'bg-amber-50',
    border: 'border-amber-200',
    text: 'text-amber-800',
    block: 'bg-amber-50 border-l-4 border-l-amber-500 border border-amber-200/80 text-amber-950',
    hex: '#D97706',
  },
  other: {
    label: 'Other',
    dot: 'bg-slate-500',
    bg: 'bg-slate-100',
    border: 'border-slate-200',
    text: 'text-slate-700',
    block: 'bg-slate-100 border-l-4 border-l-slate-500 border border-slate-200 text-slate-900',
    hex: '#64748B',
  },
};

// Accessible, distinct palette for deterministic subject color coding across all pages & charts
const SUBJECT_PALETTE = [
  { hex: '#0F766E', bg: '#F0FDFA', text: '#115E59', border: '#99F6E4' }, // Teal
  { hex: '#4F46E5', bg: '#EEF2FF', text: '#3730A3', border: '#C7D2FE' }, // Indigo
  { hex: '#D97706', bg: '#FFFBEB', text: '#92400E', border: '#FDE68A' }, // Amber
  { hex: '#BE123C', bg: '#FFF1F2', text: '#9F1239', border: '#FECDD3' }, // Rose
  { hex: '#0284C7', bg: '#F0F9FF', text: '#075985', border: '#BAE6FD' }, // Sky
  { hex: '#7C3AED', bg: '#F5F3FF', text: '#5B21B6', border: '#DDD6FE' }, // Violet
  { hex: '#059669', bg: '#ECFDF5', text: '#065F46', border: '#A7F3D0' }, // Emerald
  { hex: '#EA580C', bg: '#FFF7ED', text: '#9A3412', border: '#FED7AA' }, // Orange
  { hex: '#0891B2', bg: '#ECFEFF', text: '#155E75', border: '#A5F3FC' }, // Cyan
  { hex: '#475569', bg: '#F1F5F9', text: '#334155', border: '#CBD5E1' }, // Slate
];

const KNOWN_SUBJECTS = {
  mathematics: 1,
  math: 1,
  'computer science': 0,
  programming: 0,
  physics: 4,
  literature: 2,
  english: 2,
  chemistry: 6,
  biology: 6,
  history: 7,
  economics: 5,
};

export function getSubjectColor(subject) {
  const key = String(subject || '').trim().toLowerCase();
  if (!key) return SUBJECT_PALETTE[9];
  if (key in KNOWN_SUBJECTS) {
    return SUBJECT_PALETTE[KNOWN_SUBJECTS[key]];
  }
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return SUBJECT_PALETTE[hash % SUBJECT_PALETTE.length];
}

export const STATUS_STYLES = {
  'not started': {
    label: 'Not Started',
    classes: 'bg-slate-100 text-slate-700 border-slate-200',
    dot: 'bg-slate-400',
  },
  'in progress': {
    label: 'In Progress',
    classes: 'bg-amber-50 text-amber-800 border-amber-200',
    dot: 'bg-amber-500',
  },
  completed: {
    label: 'Completed',
    classes: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    dot: 'bg-emerald-600',
  },
};
