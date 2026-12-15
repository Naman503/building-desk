import { acceptInviteBodySchema } from '@building-desk/shared';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { Button, styles } from '../../components/ui';
import { ApiError, acceptInvite } from '../../lib/api';
import { colors } from '../../lib/theme';

type Field = 'code' | 'email' | 'password';

export default function InviteScreen() {
  const [values, setValues] = useState({ code: '', email: '', password: '' });
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const set = (field: Field) => (text: string) => setValues((v) => ({ ...v, [field]: text }));

  async function submit() {
    setFormError(null);
    const parsed = acceptInviteBodySchema.safeParse(values);
    if (!parsed.success) {
      const next: Partial<Record<Field, string>> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as Field;
        next[key] ??= issue.message;
      }
      setErrors(next);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      await acceptInvite(parsed.data.code, parsed.data.email, parsed.data.password);
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors.length > 0) {
        const next: Partial<Record<Field, string>> = {};
        for (const e of err.fieldErrors) next[e.path as Field] ??= e.message;
        setErrors(next);
      } else {
        setFormError(
          err instanceof ApiError && err.code === 'invalid_invite'
            ? 'That code and email do not match an open invite. Check both, or ask your building manager for a new code.'
            : err instanceof Error
              ? err.message
              : 'Could not join. Try again.',
        );
      }
      setBusy(false);
    }
  }

  const field = (
    key: Field,
    label: string,
    props: React.ComponentProps<typeof TextInput>,
    hint?: string,
  ) => (
    <View>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={[styles.input, errors[key] && { borderColor: colors.alarm }]}
        value={values[key]}
        onChangeText={set(key)}
        accessibilityLabel={label}
        {...props}
      />
      {errors[key] ? (
        <Text style={styles.fieldError}>{errors[key]}</Text>
      ) : hint ? (
        <Text style={{ color: colors.muted, fontSize: 13, marginTop: 6 }}>{hint}</Text>
      ) : null}
    </View>
  );

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ padding: 24, gap: 18 }}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={{ fontSize: 17, color: colors.muted, lineHeight: 23 }}>
          Your building manager gave you an 8-character code. Use it with the email they have on
          file, then choose a password.
        </Text>
        {field('code', 'Invite code', {
          autoCapitalize: 'characters',
          autoCorrect: false,
          maxLength: 8,
        })}
        {field('email', 'Email', {
          autoCapitalize: 'none',
          keyboardType: 'email-address',
          autoComplete: 'email',
          textContentType: 'username',
        })}
        {field(
          'password',
          'New password',
          { secureTextEntry: true, autoComplete: 'new-password', textContentType: 'newPassword' },
          'At least 10 characters, with a number or symbol.',
        )}
        {formError ? (
          <Text style={styles.formError} accessibilityRole="alert">
            {formError}
          </Text>
        ) : null}
        <Button title="Join and sign in" busy={busy} onPress={submit} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
