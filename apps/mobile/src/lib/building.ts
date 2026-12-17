/**
 * Geometry for the isometric building on the home screen, in a 340 × 210 drawing. The front
 * wall faces down-left, the side wall down-right, and every window is a point on one of them,
 * so the drawing stays a true box whatever the window grid.
 */
export type Pt = { x: number; y: number };

export const VIEW = { width: 340, height: 210 } as const;

const W = 80; // front wall width along the ground
const D = 54; // side wall depth along the ground
const H = 112; // wall height
const C: Pt = { x: 170, y: 192 }; // the corner nearest the viewer, on the ground
const P0: Pt = { x: C.x - W, y: C.y - W / 2 }; // left end of the front wall
const R: Pt = { x: C.x + D, y: C.y - D / 2 }; // right end of the side wall

export const FLOORS = 5;
export const FRONT_COLUMNS = 4;
export const SIDE_COLUMNS = 3;

const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y });
const up = (h: number): Pt => ({ x: 0, y: -h });

/** A point on a wall: `along` 0 → 1 across it, `height` 0 → 1 from the ground to the roof. */
function onWall(start: Pt, end: Pt, along: number, height: number): Pt {
  return {
    x: start.x + (end.x - start.x) * along,
    y: start.y + (end.y - start.y) * along - H * height,
  };
}

export const toPoints = (pts: Pt[]) =>
  pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

/** Four corners of a patch on a wall, as an SVG points string. */
function patch(start: Pt, end: Pt, a0: number, a1: number, h0: number, h1: number) {
  return toPoints([
    onWall(start, end, a0, h0),
    onWall(start, end, a1, h0),
    onWall(start, end, a1, h1),
    onWall(start, end, a0, h1),
  ]);
}

export const front = toPoints([P0, C, add(C, up(H)), add(P0, up(H))]);
export const side = toPoints([C, R, add(R, up(H)), add(C, up(H))]);
export const roof = toPoints([
  add(P0, up(H)),
  add(C, up(H)),
  add(R, up(H)),
  add(add(P0, { x: R.x - C.x, y: R.y - C.y }), up(H)),
]);
export const door = patch(P0, C, 0.42, 0.58, 0, 0.12);

/** The band of the lift shaft on the side wall, and how high the car can travel in it. */
const SHAFT = { a0: 0.08, a1: 0.2, bottom: 0.04, top: 0.92 };
export const LIFT_CAR = 0.1; // car height as a share of the wall
export const shaft = patch(C, R, SHAFT.a0, SHAFT.a1, SHAFT.bottom, SHAFT.top);
export const LIFT_TRAVEL = { from: SHAFT.bottom + 0.01, to: SHAFT.top - LIFT_CAR - 0.01 };

/** The lift car at a height (0 → 1 of the wall). A worklet, so it can follow an animation. */
export function liftCar(height: number): string {
  'worklet';
  const corner = (along: number, h: number) => {
    const x = C.x + (R.x - C.x) * along;
    const y = C.y + (R.y - C.y) * along - H * h;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  };
  const a0 = SHAFT.a0 + 0.015;
  const a1 = SHAFT.a1 - 0.015;
  // A path rather than polygon points: Reanimated can animate a Path's `d` on the native side.
  return `M${corner(a0, height)} L${corner(a1, height)} L${corner(a1, height + LIFT_CAR)} L${corner(a0, height + LIFT_CAR)} Z`;
}

export type Window = { points: string; lit: boolean; mine: boolean };

// Which windows are lit at night, top floor first. Fixed, so the building looks the same each time.
const LIT_FRONT = ['1011', '0110', '1001', '0111', '1101'];
const LIT_SIDE = ['011', '101', '110', '010', '101'];

/** Window grid for a wall. Floors count from the ground, so floor 3 is the third row up. */
function windows(
  start: Pt,
  end: Pt,
  columns: number,
  lit: string[],
  from: number,
  to: number,
  mine?: { floor: number; column: number },
): Window[] {
  const out: Window[] = [];
  const rowH = 0.84 / FLOORS;
  const colW = (to - from) / columns;
  for (let f = 0; f < FLOORS; f++) {
    const h0 = 0.16 + f * rowH + rowH * 0.18;
    const h1 = h0 + rowH * 0.6;
    for (let col = 0; col < columns; col++) {
      const a0 = from + col * colW + colW * 0.2;
      const a1 = a0 + colW * 0.6;
      const isMine = mine?.floor === f + 1 && mine.column === col;
      out.push({
        points: patch(start, end, a0, a1, h0, h1),
        lit: lit[FLOORS - 1 - f]?.[col] === '1',
        mine: isMine,
      });
    }
  }
  return out;
}

/**
 * Where a flat sits on the front wall, from its label. "3B" is floor 3, second window; "101" is
 * floor 1, first window. The drawing has five floors and four windows a row, so higher numbers
 * wrap round. Null when the label has no number.
 */
export function flatSpot(
  label: string | null | undefined,
): { floor: number; column: number } | null {
  const m = label?.match(/(\d+)\s*([a-z])?/i);
  if (!m?.[1]) return null;
  const n = Number(m[1]);
  const floor = n >= 100 ? Math.floor(n / 100) : n >= 10 ? Math.floor(n / 10) : n;
  if (floor < 1) return null;
  const column = m[2]
    ? (m[2].toUpperCase().charCodeAt(0) - 65) % FRONT_COLUMNS
    : n >= 10
      ? (Math.max(n % 10, 1) - 1) % FRONT_COLUMNS
      : 0;
  return { floor: ((floor - 1) % FLOORS) + 1, column };
}

export function frontWindows(spot: { floor: number; column: number } | null): Window[] {
  return windows(P0, C, FRONT_COLUMNS, LIT_FRONT, 0.04, 0.96, spot ?? undefined);
}

export const sideWindows = windows(C, R, SIDE_COLUMNS, LIT_SIDE, 0.26, 0.96);

/** Night from 7 pm to 6 am, unless the phone is in dark mode, which is always night. */
export function isNight(now: Date, darkMode: boolean): boolean {
  if (darkMode) return true;
  const h = now.getHours();
  return h >= 19 || h < 6;
}
