/**
 * Pull to refresh. The spinner shows only for a pull (never for background updates), stays long
 * enough not to flicker, and ends with a short note saying what happened.
 */

/** A spinner that flashes for a few frames reads as a glitch, so a pull spins at least this long. */
export const MIN_SPIN_MS = 600;
/** How long the note after a pull stays up. */
export const NOTE_MS = 2200;

export type RefreshOutcome = 'updated' | 'offline' | 'failed';

export const REFRESH_TEXT: Record<RefreshOutcome, string> = {
  updated: 'Up to date',
  offline: 'You are offline. Showing what was saved.',
  failed: 'Could not refresh. Showing what was loaded earlier.',
};

export function refreshOutcome({
  offline,
  failed,
}: {
  offline: boolean;
  failed: boolean;
}): RefreshOutcome {
  if (offline) return 'offline';
  return failed ? 'failed' : 'updated';
}

/** How much longer the spinner should stay so that it shows for at least MIN_SPIN_MS. */
export const remainingSpin = (startedAt: number, now: number) =>
  Math.max(0, MIN_SPIN_MS - (now - startedAt));
