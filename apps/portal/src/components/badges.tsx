import {
  type RequestStatus,
  STATUS_LABELS,
  URGENCY_LABELS,
  type Urgency,
} from '@building-desk/shared';

const STATUS_STYLES: Record<RequestStatus, string> = {
  open: 'bg-[#eef1f5] text-ink',
  assigned: 'bg-[#e6eef7] text-[#2f5a85]',
  in_progress: 'bg-teal-soft text-teal-dark',
  on_hold: 'bg-[#fbf3dc] text-[#7a5b00]',
  resolved: 'bg-[#e5f3ea] text-[#22663d]',
  closed: 'bg-transparent text-muted border border-line',
  cancelled: 'bg-transparent text-muted border border-line line-through decoration-muted/50',
};

export function StatusBadge({ status }: { status: RequestStatus }) {
  return (
    <span
      className={`inline-flex h-6 items-center whitespace-nowrap rounded px-2 text-xs font-medium ${STATUS_STYLES[status]}`}
    >
      {STATUS_LABELS[status]}
    </span>
  );
}

export const URGENCY_COLOR: Record<Urgency, string> = {
  low: 'var(--color-urgency-low)',
  medium: 'var(--color-urgency-medium)',
  high: 'var(--color-urgency-high)',
  emergency: 'var(--color-urgency-emergency)',
};

/** A small bar whose height grows with urgency, readable without colour too. */
export function UrgencyLabel({ urgency }: { urgency: Urgency }) {
  const level = { low: 1, medium: 2, high: 3, emergency: 4 }[urgency];
  return (
    <span className="inline-flex items-center gap-1.5 text-sm">
      <span className="flex h-3 items-end gap-px" aria-hidden>
        {[1, 2, 3, 4].map((i) => (
          <span
            key={i}
            className="w-1 rounded-[1px]"
            style={{
              height: `${i * 3}px`,
              background: i <= level ? URGENCY_COLOR[urgency] : 'var(--color-line)',
            }}
          />
        ))}
      </span>
      {URGENCY_LABELS[urgency]}
    </span>
  );
}
