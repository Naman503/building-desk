import { useIsFocused } from 'expo-router';
import { Moon, Sun } from 'lucide-react-native';
import { type ReactNode, useEffect, useState } from 'react';
import { View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  SensorType,
  useAnimatedProps,
  useAnimatedReaction,
  useAnimatedSensor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, {
  Circle,
  Defs,
  Ellipse,
  G,
  LinearGradient,
  Path,
  Polygon,
  Rect,
  Stop,
} from 'react-native-svg';
import {
  door,
  flatSpot,
  front,
  frontWindows,
  isNight,
  LIFT_TRAVEL,
  liftCar,
  roof,
  shaft,
  side,
  sideWindows,
  VIEW,
} from '../lib/building';
import { useTheme } from '../lib/theme';
import { PressableScale, T } from './ui';

const AnimatedPolygon = Animated.createAnimatedComponent(Polygon);
const AnimatedPath = Animated.createAnimatedComponent(Path);

const DAY = {
  sky: ['#C9D8FF', '#E9EFFF', '#F6F3EC'],
  ground: '#E6E0D3',
  tree: '#7CC4A0',
  front: ['#FFFFFF', '#EFEBE4'],
  side: '#D9D2C5',
  roof: '#F8F6F2',
  shaft: '#C4BDAF',
  glass: '#B7C8F2',
  door: '#1F4BFF',
  trim: '#1F4BFF',
};
const NIGHT = {
  sky: ['#0A1030', '#18224A', '#243058'],
  ground: '#121830',
  tree: '#1C3A33',
  front: ['#2E3858', '#252E4B'],
  side: '#1E2642',
  roof: '#39446A',
  shaft: '#141A30',
  glass: '#1B2238',
  door: '#FFD58A',
  trim: '#6D8BFF',
};
const LIT = '#FFD58A';
const MINE = '#FF6A3D';
const STARS = [
  [24, 18],
  [60, 44],
  [96, 14],
  [138, 34],
  [214, 20],
  [252, 48],
  [292, 16],
  [318, 40],
  [40, 70],
  [300, 74],
] as const;

/**
 * A shared value that runs 0 → 1 and back for ever while `running`, and rests at 0 otherwise or
 * with Reduce Motion.
 */
function useLoop(duration: number, running: boolean, reverse = true) {
  const reduceMotion = useReducedMotion();
  const v = useSharedValue(0);
  useEffect(() => {
    if (reduceMotion || !running) return;
    v.value = withRepeat(
      withTiming(1, { duration, easing: Easing.inOut(Easing.sin) }),
      -1,
      reverse,
    );
    return () => {
      cancelAnimation(v);
      v.value = 0;
    };
  }, [v, duration, running, reverse, reduceMotion]);
  return v;
}

const MAX_TILT = 7; // degrees

/**
 * Leans its content a few degrees as the phone tilts, then settles back. It follows changes in
 * how the phone is held rather than the angle itself, so a phone held at any angle rests flat.
 * Still with Reduce Motion.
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
      tilt.value = { x: clamp((g.y - r.y) * 2.4), y: clamp((g.x - r.x) * -2.4) };
    },
  );
  const style = useAnimatedStyle(() => ({
    transform: [
      { perspective: 800 },
      { rotateX: `${withSpring(tilt.value.x, { damping: 20, stiffness: 120 })}deg` },
      { rotateY: `${withSpring(tilt.value.y, { damping: 20, stiffness: 120 })}deg` },
    ],
  }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

/**
 * The tenant's building, drawn in 3D: the lift runs, their flat glows orange, and the windows
 * light up at night. Day or night follows the clock (always night in dark mode); the round
 * button switches it.
 */
export function Building3D({
  buildingName,
  flatLabel,
  note,
  height = 200,
}: {
  buildingName: string;
  flatLabel?: string | null;
  note?: string;
  height?: number;
}) {
  const theme = useTheme();
  const reduceMotion = useReducedMotion();
  const [nightChoice, setNightChoice] = useState<boolean | null>(null);
  const night = nightChoice ?? isNight(new Date(), theme.dark);
  const p = night ? NIGHT : DAY;
  const spot = flatSpot(flatLabel);
  const windowsFront = frontWindows(spot);

  // The loops pause while another screen covers this one.
  const focused = useIsFocused();
  const lift = useLoop(4200, focused);
  const pulse = useLoop(1400, focused, false);
  const sway = useLoop(7000, focused);
  const twinkle = useLoop(2600, focused && night);

  const liftProps = useAnimatedProps(() => ({
    d: liftCar(interpolate(lift.value, [0, 1], [LIFT_TRAVEL.from, LIFT_TRAVEL.to])),
  }));
  const ringProps = useAnimatedProps(() => ({
    strokeOpacity: interpolate(pulse.value, [0, 1], [0.9, 0]),
    strokeWidth: interpolate(pulse.value, [0, 1], [1.5, 7]),
  }));
  const twinkleProps = useAnimatedProps(() => ({
    opacity: interpolate(twinkle.value, [0, 1], [1, 0.35]),
  }));
  const swayStyle = useAnimatedStyle(() => ({
    transform: [
      { perspective: 900 },
      { rotateY: `${interpolate(sway.value, [0, 1], [-5, 5])}deg` },
      // Slightly larger than its frame, so turning never shows the edges.
      { scale: 1.1 },
    ],
  }));

  const chipBg = night ? 'rgba(19,24,36,0.72)' : 'rgba(255,255,255,0.86)';
  const chipInk = night ? '#EEF1F7' : '#121722';

  const scene = (
    <Svg width="100%" height="100%" viewBox={`0 0 ${VIEW.width} ${VIEW.height}`}>
      <Defs>
        <LinearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={p.sky[0]} />
          <Stop offset="0.65" stopColor={p.sky[1]} />
          <Stop offset="1" stopColor={p.sky[2]} />
        </LinearGradient>
        <LinearGradient id="front" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={p.front[0]} />
          <Stop offset="1" stopColor={p.front[1]} />
        </LinearGradient>
        <LinearGradient id="glass" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#E6EDFF" />
          <Stop offset="1" stopColor={p.glass} />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width={VIEW.width} height={VIEW.height} fill="url(#sky)" />
      {night ? (
        <G>
          {STARS.map(([x, y], i) => (
            <Circle key={`${x}-${y}`} cx={x} cy={y} r={i % 3 === 0 ? 1.4 : 1} fill="#E8ECF7" />
          ))}
          <Circle cx="44" cy="40" r="15" fill="#E8ECF7" />
          <Circle cx="51" cy="35" r="13" fill={p.sky[0]} />
        </G>
      ) : (
        <G>
          <Circle cx="46" cy="42" r="26" fill="#FFE2A8" opacity={0.35} />
          <Circle cx="46" cy="42" r="16" fill="#FFC46B" />
          <Rect x="236" y="40" width="58" height="15" rx="7.5" fill="#FFFFFF" opacity={0.9} />
          <Rect x="92" y="62" width="40" height="11" rx="5.5" fill="#FFFFFF" opacity={0.75} />
        </G>
      )}
      <Ellipse cx="170" cy="232" rx="230" ry="58" fill={p.ground} />
      <Ellipse cx="180" cy="196" rx="96" ry="12" fill="#0B0E14" opacity={0.16} />
      <Circle cx="70" cy="178" r="13" fill={p.tree} />
      <Circle cx="56" cy="186" r="9" fill={p.tree} />
      <Circle cx="270" cy="176" r="11" fill={p.tree} />

      <Polygon points={front} fill="url(#front)" />
      <Polygon points={side} fill={p.side} />
      <Polygon points={roof} fill={p.roof} stroke={p.trim} strokeWidth={2} />
      <Polygon points={shaft} fill={p.shaft} />
      <AnimatedPath animatedProps={liftProps} fill="#6D8BFF" d={liftCar(LIFT_TRAVEL.from)} />
      {sideWindows.map((w) => (
        <Polygon
          key={w.points}
          points={w.points}
          fill={night ? (w.lit ? LIT : p.glass) : 'url(#glass)'}
          opacity={night ? 1 : 0.85}
        />
      ))}
      {windowsFront.map((w, i) =>
        w.mine ? null : night && w.lit && i % 5 === 0 ? (
          <AnimatedPolygon
            key={w.points}
            points={w.points}
            fill={LIT}
            animatedProps={twinkleProps}
          />
        ) : (
          <Polygon
            key={w.points}
            points={w.points}
            fill={night ? (w.lit ? LIT : p.glass) : 'url(#glass)'}
          />
        ),
      )}
      {windowsFront
        .filter((w) => w.mine)
        .map((w) => (
          <G key="mine">
            <Polygon points={w.points} fill={MINE} />
            {reduceMotion ? null : (
              <AnimatedPolygon
                points={w.points}
                fill="none"
                stroke={MINE}
                strokeLinejoin="round"
                animatedProps={ringProps}
              />
            )}
          </G>
        ))}
      <Polygon points={door} fill={p.door} />
    </Svg>
  );

  return (
    <View style={{ height, borderRadius: 22, overflow: 'hidden' }}>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={`${buildingName}, shown ${night ? 'at night' : 'by day'}${
          spot ? `. Your flat, ${flatLabel}, is highlighted${note ? `: ${note}` : ''}` : ''
        }`}
      >
        {reduceMotion ? (
          <View style={{ width: '100%', height }}>{scene}</View>
        ) : (
          <GyroTilt>
            <Animated.View style={[{ width: '100%', height }, swayStyle]}>{scene}</Animated.View>
          </GyroTilt>
        )}
      </View>
      {/* The picture's label already says this, so screen readers skip the chips. */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
        style={{ position: 'absolute', left: 12, bottom: 12, gap: 6, alignItems: 'flex-start' }}
      >
        <View
          style={{
            backgroundColor: chipBg,
            borderRadius: 999,
            paddingHorizontal: 10,
            paddingVertical: 4,
          }}
        >
          <T v="caption" color={chipInk}>
            {buildingName}
          </T>
        </View>
        {flatLabel ? (
          <View
            style={{
              backgroundColor: chipBg,
              borderRadius: 999,
              paddingHorizontal: 10,
              paddingVertical: 4,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: MINE }} />
            <T v="caption" color={chipInk}>
              Flat {flatLabel}
              {note ? ` · ${note}` : ''}
            </T>
          </View>
        ) : null}
      </View>
      <PressableScale
        onPress={() => setNightChoice(!night)}
        haptic
        accessibilityRole="button"
        accessibilityLabel={night ? 'Show your building by day' : 'Show your building at night'}
        style={{
          position: 'absolute',
          right: 10,
          bottom: 10,
          width: 44,
          height: 44,
          borderRadius: 22,
          backgroundColor: chipBg,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {night ? <Sun size={20} color={chipInk} /> : <Moon size={20} color={chipInk} />}
      </PressableScale>
    </View>
  );
}
