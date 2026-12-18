import { type FormEvent, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { LogoCube, LogoMark } from '../components/Logo';
import { Button, inputClass } from '../components/ui';
import { ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';

export function LoginPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (auth.status === 'signed-in') return <Navigate to="/" replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await auth.login(email, password);
      const from = (location.state as { from?: string } | null)?.from;
      navigate(from ?? '/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Cannot sign in right now. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen md:grid-cols-[1fr_minmax(26rem,34rem)]">
      <section className="relative hidden flex-col justify-between overflow-hidden bg-[linear-gradient(150deg,#2b55ff_0%,#1535c9_45%,#0b1a6e_100%)] p-12 text-white md:flex">
        {/* Blueprint grid and a soft glow behind the turning block. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-[0.12] [background-image:linear-gradient(#fff_1px,transparent_1px),linear-gradient(90deg,#fff_1px,transparent_1px)] [background-size:44px_44px]"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute left-1/2 top-1/2 size-[30rem] -translate-x-1/2 -translate-y-[60%] rounded-full bg-[#8fa6ff]/30 blur-3xl"
        />
        <div className="relative flex items-center gap-2.5">
          <LogoMark className="size-8" />
          <span className="font-display text-lg font-bold tracking-tight">Building Desk</span>
        </div>
        <div className="relative flex justify-center">
          <LogoCube size={150} />
        </div>
        <div className="relative max-w-md">
          <p className="font-display text-4xl font-bold leading-[1.05] tracking-tight">
            Every leak, flicker and stuck lock, from first report to fixed.
          </p>
          <p className="mt-4 text-white/75">
            Tenants report problems from their phone. You assign them, track the work and keep
            everyone updated.
          </p>
          <p className="mt-8 text-sm text-white/55">For building managers and technicians.</p>
        </div>
      </section>

      <section className="flex items-center justify-center px-6 py-12">
        <form onSubmit={onSubmit} className="w-full max-w-sm animate-rise" noValidate>
          <LogoMark className="mb-8 size-10 md:hidden" />
          <h1 className="font-display text-3xl font-bold tracking-tight">Welcome back</h1>
          <p className="mt-1 text-sm text-muted">Sign in with your staff account.</p>

          {error && (
            <p
              role="alert"
              className="mt-6 rounded-lg bg-alarm-soft px-3 py-2.5 text-sm text-alarm-text"
            >
              {error}
            </p>
          )}

          <label className="mt-6 block text-sm font-medium" htmlFor="email">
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
            Password
          </label>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={`${inputClass} mt-1.5 h-11`}
          />
          <Button
            type="submit"
            busy={busy}
            disabled={!email || !password}
            className="mt-6 h-11 w-full"
          >
            Sign in
          </Button>
          <p className="mt-6 text-center text-sm text-muted">
            Got an invite code?{' '}
            <Link to="/join" className="font-medium text-brand-text hover:underline">
              Set up your account
            </Link>
          </p>
        </form>
      </section>
    </div>
  );
}
