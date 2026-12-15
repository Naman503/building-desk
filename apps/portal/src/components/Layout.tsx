import { Building2, ClipboardList, LogOut, Users } from 'lucide-react';
import { NavLink, Outlet } from 'react-router';
import { useAuth, useUser } from '../lib/auth';
import { useLiveUpdates } from '../lib/live';

const navClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-2.5 rounded-md px-3 py-2 text-sm ${
    isActive
      ? 'bg-white/10 text-white font-medium'
      : 'text-white/70 hover:text-white hover:bg-white/5'
  }`;

export function Layout() {
  const user = useUser();
  const { logout } = useAuth();
  const live = useLiveUpdates();

  return (
    <div className="min-h-screen md:grid md:grid-cols-[15rem_1fr]">
      <aside className="flex flex-col bg-ink px-4 py-5 text-white md:sticky md:top-0 md:h-screen">
        <div className="flex items-center gap-2.5 px-2">
          <Building2 className="size-5 text-safety" aria-hidden />
          <span className="font-semibold tracking-tight">Building Desk</span>
        </div>
        <nav className="mt-8 flex gap-1 md:flex-col" aria-label="Main">
          <NavLink to="/requests" className={navClass}>
            <ClipboardList className="size-4" aria-hidden />
            Requests
          </NavLink>
          {user.role === 'manager' && (
            <NavLink to="/tenants" className={navClass}>
              <Users className="size-4" aria-hidden />
              Tenants
            </NavLink>
          )}
        </nav>
        <div className="mt-auto hidden border-t border-white/10 pt-4 md:block">
          <p
            className="mb-4 flex items-center gap-2 px-2 text-xs text-white/60"
            role="status"
            title={
              live === 'live'
                ? 'Changes appear here as they happen'
                : 'Live updates paused. Pages still refresh when you open them.'
            }
          >
            <span
              aria-hidden
              className={`size-2 rounded-full ${live === 'live' ? 'bg-emerald-400' : 'bg-safety'}`}
            />
            {live === 'live' ? 'Live' : live === 'connecting' ? 'Connecting…' : 'Reconnecting…'}
          </p>
          <p className="px-2 text-sm font-medium">{user.name}</p>
          <p className="px-2 text-xs text-white/60">
            {user.role === 'manager' ? 'Building manager' : 'Technician'}
          </p>
          <button
            type="button"
            onClick={logout}
            className="mt-3 flex w-full items-center gap-2 rounded-md px-2 py-2 text-sm text-white/70 hover:bg-white/5 hover:text-white"
          >
            <LogOut className="size-4" aria-hidden />
            Sign out
          </button>
        </div>
      </aside>
      <main className="min-w-0 px-4 py-6 md:px-10 md:py-8">
        <Outlet />
      </main>
    </div>
  );
}
