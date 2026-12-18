import type {
  ActivityPage,
  AdminInvite,
  AdminInviteBody,
  AdminOverview,
  AdminPreferences,
  AiFeatures,
  AiSettings,
  AiSettingsBody,
  AiTestResult,
  Category,
  CreatedAdminInvite,
  Dashboard,
  DuplicateCheck,
  KeyedProvider,
  ListRequestsQuery,
  LocalAi,
  PeoplePage,
  Person,
  RequestDetail,
  RequestList,
  RequestStatus,
  StaffMember,
  Stats,
  Unit,
  Urgency,
} from '@building-desk/shared';
import { photoRecheckInterval } from '@building-desk/shared';
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ApiError, api } from './api';

export type Filters = Partial<
  Pick<ListRequestsQuery, 'status' | 'urgency' | 'category' | 'buildingId' | 'assigneeId' | 'q'>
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
  // Under stats, so everything that refreshes the counts refreshes the dashboard too.
  dashboard: ['stats', 'dashboard'] as const,
  staff: ['staff'] as const,
  units: ['units'] as const,
  aiFeatures: ['ai', 'features'] as const,
  aiSettings: ['ai', 'settings'] as const,
  localAi: ['ai', 'local'] as const,
  duplicate: (id: string) => ['ai', 'duplicate', id] as const,
  // Not under stats: the admin hears every event in every building, and refetching these
  // heavier queries on each one would be wasteful. They refresh on focus and after a minute.
  admin: ['admin'] as const,
  overview: (buildingId?: string) => ['admin', 'overview', buildingId ?? 'all'] as const,
  activity: (kind?: string) => ['admin', 'activity', kind ?? 'all'] as const,
  buildings: ['buildings'] as const,
  people: ['people'] as const,
  invites: ['admin-invites'] as const,
  adminUnits: ['admin-units'] as const,
  preferences: ['preferences'] as const,
};

export function useRequestList(filters: Filters, enabled = true) {
  return useInfiniteQuery({
    enabled,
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
    refetchInterval: (q) => photoRecheckInterval(q.state.data),
  });

export const useStats = () =>
  useQuery({ queryKey: keys.stats, queryFn: () => api<Stats>('/stats') });

export const useDashboard = () =>
  useQuery({
    queryKey: keys.dashboard,
    // Days in the trend follow the viewer's own clock, so "Today" matches the date on the page.
    queryFn: () =>
      api<Dashboard>(
        `/dashboard?tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`,
      ),
  });

export const useStaff = (enabled = true) =>
  useQuery({ queryKey: keys.staff, queryFn: () => api<StaffMember[]>('/staff'), enabled });

export const useUnits = () =>
  useQuery({ queryKey: keys.units, queryFn: () => api<Unit[]>('/units') });

/** Mutations on one request: the server returns the updated request, which replaces the cache. */
function useRequestMutation<V>(
  id: string,
  run: (v: V) => Promise<RequestDetail>,
  success: string,
  retry: (failures: number, err: Error) => boolean = () => false,
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: run,
    retry,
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

/** A photo to upload, with the key that makes resending it safe. */
export type PhotoUpload = { file: File; key: string };

/** True when an upload may have been lost on the way and can be resent with the same key. */
export const isRetryableUpload = (err: unknown) =>
  err instanceof ApiError && (err.status === 0 || err.status >= 500);

export const useAddPhoto = (id: string) =>
  useRequestMutation(
    id,
    ({ file, key }: PhotoUpload) => {
      const form = new FormData();
      form.append('file', file);
      return api<RequestDetail>(`/requests/${id}/attachments`, {
        method: 'POST',
        body: form,
        headers: { 'idempotency-key': key },
      });
    },
    'Photo added',
    // Same variables, so the same key: a photo whose response was lost is not stored twice.
    (failures, err) => failures < 2 && isRetryableUpload(err),
  );

/**
 * A photo as an object URL. Photos need the access token, so an <img src> cannot load them
 * directly; they are fetched like any other API call. A stored photo never changes, so it is
 * fetched once per session.
 */
export function usePhotoUrl(requestId: string, photoId: string, size: 'thumb' | 'full') {
  const query = useQuery({
    queryKey: ['photo', photoId, size],
    queryFn: ({ signal }) =>
      api<Blob>(`/requests/${requestId}/attachments/${photoId}?size=${size}`, {
        as: 'blob',
        signal,
      }),
    staleTime: Number.POSITIVE_INFINITY,
  });
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!query.data) return;
    const objectUrl = URL.createObjectURL(query.data);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [query.data]);
  return { url, isError: query.isError, retry: query.refetch };
}

/** A move on the board: a status change, or an assignment (which moves an open request on). */
export type Move = { id: string; to: RequestStatus; assigneeId?: string };

/**
 * Moves any request, for screens that act on many (the board). Lists refresh before the
 * mutation settles, so a card dropped in a new column stays there until the server agrees.
 */
export function useMoveRequest(onDone?: (v: Move) => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, to, assigneeId }: Move) =>
      assigneeId
        ? api<RequestDetail>(`/requests/${id}/assign`, { method: 'POST', body: { assigneeId } })
        : api<RequestDetail>(`/requests/${id}/transitions`, { method: 'POST', body: { to } }),
    onSuccess: (detail, v) => {
      qc.setQueryData(keys.detail(v.id), detail);
      toast.success(
        v.assigneeId
          ? `${detail.ref} assigned to ${detail.assignee?.name ?? 'a technician'}`
          : `${detail.ref} moved`,
      );
    },
    onError: (err) =>
      toast.error(err instanceof ApiError ? err.message : 'Something went wrong. Try again.'),
    // Here, not in mutate()'s own callbacks: a second mutate() detaches the first one's.
    onSettled: async (_d, _e, v) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['requests', 'list'] }),
        qc.invalidateQueries({ queryKey: keys.stats }),
        qc.invalidateQueries({ queryKey: keys.staff }),
      ]);
      onDone?.(v);
    },
  });
}

// AI ----------------------------------------------------------------------------------------

/** Which AI features an admin has switched on. */
export const useAiFeatures = () =>
  useQuery({
    queryKey: keys.aiFeatures,
    queryFn: () => api<AiFeatures>('/ai/features'),
    staleTime: 5 * 60_000,
  });

/** An earlier report that looks like the same problem. Worked out once per request. */
export const useDuplicateHint = (id: string, enabled: boolean) =>
  useQuery({
    queryKey: keys.duplicate(id),
    queryFn: () => api<DuplicateCheck>(`/requests/${id}/duplicate-hint`),
    enabled,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });

const aiError = (err: unknown) =>
  toast.error(err instanceof ApiError ? err.message : 'The AI did not answer. Try again.');

export const useAiSummary = (id: string) =>
  useMutation({
    mutationFn: () => api<{ summary: string }>(`/requests/${id}/ai/summary`, { method: 'POST' }),
    onError: aiError,
  });

export const useReplyDraft = (id: string) =>
  useMutation({
    mutationFn: () => api<{ text: string }>(`/requests/${id}/ai/reply`, { method: 'POST' }),
    onError: aiError,
  });

export const useAiSettings = () =>
  useQuery({ queryKey: keys.aiSettings, queryFn: () => api<AiSettings>('/admin/ai') });

export function useSaveAiSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AiSettingsBody) => api<AiSettings>('/admin/ai', { method: 'PUT', body }),
    onSuccess: (saved) => {
      qc.setQueryData(keys.aiSettings, saved);
      qc.invalidateQueries({ queryKey: keys.aiFeatures });
      toast.success('AI settings saved');
    },
    onError: (err) =>
      toast.error(err instanceof ApiError ? err.message : 'Could not save. Try again.'),
  });
}

export const useTestAi = () =>
  useMutation({
    mutationFn: (body: AiSettingsBody) =>
      api<AiTestResult>('/admin/ai/test', { method: 'POST', body }),
    onError: (err) =>
      toast.error(err instanceof ApiError ? err.message : 'Could not run the test. Try again.'),
  });

const AI_KEY_PROVIDER_NAMES: Record<KeyedProvider, string> = {
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  gemini: 'Gemini',
};

export function useSaveAiKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ provider, apiKey }: { provider: KeyedProvider; apiKey: string }) =>
      api<AiSettings>(`/admin/ai/keys/${provider}`, { method: 'PUT', body: { apiKey } }),
    // The key is in this mutation's variables: drop it from the cache as soon as it is done.
    gcTime: 0,
    onSuccess: (saved, { provider }) => {
      qc.setQueryData(keys.aiSettings, saved);
      qc.invalidateQueries({ queryKey: keys.aiFeatures });
      toast.success(`${AI_KEY_PROVIDER_NAMES[provider]} key saved`);
    },
  });
}

export function useRemoveAiKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (provider: KeyedProvider) =>
      api<AiSettings>(`/admin/ai/keys/${provider}`, { method: 'DELETE' }),
    onSuccess: (saved, provider) => {
      qc.setQueryData(keys.aiSettings, saved);
      toast.success(`${AI_KEY_PROVIDER_NAMES[provider]} key removed`);
    },
    onError: (err) =>
      toast.error(err instanceof ApiError ? err.message : 'Could not remove the key. Try again.'),
  });
}

/** The local model server. Checks every second while a model downloads. */
export const useLocalAi = (enabled = true) =>
  useQuery({
    queryKey: keys.localAi,
    queryFn: () => api<LocalAi>('/admin/ai/local'),
    enabled,
    refetchInterval: (q) => (q.state.data?.pull?.state === 'downloading' ? 1000 : false),
  });

export function useStartPull() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (model: string) =>
      api<LocalAi>('/admin/ai/local/pull', { method: 'POST', body: { model } }),
    onSuccess: (data) => qc.setQueryData(keys.localAi, data),
    onError: (err) =>
      toast.error(err instanceof ApiError ? err.message : 'Could not start the download.'),
  });
}

export function useCancelPull() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>('/admin/ai/local/pull', { method: 'DELETE' }),
    onSettled: () => qc.invalidateQueries({ queryKey: keys.localAi }),
  });
}

// Admin console --------------------------------------------------------------------------------

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export const useAdminOverview = (buildingId: string | undefined, enabled = true) =>
  useQuery({
    queryKey: keys.overview(buildingId),
    queryFn: () => {
      const p = new URLSearchParams({ tz: timeZone() });
      if (buildingId) p.set('buildingId', buildingId);
      return api<AdminOverview>(`/admin/overview?${p}`);
    },
    enabled,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });

export const useBuildings = (enabled = true) =>
  useQuery({
    queryKey: keys.buildings,
    queryFn: () => api<{ id: string; name: string }[]>('/admin/buildings'),
    staleTime: 5 * 60_000,
    enabled,
  });

export type PeopleFilters = {
  role?: Person['role'];
  status?: Person['status'];
  q?: string;
  page: number;
};

export const usePeople = (filters: PeopleFilters) =>
  useQuery({
    queryKey: [...keys.people, filters],
    queryFn: () => {
      const p = new URLSearchParams();
      for (const [k, v] of Object.entries(filters)) if (v) p.set(k, String(v));
      return api<PeoplePage>(`/admin/people?${p}`);
    },
    placeholderData: keepPreviousData,
  });

export function useSetAccess() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: Person['status'] }) =>
      api<Person>(`/admin/people/${id}/access`, { method: 'PUT', body: { status } }),
    onSuccess: (person) => {
      qc.invalidateQueries({ queryKey: keys.people });
      // People counts on the overview and the new entry in the activity log.
      qc.invalidateQueries({ queryKey: keys.admin });
      toast.success(
        person.status === 'disabled'
          ? `${person.name} is suspended and signed out`
          : `${person.name} can sign in again`,
      );
    },
    onError: (err) =>
      toast.error(err instanceof ApiError ? err.message : 'Could not change access. Try again.'),
  });
}

export const useActivity = (kind?: ActivityPage['items'][number]['kind']) =>
  useInfiniteQuery({
    queryKey: keys.activity(kind),
    queryFn: ({ pageParam }) => {
      const p = new URLSearchParams();
      if (kind) p.set('kind', kind);
      if (pageParam) p.set('before', pageParam);
      return api<ActivityPage>(`/admin/activity?${p}`);
    },
    initialPageParam: '' as string,
    getNextPageParam: (last) => last.nextBefore ?? undefined,
    staleTime: 60_000,
  });

export const usePreferences = (enabled = true) =>
  useQuery({
    queryKey: keys.preferences,
    queryFn: () => api<AdminPreferences>('/admin/preferences'),
    staleTime: Number.POSITIVE_INFINITY,
    enabled,
  });

export function useSavePreferences() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AdminPreferences) =>
      api<AdminPreferences>('/admin/preferences', { method: 'PUT', body }),
    onSuccess: (saved) => {
      qc.setQueryData(keys.preferences, saved);
      toast.success('Saved');
    },
    onError: (err) =>
      toast.error(err instanceof ApiError ? err.message : 'Could not save. Try again.'),
  });
}

export const useAdminInvites = () =>
  useQuery({ queryKey: keys.invites, queryFn: () => api<AdminInvite[]>('/admin/invites') });

export const useAdminUnits = (enabled: boolean) =>
  useQuery({
    queryKey: keys.adminUnits,
    queryFn: () => api<Unit[]>('/admin/units'),
    enabled,
  });

export function useCreateAdminInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: AdminInviteBody) =>
      api<CreatedAdminInvite>('/admin/invites', { method: 'POST', body }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: keys.invites });
      qc.invalidateQueries({ queryKey: keys.adminUnits });
      qc.invalidateQueries({ queryKey: keys.admin });
    },
  });
}

export function useRevokeAdminInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/admin/invites/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: keys.invites });
      qc.invalidateQueries({ queryKey: keys.adminUnits });
      qc.invalidateQueries({ queryKey: keys.admin });
      toast.success('Invite cancelled');
    },
    onError: (err) =>
      toast.error(err instanceof ApiError ? err.message : 'Could not cancel. Try again.'),
  });
}

export function useSetStaffBuildings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, buildingIds }: { id: string; buildingIds: string[] }) =>
      api<Person>(`/admin/people/${id}/buildings`, { method: 'PUT', body: { buildingIds } }),
    onSuccess: (person) => {
      qc.invalidateQueries({ queryKey: keys.people });
      qc.invalidateQueries({ queryKey: keys.admin });
      toast.success(`${person.name} now works in ${person.buildings.join(', ')}`);
    },
    onError: (err) =>
      toast.error(err instanceof ApiError ? err.message : 'Could not save. Try again.'),
  });
}

/**
 * The building an admin page shows: the one in the address, "all" for every building, or with
 * neither, the admin's saved default. `ready` is false until that default is known.
 */
export function useBuildingChoice(param: string | null, enabled = true) {
  const prefs = usePreferences(enabled && param === null);
  if (param === 'all') return { buildingId: undefined, ready: true };
  if (param) return { buildingId: param, ready: true };
  if (!enabled) return { buildingId: undefined, ready: true };
  return {
    buildingId: prefs.data?.defaultBuildingId ?? undefined,
    // A failed preferences load falls back to every building rather than blocking the page.
    ready: !prefs.isPending || prefs.isError,
  };
}
