import { AlertTriangle, Inbox, Loader2, type LucideIcon } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { durationParts } from '../lib/format';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'quiet' | 'danger';
  busy?: boolean;
};

const VARIANTS = {
  primary:
    'bg-brand text-brand-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.18)] hover:bg-brand-strong disabled:opacity-50',
  secondary: 'bg-panel text-ink border border-line hover:border-faint disabled:text-muted',
  quiet: 'text-brand-text hover:bg-brand-soft disabled:text-muted',
  danger: 'bg-alarm-soft text-alarm-text hover:brightness-95 disabled:opacity-50',
};

export function Button({
  variant = 'primary',
  busy,
  className = '',
  children,
  disabled,
  ...rest
}: ButtonProps) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={`inline-flex h-9 items-center justify-center gap-2 rounded-lg px-3.5 text-sm font-medium transition-[background-color,border-color,transform] duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:active:scale-100 ${VARIANTS[variant]} ${className}`}
    >
      {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2 py-16 text-sm text-muted">
      <Loader2 className="size-4 animate-spin" aria-hidden />
      {label}…
    </div>
  );
}

/** Grey placeholder rows in the shape of the content that is loading. */
export function SkeletonRows({ rows = 6, label }: { rows?: number; label: string }) {
  return (
    <div role="status" aria-label={label} className="divide-y divide-line">
      {Array.from({ length: rows }, (_, i) => i).map((i) => (
        <div key={i} className="flex items-center gap-4 px-4 py-3.5">
          <div className="flex-1 space-y-2">
            <div className="skeleton h-3.5" style={{ width: `${55 - (i % 3) * 10}%` }} />
            <div className="skeleton h-3 w-1/4" />
          </div>
          <div className="skeleton hidden h-6 w-20 rounded-full sm:block" />
          <div className="skeleton hidden h-3 w-16 md:block" />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  icon: Icon = Inbox,
  children,
}: {
  title: string;
  icon?: LucideIcon;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-6 py-16 text-center">
      <span className="grid size-12 place-items-center rounded-2xl bg-brand-soft text-brand-text">
        <Icon className="size-5" aria-hidden />
      </span>
      <p className="mt-4 font-display text-lg font-semibold">{title}</p>
      {children && <div className="mt-1 max-w-sm text-sm text-muted">{children}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 px-6 py-16 text-center">
      <span className="grid size-12 place-items-center rounded-2xl bg-alarm-soft text-alarm-text">
        <AlertTriangle className="size-5" aria-hidden />
      </span>
      <p className="text-sm">{message}</p>
      {onRetry && (
        <Button variant="secondary" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

export function Card({ className = '', children }: { className?: string; children: ReactNode }) {
  return (
    <div className={`rounded-2xl border border-line bg-panel shadow-card ${className}`}>
      {children}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded border border-line bg-raise px-1 font-mono text-[11px] text-muted">
      {children}
    </kbd>
  );
}

export const inputClass =
  'h-9 w-full rounded-lg border border-line bg-panel px-3 text-sm text-ink placeholder:text-faint transition-shadow focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/15';

/** A duration with a large number and a smaller unit beside it, or a dash when unknown. */
export function Duration({ hours }: { hours: number | null }) {
  if (hours === null) return <>–</>;
  const { value, unit } = durationParts(hours);
  return (
    <span className="whitespace-nowrap">
      {value}
      <span className="ml-1 text-[0.55em] font-semibold tracking-normal text-muted">{unit}</span>
    </span>
  );
}
