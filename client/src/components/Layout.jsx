import { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Clock,
  CalendarRange,
  ClipboardCheck,
  BarChart3,
  User,
  LogOut,
  Menu,
  X,
  BookOpen,
  Timer,
  Trophy,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';

// SRS Section 4.1 navigation items + Focus Mode & Friends Competition
const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/routine', label: 'Daily Routine', icon: Clock },
  { to: '/focus', label: 'Focus Mode', icon: Timer },
  { to: '/plan', label: 'Monthly Plan', icon: CalendarRange },
  { to: '/progress', label: 'Progress', icon: ClipboardCheck },
  { to: '/graphs', label: 'Growth Graphs', icon: BarChart3 },
  { to: '/friends', label: 'Friends', icon: Trophy },
  { to: '/profile', label: 'Profile', icon: User },
];

export function Layout({ children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const initials = (user?.name || 'U')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const NavLinks = ({ onNavigate }) => (
    <nav className="flex flex-col gap-1" aria-label="Main navigation">
      {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          onClick={onNavigate}
          className={({ isActive }) =>
            `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors focus-ring ${
              isActive
                ? 'bg-teal-50 text-teal-800'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`
          }
        >
          {({ isActive }) => (
            <>
              <Icon
                className={`h-4 w-4 shrink-0 ${
                  isActive ? 'text-teal-700' : 'text-slate-400'
                }`}
              />
              <span>{label}</span>
            </>
          )}
        </NavLink>
      ))}
    </nav>
  );

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#F6F7F8]">
      {/* Mobile Header */}
      <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between bg-white border-b border-slate-200 px-4 h-14">
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          aria-label="Open navigation menu"
          className="rounded-lg p-2 -ml-2 text-slate-600 hover:bg-slate-100 focus-ring"
        >
          <Menu className="h-5 w-5" />
        </button>
        <div className="flex items-center gap-2">
          <div className="h-7 w-7 rounded-lg bg-teal-700 flex items-center justify-center text-white">
            <BookOpen className="h-4 w-4" />
          </div>
          <span className="font-bold tracking-tight text-slate-900 text-sm">StudyFlow</span>
        </div>
        <NavLink
          to="/profile"
          aria-label="Profile"
          className="h-8 w-8 rounded-full bg-teal-100 text-teal-800 text-xs font-bold flex items-center justify-center focus-ring"
        >
          {initials}
        </NavLink>
      </header>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-40 flex">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-50 w-72 max-w-[85vw] bg-white h-full flex flex-col shadow-2xl border-r border-slate-200">
            <div className="flex items-center justify-between px-4 h-14 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-lg bg-teal-700 flex items-center justify-center text-white">
                  <BookOpen className="h-4 w-4" />
                </div>
                <div>
                  <p className="font-bold text-slate-900 text-sm leading-tight">StudyFlow</p>
                  <p className="text-[11px] text-slate-500">Routine &amp; Growth</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation menu"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 focus-ring"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 p-3 overflow-y-auto">
              <NavLinks onNavigate={() => setMobileOpen(false)} />
            </div>
            <div className="p-3 border-t border-slate-100">
              <div className="flex items-center gap-3 px-2 py-2 mb-1">
                <div className="h-8 w-8 rounded-full bg-teal-100 text-teal-800 text-xs font-bold flex items-center justify-center shrink-0">
                  {initials}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 truncate">{user?.name}</p>
                  <p className="text-xs text-slate-500 truncate">{user?.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-slate-600 hover:bg-rose-50 hover:text-rose-700 transition-colors focus-ring"
              >
                <LogOut className="h-4 w-4" />
                Sign out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col bg-white border-r border-slate-200 lg:sticky lg:top-0 lg:h-screen">
        <div className="flex items-center gap-2.5 px-5 h-16 border-b border-slate-100">
          <div className="h-8 w-8 rounded-lg bg-teal-700 flex items-center justify-center text-white shadow-sm">
            <BookOpen className="h-4 w-4" />
          </div>
          <div>
            <p className="font-bold text-slate-900 text-sm tracking-tight leading-tight">StudyFlow</p>
            <p className="text-[11px] text-slate-500">Routine &amp; Growth Tracker</p>
          </div>
        </div>

        <div className="flex-1 p-3 overflow-y-auto subtle-scroll">
          <NavLinks />
        </div>

        <div className="p-3 border-t border-slate-100">
          <div className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl bg-slate-50 mb-2">
            <div className="h-8 w-8 rounded-full bg-teal-100 text-teal-800 text-xs font-bold flex items-center justify-center shrink-0">
              {initials}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 truncate">{user?.name}</p>
              <p className="text-[11px] text-slate-500 truncate">{user?.email}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-slate-600 hover:bg-rose-50 hover:text-rose-700 transition-colors focus-ring"
          >
            <LogOut className="h-4 w-4" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 px-4 py-5 sm:px-6 lg:px-8 lg:py-7">
        <div className="max-w-6xl mx-auto">{children}</div>
      </main>
    </div>
  );
}
