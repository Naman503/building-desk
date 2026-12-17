import { useQueryClient } from '@tanstack/react-query';
import { Gauge, WifiOff } from 'lucide-react-native';
import { useEffect } from 'react';
import { View } from 'react-native';
import { useDataSaver } from '../lib/network';
import { useTheme } from '../lib/theme';
import { T } from './ui';

/** How long loaded data counts as fresh: a minute longer on a slow connection. */
export const FRESH_MS = { normal: 15_000, saving: 75_000 } as const;

/**
 * Refreshes less often while data saver is on. Live updates still refresh what changed, and the
 * server answers a refresh of unchanged data with an empty "not modified".
 */
export function AdaptiveRefresh() {
  const queryClient = useQueryClient();
  const { saving } = useDataSaver();
  useEffect(() => {
    const current = queryClient.getDefaultOptions();
    queryClient.setDefaultOptions({
      ...current,
      queries: { ...current.queries, staleTime: saving ? FRESH_MS.saving : FRESH_MS.normal },
    });
  }, [queryClient, saving]);
  return null;
}

/**
 * Says why the app looks lighter: only when data saver turned itself on. A tenant who switched it
 * on in their profile already knows.
 */
export function DataSaverNotice() {
  const { quality, mode } = useDataSaver();
  const t = useTheme().tone('hold');
  if (mode !== 'auto' || quality === 'good') return null;
  const offline = quality === 'offline';
  const Icon = offline ? WifiOff : Gauge;
  return (
    <View
      accessibilityRole="summary"
      style={{
        flexDirection: 'row',
        gap: 10,
        alignItems: 'center',
        backgroundColor: t.soft,
        borderRadius: 16,
        padding: 14,
      }}
    >
      <Icon size={18} color={t.text} />
      <T v="small" color={t.text} style={{ flex: 1 }}>
        {offline
          ? 'You are offline. New reports are kept on your phone and sent when you are back.'
          : 'Slow connection, so the app is saving data. Photos load when you tap them.'}
      </T>
    </View>
  );
}
