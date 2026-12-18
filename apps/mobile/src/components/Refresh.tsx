import NetInfo from '@react-native-community/netinfo';
import * as Haptics from 'expo-haptics';
import { CircleCheck, TriangleAlert, WifiOff } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import {
  NOTE_MS,
  REFRESH_TEXT,
  type RefreshOutcome,
  refreshOutcome,
  remainingSpin,
} from '../lib/refresh';
import { elevation, useTheme } from '../lib/theme';
import { T } from './ui';

type Refetch = () => Promise<{ isError: boolean }>;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * State for a pull to refresh. `refreshing` belongs to the pull alone: background updates
 * (live events, photo checks, returning to the app) refresh quietly and never move the list.
 */
export function usePullRefresh(...refetchers: Refetch[]) {
  const [refreshing, setRefreshing] = useState(false);
  const [outcome, setOutcome] = useState<RefreshOutcome | null>(null);
  const latest = useRef(refetchers);
  latest.current = refetchers;
  const mounted = useRef(true);
  useEffect(() => {
    // Set again here: React may run effects more than once (Fast Refresh, hidden screens).
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const onRefresh = useCallback(async () => {
    // The pull has passed the point where it refreshes: a light tap says so.
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setRefreshing(true);
    setOutcome(null);
    const started = Date.now();
    const net = await NetInfo.fetch();
    const offline = net.isConnected === false || net.isInternetReachable === false;
    let failed = false;
    if (!offline) {
      const results = await Promise.all(
        latest.current.map((refetch) => refetch().catch(() => ({ isError: true }))),
      );
      failed = results.some((r) => r.isError);
    }
    await wait(remainingSpin(started, Date.now()));
    if (!mounted.current) return;
    const result = refreshOutcome({ offline, failed });
    setRefreshing(false);
    setOutcome(result);
    AccessibilityInfo.announceForAccessibility(REFRESH_TEXT[result]);
    if (result !== 'updated')
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
  }, []);

  useEffect(() => {
    if (!outcome) return;
    const timer = setTimeout(() => setOutcome(null), NOTE_MS);
    return () => clearTimeout(timer);
  }, [outcome]);

  return { refreshing, onRefresh, outcome };
}

/** The note after a pull. It floats over the top of the screen and never moves the content. */
export function RefreshNote({ outcome, top }: { outcome: RefreshOutcome | null; top: number }) {
  const theme = useTheme();
  if (!outcome) return null;
  const tone = theme.tone(outcome === 'updated' ? 'ok' : outcome === 'offline' ? 'hold' : 'alarm');
  const Icon =
    outcome === 'updated' ? CircleCheck : outcome === 'offline' ? WifiOff : TriangleAlert;
  return (
    <View
      pointerEvents="none"
      style={{ position: 'absolute', top, left: 0, right: 0, alignItems: 'center' }}
    >
      <Animated.View
        entering={FadeInUp.duration(220)}
        exiting={FadeOutUp.duration(180)}
        style={[
          {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            paddingVertical: 8,
            paddingHorizontal: 14,
            borderRadius: 999,
            backgroundColor: theme.c.panel,
            maxWidth: '88%',
          },
          elevation(theme),
        ]}
      >
        <Icon size={16} color={tone.text} />
        <T v="small" color={tone.text} numberOfLines={2} style={{ flexShrink: 1 }}>
          {REFRESH_TEXT[outcome]}
        </T>
      </Animated.View>
    </View>
  );
}
