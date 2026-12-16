import { CATEGORY_LABELS, type RequestSummary } from '@building-desk/shared';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import Animated, {
  SensorType,
  useAnimatedReaction,
  useAnimatedSensor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { tenantStatusText } from '../lib/theme';
import { TrackerBar } from './Tracker';
import { Avatar, PressableScale, T } from './ui';

const MAX_TILT = 6; // degrees

/**
 * Leans its content a few degrees as the phone tilts, then settles back. It follows changes in
 * how the phone is held rather than the angle itself, so a phone held at any angle rests flat.
 */
function GyroTilt({ children }: { children: ReactNode }) {
  const gravity = useAnimatedSensor(SensorType.GRAVITY, { interval: 'auto' });
  const rest = useSharedValue({ x: 0, y: 0, ready: false });
  const tilt = useSharedValue({ x: 0, y: 0 });
  useAnimatedReaction(
    () => gravity.sensor.value,
    (g) => {
      const r = rest.value;
      if (!r.ready) {
        rest.value = { x: g.x, y: g.y, ready: true };
        return;
      }
      // The resting position slowly catches up with how the phone is held now.
      rest.value = { x: r.x + (g.x - r.x) * 0.04, y: r.y + (g.y - r.y) * 0.04, ready: true };
      const clamp = (v: number) => Math.max(-MAX_TILT, Math.min(MAX_TILT, v));
      tilt.value = { x: clamp((g.y - r.y) * 2.2), y: clamp((g.x - r.x) * -2.2) };
    },
  );
  const style = useAnimatedStyle(() => ({
    transform: [
      { perspective: 900 },
      { rotateX: `${withSpring(tilt.value.x, { damping: 20, stiffness: 120 })}deg` },
      { rotateY: `${withSpring(tilt.value.y, { damping: 20, stiffness: 120 })}deg` },
    ],
  }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

/** The request that is moving: where it is and who is on it, at the top of the home screen. */
export function HeroCard({ request: r }: { request: RequestSummary }) {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const card = (
    <PressableScale
      scaleTo={0.98}
      onPress={() => router.push({ pathname: '/requests/[id]', params: { id: r.id } })}
      accessibilityRole="button"
      accessibilityLabel={`${r.title}. ${tenantStatusText[r.status]}${r.assignee ? ` Technician: ${r.assignee.name}.` : ''}`}
      accessibilityHint="Opens the request"
      style={{
        borderRadius: 28,
        // A solid colour under the gradient lets iOS draw the shadow cheaply.
        backgroundColor: '#1F35C9',
        shadowColor: '#1535C9',
        shadowOpacity: 0.45,
        shadowRadius: 22,
        shadowOffset: { width: 0, height: 14 },
        elevation: 8,
      }}
    >
      <LinearGradient
        colors={['#5A76FF', '#1F35C9', '#101B6B']}
        locations={[0, 0.5, 1]}
        start={{ x: 1, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={{ borderRadius: 28, padding: 20, gap: 14, overflow: 'hidden' }}
      >
        <View
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
        >
          <T v="mono" color="rgba(255,255,255,0.75)">
            {r.ref} · {CATEGORY_LABELS[r.category].toUpperCase()}
          </T>
          <ChevronRight size={18} color="rgba(255,255,255,0.75)" />
        </View>
        <View style={{ gap: 4 }}>
          <T v="title" color="#FFFFFF" numberOfLines={2}>
            {r.title}
          </T>
          <T v="small" color="rgba(255,255,255,0.85)">
            {tenantStatusText[r.status]}
          </T>
        </View>
        <TrackerBar status={r.status} />
        {r.assignee ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              paddingTop: 14,
              borderTopWidth: 1,
              borderTopColor: 'rgba(255,255,255,0.18)',
            }}
          >
            <Avatar name={r.assignee.name} size={32} />
            <T v="label" color="#FFFFFF">
              {r.assignee.name}
            </T>
            <T v="small" color="rgba(255,255,255,0.7)">
              · Technician
            </T>
          </View>
        ) : null}
      </LinearGradient>
    </PressableScale>
  );
  return reduceMotion ? card : <GyroTilt>{card}</GyroTilt>;
}
