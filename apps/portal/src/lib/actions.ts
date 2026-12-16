import { type RequestStatus, STATUS_LABELS } from '@building-desk/shared';

/** The move that takes the work forward from each status. */
const FORWARD: Partial<Record<RequestStatus, RequestStatus>> = {
  open: 'in_progress',
  assigned: 'in_progress',
  in_progress: 'resolved',
  on_hold: 'in_progress',
  resolved: 'closed',
};

/** Moves that step back or stop the work go last, cancelling at the very end. */
const LAST: RequestStatus[] = ['on_hold', 'cancelled'];

/** Orders the allowed moves so the forward one comes first, as the main button. */
export function orderActions(from: RequestStatus, allowed: readonly RequestStatus[]) {
  const rank = (to: RequestStatus) =>
    to === FORWARD[from] ? -1 : LAST.includes(to) ? 10 + LAST.indexOf(to) : 0;
  return [...allowed].sort((a, b) => rank(a) - rank(b));
}

/** What a move is called on its button, in the words staff use, given where the request is now. */
export function actionLabel(from: RequestStatus, to: RequestStatus) {
  if (to === 'in_progress') {
    if (from === 'resolved') return 'Reopen';
    if (from === 'on_hold') return 'Resume work';
    return 'Start work';
  }
  const labels: Partial<Record<RequestStatus, string>> = {
    on_hold: 'Put on hold',
    resolved: 'Mark resolved',
    closed: 'Close',
    cancelled: 'Cancel request',
  };
  return labels[to] ?? STATUS_LABELS[to];
}
