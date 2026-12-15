import { type RequestStatus, STATUS_LABELS } from '@building-desk/shared';
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  type PressableProps,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { colors, statusStyle } from '../lib/theme';

export function Button({
  title,
  variant = 'primary',
  busy,
  disabled,
  ...rest
}: PressableProps & {
  title: string;
  variant?: 'primary' | 'secondary' | 'danger';
  busy?: boolean;
}) {
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      disabled={off}
      style={({ pressed }) => [
        styles.button,
        variant === 'primary' && { backgroundColor: off ? '#7FB3B5' : colors.teal },
        variant === 'secondary' && styles.secondary,
        variant === 'danger' && styles.danger,
        pressed && { opacity: 0.85 },
      ]}
      {...rest}
    >
      {busy ? (
        <ActivityIndicator color={variant === 'primary' ? '#fff' : colors.teal} />
      ) : (
        <Text
          style={[
            styles.buttonText,
            variant !== 'primary' && { color: variant === 'danger' ? colors.alarm : colors.ink },
          ]}
        >
          {title}
        </Text>
      )}
    </Pressable>
  );
}

export function StatusPill({ status }: { status: RequestStatus }) {
  const s = statusStyle[status];
  return (
    <View style={[styles.pill, { backgroundColor: s.bg }]}>
      <Text style={[styles.pillText, { color: s.fg }]}>{STATUS_LABELS[status]}</Text>
    </View>
  );
}

export function CenterMessage({
  title,
  body,
  action,
}: {
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <View style={styles.center}>
      <Text style={styles.centerTitle}>{title}</Text>
      {body ? <Text style={styles.centerBody}>{body}</Text> : null}
      {action ? <View style={{ marginTop: 16, alignSelf: 'stretch' }}>{action}</View> : null}
    </View>
  );
}

/** Shown above data kept from earlier when refreshing it failed (usually: offline). */
export function StaleNotice({ onRetry }: { onRetry: () => void }) {
  return (
    <Pressable
      onPress={onRetry}
      accessibilityRole="button"
      accessibilityHint="Tries to load the latest information again"
      style={styles.staleNotice}
    >
      <Text style={styles.staleText}>
        Showing what was loaded earlier. Could not reach Building Desk. Tap to try again.
      </Text>
    </Pressable>
  );
}

export function Loading({ label }: { label: string }) {
  return (
    <View style={styles.center} accessibilityLabel={label}>
      <ActivityIndicator color={colors.teal} />
    </View>
  );
}

export const styles = StyleSheet.create({
  staleNotice: {
    backgroundColor: '#FBF3DC',
    borderColor: '#EBD596',
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
  },
  staleText: { fontSize: 14, color: '#6B5310' },
  button: {
    height: 50,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  secondary: { backgroundColor: colors.panel, borderWidth: 1, borderColor: colors.line },
  danger: { backgroundColor: colors.panel, borderWidth: 1, borderColor: '#E8B4AF' },
  buttonText: { color: '#fff', fontSize: 17, fontWeight: '600' },
  pill: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3, alignSelf: 'flex-start' },
  pillText: { fontSize: 13, fontWeight: '600' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  centerTitle: { fontSize: 17, fontWeight: '600', color: colors.ink, textAlign: 'center' },
  centerBody: {
    marginTop: 6,
    fontSize: 15,
    color: colors.muted,
    textAlign: 'center',
    lineHeight: 21,
  },
  input: {
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 17,
    color: colors.ink,
  },
  label: { fontSize: 15, fontWeight: '600', color: colors.ink, marginBottom: 8 },
  fieldError: { color: colors.alarm, fontSize: 13, marginTop: 6 },
  formError: {
    color: colors.alarm,
    backgroundColor: '#FBEDEC',
    borderRadius: 10,
    padding: 12,
    fontSize: 15,
    overflow: 'hidden',
  },
});
