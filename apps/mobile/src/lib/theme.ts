import type { RequestStatus, Urgency } from '@building-desk/shared';

/** Same palette as the staff portal: slate ink, cool paper, maintenance teal. */
export const colors = {
  paper: '#F6F7F9',
  panel: '#FFFFFF',
  ink: '#1C2430',
  muted: '#5B6676',
  line: '#DDE1E7',
  teal: '#0F6B6E',
  tealSoft: '#E3F0F0',
  alarm: '#C8372D',
  safety: '#F2B705',
} as const;

export const urgencyColor: Record<Urgency, string> = {
  low: '#A7B0BD',
  medium: '#4F7CAC',
  high: '#F2B705',
  emergency: '#C8372D',
};

export const statusStyle: Record<RequestStatus, { bg: string; fg: string }> = {
  open: { bg: '#EEF1F5', fg: colors.ink },
  assigned: { bg: '#E6EEF7', fg: '#2F5A85' },
  in_progress: { bg: colors.tealSoft, fg: '#0A5254' },
  on_hold: { bg: '#FBF3DC', fg: '#7A5B00' },
  resolved: { bg: '#E5F3EA', fg: '#22663D' },
  closed: { bg: '#EEF1F5', fg: colors.muted },
  cancelled: { bg: '#EEF1F5', fg: colors.muted },
};

/** Plain-language status for tenants. */
export const tenantStatusText: Record<RequestStatus, string> = {
  open: 'Received. Waiting for a technician.',
  assigned: 'A technician has been assigned.',
  in_progress: 'Work is under way.',
  on_hold: 'On hold for now. The team will update you.',
  resolved: 'Marked as fixed. Close it, or reopen if it is not.',
  closed: 'Closed.',
  cancelled: 'You cancelled this request.',
};
