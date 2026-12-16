import { useEffect } from 'react';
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

export function useShortcuts({
  openPalette,
  openHelp,
}: {
  openPalette: () => void;
  openHelp: () => void;
}) {
  const navigate = useNavigate();
  useEffect(() => {
    let pendingG = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        openPalette();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      // Leave keys alone while a dialog is open (it handles its own).
      if (document.querySelector('[role="dialog"]')) return;
      const key = e.key.toLowerCase();
      if (pendingG && Date.now() - pendingG < 1000 && GO[key]) {
        e.preventDefault();
        pendingG = 0;
        navigate(GO[key]);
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
  }, [navigate, openPalette, openHelp]);
}
