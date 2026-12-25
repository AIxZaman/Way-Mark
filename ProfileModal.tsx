import { useEffect, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Camera, LogOut, UserRound, X } from 'lucide-react';
import type { User } from 'firebase/auth';

interface ProfileModalProps {
  open: boolean;
  user: User;
  onClose: () => void;
  onSave: (displayName: string, avatar: File | null) => Promise<void>;
  onSignOut: () => Promise<void>;
}

export function ProfileModal({
  open,
  user,
  onClose,
  onSave,
  onSignOut,
}: ProfileModalProps) {
  const [displayName, setDisplayName] = useState(user.displayName || '');
  const [avatar, setAvatar] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewURL, setPreviewURL] = useState(user.photoURL || '');

  useEffect(() => {
    setDisplayName(user.displayName || '');
    setAvatar(null);
    setPreviewURL(user.photoURL || '');
    setError(null);
  }, [user, open]);

  useEffect(() => {
    if (!avatar) return;
    const objectURL = URL.createObjectURL(avatar);
    setPreviewURL(objectURL);
    return () => URL.revokeObjectURL(objectURL);
  }, [avatar]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await onSave(displayName, avatar);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update your profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#06121F]/65 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="profile-modal-title"
          onClick={(event) => {
            if (event.target === event.currentTarget) onClose();
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            className="w-full max-w-md bg-white dark:bg-[#0B1C2E] rounded-2xl border border-slate-200 dark:border-cyan-900/40 shadow-2xl p-6 relative"
          >
            <button
              type="button"
              onClick={onClose}
              aria-label="Close profile editor"
              className="absolute top-4 right-4 w-10 h-10 rounded-full flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <h2 id="profile-modal-title" className="text-xl font-bold text-[#0B2545] dark:text-white">
              Edit your profile
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{user.email}</p>

            <form onSubmit={(event) => void handleSubmit(event)} className="mt-6 space-y-5">
              <div className="flex items-center gap-4">
                {previewURL ? (
                  <img
                    src={previewURL}
                    alt="Profile preview"
                    referrerPolicy="no-referrer"
                    className="w-16 h-16 rounded-2xl object-cover border border-slate-200 dark:border-slate-700"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
                    <UserRound className="w-7 h-7 text-slate-500" />
                  </div>
                )}
                <label className="inline-flex items-center gap-2 h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
                  <Camera className="w-4 h-4" />
                  Change photo
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    onChange={(event) => setAvatar(event.currentTarget.files?.[0] ?? null)}
                  />
                </label>
                <span className="text-[10px] text-slate-500 dark:text-slate-400">JPG, PNG, WebP · max 5 MB</span>
              </div>

              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Display name
                <input
                  required
                  maxLength={80}
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  className="mt-1.5 w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#071629] text-sm font-normal"
                />
              </label>

              {error && (
                <div role="alert" className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 text-xs text-red-800 dark:text-red-200">
                  {error}
                </div>
              )}

              <div className="flex gap-3">
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 h-11 rounded-xl bg-[#0E7490] hover:bg-[#0891B2] disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
                >
                  {saving ? 'Saving…' : 'Save profile'}
                </button>
                <button
                  type="button"
                  onClick={() => void onSignOut()}
                  className="h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold flex items-center gap-2 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  Sign out
                </button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
