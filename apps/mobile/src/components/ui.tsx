import {
  type Palette,
  type RequestStatus,
  STATUS_LABELS,
  statusTone,
  type Tone,
  URGENCY_LABELS,
  type Urgency,
  urgencyTone,
} from '@building-desk/shared';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { TriangleAlert, WifiOff } from 'lucide-react-native';
import { type ReactNode, type Ref, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  type PressableProps,
  type StyleProp,
  Text,
  TextInput,
  type TextInputInstance,
  type TextInputProps,
  type TextProps,
  View,
  type ViewStyle,
} from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { brandGradient, elevation, type Theme, type as typeStyles, useTheme } from '../lib/theme';
import type { IconComponent } from './icons';

const SPRING = { damping: 18, stiffness: 320, mass: 0.7 };
const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** Text in one of the type styles, in a theme colour (`muted`) or any colour. */
export function T({
  v = 'body',
  color = 'ink',
  style,
  ...rest
}: TextProps & { v?: keyof typeof typeStyles; color?: keyof Palette | (string & {}) }) {
  const { c } = useTheme();
  return (
    <Text style={[typeStyles[v], { color: c[color as keyof Palette] ?? color }, style]} {...rest} />
  );
}

/**
 * A Pressable that sinks a little under the finger and springs back. With Reduce Motion it
 * only dims, which still shows the press.
 */
export function PressableScale({
  style,
  children,
  scaleTo = 0.97,
  haptic = false,
  onPressIn,
  onPressOut,
  onPress,
  ...rest
}: Omit<PressableProps, 'style' | 'children'> & {
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
  scaleTo?: number;
  haptic?: boolean;
}) {
  const pressed = useSharedValue(0);
  const reduceMotion = useReducedMotion();
  const animated = useAnimatedStyle(() => ({
    transform: [{ scale: reduceMotion ? 1 : interpolate(pressed.value, [0, 1], [1, scaleTo]) }],
    opacity: reduceMotion ? interpolate(pressed.value, [0, 1], [1, 0.7]) : 1,
  }));
  return (
    <AnimatedPressable
      onPressIn={(e) => {
        pressed.value = withSpring(1, SPRING);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        pressed.value = withSpring(0, SPRING);
        onPressOut?.(e);
      }}
      onPress={(e) => {
        if (haptic) void Haptics.selectionAsync();
        onPress?.(e);
      }}
      style={[style, animated]}
      {...rest}
    >
      {children}
    </AnimatedPressable>
  );
}

/** primary: the one main action (cobalt gradient). secondary: a second choice. danger: discard. */
type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'quiet';

function buttonColors({ c }: Theme, variant: ButtonVariant) {
  switch (variant) {
    case 'primary':
      return { bg: c.brand, fg: c.brandInk, border: c.brand };
    case 'secondary':
      return { bg: c.panel, fg: c.ink, border: c.line };
    case 'danger':
      return { bg: c.alarmSoft, fg: c.alarmText, border: c.alarmSoft };
    case 'quiet':
      return { bg: 'transparent', fg: c.brandText, border: 'transparent' };
  }
}

export function Button({
  title,
  variant = 'primary',
  icon: Icon,
  busy,
  disabled,
  compact,
  style,
  ...rest
}: Omit<PressableProps, 'style' | 'children'> & {
  title: string;
  variant?: ButtonVariant;
  icon?: IconComponent;
  busy?: boolean;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const col = buttonColors(theme, variant);
  const off = !!(disabled || busy);
  const radius = compact ? 13 : 17;
  const primary = variant === 'primary';
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: off, busy: !!busy }}
      disabled={off}
      haptic={primary}
      style={[
        {
          height: compact ? 42 : 54,
          borderRadius: radius,
          paddingHorizontal: compact ? 14 : 20,
          backgroundColor: col.bg,
          borderWidth: 1,
          borderColor: col.border,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          opacity: disabled && !busy ? 0.45 : 1,
        },
        primary && !theme.dark && !off
          ? {
              shadowColor: col.bg,
              shadowOpacity: 0.28,
              shadowRadius: 14,
              shadowOffset: { width: 0, height: 8 },
            }
          : null,
        style,
      ]}
      {...rest}
    >
      {primary ? (
        <LinearGradient
          colors={brandGradient(theme)}
          start={{ x: 0, y: 0 }}
          end={{ x: 0, y: 1 }}
          style={{
            position: 'absolute',
            top: -1,
            left: -1,
            right: -1,
            bottom: -1,
            borderRadius: radius,
          }}
        />
      ) : null}
      {busy ? (
        <ActivityIndicator color={col.fg} />
      ) : (
        <>
          {Icon ? <Icon size={compact ? 17 : 19} color={col.fg} strokeWidth={2.2} /> : null}
          <T v={compact ? 'label' : 'bodyStrong'} color={col.fg}>
            {title}
          </T>
        </>
      )}
    </PressableScale>
  );
}

/** A small rounded label in a colour family, with a dot so colour is never the only signal. */
export function Badge({ label, tone }: { label: string; tone: Tone }) {
  const t = useTheme().tone(tone);
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        alignSelf: 'flex-start',
        backgroundColor: t.soft,
        borderRadius: 999,
        paddingHorizontal: 10,
        paddingVertical: 4,
      }}
    >
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: t.solid }} />
      <T v="caption" color={t.text}>
        {label}
      </T>
    </View>
  );
}

export function StatusBadge({ status }: { status: RequestStatus }) {
  return <Badge label={STATUS_LABELS[status]} tone={statusTone[status]} />;
}

export function UrgencyBadge({ urgency }: { urgency: Urgency }) {
  return <Badge label={URGENCY_LABELS[urgency]} tone={urgencyTone[urgency]} />;
}

/** A rounded square holding an icon, tinted with a colour family. */
export function IconTile({
  icon: Icon,
  tone = 'brand',
  size = 44,
}: {
  icon: IconComponent;
  tone?: Tone;
  size?: number;
}) {
  const t = useTheme().tone(tone);
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.32,
        backgroundColor: t.soft,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Icon size={size * 0.48} color={t.text} strokeWidth={2} />
    </View>
  );
}

export function Card({ style, children }: { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const theme = useTheme();
  return (
    <View
      style={[
        { backgroundColor: theme.c.panel, borderRadius: 22, padding: 18 },
        elevation(theme),
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** A small toggle pill: a tap-to-add phrase, a room, a time of day. */
export function Chip({
  label,
  selected,
  onPress,
  icon: Icon,
  disabled,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  icon?: IconComponent;
  disabled?: boolean;
}) {
  const { c } = useTheme();
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      haptic
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked: selected, disabled }}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        minHeight: 40,
        paddingHorizontal: 14,
        borderRadius: 999,
        borderWidth: selected ? 1.5 : 1,
        borderColor: selected ? c.brand : c.line,
        backgroundColor: selected ? c.brandSoft : c.panel,
      }}
    >
      {Icon ? <Icon size={18} color={selected ? c.brandText : c.muted} /> : null}
      <T v="label" color={selected ? c.brandText : 'ink'}>
        {label}
      </T>
    </PressableScale>
  );
}

/** A full-area message: empty lists, errors, not found. */
export function CenterMessage({
  icon,
  tone = 'neutral',
  title,
  body,
  action,
}: {
  icon?: IconComponent;
  tone?: Tone;
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 10 }}>
      {icon ? (
        <View style={{ marginBottom: 6 }}>
          <IconTile icon={icon} tone={tone} size={64} />
        </View>
      ) : null}
      <T v="heading" style={{ textAlign: 'center' }} accessibilityRole="header">
        {title}
      </T>
      {body ? (
        <T color="muted" style={{ textAlign: 'center', maxWidth: 320 }}>
          {body}
        </T>
      ) : null}
      {action ? <View style={{ marginTop: 10, alignSelf: 'stretch' }}>{action}</View> : null}
    </View>
  );
}

/** Shown above data kept from earlier when refreshing it failed (usually: offline). */
export function StaleNotice({ onRetry }: { onRetry: () => void }) {
  const t = useTheme().tone('hold');
  return (
    <PressableScale
      onPress={onRetry}
      accessibilityRole="button"
      accessibilityHint="Tries to load the latest information again"
      style={{
        flexDirection: 'row',
        gap: 10,
        alignItems: 'center',
        backgroundColor: t.soft,
        borderRadius: 16,
        padding: 14,
      }}
    >
      <WifiOff size={18} color={t.text} />
      <T v="small" color={t.text} style={{ flex: 1 }}>
        Showing what was loaded earlier. Tap to try again.
      </T>
    </PressableScale>
  );
}

export function FormError({ children }: { children: ReactNode }) {
  const t = useTheme().tone('alarm');
  return (
    <View
      accessibilityRole="alert"
      style={{
        flexDirection: 'row',
        gap: 10,
        backgroundColor: t.soft,
        borderRadius: 16,
        padding: 14,
      }}
    >
      <TriangleAlert size={18} color={t.text} style={{ marginTop: 1 }} />
      <T v="small" color={t.text} style={{ flex: 1 }}>
        {children}
      </T>
    </View>
  );
}

export function Loading({ label }: { label: string }) {
  const { c } = useTheme();
  return (
    <View
      style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}
      accessibilityLabel={label}
    >
      <ActivityIndicator color={c.brand} />
    </View>
  );
}

/**
 * A block that gently pulses while content loads, in the shape of what is coming, so nothing
 * jumps when it arrives. Still with Reduce Motion.
 */
export function Skeleton({ style }: { style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  const reduceMotion = useReducedMotion();
  const pulse = useSharedValue(0);
  useEffect(() => {
    if (reduceMotion) return;
    pulse.value = withRepeat(
      withTiming(1, { duration: 900, easing: Easing.inOut(Easing.quad) }),
      -1,
      true,
    );
    // Stop and rest when unmounted or when Reduce Motion turns on.
    return () => {
      cancelAnimation(pulse);
      pulse.value = 0;
    };
  }, [pulse, reduceMotion]);
  const animated = useAnimatedStyle(() => ({
    opacity: interpolate(pulse.value, [0, 1], [1, 0.45]),
  }));
  return (
    <Animated.View
      style={[{ backgroundColor: c.sunken, borderRadius: 10, height: 14 }, style, animated]}
    />
  );
}

export function TextField({
  label,
  error,
  hint,
  style,
  multiline,
  onFocus,
  onBlur,
  inputRef,
  footer,
  ...rest
}: TextInputProps & {
  label: string;
  error?: string;
  hint?: string;
  inputRef?: Ref<TextInputInstance>;
  /** Shown inside the field's box, under the text: a counter or a small action. */
  footer?: ReactNode;
}) {
  const theme = useTheme();
  const { c } = theme;
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 8 }}>
      <T v="label">{label}</T>
      <View
        style={{
          borderRadius: 18,
          borderWidth: focused || error ? 1.5 : 1,
          borderColor: error ? c.alarm : focused ? c.brand : c.line,
          backgroundColor: c.panel,
          // A soft ring around the focused field, like the portal's.
          shadowColor: c.brand,
          shadowOpacity: focused && !theme.dark ? 0.2 : 0,
          shadowRadius: 8,
          shadowOffset: { width: 0, height: 0 },
        }}
      >
        <TextInput
          ref={inputRef}
          placeholderTextColor={c.faint}
          selectionColor={c.brand}
          keyboardAppearance={theme.dark ? 'dark' : 'light'}
          accessibilityLabel={label}
          multiline={multiline}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          style={[
            typeStyles.body,
            {
              color: c.ink,
              paddingHorizontal: 16,
              paddingVertical: 14,
              minHeight: multiline ? 112 : undefined,
              textAlignVertical: multiline ? 'top' : 'center',
            },
            style,
          ]}
          {...rest}
        />
        {footer ? <View style={{ paddingHorizontal: 12, paddingBottom: 12 }}>{footer}</View> : null}
      </View>
      {error ? (
        <T v="small" color={theme.tone('alarm').text}>
          {error}
        </T>
      ) : hint ? (
        <T v="small" color="muted">
          {hint}
        </T>
      ) : null}
    </View>
  );
}

/** Two or more options with a highlight that slides to the selected one. */
export function Segmented<K extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly { key: K; label: string }[];
  value: K;
  onChange: (key: K) => void;
}) {
  const theme = useTheme();
  const [width, setWidth] = useState(0);
  const index = Math.max(
    0,
    options.findIndex((o) => o.key === value),
  );
  const segment = width > 0 ? (width - 8) / options.length : 0;
  const slider = useAnimatedStyle(() => ({
    transform: [{ translateX: withSpring(index * segment, SPRING) }],
  }));
  return (
    <View
      accessibilityRole="tablist"
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{
        flexDirection: 'row',
        padding: 4,
        borderRadius: 16,
        backgroundColor: theme.c.sunken,
      }}
    >
      {segment > 0 ? (
        <Animated.View
          style={[
            {
              position: 'absolute',
              top: 4,
              bottom: 4,
              left: 4,
              width: segment,
              borderRadius: 12,
              backgroundColor: theme.c.panel,
            },
            elevation(theme),
            slider,
          ]}
        />
      ) : null}
      {options.map((o) => (
        <Pressable
          key={o.key}
          onPress={() => {
            if (o.key !== value) void Haptics.selectionAsync();
            onChange(o.key);
          }}
          accessibilityRole="tab"
          accessibilityState={{ selected: o.key === value }}
          style={{ flex: 1, paddingVertical: 9, alignItems: 'center' }}
        >
          <T v="label" color={o.key === value ? 'ink' : 'muted'}>
            {o.label}
          </T>
        </Pressable>
      ))}
    </View>
  );
}

export function SectionTitle({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <T v="heading" accessibilityRole="header">
        {title}
      </T>
      {right}
    </View>
  );
}

/** Initials in a coloured circle, for people. */
export function Avatar({
  name,
  size = 36,
  tone = 'glow',
}: {
  name: string;
  size?: number;
  tone?: Tone;
}) {
  const t = useTheme().tone(tone);
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: t.soft,
        alignItems: 'center',
        justifyContent: 'center',
      }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <T v="label" color={t.text} style={{ fontSize: size * 0.38, lineHeight: size * 0.5 }}>
        {initials}
      </T>
    </View>
  );
}
