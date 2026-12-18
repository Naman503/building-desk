import type { RequestDetail } from '@building-desk/shared';
import { Copy, Sparkles } from 'lucide-react';
import { Link } from 'react-router';
import { useAiFeatures, useAiSummary, useDuplicateHint } from '../lib/queries';
import { Button } from './ui';

const ACTIVE = new Set(['open', 'assigned', 'in_progress', 'on_hold']);

/**
 * "Possible duplicate of BD-1037" for the manager. The check runs without AI too (on very
 * similar wording); with AI on, the model picks the real duplicate among similar reports.
 */
export function DuplicateBanner({ request: r }: { request: RequestDetail }) {
  const enabled = r.canAssign && ACTIVE.has(r.status) && r.duplicateOf === null;
  const check = useDuplicateHint(r.id, enabled);
  const hint = check.data?.hint;
  if (!enabled || !hint) return null;
  return (
    <aside
      aria-label="Possible duplicate"
      className="mt-5 flex animate-rise items-start gap-3 rounded-2xl border border-hold/40 bg-hold-soft px-4 py-3 text-sm"
    >
      <Copy className="mt-0.5 size-4 shrink-0 text-hold-text" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-medium text-hold-text">
          Possible duplicate of{' '}
          <Link to={`/requests/${hint.request.id}`} className="underline underline-offset-2">
            {hint.request.ref}
          </Link>
          : {hint.request.title}
        </p>
        <p className="mt-0.5 text-muted">
          {hint.reason}
          <span className="ml-2 text-xs">
            {hint.source === 'ai' ? '· Checked by AI' : '· Similar wording'}
          </span>
        </p>
      </div>
    </aside>
  );
}

/** A short catch-up on the request and its timeline, written on request. */
export function SummaryPanel({ request: r }: { request: RequestDetail }) {
  const features = useAiFeatures();
  const summary = useAiSummary(r.id);
  if (!features.data?.helpers) return null;
  return (
    <section className="rounded-2xl border border-line bg-panel p-4 shadow-card">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <Sparkles className="size-4 text-brand-text" aria-hidden />
        Catch me up
      </h2>
      {summary.data ? (
        <p className="mt-3 text-sm leading-relaxed" aria-live="polite">
          {summary.data.summary}
        </p>
      ) : (
        <p className="mt-3 text-sm text-muted">
          A three-sentence summary of the report and everything since.
        </p>
      )}
      <Button
        variant="secondary"
        className="mt-3 w-full"
        busy={summary.isPending}
        onClick={() => summary.mutate()}
      >
        {summary.data ? 'Summarize again' : 'Summarize'}
      </Button>
      <p className="mt-2 text-xs text-muted">
        Written by AI from the timeline. Names are not sent.
      </p>
    </section>
  );
}
