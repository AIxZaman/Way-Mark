import { useEffect, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ShieldCheck, X } from 'lucide-react';
import { WaymarkLogo } from './WaymarkLogo';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onSignIn: () => Promise<void>;
  onEmailSignIn: (email: string, password: string) => Promise<void>;
  onEmailSignUp: (displayName: string, email: string, password: string) => Promise<void>;
  onPasswordReset: (email: string) => Promise<void>;
  onClearFeedback: () => void;
  signingIn: boolean;
  error: string | null;
  notice: string | null;
  reason?: string;
}

export function AuthModal({
  open,
  onClose,
  onSignIn,
  onEmailSignIn,
  onEmailSignUp,
  onPasswordReset,
  onClearFeedback,
  signingIn,
  error,
  notice,
  reason,
}: AuthModalProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (mode === 'signup') {
      void onEmailSignUp(displayName, email, password);
    } else {
      void onEmailSignIn(email, password);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="auth-modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#06121F]/65 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="waymark-auth-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-white dark:bg-[#0B1C2E] rounded-2xl border border-slate-200 dark:border-cyan-900/40 shadow-2xl p-6 relative"
          >
            <button
              type="button"
              onClick={onClose}
              aria-label="Close sign in dialog"
              className="absolute top-4 right-4 w-10 h-10 rounded-full flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-[#0B2545] dark:hover:text-white transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="mb-5">
              <WaymarkLogo subtitle="Water & Rain Alerts" />
            </div>

            <h2
              id="waymark-auth-title"
              className="text-xl font-bold text-[#0B2545] dark:text-white tracking-tight"
            >
              {mode === 'signup' ? 'Create your account' : 'Sign in to Waymark'}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
              {reason ||
                'Join the community to report water shortages, pipe leakages, rain flooding, and clean water points.'}
            </p>

            {error && (
              <div
                role="alert"
                className="mt-4 p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-xs text-red-800 dark:text-red-200 leading-relaxed"
              >
                {error}
              </div>
            )}
            {notice && (
              <div
                role="status"
                className="mt-4 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 text-xs text-emerald-800 dark:text-emerald-200 leading-relaxed"
              >
                {notice}
              </div>
            )}

            <form className="mt-5 space-y-3" onSubmit={handleSubmit}>
              {mode === 'signup' && (
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Your name
                  <input
                    required
                    maxLength={80}
                    autoComplete="name"
                    value={displayName}
                    onChange={(event) => setDisplayName(event.target.value)}
                    className="mt-1.5 w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#071629] text-sm font-normal"
                  />
                </label>
              )}
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Email
                <input
                  required
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="mt-1.5 w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#071629] text-sm font-normal"
                />
              </label>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Password
                <input
                  required
                  type="password"
                  minLength={6}
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="mt-1.5 w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#071629] text-sm font-normal"
                />
              </label>
              {mode === 'signin' && (
                <div className="text-right">
                  <button
                    type="button"
                    disabled={signingIn || !email.trim()}
                    onClick={() => void onPasswordReset(email)}
                    className="text-xs font-semibold text-[#0E7490] dark:text-cyan-400 hover:underline disabled:opacity-50 cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
              )}
              <button
                type="submit"
                disabled={signingIn}
                className="w-full h-11 px-4 rounded-xl bg-[#0B2545] hover:bg-[#0E3158] dark:bg-[#0E7490] dark:hover:bg-[#0891B2] disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                {signingIn
                  ? 'Please wait…'
                  : mode === 'signup'
                    ? 'Create account & send confirmation'
                    : 'Sign in with email'}
              </button>
            </form>

            <p className="mt-4 text-center text-xs text-slate-600 dark:text-slate-300">
              {mode === 'signup' ? 'Already have an account?' : 'New to Waymark?'}{' '}
              <button
                type="button"
                onClick={() => {
                  setMode(mode === 'signup' ? 'signin' : 'signup');
                  onClearFeedback();
                }}
                className="font-semibold text-[#0E7490] dark:text-cyan-400 hover:underline cursor-pointer"
              >
                {mode === 'signup' ? 'Sign in' : 'Create an account'}
              </button>
            </p>

            <div className="my-5 flex items-center gap-3 text-[11px] text-slate-400">
              <div className="h-px flex-1 bg-slate-200 dark:bg-slate-700" />
              OR
              <div className="h-px flex-1 bg-slate-200 dark:bg-slate-700" />
            </div>
            <button
              type="button"
              onClick={() => void onSignIn()}
              disabled={signingIn}
              className="w-full h-11 px-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 text-sm font-semibold text-[#0B2545] dark:text-white flex items-center justify-center gap-3 transition-colors cursor-pointer"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#EA4335"
                  d="M12 10.2v3.9h5.4c-.2 1.2-1.4 3.6-5.4 3.6-3.2 0-5.9-2.7-5.9-6s2.7-6 5.9-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.2 14.6 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12s4.4 9.8 9.8 9.8c5.7 0 9.4-4 9.4-9.6 0-.6-.1-1.1-.2-1.6H12z"
                />
              </svg>
              Continue with Google
            </button>

            <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-start gap-2.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <span>
                Email must be verified before you can submit reports. Your email stays private and is never shown on public pins.
              </span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
