import {
  type RequestStatus,
  STATUS_LABELS,
  statusTone,
  type Tone,
  URGENCY_LABELS,
  type Urgency,
  urgencyTone,
} from '@building-desk/shared';

/** Soft background and readable text for each tone (checked for contrast in packages/shared). */
export const TONE_BADGE: Record<Tone, string> = {
  neutral: 'bg-sunken text-muted',
  brand: 'bg-brand-soft text-brand-text',
  glow: 'bg-glow-soft text-glow-text',
  ok: 'bg-ok-soft text-ok-text',
  hold: 'bg-hold-soft text-hold-text',
  alarm: 'bg-alarm-soft text-alarm-text',
};

export const TONE_DOT: Record<Tone, string> = {
  neutral: 'bg-faint',
  brand: 'bg-brand',
  glow: 'bg-glow',
  ok: 'bg-ok',
  hold: 'bg-hold',
  alarm: 'bg-alarm',
};

export function StatusBadge({ status }: { status: RequestStatus }) {
  const tone = statusTone[status];
  return (
    <span
      className={`inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-xs font-medium ${TONE_BADGE[tone]} ${
        status === 'cancelled' ? 'line-through decoration-muted/50' : ''
      }`}
    >
      <span
        aria-hidden
        className={`size-1.5 rounded-full ${TONE_DOT[tone]} ${status === 'in_progress' ? 'animate-pulse-soft' : ''}`}
      />
      {STATUS_LABELS[status]}
    </span>
  );
}

/** Four bars that fill up with urgency, so it reads without colour too. */
export function UrgencyLabel({ urgency }: { urgency: Urgency }) {
  const level = { low: 1, medium: 2, high: 3, emergency: 4 }[urgency];
  const dot = TONE_DOT[urgencyTone[urgency]];
  return (
    <span className="inline-flex items-center gap-1.5 text-sm">
      <span className="flex h-3 items-end gap-px" aria-hidden>
        {[1, 2, 3, 4].map((i) => (
          <span
            key={i}
            className={`w-1 rounded-[1px] ${i <= level ? dot : 'bg-line'}`}
            style={{ height: `${i * 3}px` }}
          />
        ))}
      </span>
      {URGENCY_LABELS[urgency]}
    </span>
  );
}

/** The thin colour strip at the edge of a row or card. */
export const URGENCY_STRIP: Record<Urgency, string> = {
  low: 'bg-faint/50',
  medium: 'bg-brand',
  high: 'bg-hold',
  emergency: 'bg-alarm',
};
