import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { BookOpen, ArrowRight, CheckCircle2, KeyRound, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../api/client.js';

export function AuthPage({ mode = 'login' }) {
  const { login, register } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const resetToken = searchParams.get('token') || '';

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [devResetUrl, setDevResetUrl] = useState('');

  useEffect(() => {
    setError('');
    setInfo('');
    setDevResetUrl('');
  }, [mode]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email, password);
        navigate('/');
      } else if (mode === 'register') {
        await register(name, email, password);
        navigate('/');
      } else if (mode === 'forgot') {
        const res = await api.post('/auth/forgot-password', { email });
        setInfo(res.message);
        if (res.devResetUrl) {
          setDevResetUrl(res.devResetUrl);
        }
      } else if (mode === 'reset') {
        const res = await api.post('/auth/reset-password', {
          token: resetToken,
          newPassword: password,
        });
        setInfo(res.message);
      }
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const fillDemo = () => {
    setEmail('demo@studyflow.app');
    setPassword('StudyPass123!');
  };

  const titles = {
    login: { h: 'Welcome back', sub: 'Sign in to continue tracking your routine and monthly study growth.' },
    register: { h: 'Create your account', sub: 'Plan daily time-blocks, organize monthly goals, and visualize progress.' },
    forgot: { h: 'Reset your password', sub: 'Enter your registered email and we will send a password reset link.' },
    reset: { h: 'Choose a new password', sub: 'Enter a strong password (at least 8 characters) to secure your account.' },
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#F6F7F8]">
      {/* Left Brand Panel (Desktop) */}
      <div className="hidden lg:flex lg:w-[46%] bg-teal-900 text-white p-12 flex-col justify-between relative overflow-hidden">
        <div
          className="absolute inset-0 opacity-[0.07] pointer-events-none"
          style={{
            backgroundImage:
              'radial-gradient(circle at 20% 20%, #ffffff 1px, transparent 1px), radial-gradient(circle at 80% 70%, #5eead4 1px, transparent 1px)',
            backgroundSize: '32px 32px',
          }}
        />
        <div className="relative flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-xl bg-teal-500/20 border border-teal-400/30 flex items-center justify-center">
            <BookOpen className="h-5 w-5 text-teal-200" />
          </div>
          <span className="font-bold text-lg tracking-tight">StudyFlow</span>
        </div>

        <div className="relative max-w-md space-y-6">
          <h1 className="text-3xl font-bold leading-tight tracking-tight">
            Build steady study habits you can actually measure.
          </h1>
          <p className="text-teal-100/85 text-sm leading-relaxed">
            Turn vague monthly goals into structured daily time-blocks, log focused sessions in seconds, and monitor month-over-month growth with clear bar graphs.
          </p>
          <ul className="space-y-3 text-sm text-teal-50/90">
            {[
              'Time-blocked daily routine with timeline & reusable templates',
              'Monthly study plans with calendar and list views',
              'Interactive bar graphs comparing planned vs. actual hours',
              'One-click CSV and PDF progress reports',
            ].map((item) => (
              <li key={item} className="flex items-start gap-2.5">
                <CheckCircle2 className="h-4 w-4 text-teal-300 shrink-0 mt-0.5" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-teal-200/70">
          Private personal study workspace · v1.0
        </p>
      </div>

      {/* Right Form Panel */}
      <div className="flex-1 flex flex-col justify-center items-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-md">
          {/* Mobile Brand Header */}
          <div className="lg:hidden flex items-center justify-center gap-2 mb-8">
            <div className="h-8 w-8 rounded-lg bg-teal-700 flex items-center justify-center text-white">
              <BookOpen className="h-4 w-4" />
            </div>
            <span className="font-bold text-lg text-slate-900">StudyFlow</span>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8">
            <div className="mb-6">
              {mode === 'forgot' || mode === 'reset' ? (
                <div className="h-10 w-10 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center mb-3">
                  <KeyRound className="h-5 w-5" />
                </div>
              ) : null}
              <h2 className="text-xl font-bold text-slate-900 tracking-tight">
                {titles[mode].h}
              </h2>
              <p className="mt-1 text-sm text-slate-500">{titles[mode].sub}</p>
            </div>

            {error && (
              <div
                role="alert"
                className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
              >
                {error}
              </div>
            )}

            {info && (
              <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800 space-y-2">
                <p>{info}</p>
                {devResetUrl && (
                  <div className="pt-1 border-t border-emerald-200/70">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
                      Local Dev Reset Link
                    </p>
                    <Link
                      to={new URL(devResetUrl).pathname + new URL(devResetUrl).search}
                      className="text-xs font-medium text-teal-800 underline break-all"
                    >
                      Open password reset form
                    </Link>
                  </div>
                )}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <div>
                  <label htmlFor="auth-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Full Name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    minLength={2}
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g., Priya Sharma"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 outline-none"
                  />
                </div>
              )}

              {(mode === 'login' || mode === 'register' || mode === 'forgot') && (
                <div>
                  <label htmlFor="auth-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Email Address
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 outline-none"
                  />
                </div>
              )}

              {(mode === 'login' || mode === 'register' || mode === 'reset') && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="auth-password" className="block text-xs font-semibold text-slate-700">
                      {mode === 'reset' ? 'New Password' : 'Password'}
                    </label>
                    {mode === 'login' && (
                      <Link
                        to="/forgot-password"
                        className="text-xs font-medium text-teal-700 hover:text-teal-800"
                      >
                        Forgot password?
                      </Link>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={mode === 'login' ? 1 : 8}
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'login' ? 'Enter your password' : 'At least 8 characters'}
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || (mode === 'reset' && !resetToken)}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 transition-colors focus-ring cursor-pointer"
              >
                <span>
                  {submitting
                    ? 'Please wait…'
                    : mode === 'login'
                    ? 'Sign in'
                    : mode === 'register'
                    ? 'Create account'
                    : mode === 'forgot'
                    ? 'Send reset link'
                    : 'Update password'}
                </span>
                {!submitting && <ArrowRight className="h-4 w-4" />}
              </button>
            </form>

            {mode === 'login' && (
              <div className="mt-5 rounded-xl bg-slate-50 border border-slate-200/80 p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Seeded Demo Account
                  </p>
                  <p className="text-xs text-slate-700 truncate">demo@studyflow.app</p>
                </div>
                <button
                  type="button"
                  onClick={fillDemo}
                  className="shrink-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 focus-ring cursor-pointer"
                >
                  Fill demo
                </button>
              </div>
            )}

            <div className="mt-6 pt-5 border-t border-slate-100 text-center text-sm text-slate-600">
              {mode === 'login' && (
                <>
                  New to StudyFlow?{' '}
                  <Link to="/register" className="font-semibold text-teal-700 hover:text-teal-800">
                    Create an account
                  </Link>
                </>
              )}
              {mode === 'register' && (
                <>
                  Already have an account?{' '}
                  <Link to="/login" className="font-semibold text-teal-700 hover:text-teal-800">
                    Sign in
                  </Link>
                </>
              )}
              {(mode === 'forgot' || mode === 'reset') && (
                <Link to="/login" className="font-semibold text-teal-700 hover:text-teal-800">
                  Back to sign in
                </Link>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
