import type { BuildingStyle, Category } from '@building-desk/shared';
import { useIsFocused } from 'expo-router';
import { Moon, Sun } from 'lucide-react-native';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { type LayoutChangeEvent, Pressable, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  SensorType,
  type SharedValue,
  useAnimatedProps,
  useAnimatedReaction,
  useAnimatedSensor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, {
  Circle,
  Defs,
  Ellipse,
  G,
  Line,
  LinearGradient,
  Path,
  Pattern,
  Polygon,
  Polyline,
  Rect,
  Stop,
} from 'react-native-svg';
import {
  buildingShape,
  flatSpot,
  isEvening,
  LIFT_TRAVEL,
  liftCar,
  MODELS,
  type RepairStage,
  type Shape,
  type TimeOfDay,
  timeOfDay,
  VIEW,
} from '../lib/building';
import { useTheme } from '../lib/theme';
import { type DrawnIconName, IconGlyph } from './icons';
import { PressableScale, T } from './ui';

const AnimatedPolygon = Animated.createAnimatedComponent(Polygon);
const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

// Colours -----------------------------------------------------------------------------------

const SKY: Record<TimeOfDay, [string, string, string]> = {
  day: ['#C9D8FF', '#E9EFFF', '#F6F3EC'],
  sunrise: ['#FFC9B0', '#FFE6D2', '#F8F1E8'],
  dusk: ['#2E2563', '#B8608A', '#FFB27A'],
  night: ['#0A1030', '#18224A', '#243058'],
};
const GROUND: Record<TimeOfDay, string> = {
  day: '#E6E0D3',
  sunrise: '#EAD9C8',
  dusk: '#4A3358',
  night: '#121830',
};
const TREE: Record<TimeOfDay, string> = {
  day: '#7CC4A0',
  sunrise: '#8CC7A2',
  dusk: '#3C5A55',
  night: '#1C3A33',
};

type Skin = {
  front: [string, string];
  side: string;
  roof: string;
  trim: string;
  shaft: string;
  glassFront: string;
  glassSide: string;
};

/** Walls, roof and glass for each building, by day and in the evening. */
const SKINS: Record<BuildingStyle, { day: Skin; evening: Skin }> = {
  block: {
    day: {
      front: ['#FFFFFF', '#EFEBE4'],
      side: '#D9D2C5',
      roof: '#F8F6F2',
      trim: '#1F4BFF',
      shaft: '#C4BDAF',
      glassFront: 'url(#glass)',
      glassSide: 'url(#glass)',
    },
    evening: {
      front: ['#2E3858', '#252E4B'],
      side: '#1E2642',
      roof: '#39446A',
      trim: '#6D8BFF',
      shaft: '#141A30',
      glassFront: '#1B2238',
      glassSide: '#141B33',
    },
  },
  lowrise: {
    day: {
      front: ['#C8735A', '#B3624B'],
      side: '#A85A45',
      roof: '#5B5F6E',
      trim: '#7A3E2E',
      shaft: '#8E4A38',
      glassFront: 'url(#glass)',
      glassSide: 'url(#glass)',
    },
    evening: {
      front: ['#6E4236', '#5C3529'],
      side: '#4E2C22',
      roof: '#2E313B',
      trim: '#B0705A',
      shaft: '#3A2119',
      glassFront: '#1B2238',
      glassSide: '#141B33',
    },
  },
  tower: {
    day: {
      front: ['#5E80D6', '#2F4A9A'],
      side: '#243C82',
      roof: '#1C2F66',
      trim: '#9DB4F2',
      shaft: '#243C82',
      glassFront: '#BFD0F5',
      glassSide: '#9FB3E8',
    },
    evening: {
      front: ['#2A3F7E', '#1A2A5C'],
      side: '#16244F',
      roof: '#101C40',
      trim: '#6D8BFF',
      shaft: '#16244F',
      glassFront: '#1B2A5A',
      glassSide: '#18264F',
    },
  },
};

const LIT = '#FFD58A';
const MINE = '#FF6A3D';
const FIXED = '#1E8E5A';
const BRAND = '#1F4BFF';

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

const GLYPH: Record<Category, DrawnIconName> = {
  plumbing: 'plumbing',
  electrical: 'electrical',
  hvac: 'heating',
  appliance: 'appliance',
  structural: 'walls',
  pest_control: 'pest',
  security: 'locks',
  common_area: 'commonArea',
  other: 'other',
};

// Motion ------------------------------------------------------------------------------------

/**
 * A shared value that runs 0 → 1 (and back, when `reverse`) for ever while `running`, and rests
 * at 0 otherwise or with Reduce Motion.
 */
function useLoop(duration: number, running: boolean, reverse = true) {
  const reduceMotion = useReducedMotion();
  const v = useSharedValue(0);
  useEffect(() => {
    if (reduceMotion || !running) return;
    v.value = withRepeat(
      withTiming(1, { duration, easing: reverse ? Easing.inOut(Easing.sin) : Easing.linear }),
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

/** Runs 0 → 1 once each time `key` changes (the confetti when a repair is fixed). */
function useOnce(key: string | null, duration: number) {
  const reduceMotion = useReducedMotion();
  const v = useSharedValue(reduceMotion ? 1 : 0);
  useEffect(() => {
    if (key === null || reduceMotion) return;
    v.value = 0;
    v.value = withDelay(400, withTiming(1, { duration, easing: Easing.out(Easing.quad) }));
  }, [v, key, duration, reduceMotion]);
  return v;
}

const MAX_TILT = 7; // degrees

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
      // The sensor starts at zero before its first reading: resting there would jolt the view.
      if (g.x === 0 && g.y === 0 && g.z === 0) return;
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

// The small technician ------------------------------------------------------------------------

/**
 * The technician's parts, each one absolute move followed by relative commands, so the whole
 * figure moves by changing only the first point. Reanimated animates a Path's `d` natively.
 */
const TECH_PARTS = [
  { x: -9.5, y: 0, rest: 'a9.5 2.7 0 1 0 19 0a9.5 2.7 0 1 0 -19 0', fill: 'rgba(0,0,0,0.18)' },
  { x: -3.4, y: -12.2, rest: 'l-1.4 10.8', stroke: '#1A2A6B' },
  { x: 3.4, y: -12.2, rest: 'l1.4 10.8', stroke: '#1A2A6B' },
  {
    x: -2,
    y: -25.6,
    rest: 'h4a4.7 4.7 0 0 1 4.7 4.7v5.5a4.7 4.7 0 0 1 -4.7 4.7h-4a4.7 4.7 0 0 1 -4.7 -4.7v-5.5a4.7 4.7 0 0 1 4.7 -4.7z',
    fill: BRAND,
  },
  { x: 6, y: -16.2, rest: 'h9.5v6.8h-9.5z', fill: MINE },
  { x: -4.9, y: -31, rest: 'a4.9 4.9 0 1 0 9.8 0a4.9 4.9 0 1 0 -9.8 0', fill: '#8D5A3B' },
  { x: -5.3, y: -31.7, rest: 'a5.3 4.6 0 0 1 10.6 0z', fill: BRAND },
] as const;

function TechPart({
  part,
  from,
  to,
  y,
  walk,
}: {
  part: (typeof TECH_PARTS)[number];
  from: number;
  to: number;
  y: number;
  walk: SharedValue<number>;
}) {
  const props = useAnimatedProps(() => {
    const x = from + (to - from) * walk.value;
    // A small step bounce as he walks.
    const bob = Math.abs(Math.sin(walk.value * Math.PI * 8)) * -1.2;
    return { d: `M${(part.x + x).toFixed(1)} ${(part.y + y + bob).toFixed(1)}${part.rest}` };
  });
  const stroke = 'stroke' in part ? part.stroke : undefined;
  return (
    <AnimatedPath
      animatedProps={props}
      d={`M${part.x + from} ${part.y + y}${part.rest}`}
      fill={'fill' in part ? part.fill : 'none'}
      stroke={stroke}
      strokeWidth={stroke ? 3.4 : undefined}
      strokeLinecap="round"
    />
  );
}

// The picture -------------------------------------------------------------------------------

function Roof({ shape, skin }: { shape: Shape; skin: Skin }) {
  const { model } = shape;
  if (model.roof === 'pitched') {
    const p = shape.pitched;
    return (
      <G>
        <Rect
          x={p.chimney.x - 5}
          y={p.chimney.y - 14}
          width={10}
          height={16}
          fill={model.style === 'lowrise' ? '#9E5240' : skin.side}
        />
        <Polygon points={p.back} fill="#474B58" />
        <Polygon points={p.front} fill={skin.roof} />
        <Polygon points={p.gable} fill={skin.side} />
        <Polyline points={p.eaves} fill="none" stroke={skin.trim} strokeWidth={2} />
        <Line
          x1={p.ridge.from.x}
          y1={p.ridge.from.y}
          x2={p.ridge.to.x}
          y2={p.ridge.to.y}
          stroke="#2E313B"
          strokeWidth={2.5}
          strokeLinecap="round"
        />
      </G>
    );
  }
  return (
    <Polygon
      points={shape.roof}
      fill={skin.roof}
      stroke={skin.trim}
      strokeWidth={2}
      strokeLinejoin="round"
    />
  );
}

/** The pin above the tenant's window, with the kind of problem in it. */
function Pin({ x, tipY, glyph }: { x: number; tipY: number; glyph: DrawnIconName }) {
  const cy = tipY - 17;
  return (
    <G>
      <Path
        d={`M${x} ${tipY} C${x - 4} ${tipY - 6} ${x - 11} ${tipY - 10} ${x - 11} ${cy} A11 11 0 0 1 ${x + 11} ${cy} C${x + 11} ${tipY - 10} ${x + 4} ${tipY - 6} ${x} ${tipY}Z`}
        fill={BRAND}
        stroke="#FFFFFF"
        strokeWidth={2}
      />
      <Circle cx={x} cy={cy} r={8} fill="#FFFFFF" />
      <IconGlyph name={glyph} x={x - 6.6} y={cy - 6.6} size={13.2} color={BRAND} tint="#E7ECFF" />
    </G>
  );
}

const CONFETTI = Array.from({ length: 14 }, (_, i) => ({
  dx: ((i * 23) % 70) - 35,
  dy: -18 - ((i * 13) % 26),
  color: ['#FF6A3D', '#1F4BFF', '#FFC46B', '#1E8E5A', '#B8608A'][i % 5] as string,
  tilt: ((i * 47) % 180) / 60,
}));

function ConfettiPiece({
  piece,
  cx,
  cy,
  t,
}: {
  piece: (typeof CONFETTI)[number];
  cx: number;
  cy: number;
  t: SharedValue<number>;
}) {
  const props = useAnimatedProps(() => {
    const x = cx + piece.dx * (0.4 + t.value * 0.6);
    const y = cy + piece.dy + t.value * 40;
    const w = 2 + Math.cos(piece.tilt + t.value * 9) * 2;
    return {
      d: `M${x.toFixed(1)} ${y.toFixed(1)}h${w.toFixed(1)}v6h${(-w).toFixed(1)}z`,
      opacity: t.value < 0.02 ? 0 : 1 - t.value,
    };
  });
  return <AnimatedPath animatedProps={props} d="M0 0" fill={piece.color} opacity={0} />;
}

/**
 * The tenant's building, drawn in 3D. Each building style has its own shape (a block, a brick
 * low-rise, a glass tower); the sky follows the clock through sunrise, day, dusk and night; the
 * lift runs. With a repair under way the picture tells its story: a pin over the flat when it
 * is reported, the technician walking in, sparks while it is fixed, and a green window with a
 * little confetti once it is done. Tap it to zoom to the tenant's floor.
 */
export function Building3D({
  buildingName,
  buildingStyle = 'block',
  flatLabel,
  note,
  stage = null,
  category = 'other',
  height = 200,
}: {
  buildingName: string;
  buildingStyle?: BuildingStyle;
  flatLabel?: string | null;
  note?: string;
  stage?: RepairStage | null;
  category?: Category;
  height?: number;
}) {
  const theme = useTheme();
  const reduceMotion = useReducedMotion();
  const [nightChoice, setNightChoice] = useState<boolean | null>(null);
  const clock = timeOfDay(new Date(), theme.dark);
  const tod: TimeOfDay = nightChoice === null ? clock : nightChoice ? 'night' : 'day';
  const evening = isEvening(tod);
  const model = MODELS[buildingStyle];
  const spot = flatSpot(flatLabel, model);
  const floor = spot?.floor ?? 0;
  const column = spot?.column ?? 0;
  const shape = useMemo(
    () => buildingShape(model, floor ? { floor, column } : null),
    [model, floor, column],
  );
  const skin = SKINS[buildingStyle][evening ? 'evening' : 'day'];
  const mine = shape.frontWindows.find((w) => w.mine);

  // The loops pause while another screen covers this one.
  const focused = useIsFocused();
  const lift = useLoop(4200, focused && model.lift);
  const pulse = useLoop(1400, focused && stage !== 'fixed', false);
  const sway = useLoop(7000, focused);
  const twinkle = useLoop(2600, focused && evening);
  const walk = useLoop(3200, focused && stage === 'coming', false);
  const spark = useLoop(500, focused && stage === 'working');
  const blink = useLoop(1200, focused && model.roof === 'antenna');
  const confetti = useOnce(stage === 'fixed' ? `${flatLabel}-fixed` : null, 1600);

  const liftGeometry = shape.lift;
  const liftProps = useAnimatedProps(() => ({
    d: liftCar(interpolate(lift.value, [0, 1], [LIFT_TRAVEL.from, LIFT_TRAVEL.to]), liftGeometry),
  }));
  const ringProps = useAnimatedProps(() => ({
    strokeOpacity: interpolate(pulse.value, [0, 1], [0.9, 0]),
    strokeWidth: interpolate(pulse.value, [0, 1], [1.5, 7]),
  }));
  const twinkleProps = useAnimatedProps(() => ({
    opacity: interpolate(twinkle.value, [0, 1], [1, 0.35]),
  }));
  const sparkProps = useAnimatedProps(() => ({ opacity: 0.35 + spark.value * 0.65 }));
  const blinkProps = useAnimatedProps(() => ({ opacity: blink.value > 0.5 ? 1 : 0.25 }));
  const swayStyle = useAnimatedStyle(() => ({
    transform: [
      { perspective: 900 },
      { rotateY: `${interpolate(sway.value, [0, 1], [-5, 5])}deg` },
      // Slightly larger than its frame, so turning never shows the edges.
      { scale: 1.1 },
    ],
  }));

  // Tap to zoom to the tenant's floor: scale up around their window.
  const [size, setSize] = useState({ width: 0, height });
  const [zoomed, setZoomed] = useState(false);
  const zoom = useSharedValue(0);
  useEffect(() => {
    zoom.value = reduceMotion ? (zoomed ? 1 : 0) : withSpring(zoomed ? 1 : 0, { damping: 18 });
  }, [zoom, zoomed, reduceMotion]);
  const ZOOM = 2;
  const focusPoint = useMemo(() => {
    if (!mine || size.width === 0) return { x: 0, y: 0 };
    // The drawing fills the frame like `cover`, centred.
    const s = Math.max(size.width / VIEW.width, size.height / VIEW.height);
    const px = (size.width - VIEW.width * s) / 2 + mine.centre.x * s;
    const py = (size.height - VIEW.height * s) / 2 + mine.centre.y * s;
    // The sway draws the picture 1.1 times its frame, so the window sits that much further out.
    const sway = reduceMotion ? 1 : 1.1;
    return { x: (size.width / 2 - px) * sway, y: (size.height / 2 - py) * sway };
  }, [mine, size, reduceMotion]);
  const zoomStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: focusPoint.x * ZOOM * zoom.value },
      { translateY: focusPoint.y * ZOOM * zoom.value },
      // Drawn at ZOOM times the frame and scaled down, so the zoomed picture stays sharp.
      { scale: (1 + (ZOOM - 1) * zoom.value) / ZOOM },
    ],
  }));

  const chipBg = evening ? 'rgba(19,24,36,0.72)' : 'rgba(255,255,255,0.86)';
  const chipInk = evening ? '#EEF1F7' : '#121722';
  const doorStep = shape.doorStep;

  const scene = (
    <Svg
      width="100%"
      height="100%"
      viewBox={`0 0 ${VIEW.width} ${VIEW.height}`}
      preserveAspectRatio="xMidYMid slice"
    >
      <Defs>
        <LinearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={SKY[tod][0]} />
          <Stop offset="0.6" stopColor={SKY[tod][1]} />
          <Stop offset="1" stopColor={SKY[tod][2]} />
        </LinearGradient>
        <LinearGradient id="front" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={skin.front[0]} />
          <Stop offset="1" stopColor={skin.front[1]} />
        </LinearGradient>
        <LinearGradient id="glass" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#E6EDFF" />
          <Stop offset="1" stopColor="#B7C8F2" />
        </LinearGradient>
        <Pattern id="brick" width="10" height="6" patternUnits="userSpaceOnUse">
          <Rect width="10" height="6" fill={skin.front[0]} />
          <Path
            d="M0 5.5h10M5 0v2.8M0 2.8h10M10 2.8v2.7M0 2.8v2.7"
            stroke="rgba(0,0,0,0.12)"
            strokeWidth={0.7}
          />
        </Pattern>
      </Defs>
      <Rect x="0" y="0" width={VIEW.width} height={VIEW.height} fill="url(#sky)" />

      {tod === 'night' ? (
        <G>
          {STARS.map(([x, y], i) => (
            <Circle key={`${x}-${y}`} cx={x} cy={y} r={i % 3 === 0 ? 1.4 : 1} fill="#E8ECF7" />
          ))}
          <Circle cx="44" cy="40" r="15" fill="#E8ECF7" />
          <Circle cx="51" cy="35" r="13" fill={SKY.night[0]} />
        </G>
      ) : tod === 'dusk' ? (
        <G>
          {STARS.slice(0, 5).map(([x, y]) => (
            <Circle key={`${x}-${y}`} cx={x} cy={y} r={1.1} fill="#FFE9D0" />
          ))}
          <Circle cx="290" cy="150" r="30" fill="#FFB27A" opacity={0.45} />
          <Circle cx="290" cy="150" r="18" fill="#FF8A5B" />
        </G>
      ) : tod === 'sunrise' ? (
        <G>
          <Circle cx="56" cy="150" r="34" fill="#FFB36B" opacity={0.35} />
          <Circle cx="56" cy="150" r="22" fill="#FF9A5A" />
          <Rect x="236" y="44" width="58" height="12" rx="6" fill="#FFFFFF" opacity={0.75} />
        </G>
      ) : (
        <G>
          <Circle cx="46" cy="42" r="26" fill="#FFE2A8" opacity={0.35} />
          <Circle cx="46" cy="42" r="16" fill="#FFC46B" />
          <Rect x="236" y="40" width="58" height="15" rx="7.5" fill="#FFFFFF" opacity={0.9} />
          <Rect x="92" y="62" width="40" height="11" rx="5.5" fill="#FFFFFF" opacity={0.75} />
        </G>
      )}

      <Ellipse cx="170" cy="236" rx="240" ry="62" fill={GROUND[tod]} />
      <Ellipse
        cx={shape.shadow.x}
        cy={shape.shadow.y}
        rx={shape.shadow.rx}
        ry="14"
        fill="#0B0E14"
        opacity={0.16}
      />
      {shape.trees.map((t) => (
        <Circle key={`${t.x}-${t.y}`} cx={t.x} cy={t.y} r={t.r} fill={TREE[tod]} />
      ))}

      <Polygon
        points={shape.front}
        fill={buildingStyle === 'lowrise' ? 'url(#brick)' : 'url(#front)'}
      />
      <Polygon points={shape.side} fill={skin.side} />
      <Roof shape={shape} skin={skin} />
      {model.roof === 'antenna' ? (
        <G>
          <Line
            x1={shape.antenna.from.x}
            y1={shape.antenna.from.y}
            x2={shape.antenna.to.x}
            y2={shape.antenna.to.y}
            stroke={skin.trim}
            strokeWidth={2}
          />
          <AnimatedCircle
            cx={shape.antenna.to.x}
            cy={shape.antenna.to.y - 1}
            r={2.6}
            fill="#FF4D4F"
            animatedProps={blinkProps}
          />
        </G>
      ) : null}
      {shape.shaft ? (
        <G>
          <Polygon points={shape.shaft} fill={skin.shaft} />
          <AnimatedPath
            animatedProps={liftProps}
            fill="#6D8BFF"
            d={liftCar(LIFT_TRAVEL.from, liftGeometry)}
          />
        </G>
      ) : null}

      {shape.sideWindows.map((w) => (
        <Polygon
          key={w.points}
          points={w.points}
          fill={evening && w.lit ? LIT : skin.glassSide}
          opacity={evening ? 1 : 0.9}
        />
      ))}
      {shape.frontWindows.map((w, i) => {
        if (w.mine && stage !== null) return null;
        const fill = w.mine ? MINE : evening && w.lit ? LIT : skin.glassFront;
        return (
          <G key={w.points}>
            {evening && w.lit && i % 7 === 0 ? (
              <AnimatedPolygon points={w.points} fill={LIT} animatedProps={twinkleProps} />
            ) : (
              <Polygon points={w.points} fill={fill} />
            )}
            {buildingStyle === 'lowrise' && w.floor > 1 ? (
              <Polyline
                points={`${w.base[0].x - 2},${w.base[0].y + 4} ${w.base[1].x + 2},${w.base[1].y + 4}`}
                stroke="#2E313B"
                strokeWidth={1.6}
                fill="none"
              />
            ) : null}
          </G>
        );
      })}
      <Polygon points={shape.door} fill={evening ? LIT : BRAND} />

      {tod === 'dusk'
        ? shape.lamps.map((l) => (
            <G key={`${l.x}-${l.y}`}>
              <Circle cx={l.x} cy={l.y - 26} r={16} fill={LIT} opacity={0.25} />
              <Line x1={l.x} y1={l.y} x2={l.x} y2={l.y - 26} stroke="#2A2340" strokeWidth={2.5} />
              <Circle cx={l.x} cy={l.y - 27} r={3.6} fill="#FFE3A3" />
            </G>
          ))
        : null}

      {mine && stage !== null ? (
        stage === 'fixed' ? (
          <G>
            <Polygon points={mine.points} fill={FIXED} />
            <Path
              d={`M${mine.centre.x - 3.5} ${mine.centre.y}l2.4 2.4 4.6-4.6`}
              fill="none"
              stroke="#FFFFFF"
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {CONFETTI.map((piece) => (
              <ConfettiPiece
                key={`${piece.dx}-${piece.dy}`}
                piece={piece}
                cx={mine.centre.x}
                cy={mine.centre.y}
                t={confetti}
              />
            ))}
          </G>
        ) : (
          <G>
            <Polygon points={mine.points} fill={MINE} />
            {reduceMotion ? null : (
              <AnimatedPolygon
                points={mine.points}
                fill="none"
                stroke={MINE}
                strokeLinejoin="round"
                animatedProps={ringProps}
              />
            )}
            {stage === 'working' ? (
              <G>
                <AnimatedPath
                  animatedProps={sparkProps}
                  d={[
                    [-8, -6, -5, -4],
                    [8, -6, 5, -4],
                    [-9, 3, -6, 1],
                    [9, 3, 6, 1],
                    [0, -9, 0, -5],
                  ]
                    .map(
                      ([ox, oy, lx, ly]) =>
                        `M${mine.centre.x + (ox ?? 0)} ${mine.centre.y + (oy ?? 0)}l${lx} ${ly}`,
                    )
                    .join('')}
                  stroke="#FFC46B"
                  strokeWidth={2}
                  strokeLinecap="round"
                />
                <Circle
                  cx={mine.centre.x + 16}
                  cy={mine.centre.y - 16}
                  r={10}
                  fill="#FFFFFF"
                  stroke={MINE}
                  strokeWidth={2}
                />
                <IconGlyph
                  name="other"
                  x={mine.centre.x + 10.5}
                  y={mine.centre.y - 21.5}
                  size={11}
                  color="#D9481F"
                  tint="#FFE3D8"
                />
              </G>
            ) : (
              <Pin x={mine.centre.x} tipY={mine.top - 2} glyph={GLYPH[category]} />
            )}
          </G>
        )
      ) : null}

      {stage === 'coming'
        ? TECH_PARTS.map((part) => (
            <TechPart
              key={part.rest}
              part={part}
              from={doorStep.x - 46}
              to={doorStep.x - 10}
              y={doorStep.y + 10}
              walk={walk}
            />
          ))
        : null}
      {stage === 'working' ? (
        <G>
          <Ellipse
            cx={doorStep.x + 18}
            cy={doorStep.y + 12}
            rx={11}
            ry={2.5}
            fill="rgba(0,0,0,0.18)"
          />
          <Path
            d={`M${doorStep.x + 14} ${doorStep.y + 1}v-3h8v3`}
            fill="none"
            stroke="#B23A14"
            strokeWidth={1.8}
          />
          <Rect x={doorStep.x + 9} y={doorStep.y + 1} width={18} height={11} rx={2.5} fill={MINE} />
        </G>
      ) : null}
    </Svg>
  );

  const stageText: Record<RepairStage, string> = {
    reported: 'a pin marks your window',
    coming: 'a technician is walking to the door',
    working: 'sparks show the repair under way',
    fixed: 'your window is green: fixed',
  };
  const label = `${buildingName}, shown ${
    tod === 'night' ? 'at night' : tod === 'day' ? 'by day' : `at ${tod}`
  }${spot ? `. Your flat, ${flatLabel}${note ? `, ${note}` : ''}` : ''}${
    stage ? `; ${stageText[stage]}` : ''
  }.`;

  return (
    <View
      style={{ height, borderRadius: 22, overflow: 'hidden' }}
      onLayout={(e: LayoutChangeEvent) =>
        setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })
      }
    >
      <Pressable
        onPress={() => (mine ? setZoomed((z) => !z) : undefined)}
        accessibilityRole={mine ? 'button' : 'image'}
        accessibilityLabel={label}
        accessibilityHint={
          mine ? (zoomed ? 'Shows the whole building' : 'Zooms in to your floor') : undefined
        }
      >
        <View style={{ height }}>
          {size.width > 0 ? (
            <Animated.View
              style={[
                {
                  position: 'absolute',
                  width: size.width * ZOOM,
                  height: size.height * ZOOM,
                  left: (-size.width * (ZOOM - 1)) / 2,
                  top: (-size.height * (ZOOM - 1)) / 2,
                },
                zoomStyle,
              ]}
            >
              {reduceMotion ? (
                <View style={{ flex: 1 }}>{scene}</View>
              ) : (
                <GyroTilt>
                  <Animated.View
                    style={[{ width: size.width * ZOOM, height: size.height * ZOOM }, swayStyle]}
                  >
                    {scene}
                  </Animated.View>
                </GyroTilt>
              )}
            </Animated.View>
          ) : null}
        </View>
      </Pressable>
      {/* The picture's label already says this, so screen readers skip the chips. */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
        style={{ position: 'absolute', left: 12, top: 12, gap: 6, alignItems: 'flex-start' }}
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
              backgroundColor: zoomed ? BRAND : chipBg,
              borderRadius: 999,
              paddingHorizontal: 10,
              paddingVertical: 4,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <View
              style={{
                width: 7,
                height: 7,
                borderRadius: 4,
                backgroundColor: stage === 'fixed' ? FIXED : MINE,
              }}
            />
            <T v="caption" color={zoomed ? '#FFFFFF' : chipInk}>
              Flat {flatLabel}
              {zoomed && spot ? ` · floor ${spot.floor}` : note ? ` · ${note}` : ''}
            </T>
          </View>
        ) : null}
      </View>
      <PressableScale
        onPress={() => setNightChoice(!evening)}
        haptic
        accessibilityRole="button"
        accessibilityLabel={evening ? 'Show your building by day' : 'Show your building at night'}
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
        {evening ? <Sun size={20} color={chipInk} /> : <Moon size={20} color={chipInk} />}
      </PressableScale>
    </View>
  );
}
