import type { RequestStatus } from '@building-desk/shared';
import type { TechnicianPose } from '../components/Drawings';

/** Where the technician is with this repair, as the tenant would say it. */
export function technicianStage(status: RequestStatus): { pose: TechnicianPose; title: string } {
  switch (status) {
    case 'assigned':
      return { pose: 'walk', title: 'On the way' };
    case 'on_hold':
      return { pose: 'work', title: 'Paused for now' };
    case 'resolved':
    case 'closed':
      return { pose: 'fixed', title: 'Done' };
    default:
      return { pose: 'work', title: 'Working on it' };
  }
}

/** "about 3 hours", rounded the way a person would say it; null when there is no typical time. */
export function fixTimeText(hours: number | null): string | null {
  if (hours === null) return null;
  if (hours < 1) return 'under an hour';
  if (hours < 24) {
    const h = Math.round(hours);
    return `about ${h} hour${h === 1 ? '' : 's'}`;
  }
  const d = Math.round(hours / 24);
  return `about ${d} day${d === 1 ? '' : 's'}`;
}

/** Finished repairs in the building, or a friendly word for someone new. */
export const jobsText = (n: number) => (n === 0 ? 'New here' : `${n} repair${n === 1 ? '' : 's'}`);

// "Message" in the technician sheet asks the request screen under it to open its message box.
let composeFor: string | null = null;
export const askToCompose = (requestId: string) => {
  composeFor = requestId;
};
/** True once, for the request whose message box should open. */
export function takeCompose(requestId: string): boolean {
  if (composeFor !== requestId) return false;
  composeFor = null;
  return true;
}
