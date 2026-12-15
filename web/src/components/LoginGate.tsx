import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ShieldCheck, User, Lock, LogOut } from 'lucide-react';

/**
 * ZeroTrack by Hrishabh Divya Jha — local sign-in.
 * No account exists yet → "Create your account" (first run).
 * Account exists        → username + password login.
 */
export default function LoginGate() {
  const [mode, setMode] = useState<'checking' | 'create' | 'login'>('checking');
  const [existingUser, setExistingUser] = useState<string>('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch('/api/auth/status')
      .then((r) => r.json())
      .then((s) => { setMode(s.has_user ? 'login' : 'create'); if (s.username) setExistingUser(s.username); })
      .catch(() => setMode('login'));
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (mode === 'create') {
      if (password !== confirm) return setError('Passwords do not match');
      if (password.length < 8) return setError('Password must be at least 8 characters');
    }
    setBusy(true);
    try {
      const url = mode === 'create' ? '/api/auth/setup' : '/api/auth/login';
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Something went wrong');
      window.location.href = '/';
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center px-4" style={{ background: 'radial-gradient(1200px 600px at 50% -10%, rgba(16,185,129,0.14), transparent), var(--bg)' }}>
      <motion.div
        initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 240, damping: 26 }}
        className="w-full max-w-[380px] rounded-2xl border border-line bg-panel p-7 shadow-xl"
      >
        <div className="mb-6 flex flex-col items-center gap-2 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-em/15">
            <ShieldCheck size={24} style={{ color: 'var(--c-em)' }} />
          </div>
          <h1 className="text-[17px] font-bold">ZeroTrack</h1>
          <p className="max-w-[300px] text-[12.5px] leading-relaxed text-mut">
            {mode === 'create'
              ? 'First run — create the account for this installation. Only you will know it.'
              : 'Sign in to open your budget app. Your data stays on this machine.'}
          </p>
          {existingUser && (
            <div className="mt-1 rounded-lg bg-raise/70 px-3 py-1.5 text-[12px] font-medium text-mut">
              Account: <span className="font-bold" style={{ color: 'var(--fg)' }}>{existingUser}</span>
            </div>
          )}
        </div>

        <form onSubmit={submit} className="space-y-3">
          <label className="block">
            <span className="mb-1 block text-[12px] font-medium text-mut">Username</span>
            <div className="flex items-center gap-2 rounded-xl border border-line bg-raise/50 px-3 focus-within:border-em/60">
              <User size={15} className="text-mut" />
              <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoFocus
                className="w-full bg-transparent py-2.5 text-[13.5px] outline-none" placeholder="e.g. hrishabh" required minLength={3} />
            </div>
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] font-medium text-mut">Password</span>
            <div className="flex items-center gap-2 rounded-xl border border-line bg-raise/50 px-3 focus-within:border-em/60">
              <Lock size={15} className="text-mut" />
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'create' ? 'new-password' : 'current-password'}
                className="w-full bg-transparent py-2.5 text-[13.5px] outline-none" placeholder="minimum 8 characters" required minLength={8} />
            </div>
          </label>
          {mode === 'create' && (
            <label className="block">
              <span className="mb-1 block text-[12px] font-medium text-mut">Repeat password</span>
              <div className="flex items-center gap-2 rounded-xl border border-line bg-raise/50 px-3 focus-within:border-em/60">
                <Lock size={15} className="text-mut" />
                <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password"
                  className="w-full bg-transparent py-2.5 text-[13.5px] outline-none" placeholder="one more time" required />
              </div>
            </label>
          )}

          {error && <p className="rounded-lg bg-ro/10 px-3 py-2 text-[12px] font-medium text-ro">{error}</p>}

          <motion.button
            whileTap={{ scale: 0.97 }} type="submit" disabled={busy}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-em py-2.5 text-[13.5px] font-bold text-[#04281c] transition-all hover:brightness-110 disabled:opacity-60">
            {busy ? 'Please wait…' : mode === 'create' ? 'Create account & open app' : <><LogOut size={14} /> Sign in</>}
          </motion.button>
        </form>

        <p className="mt-5 text-center text-[11px] leading-relaxed text-mut">
          Stored locally, never sent anywhere. Lost the password? The app keeps your data safe —
          it can be recovered from a backup on a fresh install (Settings → Import).
        </p>
      </motion.div>
    </div>
  );
}
