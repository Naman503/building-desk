import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, Ellipse, Line, RadialGradient, Stop } from 'react-native-svg';
import { SpinningLogo } from './Logo';

const GRID = 28;

/**
 * The cobalt panel with the turning logo, a soft light under it and a faint blueprint grid.
 * Used at the top of the signed-out screens.
 */
export function BrandHero({ height, children }: { height: number; children?: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <LinearGradient
      colors={['#2A3FD0', '#14208A', '#0B0E14']}
      locations={[0, 0.55, 1]}
      start={{ x: 0.2, y: 0 }}
      end={{ x: 0.8, y: 1 }}
      style={{
        height,
        borderBottomLeftRadius: 36,
        borderBottomRightRadius: 36,
        overflow: 'hidden',
        alignItems: 'center',
        justifyContent: 'flex-end',
        paddingTop: insets.top,
        paddingBottom: 28,
      }}
    >
      <Svg
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Defs>
          <RadialGradient id="light" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor="#6D8BFF" stopOpacity="0.55" />
            <Stop offset="1" stopColor="#6D8BFF" stopOpacity="0" />
          </RadialGradient>
        </Defs>
        {Array.from({ length: 16 }, (_, i) => (
          <Line
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed decorative grid lines
            key={`v${i}`}
            x1={i * GRID}
            x2={i * GRID}
            y1={0}
            y2={height}
            stroke="#FFFFFF"
            strokeOpacity={0.05}
          />
        ))}
        {Array.from({ length: Math.ceil(height / GRID) }, (_, i) => (
          <Line
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed decorative grid lines
            key={`h${i}`}
            x1={0}
            x2="100%"
            y1={i * GRID}
            y2={i * GRID}
            stroke="#FFFFFF"
            strokeOpacity={0.05}
          />
        ))}
        <Ellipse
          cx="50%"
          cy={insets.top + (height - insets.top) * 0.4}
          rx={120}
          ry={90}
          fill="url(#light)"
        />
      </Svg>
      <View style={{ flex: 1, justifyContent: 'center' }}>
        <SpinningLogo size={Math.min(150, (height - insets.top) * 0.5)} />
      </View>
      {children}
    </LinearGradient>
  );
}
