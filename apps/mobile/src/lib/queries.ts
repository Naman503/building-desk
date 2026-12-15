import type {
  CreateRequestBody,
  RequestDetail,
  RequestList,
  RequestStatus,
} from '@building-desk/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';

export const keys = {
  list: (scope: 'active' | 'all') => ['requests', 'list', scope] as const,
  detail: (id: string) => ['requests', 'detail', id] as const,
};

export function useMyRequests(scope: 'active' | 'all') {
  return useInfiniteQuery({
    queryKey: keys.list(scope),
    queryFn: ({ pageParam }) => {
      const p = new URLSearchParams({ limit: '20' });
      if (scope === 'active') p.set('status', 'active');
      if (pageParam) p.set('cursor', pageParam);
      return api<RequestList>(`/requests?${p}`);
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export const useRequest = (id: string, enabled = true) =>
  useQuery({
    queryKey: keys.detail(id),
    queryFn: () => api<RequestDetail>(`/requests/${encodeURIComponent(id)}`),
    enabled,
  });

function useRequestMutation<V>(id: string, run: (v: V) => Promise<RequestDetail>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: (detail) => {
      qc.setQueryData(keys.detail(id), detail);
      qc.invalidateQueries({ queryKey: ['requests', 'list'] });
    },
  });
}

export const useTransition = (id: string) =>
  useRequestMutation(id, (v: { to: RequestStatus; note?: string }) =>
    api<RequestDetail>(`/requests/${encodeURIComponent(id)}/transitions`, {
      method: 'POST',
      body: v,
    }),
  );

export const useComment = (id: string) =>
  useRequestMutation(id, (body: string) =>
    api<RequestDetail>(`/requests/${encodeURIComponent(id)}/comments`, {
      method: 'POST',
      body: { body },
    }),
  );

/**
 * Creates a request. The key is generated once per draft and reused for every retry,
 * so a request that reached the server but lost its response is never created twice.
 */
export function useCreateRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ body, idempotencyKey }: { body: CreateRequestBody; idempotencyKey: string }) =>
      api<RequestDetail>('/requests', {
        method: 'POST',
        body,
        headers: { 'idempotency-key': idempotencyKey },
      }),
    // No automatic retries: a report that cannot be sent goes to the offline outbox, which
    // retries it with the same key.
    retry: false,
    onSuccess: (detail) => {
      qc.setQueryData(keys.detail(detail.id), detail);
      qc.invalidateQueries({ queryKey: ['requests', 'list'] });
    },
  });
}
