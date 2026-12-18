import { NavLink } from 'react-router';

const tab = ({ isActive }: { isActive: boolean }) =>
  `-mb-px shrink-0 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm transition-colors ${
    isActive ? 'border-brand font-medium text-ink' : 'border-transparent text-muted hover:text-ink'
  }`;

/** The heading and tabs shared by every settings page. */
export function SettingsHeader({ description }: { description: string }) {
  return (
    <header>
      <p className="text-sm font-medium text-muted">Admin</p>
      <h1 className="mt-1 font-display text-3xl font-bold tracking-tight">Settings</h1>
      <p className="mt-1 max-w-2xl text-sm text-muted">{description}</p>
      <nav aria-label="Settings" className="mt-5 flex gap-1 overflow-x-auto border-b border-line">
        <NavLink to="/settings" end className={tab}>
          General
        </NavLink>
        <NavLink to="/settings/ai" className={tab}>
          AI
        </NavLink>
        <NavLink to="/settings/keys" className={tab}>
          API keys
        </NavLink>
        <NavLink to="/settings/models" className={tab}>
          Local models
        </NavLink>
      </nav>
    </header>
  );
}
