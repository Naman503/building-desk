import { useEffect } from 'react';
import Animated, {
  cancelAnimation,
  Easing,
  interpolateColor,
  type SharedValue,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path, Polygon } from 'react-native-svg';

/**
 * The Building Desk mark: an isometric block with one lit window ("someone is on it").
 * Same drawing as scripts/brand-assets.mjs, which makes the app icon and favicon.
 */
// The spinning cube is real 3D maths, kept small: the block is a unit cube turned around its
// vertical axis by `theta`, tilted towards the viewer, and drawn with an orthographic projection.
// Faces turned away are hidden, and each side's shade follows a light from the front left.

type Vec = [number, number, number];
const TILT = 0.52; // radians the viewer looks down at the block (about 30 degrees)
const COS_T = Math.cos(TILT);
const SIN_T = Math.sin(TILT);
const LIGHT: [number, number] = [-0.6, 0.8];
const WINDOW_COLS: [number, number][] = [
  [0.18, 0.42],
  [0.58, 0.82],
];
const WINDOW_ROWS: [number, number][] = [
  [0.14, 0.32],
  [0.42, 0.6],
  [0.7, 0.88],
];
const LIT = { face: 0, row: 1, col: 1 };

// Points on the two visible faces of the flat mark, in its 48 by 48 box (see the brand script).
type FacePoint = (u: number, v: number) => [number, number];
const leftFace: FacePoint = (u, v) => [5 + 19 * u, 13.5 + 10.5 * u + 21 * v];
const rightFace: FacePoint = (u, v) => [24 + 19 * u, 24 - 10.5 * u + 21 * v];
const flatQuad = (f: FacePoint, [u0, u1]: [number, number], [v0, v1]: [number, number]) =>
  [f(u0, v0), f(u1, v0), f(u1, v1), f(u0, v1)].map(([x, y]) => `${x},${y}`).join(' ');

export function LogoMark({ size = 32, dark = false }: { size?: number; dark?: boolean }) {
  const c = dark
    ? { top: '#A9B9FF', left: '#6D8BFF', right: '#3A5BFF', lit: '#FF7A50' }
    : { top: '#5A76FF', left: '#1F4BFF', right: '#16259A', lit: '#FF6A3D' };
  const windows = (face: FacePoint, opacity: number, lit: boolean) =>
    WINDOW_ROWS.flatMap((row, r) =>
      WINDOW_COLS.map((col, k) => {
        const on = lit && r === LIT.row && k === LIT.col;
        return (
          <Polygon
            key={`${row[0]}-${col[0]}`}
            points={flatQuad(face, col, row)}
            fill={on ? c.lit : '#fff'}
            fillOpacity={on ? 1 : opacity}
          />
        );
      }),
    );
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" accessibilityLabel="Building Desk">
      <Polygon points="24,3 43,13.5 24,24 5,13.5" fill={c.top} />
      <Polygon points="5,13.5 24,24 24,45 5,34.5" fill={c.left} />
      <Polygon points="24,24 43,13.5 43,34.5 24,45" fill={c.right} />
      {windows(leftFace, 0.34, true)}
      {windows(rightFace, 0.22, false)}
    </Svg>
  );
}

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** Where a point on the block lands on screen. */
function project(p: Vec, theta: number, half: number, scale: number) {
  'worklet';
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const x = p[0] * c - p[2] * s;
  const z = p[0] * s + p[2] * c;
  const y = p[1] * COS_T - z * SIN_T;
  return `${(half + x * scale).toFixed(2)} ${(half - y * scale).toFixed(2)}`;
}

/** A point on side face `face` (0 to 3); u runs left to right, v top to bottom. */
function sidePoint(face: number, u: number, v: number): Vec {
  'worklet';
  const phi = (face * Math.PI) / 2;
  const nx = Math.cos(phi);
  const nz = Math.sin(phi);
  // "Right" on a face, seen from outside, is up × normal.
  return [nx + nz * (2 * u - 1), 1 - 2 * v, nz - nx * (2 * u - 1)];
}

/** How much of side face `face` points at the viewer (> 0 means visible). */
function facing(face: number, theta: number) {
  'worklet';
  const phi = (face * Math.PI) / 2;
  return Math.cos(phi) * Math.sin(theta) + Math.sin(phi) * Math.cos(theta);
}

function quad(points: Vec[], theta: number, half: number, scale: number) {
  'worklet';
  return `M${points.map((p) => project(p, theta, half, scale)).join(' L')} Z`;
}

type Spin = { theta: SharedValue<number>; half: number; scale: number };

function Side({ face, spin }: { face: number; spin: Spin }) {
  const { theta, half, scale } = spin;
  const props = useAnimatedProps(() => {
    const t = theta.value;
    const visible = facing(face, t) > 0.001;
    const phi = (face * Math.PI) / 2;
    const nx = Math.cos(phi) * Math.cos(t) - Math.sin(phi) * Math.sin(t);
    const light = Math.max(0, nx * LIGHT[0] + facing(face, t) * LIGHT[1]);
    return {
      d: quad(
        [
          sidePoint(face, 0, 0),
          sidePoint(face, 1, 0),
          sidePoint(face, 1, 1),
          sidePoint(face, 0, 1),
        ],
        t,
        half,
        scale,
      ),
      fill: interpolateColor(light, [0, 1], ['#8FA2FF', '#E4E9FF']),
      opacity: visible ? 1 : 0,
    };
  });
  return (
    <>
      <AnimatedPath animatedProps={props} />
      {WINDOW_ROWS.flatMap((row, r) =>
        WINDOW_COLS.map((col, k) => (
          <Window
            key={`${row[0]}-${col[0]}`}
            face={face}
            row={row}
            col={col}
            lit={face === LIT.face && r === LIT.row && k === LIT.col}
            spin={spin}
          />
        )),
      )}
    </>
  );
}

function Window({
  face,
  row,
  col,
  lit,
  spin,
}: {
  face: number;
  row: [number, number];
  col: [number, number];
  lit: boolean;
  spin: Spin;
}) {
  const { theta, half, scale } = spin;
  const props = useAnimatedProps(() => {
    const t = theta.value;
    const visible = facing(face, t) > 0.001;
    return {
      d: quad(
        [
          sidePoint(face, col[0], row[0]),
          sidePoint(face, col[1], row[0]),
          sidePoint(face, col[1], row[1]),
          sidePoint(face, col[0], row[1]),
        ],
        t,
        half,
        scale,
      ),
      opacity: visible ? (lit ? 1 : 0.28) : 0,
    };
  });
  return <AnimatedPath animatedProps={props} fill={lit ? '#FF6A3D' : '#1535C9'} />;
}

function Top({ spin }: { spin: Spin }) {
  const { theta, half, scale } = spin;
  const props = useAnimatedProps(() => ({
    d: quad(
      [
        [-1, 1, -1],
        [1, 1, -1],
        [1, 1, 1],
        [-1, 1, 1],
      ],
      theta.value,
      half,
      scale,
    ),
  }));
  return <AnimatedPath animatedProps={props} fill="#FFFFFF" />;
}

/**
 * The logo as a slowly turning 3D block, for the sign-in and start-up screens. It is drawn
 * light, like the app icon, so it belongs on the cobalt brand colour. With Reduce Motion on it
 * stands still in the same pose as the flat logo.
 */
export function SpinningLogo({ size = 140 }: { size?: number }) {
  const reduceMotion = useReducedMotion();
  const start = (3 * Math.PI) / 4;
  const theta = useSharedValue(start);
  useEffect(() => {
    if (reduceMotion) return;
    theta.value = withRepeat(
      withTiming(start + 2 * Math.PI, { duration: 9000, easing: Easing.inOut(Easing.cubic) }),
      -1,
    );
    // Back to the logo's pose when unmounted or when Reduce Motion turns on.
    return () => {
      cancelAnimation(theta);
      theta.value = start;
    };
  }, [reduceMotion, theta, start]);
  // The block reaches sqrt(2) sideways and about 1.6 up or down from its centre.
  const spin: Spin = { theta, half: size / 2, scale: size / 2 / 1.62 };
  return (
    <Svg width={size} height={size} accessibilityRole="image" accessibilityLabel="Building Desk">
      <Top spin={spin} />
      {[0, 1, 2, 3].map((face) => (
        <Side key={face} face={face} spin={spin} />
      ))}
    </Svg>
  );
}
