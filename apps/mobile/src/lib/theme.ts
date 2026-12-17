import {
  type Palette,
  palettes,
  type RequestStatus,
  type Tone,
  toneColors,
} from '@building-desk/shared';
import {
  BricolageGrotesque_700Bold,
  BricolageGrotesque_800ExtraBold,
} from '@expo-google-fonts/bricolage-grotesque';
import {
  Geist_400Regular,
  Geist_500Medium,
  Geist_600SemiBold,
  Geist_700Bold,
} from '@expo-google-fonts/geist';
import { GeistMono_500Medium } from '@expo-google-fonts/geist-mono';
import { DarkTheme, DefaultTheme } from 'expo-router';
import { useColorScheme } from 'react-native';

/** Font files loaded at start-up. Each weight is its own family, so never set fontWeight. */
export const fontFiles = {
  BricolageGrotesque_700Bold,
  BricolageGrotesque_800ExtraBold,
  Geist_400Regular,
  Geist_500Medium,
  Geist_600SemiBold,
  Geist_700Bold,
  GeistMono_500Medium,
};

export const font = {
  display: 'BricolageGrotesque_800ExtraBold',
  heading: 'BricolageGrotesque_700Bold',
  body: 'Geist_400Regular',
  medium: 'Geist_500Medium',
  semibold: 'Geist_600SemiBold',
  bold: 'Geist_700Bold',
  mono: 'GeistMono_500Medium',
} as const;

/** Text styles. Sizes follow the iOS defaults, so Dynamic Type scales them evenly. */
export const type = {
  display: { fontFamily: font.display, fontSize: 32, lineHeight: 37, letterSpacing: -0.6 },
  title: { fontFamily: font.heading, fontSize: 24, lineHeight: 29, letterSpacing: -0.4 },
  heading: { fontFamily: font.heading, fontSize: 19, lineHeight: 24, letterSpacing: -0.2 },
  body: { fontFamily: font.body, fontSize: 16, lineHeight: 23 },
  bodyStrong: { fontFamily: font.semibold, fontSize: 16, lineHeight: 22 },
  label: { fontFamily: font.semibold, fontSize: 14, lineHeight: 19 },
  small: { fontFamily: font.body, fontSize: 14, lineHeight: 19 },
  caption: { fontFamily: font.medium, fontSize: 12, lineHeight: 16 },
  mono: { fontFamily: font.mono, fontSize: 12, lineHeight: 16, letterSpacing: 0.4 },
} as const;

export type Theme = {
  dark: boolean;
  c: Palette;
  tone: (t: Tone) => ReturnType<typeof toneColors>;
};

const themes: Record<'light' | 'dark', Theme> = {
  light: { dark: false, c: palettes.light, tone: (t) => toneColors(palettes.light, t) },
  dark: { dark: true, c: palettes.dark, tone: (t) => toneColors(palettes.dark, t) },
};

/** "Daylight" or "Night shift", following the phone's appearance setting. */
export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? themes.dark : themes.light;
}

/** The same colours for the native headers and screen backgrounds. */
export function navigationTheme(t: Theme) {
  const base = t.dark ? DarkTheme : DefaultTheme;
  return {
    ...base,
    colors: {
      ...base.colors,
      primary: t.c.brand,
      background: t.c.paper,
      card: t.c.paper,
      text: t.c.ink,
      border: t.c.line,
      notification: t.c.glow,
    },
  };
}

/** The main button's fill: a little lighter at the top, so it reads as raised. */
export function brandGradient(t: Theme): [string, string] {
  return t.dark ? ['#8AA2FF', t.c.brand] : ['#3D64FF', t.c.brand];
}

/** Shadow for raised cards. Soft in daylight; in the dark theme a border does the work. */
export function elevation(t: Theme, level: 1 | 2 = 1) {
  if (t.dark) return { borderWidth: 1, borderColor: t.c.line };
  return {
    shadowColor: '#121722',
    shadowOpacity: level === 1 ? 0.07 : 0.16,
    shadowRadius: level === 1 ? 12 : 24,
    shadowOffset: { width: 0, height: level === 1 ? 4 : 12 },
    elevation: level === 1 ? 2 : 6,
  };
}

/** Plain-language status for tenants: where it is and what happens next. */
export const tenantStatusText: Record<RequestStatus, string> = {
  open: 'Received. The building team will assign a technician.',
  assigned: 'A technician has been assigned and will be in touch.',
  in_progress: 'Work is under way.',
  on_hold: 'Paused for now, often while a part is ordered. The team will update you.',
  resolved: 'Marked as fixed. Close it if all is well, or reopen it if not.',
  closed: 'Fixed and closed.',
  cancelled: 'You cancelled this request.',
};
