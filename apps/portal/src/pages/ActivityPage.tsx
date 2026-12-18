import { type ConsoleActivityItem, ROLE_LABELS, STATUS_LABELS } from '@building-desk/shared';
import {
  Ban,
  Building2,
  CircleDot,
  ClipboardPlus,
  Copy,
  Download,
  ImagePlus,
  KeyRound,
  Lock,
  type LucideIcon,
  MailPlus,
  MessageSquare,
  Pencil,
  RotateCcw,
  Sparkles,
  UserCheck,
  UserMinus,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { Button, Card, EmptyState, ErrorState, SkeletonRows } from '../components/ui';
import { formatDateTime } from '../lib/format';
import { useActivity } from '../lib/queries';

type Kind = ConsoleActivityItem['kind'];
const FILTERS: { kind?: Kind; label: string }[] = [
  { label: 'Everything' },
  { kind: 'requests', label: 'Requests' },
  { kind: 'accounts', label: 'Accounts' },
  { kind: 'settings', label: 'Settings' },
];

const day = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });

/** What happened, in a few words, and the icon beside it. */
function describe(i: ConsoleActivityItem): { icon: LucideIcon; text: string; tone: string } {
  const status = i.detail as keyof typeof STATUS_LABELS | null;
  switch (i.action) {
    case 'created':
      return { icon: ClipboardPlus, text: 'reported', tone: 'text-brand-text' };
    case 'assigned':
      return {
        icon: UserCheck,
        text: `assigned ${i.detail ?? 'a technician'} to`,
        tone: 'text-brand-text',
      };
    case 'status_changed':
      return {
        icon: CircleDot,
        text: `moved to ${status && STATUS_LABELS[status] ? STATUS_LABELS[status].toLowerCase() : 'a new status'}:`,
        tone: status === 'resolved' || status === 'closed' ? 'text-ok-text' : 'text-muted',
      };
    case 'comment':
      return {
        icon: MessageSquare,
        text: i.internal ? 'left a staff note on' : 'replied on',
        tone: 'text-muted',
      };
    case 'attachment_added':
      return { icon: ImagePlus, text: 'added a photo to', tone: 'text-muted' };
    case 'updated':
      return { icon: Pencil, text: 'edited', tone: 'text-muted' };
    case 'marked_duplicate':
      return { icon: Copy, text: 'marked as a duplicate:', tone: 'text-muted' };
    case 'ai_settings_changed':
      return {
        icon: Sparkles,
        text: i.detail === 'off' ? 'turned AI off' : `set AI to ${i.detail}`,
        tone: 'text-brand-text',
      };
    case 'account_suspended':
      return { icon: Ban, text: `suspended ${i.subject ?? 'an account'}`, tone: 'text-alarm-text' };
    case 'account_restored':
      return {
        icon: RotateCcw,
        text: `restored access for ${i.subject ?? 'an account'}`,
        tone: 'text-ok-text',
      };
    case 'tenant_invited':
      return {
        icon: MailPlus,
        text: `invited ${i.subject ?? 'a tenant'}${i.detail ? ` to ${i.detail}` : ''}`,
        tone: 'text-brand-text',
      };
    case 'invite_revoked':
      return {
        icon: MailPlus,
        text: `cancelled the invite for ${i.subject ?? 'a tenant'}`,
        tone: 'text-muted',
      };
    case 'tenancy_ended':
      return {
        icon: UserMinus,
        text: `ended the tenancy of ${i.subject ?? 'a tenant'}`,
        tone: 'text-hold-text',
      };
    case 'staff_invited':
      return {
        icon: MailPlus,
        text: `invited ${i.subject ?? 'a team member'}${i.detail ? ` to ${i.detail}` : ''}`,
        tone: 'text-brand-text',
      };
    case 'staff_buildings_changed':
      return {
        icon: Building2,
        text: `moved ${i.subject ?? 'a team member'} to ${i.detail ?? 'other buildings'}`,
        tone: 'text-muted',
      };
    case 'ai_key_saved':
      return {
        icon: KeyRound,
        text: `saved an API key for ${i.detail ?? 'AI'}`,
        tone: 'text-brand-text',
      };
    case 'ai_key_removed':
      return { icon: KeyRound, text: `removed the ${i.detail ?? ''} API key`, tone: 'text-muted' };
    case 'ai_model_downloaded':
      return {
        icon: Download,
        text: `downloaded the local model ${i.detail ?? ''}`,
        tone: 'text-muted',
      };
    default:
      return { icon: CircleDot, text: 'changed', tone: 'text-muted' };
  }
}

export function ActivityPage() {
  const [params, setParams] = useSearchParams();
  const kind = (params.get('kind') as Kind) || undefined;
  const activity = useActivity(kind);
  const items = activity.data?.pages.flatMap((p) => p.items) ?? [];

  // Grouped by the day it happened, in the viewer's time zone.
  const days: { label: string; items: ConsoleActivityItem[] }[] = [];
  for (const item of items) {
    const label = day.format(new Date(item.at));
    const last = days.at(-1);
    if (last?.label === label) last.items.push(item);
    else days.push({ label, items: [item] });
  }

  return (
    <div className="mx-auto max-w-4xl">
      <header>
        <p className="text-sm font-medium text-muted">Admin</p>
        <h1 className="mt-1 font-display text-3xl font-bold tracking-tight">Activity</h1>
        <p className="mt-1 text-sm text-muted">
          Who did what, newest first: requests, accounts and settings. Messages themselves stay on
          each request.
        </p>
      </header>

      <fieldset className="mt-6 flex flex-wrap gap-1.5">
        <legend className="sr-only">Show</legend>
        {FILTERS.map((f) => (
          <button
            key={f.label}
            type="button"
            aria-pressed={kind === f.kind}
            onClick={() => setParams(f.kind ? { kind: f.kind } : {}, { replace: true })}
            className={`h-8 rounded-full border px-3 text-sm transition-colors ${
              kind === f.kind
                ? 'border-brand bg-brand-soft font-medium text-brand-text'
                : 'border-line bg-panel text-muted hover:border-faint hover:text-ink'
            }`}
          >
            {f.label}
          </button>
        ))}
      </fieldset>

      <div className="mt-5">
        {activity.isPending ? (
          <Card>
            <SkeletonRows label="Loading activity" />
          </Card>
        ) : activity.isError ? (
          <Card>
            <ErrorState message={activity.error.message} onRetry={() => activity.refetch()} />
          </Card>
        ) : days.length === 0 ? (
          <Card>
            <EmptyState title="Nothing yet">Changes show up here as people make them.</EmptyState>
          </Card>
        ) : (
          <div className="space-y-6">
            {days.map((d) => (
              <section key={d.label} aria-label={d.label}>
                <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">
                  {d.label}
                </h2>
                <Card className="mt-2 divide-y divide-line">
                  <ol>
                    {d.items.map((i) => (
                      <Row key={i.id} item={i} />
                    ))}
                  </ol>
                </Card>
              </section>
            ))}
          </div>
        )}
        {activity.hasNextPage && (
          <div className="mt-5 flex justify-center">
            <Button
              variant="secondary"
              busy={activity.isFetchingNextPage}
              onClick={() => activity.fetchNextPage()}
            >
              Show older
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function Row({ item: i }: { item: ConsoleActivityItem }) {
  const { icon: Icon, text, tone } = describe(i);
  return (
    <li className="flex items-start gap-3 border-b border-line px-4 py-3 last:border-b-0">
      <span
        className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-raise ${tone}`}
      >
        <Icon className="size-4" aria-hidden />
      </span>
      <p className="min-w-0 flex-1 text-sm">
        <span className="font-medium">{i.actor?.name ?? 'System'}</span>
        {i.actor && (
          <span className="text-muted"> ({ROLE_LABELS[i.actor.role].toLowerCase()})</span>
        )}{' '}
        {text}{' '}
        {i.request && (
          <Link to={`/requests/${i.request.id}`} className="hover:text-brand-text">
            <span className="font-mono text-xs text-muted">{i.request.ref}</span> {i.request.title}
          </Link>
        )}
        {i.internal && (
          <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-hold-soft px-2 py-0.5 text-xs text-hold-text">
            <Lock className="size-3" aria-hidden />
            Staff only
          </span>
        )}
      </p>
      <time dateTime={i.at} title={formatDateTime(i.at)} className="shrink-0 text-xs text-muted">
        {time.format(new Date(i.at))}
      </time>
    </li>
  );
}
