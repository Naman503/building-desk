import { connectLive, type LiveStatus } from '@building-desk/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { currentAccessToken, refreshSession } from './api';
import { keys } from './queries';

/**
 * Keeps the open pages current: when the server says a request changed, the queries that show
 * it are refetched through the normal, access-checked API.
 */
export function useLiveUpdates(): LiveStatus {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<LiveStatus>('connecting');

  useEffect(() => {
    return connectLive({
      url: '/v1/events',
      fetch: (url, init) => fetch(url, init),
      getAccessToken: async () =>
        currentAccessToken() ?? (await refreshSession())?.accessToken ?? null,
      // A failed refresh because of the network keeps the session; only a rejected one ends it.
      refresh: async () => (await refreshSession()) !== null || currentAccessToken() !== null,
      onStatus: setStatus,
      onEvent: (event) => {
        if (event.type === 'request') {
          queryClient.invalidateQueries({ queryKey: keys.detail(event.requestId) });
          queryClient.invalidateQueries({ queryKey: ['requests', 'list'] });
        } else {
          queryClient.invalidateQueries({ queryKey: keys.requests });
        }
        queryClient.invalidateQueries({ queryKey: keys.stats });
      },
    });
  }, [queryClient]);

  return status;
}
