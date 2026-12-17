import {
  type RequestDetail,
  type RequestStatus,
  TRACKER_STEPS,
  trackerState,
} from '@building-desk/shared';
import { LinearGradient } from 'expo-linear-gradient';
import { Check, Pause } from 'lucide-react-native';
import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { timeAgo } from '../lib/format';
import { brandGradient, useTheme } from '../lib/theme';
import { T } from './ui';

/** 0 → 1 → 0 forever, for things happening right now. Stays at 0 with Reduce Motion. */
function usePulse() {
  const reduceMotion = useReducedMotion();
  const pulse = useSharedValue(0);
  useEffect(() => {
    if (reduceMotion) return;
    pulse.value = withRepeat(
      withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
    // Stop and rest when unmounted or when Reduce Motion turns on.
    return () => {
      cancelAnimation(pulse);
      pulse.value = 0;
    };
  }, [pulse, reduceMotion]);
  return pulse;
}

function accessibleSummary(status: RequestStatus) {
  const s = trackerState(status);
  if (s.cancelled) return 'Cancelled';
  const step = TRACKER_STEPS[s.current];
  return `Step ${s.current + 1} of 4: ${step}${s.paused ? ', paused' : ''}${s.complete ? ', done' : ''}`;
}

/** Four bars, like a parcel tracker: done in cobalt, the live step pulsing in orange. */
export function TrackerBar({ status }: { status: RequestStatus }) {
  const theme = useTheme();
  const { c } = theme;
  const s = trackerState(status);
  const pulse = usePulse();
  const now = useAnimatedStyle(() => ({ opacity: interpolate(pulse.value, [0, 1], [1, 0.45]) }));
  return (
    <View accessible accessibilityLabel={accessibleSummary(status)} style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {TRACKER_STEPS.map((step, i) => {
          const done = i < s.current || (i === s.current && s.complete);
          const current = i === s.current && !s.complete;
          return (
            <View
              key={step}
              style={{
                flex: 1,
                height: 6,
                borderRadius: 3,
                backgroundColor: c.sunken,
                overflow: 'hidden',
              }}
            >
              {done ? (
                <LinearGradient
                  colors={brandGradient(theme)}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={{ flex: 1 }}
                />
              ) : null}
              {current ? (
                <Animated.View
                  style={[
                    { flex: 1, backgroundColor: s.paused ? c.hold : c.glow },
                    s.paused ? null : now,
                  ]}
                />
              ) : null}
            </View>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {TRACKER_STEPS.map((step, i) => (
          <T
            key={step}
            v="caption"
            color={
              i === s.current && !s.complete
                ? theme.tone(s.paused ? 'hold' : 'glow').text
                : i <= s.current
                  ? c.ink
                  : c.muted
            }
            style={{ flex: 1, fontSize: 11 }}
            numberOfLines={1}
          >
            {step}
          </T>
        ))}
      </View>
    </View>
  );
}

/** What to show under each step, taken from the request's history. */
function stepDetails(r: RequestDetail): (string | null)[] {
  const last = (match: (e: RequestDetail['events'][number]) => boolean) =>
    [...r.events].reverse().find(match);
  const assigned = last((e) => e.type === 'assigned');
  const started = last((e) => e.type === 'status_changed' && e.data.to === 'in_progress');
  const fixed = last((e) => e.type === 'status_changed' && e.data.to === 'resolved');
  const photos = r.attachments.length;
  return [
    `${timeAgo(r.createdAt)}${photos > 0 ? ` · ${photos} photo${photos > 1 ? 's' : ''}` : ''}`,
    r.assignee
      ? `${r.assignee.name}${assigned ? ` · ${timeAgo(assigned.createdAt)}` : ''}`
      : 'The building team picks a technician',
    r.status === 'on_hold'
      ? 'Paused for now'
      : started
        ? timeAgo(started.createdAt)
        : 'The technician starts the work',
    r.status === 'resolved'
      ? 'Close it if all is well, or reopen it'
      : r.status === 'closed'
        ? fixed
          ? `Fixed ${timeAgo(fixed.createdAt)}`
          : 'Closed'
        : 'You confirm it is fixed',
  ];
}

/** The same four steps as a vertical list with a line, for the request screen. */
export function TrackerSteps({ request }: { request: RequestDetail }) {
  const { c, tone } = useTheme();
  const s = trackerState(request.status);
  const details = stepDetails(request);
  const pulse = usePulse();
  const ring = useAnimatedStyle(() => ({
    transform: [{ scale: interpolate(pulse.value, [0, 1], [1, 1.7]) }],
    opacity: interpolate(pulse.value, [0, 1], [0.55, 0]),
  }));
  const glow = tone(s.paused ? 'hold' : 'glow');

  return (
    <View accessible accessibilityLabel={accessibleSummary(request.status)}>
      {TRACKER_STEPS.map((step, i) => {
        const done = i < s.current || (i === s.current && s.complete);
        const current = i === s.current && !s.complete;
        const lineDone = i < s.current;
        return (
          <View key={step} style={{ flexDirection: 'row', gap: 14 }}>
            <View style={{ alignItems: 'center', width: 26 }}>
              <View
                style={{ width: 26, height: 26, alignItems: 'center', justifyContent: 'center' }}
              >
                {current ? (
                  <Animated.View
                    style={[
                      {
                        position: 'absolute',
                        width: 26,
                        height: 26,
                        borderRadius: 13,
                        backgroundColor: glow.solid,
                      },
                      ring,
                    ]}
                  />
                ) : null}
                <View
                  style={{
                    width: 26,
                    height: 26,
                    borderRadius: 13,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: done ? c.brand : current ? glow.soft : c.panel,
                    borderWidth: done ? 0 : 2,
                    borderColor: current ? glow.solid : c.line,
                  }}
                >
                  {done ? <Check size={14} color={c.brandInk} strokeWidth={3} /> : null}
                  {current && s.paused ? (
                    <Pause size={12} color={glow.text} strokeWidth={3} />
                  ) : null}
                  {current && !s.paused ? (
                    <View
                      style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: glow.solid }}
                    />
                  ) : null}
                </View>
              </View>
              {i < TRACKER_STEPS.length - 1 ? (
                <View
                  style={{
                    flex: 1,
                    width: 2,
                    minHeight: 18,
                    marginVertical: 3,
                    borderRadius: 1,
                    backgroundColor: lineDone ? c.brand : c.line,
                  }}
                />
              ) : null}
            </View>
            <View style={{ flex: 1, paddingBottom: 16, paddingTop: 2 }}>
              <T v="bodyStrong" color={i <= s.current ? 'ink' : 'muted'}>
                {step}
              </T>
              {details[i] ? (
                <T v="small" color="muted" style={{ marginTop: 2 }}>
                  {details[i]}
                </T>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}
