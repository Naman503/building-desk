import type { RequestStatus, Role } from './enums';

/**
 * The single source of truth for the request lifecycle.
 * The API enforces it; the apps use it to decide which actions to show.
 */
export type Transition = {
  from: RequestStatus;
  to: RequestStatus;
  roles: readonly Role[];
};

export const TRANSITIONS: readonly Transition[] = [
  { from: 'open', to: 'cancelled', roles: ['tenant', 'manager'] },
  { from: 'assigned', to: 'in_progress', roles: ['technician', 'manager'] },
  { from: 'assigned', to: 'on_hold', roles: ['manager'] },
  { from: 'in_progress', to: 'on_hold', roles: ['technician', 'manager'] },
  { from: 'in_progress', to: 'resolved', roles: ['technician', 'manager'] },
  { from: 'on_hold', to: 'in_progress', roles: ['technician', 'manager'] },
  { from: 'resolved', to: 'in_progress', roles: ['tenant', 'manager'] },
  { from: 'resolved', to: 'closed', roles: ['tenant', 'manager'] },
];

/** How long after resolution a tenant may reopen a request. */
export const REOPEN_WINDOW_DAYS = 7;

/** Whether a tenant may still reopen a request fixed at `resolvedAt`. */
export function withinReopenWindow(resolvedAt: string | Date | null, now = new Date()): boolean {
  if (!resolvedAt) return false;
  const fixed = typeof resolvedAt === 'string' ? new Date(resolvedAt) : resolvedAt;
  return now.getTime() - fixed.getTime() <= REOPEN_WINDOW_DAYS * 86_400_000;
}

export function allowedTransitions(from: RequestStatus, role: Role): RequestStatus[] {
  return TRANSITIONS.filter((t) => t.from === from && t.roles.includes(role)).map((t) => t.to);
}

export function canTransition(from: RequestStatus, to: RequestStatus, role: Role): boolean {
  return TRANSITIONS.some((t) => t.from === from && t.to === to && t.roles.includes(role));
}

/** Assignment is its own action: it moves open requests to "assigned" and can reassign active ones. */
export const ASSIGNABLE_STATUSES: readonly RequestStatus[] = [
  'open',
  'assigned',
  'in_progress',
  'on_hold',
];
