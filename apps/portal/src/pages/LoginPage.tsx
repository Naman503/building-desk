import { Building2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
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

  if (auth.status === 'signed-in') return <Navigate to="/requests" replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await auth.login(email, password);
      const from = (location.state as { from?: string } | null)?.from;
      navigate(from ?? '/requests', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Cannot sign in right now. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen md:grid-cols-[1fr_minmax(24rem,32rem)]">
      <section className="hidden flex-col justify-between bg-ink p-12 text-white md:flex">
        <div className="flex items-center gap-2.5">
          <Building2 className="size-5 text-safety" aria-hidden />
          <span className="font-semibold tracking-tight">Building Desk</span>
        </div>
        <div className="max-w-md">
          <p className="text-3xl font-semibold leading-tight tracking-tight">
            Every leak, flicker and stuck lock, from first report to fixed.
          </p>
          <p className="mt-4 text-white/70">
            Tenants report problems from their phone. You assign them, track the work and keep
            everyone updated.
          </p>
        </div>
        <p className="text-sm text-white/50">For building managers and technicians.</p>
      </section>

      <section className="flex items-center justify-center px-6 py-12">
        <form onSubmit={onSubmit} className="w-full max-w-sm" noValidate>
          <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
          <p className="mt-1 text-sm text-muted">Use your staff account.</p>

          {error && (
            <p
              role="alert"
              className="mt-6 rounded-md border border-alarm/30 bg-alarm/5 px-3 py-2 text-sm text-alarm"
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
            className={`${inputClass} mt-1.5`}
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
            className={`${inputClass} mt-1.5`}
          />
          <Button type="submit" busy={busy} disabled={!email || !password} className="mt-6 w-full">
            Sign in
          </Button>
        </form>
      </section>
    </div>
  );
}
