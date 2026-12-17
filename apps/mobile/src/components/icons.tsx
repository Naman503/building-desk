import type { Category } from '@building-desk/shared';
import { type ComponentType, memo } from 'react';
import Svg, { Circle, Ellipse, G, Path, Rect } from 'react-native-svg';

/** Any icon the app draws: our own set below, or a lucide icon. */
export type IconComponent = ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;

type Part =
  | { kind: 'path'; d: string; filled?: boolean }
  | {
      kind: 'rect';
      x: number;
      y: number;
      width: number;
      height: number;
      rx: number;
      filled?: boolean;
    }
  | { kind: 'circle'; cx: number; cy: number; r: number; filled?: boolean }
  | { kind: 'ellipse'; cx: number; cy: number; rx: number; ry: number; filled?: boolean };

/**
 * Building Desk's own icons, drawn on a 24 grid: a rounded line plus a soft tint of the same
 * colour on the main shape. The design canvas ("Custom icons") draws from the same paths.
 */
const PARTS = {
  plumbing: [
    {
      kind: 'path',
      d: 'M3 7.5h9a4 4 0 0 1 4 4V13h-3.2v-1.2a1.3 1.3 0 0 0-1.3-1.3H3z',
      filled: true,
    },
    { kind: 'path', d: 'M8 7.5V4.5M5.5 4.5h5' },
    {
      kind: 'path',
      d: 'M14.4 15.6s-2.1 2.4-2.1 3.8a2.1 2.1 0 0 0 4.2 0c0-1.4-2.1-3.8-2.1-3.8z',
      filled: true,
    },
  ],
  electrical: [{ kind: 'path', d: 'M13.5 2.5 5 13.5h6.2l-1.2 8 8.5-11h-6.2z', filled: true }],
  heating: [
    { kind: 'rect', x: 3, y: 8, width: 18, height: 11, rx: 2.5, filled: true },
    { kind: 'path', d: 'M7.5 10.5v6M12 10.5v6M16.5 10.5v6M6 19v2M18 19v2' },
    { kind: 'path', d: 'M8 2.8c.9.8.9 1.6 0 2.4M12 2.8c.9.8.9 1.6 0 2.4M16 2.8c.9.8.9 1.6 0 2.4' },
  ],
  appliance: [
    { kind: 'rect', x: 4, y: 2.5, width: 16, height: 19, rx: 3 },
    { kind: 'circle', cx: 12, cy: 13.5, r: 4.6, filled: true },
    { kind: 'path', d: 'M4 7h16M7 4.8h.01M9.5 4.8h.01' },
  ],
  walls: [
    { kind: 'rect', x: 4.5, y: 3, width: 15, height: 17, rx: 1.5, filled: true },
    { kind: 'path', d: 'M12 3v17M4.5 11.5h15M2.5 20.5h19' },
  ],
  pest: [
    { kind: 'ellipse', cx: 12, cy: 14.5, rx: 4.8, ry: 6, filled: true },
    { kind: 'circle', cx: 12, cy: 6.4, r: 2.4 },
    {
      kind: 'path',
      d: 'M12 9.5v11M7.4 11.5 4 9.5M7.2 15H3.5M7.8 18.5 5 21M16.6 11.5 20 9.5M16.8 15h3.7M16.2 18.5 19 21',
    },
  ],
  locks: [
    { kind: 'rect', x: 4.5, y: 10.5, width: 15, height: 11, rx: 2.5, filled: true },
    { kind: 'path', d: 'M8 10.5V7.5a4 4 0 0 1 8 0v3M12 14.5v3' },
  ],
  commonArea: [
    { kind: 'rect', x: 5, y: 3, width: 14, height: 18, rx: 1.5, filled: true },
    {
      kind: 'path',
      d: 'M8.5 7h1.5M14 7h1.5M8.5 11h1.5M14 11h1.5M8.5 15h1.5M14 15h1.5M10.5 21v-3.5h3V21M3 21h18',
    },
  ],
  other: [
    {
      kind: 'path',
      d: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z',
      filled: true,
    },
  ],
  reported: [
    { kind: 'path', d: 'm21.5 2.5-6.8 19-3.9-8.8-8.8-3.9z', filled: true },
    { kind: 'path', d: 'M21.5 2.5 10.8 13.2' },
  ],
  technician: [
    { kind: 'path', d: 'M4.5 15a7.5 7.5 0 0 1 15 0z', filled: true },
    { kind: 'path', d: 'M2.5 15h19M10.2 8.1V6.2h3.6v1.9M8 18.5a4.2 4.2 0 0 0 8 0' },
  ],
  working: [
    {
      kind: 'path',
      d: 'M20.94 10.94 L20.94 13.06 L18.35 13.79 L17.76 15.22 L19.07 17.57 L17.57 19.07 L15.22 17.76 L13.79 18.35 L13.06 20.94 L10.94 20.94 L10.21 18.35 L8.78 17.76 L6.43 19.07 L4.93 17.57 L6.24 15.22 L5.65 13.79 L3.06 13.06 L3.06 10.94 L5.65 10.21 L6.24 8.78 L4.93 6.43 L6.43 4.93 L8.78 6.24 L10.21 5.65 L10.94 3.06 L13.06 3.06 L13.79 5.65 L15.22 6.24 L17.57 4.93 L19.07 6.43 L17.76 8.78 L18.35 10.21Z',
      filled: true,
    },
    { kind: 'circle', cx: 12, cy: 12, r: 2.6 },
  ],
  fixed: [
    {
      kind: 'path',
      d: 'M12 21.5s7.5-3.6 7.5-9.4V5.3L12 2.5 4.5 5.3v6.8c0 5.8 7.5 9.4 7.5 9.4z',
      filled: true,
    },
    { kind: 'path', d: 'm8.8 12 2.2 2.2 4.4-4.4' },
  ],
  kitchen: [
    { kind: 'path', d: 'M4.5 10.5h15v5.5a4 4 0 0 1-4 4h-7a4 4 0 0 1-4-4z', filled: true },
    {
      kind: 'path',
      d: 'M3 10.5h18M10 7.5h4M2 13h2.5M19.5 13H22M9 2.8c.8.7.8 1.5 0 2.2M15 2.8c.8.7.8 1.5 0 2.2',
    },
  ],
  bathroom: [
    { kind: 'path', d: 'M3 12h18v2.5a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5z', filled: true },
    { kind: 'path', d: 'M6 12V5.5a2 2 0 0 1 3.8-.8M7.5 19.5 6.5 21.5M16.5 19.5l1 2' },
  ],
  bedroom: [
    { kind: 'rect', x: 10.5, y: 10, width: 10.5, height: 4, rx: 1, filled: true },
    { kind: 'rect', x: 5, y: 9.5, width: 4.5, height: 3.5, rx: 1, filled: true },
    { kind: 'path', d: 'M3 5.5V19M3 14h18v5M21 14v-2' },
  ],
  living: [
    { kind: 'path', d: 'M3 12.5a2 2 0 0 1 4 0V14h10v-1.5a2 2 0 0 1 4 0V18H3z', filled: true },
    { kind: 'path', d: 'M5 10.5V8.5a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v2M5.5 18v2M18.5 18v2' },
  ],
  hallway: [
    { kind: 'rect', x: 6.5, y: 3, width: 11, height: 18, rx: 1.2, filled: true },
    { kind: 'path', d: 'M14.5 12h.01M3 21h18' },
  ],
  balcony: [
    {
      kind: 'path',
      d: 'M12 9.5c0-3 2-5 5-5 0 3-2 5-5 5zM12 9.5c0-2.4-1.6-4.2-4.2-4.2 0 2.4 1.6 4.2 4.2 4.2z',
      filled: true,
    },
    { kind: 'path', d: 'M12 9.5V13M3 13h18M3 20.5h18M6 13v7.5M10 13v7.5M14 13v7.5M18 13v7.5' },
  ],
  camera: [
    {
      kind: 'path',
      d: 'M14.5 4h-5L7.5 6.5H4.5a2 2 0 0 0-2 2V18a2 2 0 0 0 2 2h15a2 2 0 0 0 2-2V8.5a2 2 0 0 0-2-2h-3z',
      filled: true,
    },
    { kind: 'circle', cx: 12, cy: 13, r: 3.4 },
  ],
  gallery: [
    { kind: 'rect', x: 3, y: 3.5, width: 18, height: 17, rx: 2.5, filled: true },
    { kind: 'circle', cx: 9, cy: 9.5, r: 1.8 },
    { kind: 'path', d: 'm21 15.5-4.2-4.2a1.6 1.6 0 0 0-2.3 0L5 20.5' },
  ],
  mic: [
    { kind: 'rect', x: 9, y: 2.5, width: 6, height: 12, rx: 3, filled: true },
    { kind: 'path', d: 'M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3.5M9 21.5h6' },
  ],
  hidden: [
    {
      kind: 'path',
      d: 'M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z',
      filled: true,
    },
    { kind: 'circle', cx: 12, cy: 12, r: 2.8 },
    { kind: 'path', d: 'M4 20 20 4' },
  ],
  clock: [
    { kind: 'circle', cx: 12, cy: 12, r: 9, filled: true },
    { kind: 'path', d: 'M12 7v5l3 2' },
  ],
  key: [
    { kind: 'circle', cx: 7.5, cy: 15.5, r: 4, filled: true },
    { kind: 'path', d: 'M10.4 12.6 19 4M15.5 7.5l2.5 2.5' },
  ],
} satisfies Record<string, Part[]>;

export type DrawnIconName = keyof typeof PARTS;

/** How strong the tint inside a filled shape is, relative to the line colour. */
const TINT = 0.16;

/** Called once per icon when this module loads, never during render. */
function drawn(parts: Part[]): IconComponent {
  // biome-ignore lint/correctness/noComponentHookFactories: built once at module load, not per render
  return memo(function DrawnIcon({ size = 24, color = '#121722', strokeWidth = 1.8 }) {
    return (
      <Svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {partsOf(parts, color, null)}
      </Svg>
    );
  });
}

function partsOf(parts: Part[], color: string, tint: string | null) {
  return parts.map(({ kind, filled, ...shape }, i) => {
    const fill = filled
      ? tint
        ? { fill: tint }
        : { fill: color, fillOpacity: TINT }
      : { fill: 'none' };
    const key = `${kind}-${i}`;
    if (kind === 'path') return <Path key={key} {...(shape as { d: string })} {...fill} />;
    if (kind === 'rect') return <Rect key={key} {...shape} {...fill} />;
    if (kind === 'circle') return <Circle key={key} {...shape} {...fill} />;
    return <Ellipse key={key} {...shape} {...fill} />;
  });
}

/** An icon placed inside a larger SVG drawing, its 24 grid scaled to `size` at (x, y). */
export function IconGlyph({
  name,
  x,
  y,
  size,
  color,
  tint,
  strokeWidth = 2.2,
}: {
  name: DrawnIconName;
  x: number;
  y: number;
  size: number;
  color: string;
  tint?: string;
  strokeWidth?: number;
}) {
  return (
    <G
      transform={`translate(${x} ${y}) scale(${size / 24})`}
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {partsOf(PARTS[name], color, tint ?? null)}
    </G>
  );
}

export const icons = Object.fromEntries(
  Object.entries(PARTS).map(([name, parts]) => [name, drawn(parts)]),
) as Record<DrawnIconName, IconComponent>;

/** One icon per kind of problem. */
export const categoryIcon: Record<Category, IconComponent> = {
  plumbing: icons.plumbing,
  electrical: icons.electrical,
  hvac: icons.heating,
  appliance: icons.appliance,
  structural: icons.walls,
  pest_control: icons.pest,
  security: icons.locks,
  common_area: icons.commonArea,
  other: icons.other,
};
