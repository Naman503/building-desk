import {
  type Attachment,
  BEST_TIME_LABELS,
  CATEGORIES,
  CATEGORY_LABELS,
  type Category,
  PHOTO_LIMITS,
  type RequestDetail,
  type RequestEvent,
  type RequestStatus,
  STATUS_LABELS,
  TRACKER_STEPS,
  trackerState,
  URGENCIES,
  URGENCY_LABELS,
  type Urgency,
} from '@building-desk/shared';
import {
  ArrowLeft,
  Check,
  Clock,
  Eye,
  ImagePlus,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Phone,
  Sparkles,
} from 'lucide-react';
import { type ChangeEvent, type FormEvent, useState } from 'react';
import { Link, useParams } from 'react-router';
import { DuplicateBanner, SummaryPanel } from '../components/AiHelpers';
import { StatusBadge, UrgencyLabel } from '../components/badges';
import { Dialog } from '../components/Dialog';
import { Button, ErrorState, inputClass } from '../components/ui';
import { actionLabel, orderActions } from '../lib/actions';
import { ApiError } from '../lib/api';
import { useUser } from '../lib/auth';
import { formatDateTime, timeAgo } from '../lib/format';
import {
  isRetryableUpload,
  type PhotoUpload,
  useAddPhoto,
  useAiFeatures,
  useAssign,
  useComment,
  usePhotoUrl,
  useReplyDraft,
  useRequest,
  useStaff,
  useTransition,
  useTriage,
} from '../lib/queries';

export function RequestDetailPage() {
  const { id = '' } = useParams();
  const request = useRequest(id);

  if (request.isPending) return <DetailSkeleton />;
  if (request.isError) {
    const notFound = request.error instanceof ApiError && request.error.status === 404;
    return (
      <div className="mx-auto max-w-5xl">
        <BackLink />
        <ErrorState
          message={
            notFound
              ? 'This request does not exist, or it is not in your buildings.'
              : request.error.message
          }
          onRetry={notFound ? undefined : () => request.refetch()}
        />
      </div>
    );
  }
  // Keyed by request: a draft or summary still on its way never lands on another request.
  return <Detail key={request.data.id} request={request.data} />;
}

function BackLink() {
  return (
    <Link
      to="/requests"
      className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink"
    >
      <ArrowLeft className="size-4" aria-hidden />
      All requests
    </Link>
  );
}

function DetailSkeleton() {
  return (
    <div role="status" aria-label="Loading request" className="mx-auto max-w-5xl">
      <BackLink />
      <div className="mt-6 space-y-3">
        <div className="skeleton h-3.5 w-48" />
        <div className="skeleton h-8 w-2/3" />
        <div className="skeleton h-6 w-80" />
      </div>
      <div className="skeleton mt-8 h-20 rounded-2xl" />
      <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-3">
          <div className="skeleton h-4 w-full" />
          <div className="skeleton h-4 w-5/6" />
          <div className="skeleton h-4 w-2/3" />
        </div>
        <div className="skeleton h-48 rounded-2xl" />
      </div>
    </div>
  );
}

/** The same four steps the tenant sees in the app, so both sides talk about the same thing. */
function Progress({ status }: { status: RequestStatus }) {
  const t = trackerState(status);
  if (t.cancelled) return null;
  return (
    <ol className="mt-6 grid grid-cols-4 gap-2 rounded-2xl border border-line bg-panel p-4 shadow-card">
      {TRACKER_STEPS.map((step, i) => {
        const done = i < t.current || (i === t.current && t.complete);
        const now = i === t.current && !t.complete;
        return (
          <li key={step} aria-current={now ? 'step' : undefined}>
            <div
              className={`h-1.5 rounded-full ${
                done
                  ? 'bg-ok'
                  : now
                    ? (t.paused ? 'bg-hold' : 'bg-glow animate-pulse-soft')
                    : 'bg-sunken'
              }`}
            />
            <p
              className={`mt-2 flex items-center gap-1 text-xs ${done || now ? 'font-medium text-ink' : 'text-faint'}`}
            >
              {done && <Check className="size-3 text-ok-text" aria-hidden />}
              {step}
              {now && t.paused && <span className="text-hold-text">, on hold</span>}
            </p>
          </li>
        );
      })}
    </ol>
  );
}

function Detail({ request: r }: { request: RequestDetail }) {
  const readOnly = useUser().role === 'admin';
  return (
    <div className="mx-auto max-w-5xl">
      <BackLink />
      <header className="mt-5 animate-rise">
        <p className="text-sm text-muted">
          <span className="font-mono">{r.ref}</span> · reported {timeAgo(r.createdAt)} by{' '}
          {r.tenant.name}
        </p>
        <h1 className="mt-1 font-display text-3xl font-bold tracking-tight">{r.title}</h1>
        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          <StatusBadge status={r.status} />
          <UrgencyLabel urgency={r.urgency} />
          <span>{CATEGORY_LABELS[r.category]}</span>
          <span className="text-muted">
            {r.building.name}, unit {r.unit.label}
            {r.location ? `, ${r.location}` : ''}
          </span>
        </div>
      </header>
      {readOnly && (
        <p className="mt-5 flex items-center gap-2 rounded-2xl border border-line bg-raise px-4 py-3 text-sm text-muted">
          <Eye className="size-4 shrink-0" aria-hidden />
          View only. Admins can read every request; the building's manager makes changes.
        </p>
      )}
      <DuplicateBanner request={r} />
      <Progress status={r.status} />

      <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0">
          <section aria-labelledby="desc">
            <h2 id="desc" className="text-sm font-semibold">
              What the tenant reported
            </h2>
            <p className="mt-2 whitespace-pre-wrap leading-relaxed">{r.description}</p>
          </section>
          <Photos request={r} />
          <Timeline request={r} readOnly={readOnly} />
        </div>
        <aside className="space-y-4">
          {/* An open request needs a technician before anything else. */}
          {r.status === 'open' && r.canAssign && <AssignPanel request={r} />}
          <StatusPanel request={r} />
          {r.status !== 'open' && r.canAssign && <AssignPanel request={r} />}
          {r.canEdit && <TriagePanel request={r} />}
          {!readOnly && <SummaryPanel request={r} />}
          <TenantPanel request={r} />
        </aside>
      </div>
    </div>
  );
}

function Photos({ request: r }: { request: RequestDetail }) {
  const addPhoto = useAddPhoto(r.id);
  const [viewing, setViewing] = useState<Attachment | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // Kept after a lost upload, so "Try again" resends the same photo with the same key.
  const [unsent, setUnsent] = useState<PhotoUpload | null>(null);

  const send = (upload: PhotoUpload) => {
    setUnsent(null);
    addPhoto.mutate(upload, {
      onError: (err) => {
        if (isRetryableUpload(err)) setUnsent(upload);
      },
    });
  };

  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    // The server checks again; this only saves a slow upload that would be refused.
    if (!(PHOTO_LIMITS.acceptedTypes as readonly string[]).includes(file.type)) {
      setProblem('Choose a JPEG, PNG or WebP photo.');
    } else if (file.size > PHOTO_LIMITS.maxBytes) {
      setProblem('That photo is over 8 MB. Choose a smaller one.');
    } else {
      setProblem(null);
      send({ file, key: crypto.randomUUID() });
    }
  };

  if (r.attachments.length === 0 && !r.canAddPhotos) return null;
  return (
    <section aria-labelledby="photos" className="mt-8">
      <div className="flex items-center justify-between">
        <h2 id="photos" className="text-sm font-semibold">
          Photos
          <span className="ml-2 font-normal text-muted">
            {r.attachments.length} of {PHOTO_LIMITS.maxPerRequest}
          </span>
        </h2>
        {r.canAddPhotos && (
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-sm font-medium text-brand-text hover:bg-brand-soft focus-within:outline focus-within:outline-2 focus-within:outline-brand">
            <ImagePlus className="size-4" aria-hidden />
            {addPhoto.isPending ? 'Uploading…' : 'Add photo'}
            <input
              type="file"
              accept={PHOTO_LIMITS.acceptedTypes.join(',')}
              className="sr-only"
              onChange={pick}
              disabled={addPhoto.isPending}
            />
          </label>
        )}
      </div>
      {unsent && !addPhoto.isPending && (
        <p role="alert" className="mt-2 flex items-center gap-2 text-sm text-alarm-text">
          The photo didn't upload.
          <Button variant="quiet" onClick={() => send(unsent)}>
            Try again
          </Button>
        </p>
      )}
      {problem && (
        <p role="alert" className="mt-2 text-sm text-alarm-text">
          {problem}
        </p>
      )}
      {r.attachments.length === 0 ? (
        <p className="mt-2 text-sm text-muted">No photos yet.</p>
      ) : (
        <ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
          {r.attachments.map((a) => (
            <li key={a.id}>
              {a.status === 'processing' ? (
                <span
                  role="img"
                  aria-label={`Photo added by ${a.uploadedBy.name}, being prepared`}
                  className="flex aspect-square w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-line bg-sunken p-2 text-center text-xs text-muted"
                >
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                  Preparing…
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setViewing(a)}
                  className="block aspect-square w-full overflow-hidden rounded-xl bg-sunken transition-transform hover:scale-[1.03] focus:outline-2 focus:outline-brand"
                  aria-label={`Photo added by ${a.uploadedBy.name} ${timeAgo(a.createdAt)}`}
                >
                  <PhotoImage requestId={r.id} photo={a} size="thumb" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <Dialog
        open={viewing !== null}
        onOpenChange={(open) => !open && setViewing(null)}
        title="Photo"
        description={
          viewing ? `Added by ${viewing.uploadedBy.name} ${timeAgo(viewing.createdAt)}` : undefined
        }
        wide
      >
        {viewing && <PhotoImage requestId={r.id} photo={viewing} size="full" />}
      </Dialog>
    </section>
  );
}

function PhotoImage({
  requestId,
  photo,
  size,
}: {
  requestId: string;
  photo: Attachment;
  size: 'thumb' | 'full';
}) {
  const { url, isError, retry } = usePhotoUrl(requestId, photo.id, size);
  if (isError) {
    // Thumbnails sit inside a button that opens the full photo, which retries on its own.
    return size === 'thumb' ? (
      <span className="flex h-full min-h-24 items-center justify-center p-2 text-center text-xs text-muted">
        Could not load
      </span>
    ) : (
      <ErrorState message="Could not load this photo." onRetry={() => retry()} />
    );
  }
  if (!url) {
    return (
      <span
        className="skeleton block h-full min-h-24 rounded-none"
        style={size === 'full' ? { aspectRatio: `${photo.width} / ${photo.height}` } : undefined}
      />
    );
  }
  return (
    <img
      src={url}
      alt=""
      width={size === 'full' ? photo.width : undefined}
      height={size === 'full' ? photo.height : undefined}
      className={
        size === 'thumb' ? 'h-full w-full object-cover' : 'mx-auto max-h-[70vh] w-auto rounded'
      }
    />
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-panel p-4 shadow-card">
      <h2 className="text-sm font-semibold">{title}</h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function StatusPanel({ request: r }: { request: RequestDetail }) {
  const transition = useTransition(r.id);
  const [note, setNote] = useState('');
  const [pending, setPending] = useState<RequestStatus | null>(null);

  if (r.allowedTransitions.length === 0) {
    return (
      <Panel title="Status">
        <p className="text-sm text-muted">
          {r.status === 'open' && !r.assignee
            ? 'Assign a technician to start work.'
            : `This request is ${STATUS_LABELS[r.status].toLowerCase()}.`}
        </p>
      </Panel>
    );
  }

  const run = (to: RequestStatus) => {
    setPending(to);
    transition.mutate(
      { to, note: note.trim() || undefined },
      { onSuccess: () => setNote(''), onSettled: () => setPending(null) },
    );
  };

  return (
    <Panel title="Move this request">
      <label htmlFor="note" className="sr-only">
        Note for the timeline
      </label>
      <textarea
        id="note"
        rows={2}
        maxLength={1000}
        placeholder="Optional note, e.g. what was done"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        className={`${inputClass} h-auto py-2`}
      />
      <div className="mt-3 flex flex-col gap-2">
        {orderActions(r.status, r.allowedTransitions).map((to, i) => (
          <Button
            key={to}
            variant={to === 'cancelled' ? 'danger' : i === 0 ? 'primary' : 'secondary'}
            busy={pending === to}
            disabled={transition.isPending}
            onClick={() => run(to)}
          >
            {actionLabel(r.status, to)}
          </Button>
        ))}
      </div>
    </Panel>
  );
}

function AssignPanel({ request: r }: { request: RequestDetail }) {
  const staff = useStaff();
  const assign = useAssign(r.id);
  const [choice, setChoice] = useState(r.assignee?.id ?? '');

  return (
    <Panel title={r.assignee ? 'Technician' : 'Assign a technician'}>
      {staff.isPending ? (
        <p className="text-sm text-muted">Loading technicians…</p>
      ) : staff.isError ? (
        <p className="text-sm text-alarm-text">Could not load technicians.</p>
      ) : staff.data.length === 0 ? (
        <p className="text-sm text-muted">No technicians work in this building yet.</p>
      ) : (
        <div className="flex gap-2">
          <select
            aria-label="Technician"
            value={choice}
            onChange={(e) => setChoice(e.target.value)}
            className={inputClass}
          >
            <option value="" disabled>
              Choose…
            </option>
            {staff.data.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.activeAssignments} active)
              </option>
            ))}
          </select>
          <Button
            variant={r.assignee ? 'secondary' : 'primary'}
            disabled={!choice || choice === r.assignee?.id}
            busy={assign.isPending}
            onClick={() => assign.mutate({ assigneeId: choice })}
          >
            {r.assignee ? 'Reassign' : 'Assign'}
          </Button>
        </div>
      )}
    </Panel>
  );
}

function TriagePanel({ request: r }: { request: RequestDetail }) {
  const triage = useTriage(r.id);
  return (
    <Panel title="Triage">
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-muted">
          Urgency
          <select
            value={r.urgency}
            disabled={triage.isPending}
            onChange={(e) => triage.mutate({ urgency: e.target.value as Urgency })}
            className={`${inputClass} mt-1 text-ink`}
          >
            {URGENCIES.map((u) => (
              <option key={u} value={u}>
                {URGENCY_LABELS[u]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-muted">
          Category
          <select
            value={r.category}
            disabled={triage.isPending}
            onChange={(e) => triage.mutate({ category: e.target.value as Category })}
            className={`${inputClass} mt-1 text-ink`}
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
        </label>
      </div>
    </Panel>
  );
}

function TenantPanel({ request: r }: { request: RequestDetail }) {
  return (
    <Panel title="Tenant">
      <p className="text-sm font-medium">{r.tenant.name}</p>
      <p className="text-sm text-muted">
        {r.building.name}, unit {r.unit.label}
      </p>
      {r.access.entryAllowed !== null && (
        <p className="mt-3 flex items-center gap-2 text-sm">
          <KeyRound className="size-4 text-muted" aria-hidden />
          {r.access.entryAllowed
            ? 'OK to come in with the building key'
            : 'Someone must be home to let you in'}
        </p>
      )}
      {r.access.bestTime && (
        <p className="mt-1 flex items-center gap-2 text-sm">
          <Clock className="size-4 text-muted" aria-hidden />
          Best time: {BEST_TIME_LABELS[r.access.bestTime]}
        </p>
      )}
      {r.tenant.email && (
        <a
          href={`mailto:${r.tenant.email}`}
          className="mt-2 flex items-center gap-2 text-sm text-brand-text hover:underline"
        >
          <Mail className="size-4" aria-hidden />
          {r.tenant.email}
        </a>
      )}
      {r.tenant.phone && (
        <a
          href={`tel:${r.tenant.phone.replace(/\s/g, '')}`}
          className="mt-1 flex items-center gap-2 text-sm text-brand-text hover:underline"
        >
          <Phone className="size-4" aria-hidden />
          {r.tenant.phone}
        </a>
      )}
    </Panel>
  );
}

function Timeline({ request: r, readOnly }: { request: RequestDetail; readOnly: boolean }) {
  return (
    <section aria-labelledby="timeline" className="mt-10">
      <h2 id="timeline" className="text-sm font-semibold">
        Timeline
      </h2>
      <ol className="relative mt-4 space-y-5 border-l-2 border-line pl-6">
        {visibleEvents(r.events).map((e) => (
          <li key={e.id} className="relative">
            <span
              aria-hidden
              className={`absolute -left-[1.85rem] top-1.5 size-2.5 rounded-full border-2 border-paper ${
                e.type === 'comment' ? (e.internal ? 'bg-hold' : 'bg-brand') : 'bg-faint'
              }`}
            />
            <EventLine event={e} />
          </li>
        ))}
      </ol>
      {!readOnly && r.status !== 'closed' && r.status !== 'cancelled' && (
        <CommentBox requestId={r.id} />
      )}
    </section>
  );
}

/** "Assigned to Priya" already says the status moved to Assigned, so that line is dropped. */
function visibleEvents(events: RequestEvent[]) {
  return events.filter(
    (e, i) =>
      !(
        e.type === 'status_changed' &&
        e.data.to === 'assigned' &&
        events[i - 1]?.type === 'assigned'
      ),
  );
}

function EventLine({ event: e }: { event: RequestEvent }) {
  const who = e.actor?.name ?? 'System';
  const when = (
    <time dateTime={e.createdAt} title={formatDateTime(e.createdAt)} className="text-xs text-muted">
      {timeAgo(e.createdAt)}
    </time>
  );
  const data = e.data as Record<string, string | string[] | undefined>;

  if (e.type === 'comment') {
    return (
      <div>
        <p className="text-sm">
          <span className="font-medium">{who}</span>{' '}
          {e.internal && (
            <span className="ml-1 inline-flex items-center gap-1 rounded-full bg-hold-soft px-2 py-0.5 text-xs text-hold-text">
              <Lock className="size-3" aria-hidden />
              Staff only
            </span>
          )}{' '}
          {when}
        </p>
        <p
          className={`mt-1.5 whitespace-pre-wrap rounded-2xl rounded-tl-md px-3.5 py-2.5 text-sm ${
            e.internal
              ? 'border border-dashed border-hold/50 bg-hold-soft/50'
              : e.actor?.role === 'tenant'
                ? 'bg-panel shadow-card'
                : 'bg-brand-soft'
          }`}
        >
          {String(data.body ?? '')}
        </p>
      </div>
    );
  }

  let text: string;
  switch (e.type) {
    case 'created':
      text = 'reported this request';
      break;
    case 'assigned':
      text = `assigned it to ${data.assigneeName}`;
      break;
    case 'status_changed':
      text = `moved it to ${STATUS_LABELS[data.to as RequestStatus] ?? data.to}`;
      break;
    case 'updated':
      text = `updated ${(data.fields as string[] | undefined)?.join(' and ') ?? 'the details'}`;
      break;
    case 'attachment_added':
      text = 'added a photo';
      break;
    case 'marked_duplicate':
      text = 'linked it to an earlier report';
      break;
  }
  return (
    <div>
      <p className="text-sm">
        <span className="font-medium">{who}</span> {text} {when}
      </p>
      {typeof data.note === 'string' && <p className="mt-1 text-sm text-muted">“{data.note}”</p>}
    </div>
  );
}

function CommentBox({ requestId }: { requestId: string }) {
  const comment = useComment(requestId);
  const features = useAiFeatures();
  const draft = useReplyDraft(requestId);
  const [body, setBody] = useState('');
  const [internal, setInternal] = useState(false);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return;
    comment.mutate({ body: body.trim(), internal }, { onSuccess: () => setBody('') });
  };

  return (
    <form
      onSubmit={submit}
      className={`mt-6 rounded-2xl border bg-panel p-3 shadow-card transition-colors focus-within:border-brand ${
        internal ? 'border-hold/60' : 'border-line'
      }`}
    >
      <label htmlFor="comment" className="sr-only">
        Add a comment
      </label>
      <textarea
        id="comment"
        rows={3}
        maxLength={2000}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder={internal ? 'Note for staff only' : 'Write to the tenant'}
        className="w-full resize-y bg-transparent text-sm focus:outline-none"
      />
      <div className="mt-2 flex items-center justify-between">
        <label className="flex items-center gap-2 text-sm text-muted">
          <input
            type="checkbox"
            checked={internal}
            onChange={(e) => setInternal(e.target.checked)}
            className="accent-brand"
          />
          Staff only
        </label>
        <div className="flex items-center gap-2">
          {features.data?.helpers && !internal && (
            <Button
              variant="quiet"
              busy={draft.isPending}
              title="Write a reply with AI from the timeline. You can edit it before sending."
              onClick={() => draft.mutate(undefined, { onSuccess: (d) => setBody(d.text) })}
            >
              {!draft.isPending && <Sparkles className="size-4" aria-hidden />}
              Draft reply
            </Button>
          )}
          <Button type="submit" busy={comment.isPending} disabled={!body.trim()}>
            {internal ? 'Add note' : 'Send to tenant'}
          </Button>
        </div>
      </div>
    </form>
  );
}
