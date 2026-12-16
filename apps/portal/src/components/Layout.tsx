import {
  ClipboardList,
  KanbanSquare,
  LogOut,
  Monitor,
  Moon,
  Search,
  Sun,
  Users,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router';
import { useAuth, useUser } from '../lib/auth';
import { useLiveUpdates } from '../lib/live';
import { type ThemeChoice, useTheme } from '../lib/theme';
import { CommandPalette } from './CommandPalette';
import { LogoMark } from './Logo';
import { Kbd } from './ui';

const navClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors ${
    isActive
      ? 'bg-white/10 font-medium text-white shadow-[inset_0_0_0_1px_rgb(255_255_255/0.06)]'
      : 'text-white/65 hover:bg-white/5 hover:text-white'
  }`;

const THEMES: { value: ThemeChoice; label: string; icon: typeof Sun }[] = [
  { value: 'system', label: 'Match my system', icon: Monitor },
  { value: 'light', label: 'Daylight', icon: Sun },
  { value: 'dark', label: 'Night shift', icon: Moon },
];

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

export function Layout() {
  const user = useUser();
  const { logout } = useAuth();
  const live = useLiveUpdates();
  const { choice, setChoice } = useTheme();
  const [palette, setPalette] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setPalette((open) => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="min-h-screen md:grid md:grid-cols-[15.5rem_1fr]">
      <aside className="relative flex flex-col overflow-hidden bg-rail px-3 py-4 text-white md:sticky md:border-r md:border-white/5 md:top-0 md:h-screen md:py-5">
        <div
          aria-hidden
          className="pointer-events-none absolute -left-24 -top-24 size-72 rounded-full bg-brand/25 blur-3xl"
        />
        <div className="relative flex items-center gap-2.5 px-2">
          <LogoMark className="size-8" />
          <span className="font-display text-[17px] font-bold tracking-tight">Building Desk</span>
        </div>

        <button
          type="button"
          onClick={() => setPalette(true)}
          className="relative mt-6 flex h-9 items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 text-sm text-white/60 hover:border-white/20 hover:text-white"
        >
          <Search className="size-4" aria-hidden />
          <span className="flex-1 text-left">Search</span>
          <span className="hidden gap-0.5 opacity-80 md:flex" aria-hidden>
            <Kbd>{isMac ? '⌘' : 'Ctrl'}</Kbd>
            <Kbd>K</Kbd>
          </span>
        </button>

        <nav className="relative mt-4 flex gap-1 md:flex-col" aria-label="Main">
          <NavLink to="/requests" className={navClass}>
            <ClipboardList className="size-4" aria-hidden />
            Requests
          </NavLink>
          <NavLink to="/board" className={navClass}>
            <KanbanSquare className="size-4" aria-hidden />
            Board
          </NavLink>
          {user.role === 'manager' && (
            <NavLink to="/tenants" className={navClass}>
              <Users className="size-4" aria-hidden />
              Tenants
            </NavLink>
          )}
        </nav>

        <div className="relative mt-auto hidden space-y-4 md:block">
          <p
            className="flex items-center gap-2 px-2 text-xs text-white/60"
            role="status"
            title={
              live === 'live'
                ? 'Changes appear here as they happen'
                : 'Live updates paused. Pages still refresh when you open them.'
            }
          >
            <span aria-hidden className="relative flex size-2">
              {live === 'live' && (
                <span className="absolute inset-0 animate-ping rounded-full bg-ok opacity-60 motion-reduce:hidden" />
              )}
              <span
                className={`relative size-2 rounded-full ${live === 'live' ? 'bg-ok' : 'bg-hold'}`}
              />
            </span>
            {live === 'live' ? 'Live' : live === 'connecting' ? 'Connecting…' : 'Reconnecting…'}
          </p>

          <fieldset className="flex rounded-lg bg-white/5 p-0.5">
            <legend className="sr-only">Theme</legend>
            {THEMES.map((t) => (
              <label
                key={t.value}
                title={t.label}
                className={`flex h-7 flex-1 cursor-pointer items-center justify-center rounded-md transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand ${
                  choice === t.value ? 'bg-white/15 text-white' : 'text-white/50 hover:text-white'
                }`}
              >
                <input
                  type="radio"
                  name="theme"
                  value={t.value}
                  checked={choice === t.value}
                  onChange={() => setChoice(t.value)}
                  className="sr-only"
                />
                <t.icon className="size-3.5" aria-hidden />
                <span className="sr-only">{t.label}</span>
              </label>
            ))}
          </fieldset>

          <div className="flex items-center gap-3 border-t border-white/10 px-2 pt-4">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-brand/30 text-xs font-semibold">
              {initials(user.name)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{user.name}</p>
              <p className="text-xs text-white/55">
                {user.role === 'manager' ? 'Building manager' : 'Technician'}
              </p>
            </div>
            <button
              type="button"
              onClick={logout}
              className="rounded-lg p-2 text-white/60 hover:bg-white/10 hover:text-white"
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut className="size-4" aria-hidden />
            </button>
          </div>
        </div>
      </aside>
      <main className="min-w-0 px-4 py-6 md:px-10 md:py-8">
        <Outlet />
      </main>
      <CommandPalette open={palette} onOpenChange={setPalette} />
    </div>
  );
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}
