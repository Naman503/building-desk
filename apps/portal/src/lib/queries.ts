import type {
  Category,
  ListRequestsQuery,
  RequestDetail,
  RequestList,
  RequestStatus,
  StaffMember,
  Stats,
  Unit,
  Urgency,
} from '@building-desk/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ApiError, api } from './api';

export type Filters = Partial<
  Pick<ListRequestsQuery, 'status' | 'urgency' | 'category' | 'assigneeId' | 'q'>
>;

function toSearch(filters: Filters, cursor?: string) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) if (v) p.set(k, String(v));
  if (cursor) p.set('cursor', cursor);
  p.set('limit', '25');
  return p.toString();
}

export const keys = {
  requests: ['requests'] as const,
  list: (f: Filters) => ['requests', 'list', f] as const,
  detail: (id: string) => ['requests', 'detail', id] as const,
  stats: ['stats'] as const,
  staff: ['staff'] as const,
  units: ['units'] as const,
};

export function useRequestList(filters: Filters) {
  return useInfiniteQuery({
    queryKey: keys.list(filters),
    queryFn: ({ pageParam, signal }) =>
      api<RequestList>(`/requests?${toSearch(filters, pageParam)}`, { signal }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export const useRequest = (id: string) =>
  useQuery({
    queryKey: keys.detail(id),
    queryFn: ({ signal }) => api<RequestDetail>(`/requests/${id}`, { signal }),
  });

export const useStats = () =>
  useQuery({ queryKey: keys.stats, queryFn: () => api<Stats>('/stats') });

export const useStaff = (enabled = true) =>
  useQuery({ queryKey: keys.staff, queryFn: () => api<StaffMember[]>('/staff'), enabled });

export const useUnits = () =>
  useQuery({ queryKey: keys.units, queryFn: () => api<Unit[]>('/units') });

/** Mutations on one request: the server returns the updated request, which replaces the cache. */
function useRequestMutation<V>(id: string, run: (v: V) => Promise<RequestDetail>, success: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: (detail) => {
      qc.setQueryData(keys.detail(id), detail);
      qc.invalidateQueries({ queryKey: ['requests', 'list'] });
      qc.invalidateQueries({ queryKey: keys.stats });
      qc.invalidateQueries({ queryKey: keys.staff });
      toast.success(success);
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
      if (err instanceof ApiError && (err.status === 409 || err.status === 404)) {
        qc.invalidateQueries({ queryKey: keys.detail(id) });
      }
    },
  });
}

export const useTransition = (id: string) =>
  useRequestMutation(
    id,
    (v: { to: RequestStatus; note?: string }) =>
      api<RequestDetail>(`/requests/${id}/transitions`, { method: 'POST', body: v }),
    'Status updated',
  );

export const useAssign = (id: string) =>
  useRequestMutation(
    id,
    (v: { assigneeId: string }) =>
      api<RequestDetail>(`/requests/${id}/assign`, { method: 'POST', body: v }),
    'Technician assigned',
  );

export const useComment = (id: string) =>
  useRequestMutation(
    id,
    (v: { body: string; internal: boolean }) =>
      api<RequestDetail>(`/requests/${id}/comments`, { method: 'POST', body: v }),
    'Comment added',
  );

export const useTriage = (id: string) =>
  useRequestMutation(
    id,
    (v: { category?: Category; urgency?: Urgency }) =>
      api<RequestDetail>(`/requests/${id}`, { method: 'PATCH', body: v }),
    'Request updated',
  );
