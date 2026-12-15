import { connectLive } from '@building-desk/shared';
import { useQueryClient } from '@tanstack/react-query';
import { fetch as streamingFetch } from 'expo/fetch';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { ApiError, currentAccessToken, refreshSession } from './api';
import { apiBaseUrl } from './config';
import { keys } from './queries';

/**
 * While the app is on screen, changes to the tenant's requests arrive over the live stream and
 * the affected screens refetch. In the background the stream is closed; push notifications
 * cover that case.
 */
export function useLiveUpdates() {
  const queryClient = useQueryClient();
  const [active, setActive] = useState(AppState.currentState === 'active');

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setActive(s === 'active'));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!active) return;
    // Coming back to the foreground: anything may have changed meanwhile.
    queryClient.invalidateQueries({ queryKey: ['requests'] });
    return connectLive({
      url: `${apiBaseUrl()}/v1/events`,
      fetch: (url, init) => streamingFetch(url, init),
      getAccessToken: async () => {
        const token = currentAccessToken();
        if (token) return token;
        // Throws while the server cannot be reached, so the stream retries; null means signed out.
        return (await refreshSession())?.accessToken ?? null;
      },
      refresh: async () => {
        try {
          return (await refreshSession()) !== null;
        } catch (err) {
          // Offline: keep the session and let the stream retry with backoff.
          return err instanceof ApiError && err.isNetwork;
        }
      },
      onEvent: (event) => {
        if (event.type === 'request') {
          queryClient.invalidateQueries({ queryKey: keys.detail(event.requestId) });
          queryClient.invalidateQueries({ queryKey: ['requests', 'list'] });
        } else {
          queryClient.invalidateQueries({ queryKey: ['requests'] });
        }
      },
    });
  }, [active, queryClient]);
}
