import {
  CATEGORY_LABELS,
  canTransition,
  type RequestStatus,
  type RequestSummary,
  STATUS_LABELS,
  statusTone,
} from '@building-desk/shared';
import {
  type Announcements,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  type DragStartEvent,
  type KeyboardCoordinateGetter,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { Camera, GripVertical, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { TONE_DOT, URGENCY_STRIP, UrgencyLabel } from '../components/badges';
import { Dialog } from '../components/Dialog';
import { Button, ErrorState, inputClass } from '../components/ui';
import { useUser } from '../lib/auth';
import { timeAgo } from '../lib/format';
import { type Move, useMoveRequest, useRequestList, useStaff } from '../lib/queries';

const COLUMNS: { status: RequestStatus; hint: string }[] = [
  { status: 'open', hint: 'Needs a technician' },
  { status: 'assigned', hint: 'Waiting to start' },
  { status: 'in_progress', hint: 'Being fixed now' },
  { status: 'on_hold', hint: 'Paused, e.g. waiting for parts' },
  { status: 'resolved', hint: 'Fixed, waiting for the tenant' },
];

/**
 * Where a card may be dropped. Status changes follow the shared transition table; a drop on
 * "Assigned" is an assignment, which only managers make and which first asks who.
 */
export function canDrop(r: RequestSummary, to: RequestStatus, role: 'manager' | 'technician') {
  if (r.status === to) return false;
  if (to === 'assigned') return role === 'manager' && r.status === 'open';
  return canTransition(r.status, to, role);
}

/**
 * Keyboard moves jump a whole column per arrow press (the default moves 25 px), so the next
 * column is one key away.
 */
const columnJump: KeyboardCoordinateGetter = (event, { currentCoordinates }) => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[event.code];
  if (!step) return undefined;
  event.preventDefault();
  const rects = [...document.querySelectorAll('[data-board-column]')].map((el) =>
    el.getBoundingClientRect(),
  );
  const here = rects.findIndex((r) => currentCoordinates.x < r.right);
  const next =
    rects[Math.min(Math.max((here < 0 ? rects.length : here) + step, 0), rects.length - 1)];
  return next ? { x: next.left + 8, y: currentCoordinates.y } : undefined;
};

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Every card once: when a refresh briefly has a card in two columns, the newer copy wins,
 * and a card being moved shows the copy that already has its new status.
 */
export function placeCards(items: RequestSummary[], moving: Record<string, RequestStatus>) {
  const byId = new Map<string, RequestSummary>();
  for (const r of items) {
    const seen = byId.get(r.id);
    if (
      !seen ||
      r.status === moving[r.id] ||
      (seen.status !== moving[r.id] && r.updatedAt > seen.updatedAt)
    )
      byId.set(r.id, r);
  }
  return (status: RequestStatus) =>
    [...byId.values()].filter((r) => (moving[r.id] ?? r.status) === status);
}

export function BoardPage() {
  const user = useUser();
  const role = user.role === 'manager' ? 'manager' : 'technician';
  // Cards dropped in a new column stay there until the lists have refreshed.
  const [moving, setMoving] = useState<Record<string, RequestStatus>>({});
  const move = useMoveRequest((v) =>
    setMoving((m) => Object.fromEntries(Object.entries(m).filter(([id]) => id !== v.id))),
  );
  const [dragging, setDragging] = useState<RequestSummary | null>(null);
  const [assigning, setAssigning] = useState<RequestSummary | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: columnJump }),
  );

  // One list per column, always the same five, so the hooks run in the same order.
  const lists = [
    useColumn('open'),
    useColumn('assigned'),
    useColumn('in_progress'),
    useColumn('on_hold'),
    useColumn('resolved'),
  ];
  const columns = COLUMNS.map((c, i) => ({ ...c, list: lists[i] as ReturnType<typeof useColumn> }));
  const all = lists.flatMap((l) => l.items);
  const cardsIn = placeCards(all, moving);
  const find = (id: unknown) => all.find((r) => r.id === id);

  const send = (v: Move) => {
    setMoving((m) => ({ ...m, [v.id]: v.to }));
    move.mutate(v);
  };

  // Screen readers hear the BD number and column names, not ids, and why a drop did nothing.
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${find(active.id)?.ref ?? 'request'}.`,
    onDragOver: ({ active, over }) =>
      over
        ? `${find(active.id)?.ref} is over ${STATUS_LABELS[over.id as RequestStatus]}.`
        : `${find(active.id)?.ref} is not over a column it can move to.`,
    onDragEnd: ({ active, over }) => {
      const r = find(active.id);
      if (!r) return undefined;
      return over
        ? over.id === 'assigned'
          ? `${r.ref} dropped on Assigned. Choose a technician.`
          : `${r.ref} moved to ${STATUS_LABELS[over.id as RequestStatus]}.`
        : `${r.ref} stays in ${STATUS_LABELS[r.status]}. Only the highlighted columns take it.`;
    },
    onDragCancel: ({ active }) => `Moving ${find(active.id)?.ref} cancelled.`,
  };

  const onDragStart = (e: DragStartEvent) => setDragging(find(e.active.id) ?? null);

  const onDragEnd = (e: DragEndEvent) => {
    setDragging(null);
    const r = find(e.active.id);
    const to = e.over?.id as RequestStatus | undefined;
    if (!r || !to || !canDrop(r, to, role)) return;
    if (to === 'assigned') setAssigning(r);
    else send({ id: r.id, to });
  };

  return (
    <div className="mx-auto max-w-[96rem]">
      <header>
        <h1 className="font-display text-3xl font-bold tracking-tight">Board</h1>
        <p className="mt-1 text-sm text-muted">
          Drag a card to move it on. Only the moves you are allowed to make light up.
        </p>
      </header>

      <DndContext
        sensors={sensors}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDragging(null)}
        accessibility={{
          announcements,
          screenReaderInstructions: {
            draggable:
              'To move a request, press space or enter, use the left and right arrow keys to choose a column, then press space or enter again. Press escape to cancel.',
          },
        }}
      >
        <div className="mt-6 grid auto-cols-[minmax(13.5rem,1fr)] grid-flow-col gap-3 overflow-x-auto pb-4">
          {columns.map((c) => {
            const items = cardsIn(c.status);
            return (
              <Column
                key={c.status}
                status={c.status}
                hint={c.hint}
                total={c.list.total}
                allowed={dragging ? canDrop(dragging, c.status, role) : null}
              >
                {c.list.query.isPending ? (
                  <CardSkeletons />
                ) : c.list.query.isError ? (
                  <ErrorState
                    message="Could not load this column."
                    onRetry={() => c.list.query.refetch()}
                  />
                ) : items.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-line px-3 py-6 text-center text-xs text-faint">
                    Nothing here
                  </p>
                ) : (
                  items.map((r) => <RequestCard key={r.id} request={r} busy={r.id in moving} />)
                )}
                {c.list.query.hasNextPage && (
                  <Button
                    variant="quiet"
                    busy={c.list.query.isFetchingNextPage}
                    onClick={() => c.list.query.fetchNextPage()}
                  >
                    Show more
                  </Button>
                )}
              </Column>
            );
          })}
        </div>
        <DragOverlay
          dropAnimation={
            reducedMotion() ? null : { duration: 180, easing: 'cubic-bezier(0.3, 1.3, 0.5, 1)' }
          }
        >
          {dragging && <CardBody request={dragging} lifted />}
        </DragOverlay>
      </DndContext>

      <AssignDialog
        request={assigning}
        onClose={() => setAssigning(null)}
        onAssign={(assigneeId) => {
          if (assigning) send({ id: assigning.id, to: 'assigned', assigneeId });
          setAssigning(null);
        }}
      />
    </div>
  );
}

function useColumn(status: RequestStatus) {
  const query = useRequestList({ status });
  const items = query.data?.pages.flatMap((p) => p.items) ?? [];
  return { query, items, total: `${items.length}${query.hasNextPage ? '+' : ''}` };
}

function Column({
  status,
  hint,
  total,
  allowed,
  children,
}: {
  status: RequestStatus;
  hint: string;
  total: string;
  /** While dragging: whether this column takes the card. */
  allowed: boolean | null;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status, disabled: allowed === false });
  return (
    <section
      ref={setNodeRef}
      data-board-column
      aria-label={STATUS_LABELS[status]}
      className={`flex min-h-[60vh] flex-col gap-2 rounded-2xl border p-2 transition-[background-color,border-color,opacity] duration-150 ${
        allowed === false
          ? 'border-transparent bg-sunken/40 opacity-50'
          : isOver
            ? 'border-brand bg-brand-soft/60'
            : allowed
              ? 'border-dashed border-brand/50 bg-sunken/60'
              : 'border-transparent bg-sunken/60'
      }`}
    >
      <header className="flex items-center gap-2 px-2 pb-1 pt-1.5">
        <span aria-hidden className={`size-2 rounded-full ${TONE_DOT[statusTone[status]]}`} />
        <h2 className="text-sm font-semibold">{STATUS_LABELS[status]}</h2>
        <span className="rounded-full bg-panel px-2 text-xs tabular-nums text-muted">{total}</span>
        <span className="sr-only">{hint}</span>
        {allowed !== null && (
          <span
            className={`ml-auto text-xs ${allowed ? 'font-medium text-brand-text' : 'text-muted'}`}
          >
            {allowed ? 'Drop here' : 'Can’t move here'}
          </span>
        )}
      </header>
      {children}
    </section>
  );
}

function RequestCard({ request: r, busy }: { request: RequestSummary; busy: boolean }) {
  // A card still saving keeps its old status, so it waits before it can move again.
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: r.id,
    disabled: busy,
  });
  return (
    <div ref={setNodeRef} className={isDragging ? 'opacity-30' : undefined}>
      <CardBody
        request={r}
        busy={busy}
        handle={
          <button
            type="button"
            {...attributes}
            {...listeners}
            aria-label={`Move ${r.ref}`}
            className="-mr-1 cursor-grab rounded p-0.5 text-faint hover:bg-sunken hover:text-muted active:cursor-grabbing"
          >
            <GripVertical className="size-4" aria-hidden />
          </button>
        }
      />
    </div>
  );
}

function CardBody({
  request: r,
  busy,
  lifted,
  handle,
}: {
  request: RequestSummary;
  busy?: boolean;
  lifted?: boolean;
  handle?: React.ReactNode;
}) {
  return (
    <article
      className={`relative overflow-hidden rounded-xl border border-line bg-panel p-3 pl-4 text-sm ${
        lifted ? 'rotate-[1.5deg] shadow-lift' : 'shadow-card'
      }`}
    >
      <span aria-hidden className={`absolute inset-y-0 left-0 w-1 ${URGENCY_STRIP[r.urgency]}`} />
      <div className="flex items-center gap-2">
        <span className="shrink-0 font-mono text-xs text-muted">{r.ref}</span>
        <span className="truncate text-xs text-faint">{CATEGORY_LABELS[r.category]}</span>
        <span className="ml-auto flex items-center">
          {busy && <Loader2 className="size-3.5 animate-spin text-brand" aria-label="Saving" />}
          {handle}
        </span>
      </div>
      <Link
        to={`/requests/${r.id}`}
        className="mt-1.5 block font-medium leading-snug hover:text-brand-text"
      >
        {r.title}
      </Link>
      <div className="mt-2.5 flex items-center gap-3 text-xs text-muted">
        <UrgencyLabel urgency={r.urgency} />
        <span className="whitespace-nowrap">
          {r.building.name.split(' ')[0]} {r.unit.label}
        </span>
        {r.attachmentCount > 0 && (
          <span className="flex items-center gap-1">
            <Camera className="size-3" aria-hidden />
            {r.attachmentCount}
          </span>
        )}
      </div>
      <div className="mt-2.5 flex items-center justify-between border-t border-line pt-2 text-xs">
        {r.assignee ? (
          <span className="flex items-center gap-1.5">
            <span className="grid size-5 place-items-center rounded-full bg-brand-soft text-[10px] font-semibold text-brand-text">
              {r.assignee.name[0]}
            </span>
            {r.assignee.name}
          </span>
        ) : (
          <span className="text-faint">Unassigned</span>
        )}
        <time dateTime={r.updatedAt} className="text-faint">
          {timeAgo(r.updatedAt)}
        </time>
      </div>
    </article>
  );
}

function CardSkeletons() {
  return (
    <div role="status" aria-label="Loading requests" className="space-y-2">
      {[0, 1, 2].map((i) => (
        <div key={i} className="space-y-2.5 rounded-xl border border-line bg-panel p-3">
          <div className="skeleton h-3 w-1/3" />
          <div className="skeleton h-4 w-4/5" />
          <div className="skeleton h-3 w-1/2" />
        </div>
      ))}
    </div>
  );
}

function AssignDialog({
  request,
  onClose,
  onAssign,
}: {
  request: RequestSummary | null;
  onClose: () => void;
  onAssign: (assigneeId: string) => void;
}) {
  const staff = useStaff(request !== null);
  const [choice, setChoice] = useState('');
  return (
    <Dialog
      open={request !== null}
      onOpenChange={(open) => {
        if (!open) {
          setChoice('');
          onClose();
        }
      }}
      title="Who should fix it?"
      description={request ? `${request.ref}: ${request.title}` : undefined}
    >
      {staff.isPending ? (
        <p className="text-sm text-muted">Loading technicians…</p>
      ) : staff.isError ? (
        <p className="text-sm text-alarm-text">Could not load technicians.</p>
      ) : staff.data.length === 0 ? (
        <p className="text-sm text-muted">No technicians work in this building yet.</p>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (choice) onAssign(choice);
            setChoice('');
          }}
          className="flex gap-2"
        >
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
          <Button type="submit" disabled={!choice}>
            Assign
          </Button>
        </form>
      )}
    </Dialog>
  );
}
