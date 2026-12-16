import type { Category, RequestStatus, Urgency } from './enums';

/**
 * The Building Desk design tokens, shared by the staff portal (CSS variables) and the tenant
 * app (React Native theme). Two themes: "Daylight" (light) and "Night shift" (dark).
 * Cobalt (`brand`) is the action colour. Ember (`glow`) marks only what is happening right now:
 * the lit window in the logo, the current step of a repair, emergencies.
 */
export const palettes = {
  light: {
    paper: '#F4F2EE',
    panel: '#FFFFFF',
    raise: '#FBFAF8',
    sunken: '#ECE9E3',
    ink: '#121722',
    muted: '#5A6170',
    faint: '#656C7A',
    line: '#E4E0D8',
    brand: '#1F4BFF',
    brandStrong: '#1535C9',
    brandInk: '#FFFFFF',
    brandSoft: '#E7ECFF',
    brandText: '#1A3FD9',
    glow: '#FF6A3D',
    glowSoft: '#FFE9E1',
    glowText: '#B3401C',
    ok: '#1E8E5A',
    okSoft: '#E2F4EA',
    okText: '#16683F',
    hold: '#B07A00',
    holdSoft: '#FBF0D4',
    holdText: '#7A5500',
    alarm: '#E5383B',
    alarmSoft: '#FDE4E4',
    alarmText: '#B4202A',
    scrim: 'rgba(11, 14, 20, 0.5)',
  },
  dark: {
    paper: '#0B0E14',
    panel: '#131824',
    raise: '#1A2030',
    sunken: '#080A0F',
    ink: '#EEF1F7',
    muted: '#A0A8B8',
    faint: '#858EA0',
    line: '#262D3C',
    brand: '#6D8BFF',
    brandStrong: '#8FA6FF',
    brandInk: '#0B0E14',
    brandSoft: '#1B2547',
    brandText: '#9DB1FF',
    glow: '#FF7A50',
    glowSoft: '#3A2017',
    glowText: '#FFA484',
    ok: '#3DD68C',
    okSoft: '#123222',
    okText: '#6BE3A9',
    hold: '#F2C14E',
    holdSoft: '#33280D',
    holdText: '#F5D07F',
    alarm: '#FF5C5F',
    alarmSoft: '#3A1517',
    alarmText: '#FF8F91',
    scrim: 'rgba(0, 0, 0, 0.6)',
  },
} as const;

export type ThemeName = keyof typeof palettes;
export type Palette = { [K in keyof (typeof palettes)['light']]: string };

/** A colour family: solid accent, soft background and readable text on that background. */
export type Tone = 'neutral' | 'brand' | 'glow' | 'ok' | 'hold' | 'alarm';

export function toneColors(p: Palette, tone: Tone) {
  switch (tone) {
    case 'brand':
      return { solid: p.brand, soft: p.brandSoft, text: p.brandText };
    case 'glow':
      return { solid: p.glow, soft: p.glowSoft, text: p.glowText };
    case 'ok':
      return { solid: p.ok, soft: p.okSoft, text: p.okText };
    case 'hold':
      return { solid: p.hold, soft: p.holdSoft, text: p.holdText };
    case 'alarm':
      return { solid: p.alarm, soft: p.alarmSoft, text: p.alarmText };
    default:
      return { solid: p.faint, soft: p.sunken, text: p.muted };
  }
}

export const statusTone: Record<RequestStatus, Tone> = {
  open: 'neutral',
  assigned: 'brand',
  in_progress: 'glow',
  on_hold: 'hold',
  resolved: 'ok',
  closed: 'neutral',
  cancelled: 'neutral',
};

export const urgencyTone: Record<Urgency, Tone> = {
  low: 'neutral',
  medium: 'brand',
  high: 'hold',
  emergency: 'alarm',
};

/** Colour family for each kind of problem, used for its icon tile. */
export const categoryTone: Record<Category, Tone> = {
  plumbing: 'brand',
  electrical: 'hold',
  hvac: 'glow',
  appliance: 'neutral',
  structural: 'brand',
  pest_control: 'ok',
  security: 'neutral',
  common_area: 'ok',
  other: 'neutral',
};

/** The four steps a tenant sees, like a delivery tracker. */
export const TRACKER_STEPS = ['Reported', 'Assigned', 'Being fixed', 'Fixed'] as const;

export type TrackerState = {
  /** Index of the step the request is at. Steps before it are done. */
  current: number;
  /** The current step itself is finished (resolved or closed). */
  complete: boolean;
  /** Work is paused (on hold), so the current step shows as waiting rather than moving. */
  paused: boolean;
  /** The request was withdrawn; the tracker is shown greyed out. */
  cancelled: boolean;
};

export function trackerState(status: RequestStatus): TrackerState {
  const base = { complete: false, paused: false, cancelled: false };
  switch (status) {
    case 'open':
      return { ...base, current: 0 };
    case 'assigned':
      return { ...base, current: 1 };
    case 'in_progress':
      return { ...base, current: 2 };
    case 'on_hold':
      return { ...base, current: 2, paused: true };
    case 'resolved':
      return { ...base, current: 3 };
    case 'closed':
      return { ...base, current: 3, complete: true };
    case 'cancelled':
      return { ...base, current: 0, cancelled: true };
  }
}

export const radii = { xs: 6, sm: 10, md: 14, lg: 20, xl: 26, pill: 999 } as const;
export const space = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32, 10: 40 } as const;

/** Display face for headings and numbers, body face for reading, mono for references. */
export const fonts = {
  display: 'Bricolage Grotesque',
  body: 'Geist',
  mono: 'Geist Mono',
} as const;

/** Springs and durations. Everything falls back to a plain fade with Reduce Motion. */
export const motion = {
  spring: { damping: 18, stiffness: 220, mass: 0.9 },
  springSoft: { damping: 22, stiffness: 140, mass: 1 },
  fast: 160,
  base: 240,
  slow: 420,
  cssEase: 'cubic-bezier(0.3, 1.3, 0.5, 1)',
} as const;

/** WCAG relative luminance of a #RRGGBB colour. */
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (r as number) + 0.7152 * (g as number) + 0.0722 * (b as number);
}

/** WCAG contrast ratio between two #RRGGBB colours (1 to 21). */
export function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
