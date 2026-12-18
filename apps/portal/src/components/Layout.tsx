import * as RadixDialog from '@radix-ui/react-dialog';
import {
  Activity,
  ClipboardList,
  KanbanSquare,
  LayoutDashboard,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Search,
  Settings,
  Sun,
  Users,
  UsersRound,
  X,
} from 'lucide-react';
import { Suspense, useState } from 'react';
import { NavLink, Outlet } from 'react-router';
import { useAuth, useUser } from '../lib/auth';
import { useLiveUpdates } from '../lib/live';
import { useShortcuts } from '../lib/shortcuts';
import { type ThemeChoice, useTheme } from '../lib/theme';
import { CommandPalette } from './CommandPalette';
import { LogoMark } from './Logo';
import { ShortcutsDialog } from './ShortcutsDialog';
import { Kbd, Spinner } from './ui';

const ROLE_TITLES = {
  manager: 'Building manager',
  technician: 'Technician',
  admin: 'Admin',
  tenant: 'Tenant',
} as const;

const navClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors ${
    isActive
      ? 'bg-rail-active font-medium text-rail-active-ink'
      : 'text-rail-muted hover:bg-rail-hover hover:text-rail-ink'
  }`;

const THEMES: { value: ThemeChoice; label: string; icon: typeof Sun }[] = [
  { value: 'system', label: 'Match my system', icon: Monitor },
  { value: 'light', label: 'Daylight', icon: Sun },
  { value: 'dark', label: 'Night shift', icon: Moon },
];

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

export function Layout() {
  const live = useLiveUpdates();
  const [palette, setPalette] = useState(false);
  const [help, setHelp] = useState(false);
  const [menu, setMenu] = useState(false);
  const user = useUser();

  useShortcuts({
    openPalette: () => setPalette(true),
    openHelp: () => setHelp(true),
    role: user.role,
  });

  return (
    <div className="min-h-screen md:grid md:grid-cols-[15.5rem_1fr]">
      {/* Phones and small tablets: a top bar with search and a menu. */}
      <header className="sticky top-0 z-30 flex items-center gap-2 border-b border-rail-line bg-rail px-3 py-2.5 text-rail-ink md:hidden">
        <LogoMark className="size-7" />
        <span className="flex-1 font-display text-base font-bold tracking-tight">
          Building Desk
        </span>
        <button
          type="button"
          onClick={() => setPalette(true)}
          className="rounded-lg p-2 text-rail-muted hover:bg-rail-hover hover:text-rail-ink"
          aria-label="Search"
        >
          <Search className="size-5" aria-hidden />
        </button>
        <RadixDialog.Root open={menu} onOpenChange={setMenu}>
          <RadixDialog.Trigger
            className="rounded-lg p-2 text-rail-muted hover:bg-rail-hover hover:text-rail-ink"
            aria-label="Menu"
          >
            <Menu className="size-5" aria-hidden />
          </RadixDialog.Trigger>
          <RadixDialog.Portal>
            <RadixDialog.Overlay className="fixed inset-0 z-40 bg-scrim backdrop-blur-[2px]" />
            <RadixDialog.Content className="fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col bg-rail px-3 py-4 text-rail-ink shadow-lift data-[state=open]:animate-[slide-in_220ms_var(--ease-spring)]">
              <RadixDialog.Title className="sr-only">Menu</RadixDialog.Title>
              <RadixDialog.Description className="sr-only">
                Pages, theme and your account
              </RadixDialog.Description>
              <RadixDialog.Close
                className="absolute right-3 top-3 rounded-lg p-2 text-rail-muted hover:bg-rail-hover"
                aria-label="Close menu"
              >
                <X className="size-4" aria-hidden />
              </RadixDialog.Close>
              <SidebarContent
                live={live}
                onNavigate={() => setMenu(false)}
                onSearch={() => {
                  setMenu(false);
                  setPalette(true);
                }}
              />
            </RadixDialog.Content>
          </RadixDialog.Portal>
        </RadixDialog.Root>
      </header>

      <aside className="relative hidden overflow-hidden bg-rail px-3 py-5 text-rail-ink md:sticky md:top-0 md:flex md:h-screen md:flex-col md:border-r md:border-rail-line">
        <div
          aria-hidden
          className="pointer-events-none absolute -left-24 -top-24 size-72 rounded-full bg-brand/10 blur-3xl dark:bg-brand/25"
        />
        <SidebarContent
          live={live}
          onSearch={() => setPalette(true)}
          onHelp={() => setHelp(true)}
        />
      </aside>

      <main className="min-w-0 px-4 py-6 md:px-10 md:py-8">
        <Suspense fallback={<Spinner label="Loading" />}>
          <Outlet />
        </Suspense>
      </main>
      <CommandPalette open={palette} onOpenChange={setPalette} />
      <ShortcutsDialog open={help} onOpenChange={setHelp} />
    </div>
  );
}

function SidebarContent({
  live,
  onSearch,
  onHelp,
  onNavigate,
}: {
  live: ReturnType<typeof useLiveUpdates>;
  onSearch: () => void;
  onHelp?: () => void;
  /** Called when a page link is followed, even to the page already open (closes the phone menu). */
  onNavigate?: () => void;
}) {
  const user = useUser();
  const { logout } = useAuth();
  const { choice, setChoice } = useTheme();

  return (
    <>
      <div className="relative flex items-center gap-2.5 px-2">
        <LogoMark className="size-8" />
        <span className="font-display text-[17px] font-bold tracking-tight">Building Desk</span>
      </div>

      <button
        type="button"
        onClick={onSearch}
        className="relative mt-6 flex h-9 items-center gap-2 rounded-lg border border-rail-line bg-panel px-3 text-sm text-rail-muted hover:border-faint hover:text-rail-ink dark:bg-rail-hover"
      >
        <Search className="size-4" aria-hidden />
        <span className="flex-1 text-left">Search</span>
        <span className="hidden gap-0.5 opacity-80 md:flex" aria-hidden>
          <Kbd>{isMac ? '⌘' : 'Ctrl'}</Kbd>
          <Kbd>K</Kbd>
        </span>
      </button>

      <nav className="relative mt-4 flex flex-col gap-1" aria-label="Main">
        {user.role === 'admin' ? (
          <>
            <NavLink to="/admin" end className={navClass} onClick={onNavigate}>
              <LayoutDashboard className="size-4" aria-hidden />
              Overview
            </NavLink>
            <NavLink to="/requests" className={navClass} onClick={onNavigate}>
              <ClipboardList className="size-4" aria-hidden />
              Requests
            </NavLink>
            <NavLink to="/admin/people" className={navClass} onClick={onNavigate}>
              <UsersRound className="size-4" aria-hidden />
              People
            </NavLink>
            <NavLink to="/admin/activity" className={navClass} onClick={onNavigate}>
              <Activity className="size-4" aria-hidden />
              Activity
            </NavLink>
            <NavLink to="/settings" className={navClass} onClick={onNavigate}>
              <Settings className="size-4" aria-hidden />
              Settings
            </NavLink>
          </>
        ) : (
          <>
            <NavLink to="/" end className={navClass} onClick={onNavigate}>
              <LayoutDashboard className="size-4" aria-hidden />
              Home
            </NavLink>
            <NavLink to="/requests" className={navClass} onClick={onNavigate}>
              <ClipboardList className="size-4" aria-hidden />
              Requests
            </NavLink>
            <NavLink to="/board" className={navClass} onClick={onNavigate}>
              <KanbanSquare className="size-4" aria-hidden />
              Board
            </NavLink>
          </>
        )}
        {user.role === 'manager' && (
          <NavLink to="/tenants" className={navClass} onClick={onNavigate}>
            <Users className="size-4" aria-hidden />
            Tenants
          </NavLink>
        )}
      </nav>

      <div className="relative mt-auto space-y-4">
        <div className="flex items-center justify-between px-2">
          <p
            className="flex items-center gap-2 text-xs text-rail-muted"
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
          {onHelp && (
            <button
              type="button"
              onClick={onHelp}
              className="flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-xs text-rail-muted hover:bg-rail-hover hover:text-rail-ink"
            >
              Shortcuts <Kbd>?</Kbd>
            </button>
          )}
        </div>

        <fieldset className="flex rounded-lg bg-rail-hover p-0.5">
          <legend className="sr-only">Theme</legend>
          {THEMES.map((t) => (
            <label
              key={t.value}
              title={t.label}
              className={`flex h-7 flex-1 cursor-pointer items-center justify-center rounded-md transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand ${
                choice === t.value
                  ? 'bg-panel text-rail-ink shadow-card dark:bg-rail-active'
                  : 'text-rail-muted hover:text-rail-ink'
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

        <div className="flex items-center gap-3 border-t border-rail-line px-2 pt-4">
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-brand-soft text-xs font-semibold text-brand-text">
            {initials(user.name)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{user.name}</p>
            <p className="text-xs text-rail-muted">{ROLE_TITLES[user.role]}</p>
          </div>
          <button
            type="button"
            onClick={logout}
            className="rounded-lg p-2 text-rail-muted hover:bg-rail-hover hover:text-rail-ink"
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut className="size-4" aria-hidden />
          </button>
        </div>
      </div>
    </>
  );
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}
