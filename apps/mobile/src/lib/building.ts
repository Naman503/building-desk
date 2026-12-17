import type { BuildingStyle, RequestStatus } from '@building-desk/shared';

/**
 * Geometry for the isometric building on the home screen, in a 340 × 210 drawing. The front
 * wall faces down-left, the side wall down-right, and every window is a point on one of them,
 * so the drawing stays a true box whatever the building's shape.
 */
export type Pt = { x: number; y: number };

export const VIEW = { width: 340, height: 210 } as const;

/** Where windows sit on a wall, as shares of its width (a) and height (h). */
type Area = { a0: number; a1: number; h0: number; h1: number; gapA: number; gapH: number };

export type Model = {
  style: BuildingStyle;
  /** Front wall width, side wall depth and height, in drawing units. */
  W: number;
  D: number;
  H: number;
  /** The corner nearest the viewer, on the ground. */
  C: Pt;
  floors: number;
  columns: number;
  sideColumns: number;
  front: Area;
  side: Area;
  /** The tower's side is glass, so it has no lift shaft. */
  lift: boolean;
  door: { a0: number; a1: number; h: number };
  roof: 'flat' | 'pitched' | 'antenna';
};

/** One shape per building style: a mid-rise block, a brick low-rise and a glass tower. */
export const MODELS: Record<BuildingStyle, Model> = {
  block: {
    style: 'block',
    W: 80,
    D: 54,
    H: 112,
    C: { x: 170, y: 192 },
    floors: 5,
    columns: 4,
    sideColumns: 3,
    front: { a0: 0.04, a1: 0.96, h0: 0.16, h1: 1, gapA: 0.4, gapH: 0.4 },
    side: { a0: 0.26, a1: 0.96, h0: 0.16, h1: 1, gapA: 0.4, gapH: 0.4 },
    lift: true,
    door: { a0: 0.42, a1: 0.58, h: 0.12 },
    roof: 'flat',
  },
  lowrise: {
    style: 'lowrise',
    W: 108,
    D: 62,
    H: 80,
    C: { x: 176, y: 196 },
    floors: 3,
    columns: 4,
    sideColumns: 3,
    front: { a0: 0.1, a1: 0.9, h0: 0.08, h1: 0.96, gapA: 0.35, gapH: 0.5 },
    side: { a0: 0.28, a1: 0.95, h0: 0.08, h1: 0.96, gapA: 0.35, gapH: 0.5 },
    lift: true,
    door: { a0: 0.42, a1: 0.58, h: 0.16 },
    roof: 'pitched',
  },
  tower: {
    style: 'tower',
    W: 52,
    D: 40,
    H: 140,
    C: { x: 178, y: 204 },
    floors: 10,
    columns: 3,
    sideColumns: 2,
    front: { a0: 0.05, a1: 0.95, h0: 0.06, h1: 0.98, gapA: 0.12, gapH: 0.25 },
    side: { a0: 0.05, a1: 0.95, h0: 0.06, h1: 0.98, gapA: 0.12, gapH: 0.25 },
    lift: false,
    door: { a0: 0.36, a1: 0.64, h: 0.06 },
    roof: 'antenna',
  },
};

export const toPoints = (pts: Pt[]) =>
  pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

const centre = (pts: Pt[]): Pt => ({
  x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
  y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
});

export type Window = {
  points: string;
  centre: Pt;
  top: number;
  /** Bottom-left and bottom-right corners, for a balcony rail. */
  base: [Pt, Pt];
  floor: number;
  lit: boolean;
  mine: boolean;
};

/** Fixed, so the same windows are lit every evening. */
const litAt = (i: number, seed: number) => (i * 37 + seed * 11) % 10 < 6;

/** The lift shaft on the side wall, and how high the car travels in it. */
const SHAFT = { a0: 0.08, a1: 0.2, bottom: 0.04, top: 0.92 };
export const LIFT_CAR = 0.1;
export const LIFT_TRAVEL = { from: SHAFT.bottom + 0.01, to: SHAFT.top - LIFT_CAR - 0.01 };

/** Just the numbers the lift needs, so the animation can read them on the UI thread. */
export type LiftGeometry = { cx: number; cy: number; dx: number; dy: number; H: number };

/** The lift car at a height (0 → 1 of the wall). A worklet, so it can follow an animation. */
export function liftCar(height: number, g: LiftGeometry): string {
  'worklet';
  const corner = (along: number, h: number) =>
    `${(g.cx + g.dx * along).toFixed(1)},${(g.cy + g.dy * along - g.H * h).toFixed(1)}`;
  const a0 = SHAFT.a0 + 0.015;
  const a1 = SHAFT.a1 - 0.015;
  // A path rather than polygon points: Reanimated can animate a Path's `d` on the native side.
  return `M${corner(a0, height)} L${corner(a1, height)} L${corner(a1, height + LIFT_CAR)} L${corner(a0, height + LIFT_CAR)} Z`;
}

export type Shape = ReturnType<typeof buildingShape>;

/** Everything the drawing needs for one building, with the tenant's flat marked. */
export function buildingShape(m: Model, mine: { floor: number; column: number } | null) {
  const { C, W, D, H } = m;
  const P0: Pt = { x: C.x - W, y: C.y - W / 2 };
  const R: Pt = { x: C.x + D, y: C.y - D / 2 };
  const up = (p: Pt, h = H): Pt => ({ x: p.x, y: p.y - h });
  const on = (wall: 'front' | 'side', along: number, h: number): Pt => {
    const [s, e] = wall === 'front' ? [P0, C] : [C, R];
    return { x: s.x + (e.x - s.x) * along, y: s.y + (e.y - s.y) * along - H * h };
  };
  const patch = (wall: 'front' | 'side', a0: number, a1: number, h0: number, h1: number) => [
    on(wall, a0, h0),
    on(wall, a1, h0),
    on(wall, a1, h1),
    on(wall, a0, h1),
  ];
  const Q: Pt = { x: P0.x + R.x - C.x, y: P0.y + R.y - C.y };
  const top = [up(P0), up(C), up(R), up(Q)];

  const grid = (wall: 'front' | 'side', area: Area, columns: number, seed: number) => {
    const out: Window[] = [];
    const cellA = (area.a1 - area.a0) / columns;
    const cellH = (area.h1 - area.h0) / m.floors;
    for (let f = 0; f < m.floors; f++) {
      for (let col = 0; col < columns; col++) {
        const a0 = area.a0 + col * cellA + (cellA * area.gapA) / 2;
        const a1 = area.a0 + (col + 1) * cellA - (cellA * area.gapA) / 2;
        const h0 = area.h0 + f * cellH + (cellH * area.gapH) / 2;
        const h1 = area.h0 + (f + 1) * cellH - (cellH * area.gapH) / 2;
        const pts = patch(wall, a0, a1, h0, h1);
        out.push({
          points: toPoints(pts),
          centre: centre(pts),
          top: Math.min(...pts.map((p) => p.y)),
          base: [pts[0] as Pt, pts[1] as Pt],
          floor: f + 1,
          lit: litAt(out.length + 1, seed),
          mine: wall === 'front' && mine?.floor === f + 1 && mine.column === col,
        });
      }
    }
    return out;
  };

  // A pitched roof: the ridge runs front to back, halfway across, with a chimney on it.
  const ridge = 30;
  const [A, B, Rt, Qt] = top as [Pt, Pt, Pt, Pt];
  const M1 = { x: (A.x + Qt.x) / 2, y: (A.y + Qt.y) / 2 - ridge };
  const M2 = { x: (B.x + Rt.x) / 2, y: (B.y + Rt.y) / 2 - ridge };
  const roofCentre = centre(top);

  return {
    model: m,
    front: toPoints([P0, C, up(C), up(P0)]),
    side: toPoints([C, R, up(R), up(C)]),
    roof: toPoints(top),
    pitched: {
      back: toPoints([M1, M2, Rt, Qt]),
      front: toPoints([A, B, M2, M1]),
      gable: toPoints([B, Rt, M2]),
      eaves: toPoints([A, B, Rt]),
      ridge: { from: M1, to: M2 },
      chimney: { x: M1.x + (M2.x - M1.x) * 0.25, y: M1.y + (M2.y - M1.y) * 0.25 },
    },
    antenna: { from: roofCentre, to: { x: roofCentre.x, y: roofCentre.y - 22 } },
    door: toPoints(patch('front', m.door.a0, m.door.a1, 0, m.door.h)),
    doorStep: on('front', (m.door.a0 + m.door.a1) / 2, 0),
    shaft: m.lift ? toPoints(patch('side', SHAFT.a0, SHAFT.a1, SHAFT.bottom, SHAFT.top)) : null,
    lift: { cx: C.x, cy: C.y, dx: R.x - C.x, dy: R.y - C.y, H } satisfies LiftGeometry,
    frontWindows: grid('front', m.front, m.columns, 7),
    sideWindows: grid('side', m.side, m.sideColumns, 3),
    shadow: { x: C.x + 8, y: C.y - 6, rx: (W + D) * 0.75 },
    trees: [
      { x: P0.x - 14, y: P0.y + 22, r: 11 },
      { x: P0.x - 26, y: P0.y + 28, r: 7 },
      { x: R.x + 22, y: R.y + 20, r: 9 },
    ],
    lamps: [
      { x: P0.x - 40, y: P0.y + 30 },
      { x: R.x + 40, y: R.y + 34 },
    ],
  };
}

/**
 * Where a flat sits on the front wall, from its label. "3B" is floor 3, second window; "101" is
 * floor 1, first window. Higher numbers than the drawing has wrap round. Null when the label has
 * no number.
 */
export function flatSpot(
  label: string | null | undefined,
  m: Pick<Model, 'floors' | 'columns'> = MODELS.block,
): { floor: number; column: number } | null {
  const match = label?.match(/(\d+)\s*([a-z])?/i);
  if (!match?.[1]) return null;
  const n = Number(match[1]);
  const floor = n >= 100 ? Math.floor(n / 100) : n >= 10 ? Math.floor(n / 10) : n;
  if (floor < 1) return null;
  const column = match[2]
    ? (match[2].toUpperCase().charCodeAt(0) - 65) % m.columns
    : n >= 10
      ? (Math.max(n % 10, 1) - 1) % m.columns
      : 0;
  return { floor: ((floor - 1) % m.floors) + 1, column };
}

export type TimeOfDay = 'sunrise' | 'day' | 'dusk' | 'night';

/** By the clock: sunrise 6–8, day until 6 pm, dusk until 8 pm, then night. Dark mode is night. */
export function timeOfDay(now: Date, darkMode: boolean): TimeOfDay {
  if (darkMode) return 'night';
  const h = now.getHours();
  if (h >= 6 && h < 8) return 'sunrise';
  if (h >= 8 && h < 18) return 'day';
  if (h >= 18 && h < 20) return 'dusk';
  return 'night';
}

/** Windows light up at dusk and at night. */
export const isEvening = (t: TimeOfDay) => t === 'dusk' || t === 'night';

export type RepairStage = 'reported' | 'coming' | 'working' | 'fixed';

/** What the picture shows for a request: the same four steps as the progress bar. */
export function repairStage(status: RequestStatus): RepairStage | null {
  switch (status) {
    case 'open':
      return 'reported';
    case 'assigned':
      return 'coming';
    case 'in_progress':
    case 'on_hold':
      return 'working';
    case 'resolved':
    case 'closed':
      return 'fixed';
    default:
      return null;
  }
}
