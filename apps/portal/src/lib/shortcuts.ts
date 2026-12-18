import type { Role } from '@building-desk/shared';
import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';

type Shortcut = { keys: string[]; label: string; to?: string };

const COMMON_TOP: Shortcut[] = [
  { keys: ['⌘', 'K'], label: 'Search and commands' },
  { keys: ['/'], label: 'Search and commands' },
];
const HELP: Shortcut = { keys: ['?'], label: 'Show these shortcuts' };

/** Keyboard shortcuts for a role, listed in the shortcuts dialog (press ?). */
export function shortcutsFor(role: Role): Shortcut[] {
  const pages: Shortcut[] =
    role === 'admin'
      ? [
          { keys: ['G', 'O'], label: 'Go to Overview', to: '/admin' },
          { keys: ['G', 'R'], label: 'Go to Requests', to: '/requests' },
          { keys: ['G', 'P'], label: 'Go to People', to: '/admin/people' },
          { keys: ['G', 'A'], label: 'Go to Activity', to: '/admin/activity' },
          { keys: ['G', 'S'], label: 'Go to Settings', to: '/settings' },
        ]
      : [
          { keys: ['G', 'H'], label: 'Go to Home', to: '/' },
          { keys: ['G', 'R'], label: 'Go to Requests', to: '/requests' },
          { keys: ['G', 'B'], label: 'Go to the Board', to: '/board' },
          ...(role === 'manager'
            ? [{ keys: ['G', 'T'], label: 'Go to Tenants', to: '/tenants' }]
            : []),
        ];
  return [...COMMON_TOP, ...pages, HELP];
}

/** True while the user is typing, so single-key shortcuts never steal letters. */
function typing(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  return (
    !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName ?? ''))
  );
}

export function useShortcuts(options: {
  openPalette: () => void;
  openHelp: () => void;
  role: Role;
}) {
  const navigate = useNavigate();
  // The latest callbacks, so the listener is added once and a pending "G" survives re-renders.
  const latest = useRef(options);
  latest.current = options;
  useEffect(() => {
    let pendingG = 0;
    const onKey = (e: KeyboardEvent) => {
      const { openPalette, openHelp, role } = latest.current;
      // Leave keys alone while a dialog is open (it handles its own).
      if (document.querySelector('[role="dialog"]')) return;
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        openPalette();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      const key = e.key.toLowerCase();
      const wasG = pendingG && Date.now() - pendingG < 1000;
      pendingG = 0;
      const to = shortcutsFor(role).find(
        (s) => s.keys[0] === 'G' && s.keys[1]?.toLowerCase() === key,
      )?.to;
      if (wasG && to) {
        e.preventDefault();
        navigate(to);
      } else if (key === 'g') {
        pendingG = Date.now();
      } else if (e.key === '/') {
        e.preventDefault();
        openPalette();
      } else if (e.key === '?') {
        e.preventDefault();
        openHelp();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate]);
}
