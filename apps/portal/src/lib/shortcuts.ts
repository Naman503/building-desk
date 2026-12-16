import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';

/** Keyboard shortcuts, listed in the shortcuts dialog (press ?). */
export const SHORTCUTS: { keys: string[]; label: string }[] = [
  { keys: ['⌘', 'K'], label: 'Search and commands' },
  { keys: ['/'], label: 'Search and commands' },
  { keys: ['G', 'H'], label: 'Go to Home' },
  { keys: ['G', 'R'], label: 'Go to Requests' },
  { keys: ['G', 'B'], label: 'Go to the Board' },
  { keys: ['G', 'T'], label: 'Go to Tenants (managers)' },
  { keys: ['?'], label: 'Show these shortcuts' },
];

const GO: Record<string, string> = { h: '/', r: '/requests', b: '/board', t: '/tenants' };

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
  isManager: boolean;
}) {
  const navigate = useNavigate();
  // The latest callbacks, so the listener is added once and a pending "G" survives re-renders.
  const latest = useRef(options);
  latest.current = options;
  useEffect(() => {
    let pendingG = 0;
    const onKey = (e: KeyboardEvent) => {
      const { openPalette, openHelp, isManager } = latest.current;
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
      const to = GO[key];
      if (wasG && to) {
        if (to === '/tenants' && !isManager) return;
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
