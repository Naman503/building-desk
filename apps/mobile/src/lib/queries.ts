import type {
  CreateRequestBody,
  RequestDetail,
  RequestList,
  RequestStatus,
  TechnicianCard,
} from '@building-desk/shared';
import { photoRecheckInterval } from '@building-desk/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import { api } from './api';
import { send } from './offline';
import { type OutboxPhoto, sendOrSave, uploadPhotos } from './outbox';
import { deletePhotos, type LocalPhoto, uploadPhoto } from './photos';

export const keys = {
  list: (scope: 'active' | 'all') => ['requests', 'list', scope] as const,
  detail: (id: string) => ['requests', 'detail', id] as const,
  // Under the request's key, so anything that refreshes the request refreshes this too.
  technician: (id: string) => ['requests', 'detail', id, 'technician'] as const,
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

/** Repairs the team marked fixed, waiting for the tenant to confirm or reopen. */
export const useAwaitingConfirmation = () =>
  useQuery({
    queryKey: [...keys.list('active').slice(0, 2), 'resolved'] as const,
    queryFn: () => api<RequestList>('/requests?status=resolved&limit=5'),
  });

export const useRequest = (id: string, enabled = true) =>
  useQuery({
    queryKey: keys.detail(id),
    queryFn: () => api<RequestDetail>(`/requests/${encodeURIComponent(id)}`),
    enabled,
    refetchInterval: (q) => photoRecheckInterval(q.state.data),
  });

export const useTechnician = (requestId: string, enabled = true) =>
  useQuery({
    queryKey: keys.technician(requestId),
    queryFn: () =>
      api<{ technician: TechnicianCard | null }>(
        `/requests/${encodeURIComponent(requestId)}/technician`,
      ),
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
export type NewReport = { key: string; body: CreateRequestBody; photos: OutboxPhoto[] };

/**
 * Sends a new report and its photos, or saves it for later (see sendOrSave). That happens here
 * rather than in the screen, so it still happens if the screen has closed meanwhile.
 */
export function useCreateRequest(saveForLater: (report: NewReport) => boolean) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (report: NewReport) =>
      sendOrSave(
        { ...report, createdAt: new Date().toISOString(), status: 'waiting' },
        send,
        (item) => saveForLater({ key: item.key, body: item.body, photos: item.photos ?? [] }),
      ),
    // No automatic retries: a report that cannot be sent goes to the offline outbox, which
    // retries it with the same keys.
    retry: false,
    onSuccess: (result, report) => {
      // Sent: the files are done with. Saved: the outbox owns them now.
      if (result.status === 'sent') deletePhotos(report.photos.map((p) => p.uri));
      if (result.detail) qc.setQueryData(keys.detail(result.detail.id), result.detail);
      qc.invalidateQueries({ queryKey: ['requests', 'list'] });
    },
  });
}

/**
 * Adds photos to a request one by one. Each photo keeps its key across retries, so one whose
 * response was lost is not stored twice. A photo's file is deleted once it is sent or refused
 * for good; after a temporary failure the rest are thrown back in PhotosNotSent to retry.
 */
export function useAddPhotos(requestId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (photos: OutboxPhoto[]) => {
      const result = await uploadPhotos(
        requestId,
        photos,
        async (id, photo) => {
          const detail = await uploadPhoto(id, photo);
          qc.setQueryData(keys.detail(requestId), detail);
          return detail;
        },
        (photo) => deletePhotos([photo.uri]),
      );
      return result;
    },
    retry: false,
    onSettled: () => {
      qc.invalidateQueries({ queryKey: keys.detail(requestId) });
      qc.invalidateQueries({ queryKey: ['requests', 'list'] });
    },
  });
}

/** Gives each picked photo the key it keeps until it is sent. */
export const withUploadKeys = (photos: LocalPhoto[]): OutboxPhoto[] =>
  photos.map((p) => ({ uri: p.uri, key: Crypto.randomUUID() }));
