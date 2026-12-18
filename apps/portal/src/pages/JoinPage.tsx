import { passwordSchema } from '@building-desk/shared';
import { type FormEvent, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { LogoMark } from '../components/Logo';
import { Button, inputClass } from '../components/ui';
import { ApiError, acceptInvite } from '../lib/api';
import { useAuth } from '../lib/auth';

/** Staff and admins turn their invite code into an account here and are signed in. */
export function JoinPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const passwordProblem = password
    ? passwordSchema.safeParse(password).error?.issues[0]?.message
    : undefined;

  if (auth.status === 'signed-in') return <Navigate to="/" replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (passwordProblem) return;
    setError(null);
    setBusy(true);
    try {
      await acceptInvite(code.trim(), email.trim(), password);
      navigate('/', { replace: true });
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Cannot set up your account right now. Try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center px-6 py-12">
      <form onSubmit={onSubmit} className="w-full max-w-sm animate-rise" noValidate>
        <LogoMark className="mb-8 size-10" />
        <h1 className="font-display text-3xl font-bold tracking-tight">Set up your account</h1>
        <p className="mt-1 text-sm text-muted">
          Enter the code from your invite, the email it was sent for, and a password of your own.
        </p>

        {error && (
          <p
            role="alert"
            className="mt-6 rounded-lg bg-alarm-soft px-3 py-2.5 text-sm text-alarm-text"
          >
            {error}
          </p>
        )}

        <label className="mt-6 block text-sm font-medium" htmlFor="code">
          Invite code
        </label>
        <input
          id="code"
          autoComplete="one-time-code"
          autoCapitalize="characters"
          spellCheck={false}
          required
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          className={`${inputClass} mt-1.5 h-11 font-mono tracking-[0.2em]`}
        />
        <label className="mt-4 block text-sm font-medium" htmlFor="email">
          Email
        </label>
        <input
          id="email"
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={`${inputClass} mt-1.5 h-11`}
        />
        <label className="mt-4 block text-sm font-medium" htmlFor="password">
          New password
        </label>
        <input
          id="password"
          type="password"
          autoComplete="new-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-invalid={passwordProblem ? true : undefined}
          aria-describedby="password-hint"
          className={`${inputClass} mt-1.5 h-11`}
        />
        <p
          id="password-hint"
          className={`mt-1 text-xs ${passwordProblem ? 'text-alarm-text' : 'text-muted'}`}
        >
          {passwordProblem ?? 'At least 10 characters, with a number or symbol.'}
        </p>
        <Button
          type="submit"
          busy={busy}
          disabled={!code.trim() || !email.trim() || !password || Boolean(passwordProblem)}
          className="mt-6 h-11 w-full"
        >
          Create account and sign in
        </Button>
        <p className="mt-6 text-center text-sm text-muted">
          Already have an account?{' '}
          <Link to="/login" className="font-medium text-brand-text hover:underline">
            Sign in
          </Link>
        </p>
      </form>
    </main>
  );
}
