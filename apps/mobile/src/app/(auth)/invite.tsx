import { acceptInviteBodySchema } from '@building-desk/shared';
import { Ticket } from 'lucide-react-native';
import { type ComponentProps, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Button, FormError, IconTile, T, TextField } from '../../components/ui';
import { ApiError, acceptInvite } from '../../lib/api';
import { font } from '../../lib/theme';

type Field = 'code' | 'email' | 'password';

export default function InviteScreen() {
  const [values, setValues] = useState({ code: '', email: '', password: '' });
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
    props: Omit<ComponentProps<typeof TextField>, 'label'>,
  ) => (
    <TextField
      {...props}
      label={label}
      value={values[key]}
      onChangeText={(text) => setValues((v) => ({ ...v, [key]: text }))}
      error={errors[key]}
    />
  );

  return (
    <>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ padding: 24, gap: 18 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
          <IconTile icon={Ticket} tone="glow" size={52} />
          <T color="muted" style={{ flex: 1 }}>
            Your building manager gave you an 8-character code. Use it with the email they have on
            file, then choose a password.
          </T>
        </View>
        {field('code', 'Invite code', {
          autoCapitalize: 'characters',
          autoCorrect: false,
          maxLength: 8,
          placeholder: 'ABCD2345',
          style: { fontFamily: font.mono, fontSize: 20, letterSpacing: 4 },
        })}
        {field('email', 'Email', {
          autoCapitalize: 'none',
          keyboardType: 'email-address',
          autoComplete: 'email',
          textContentType: 'username',
        })}
        {field('password', 'New password', {
          secureTextEntry: true,
          autoComplete: 'new-password',
          textContentType: 'newPassword',
          hint: 'At least 10 characters, with a number or symbol.',
        })}
        {formError ? <FormError>{formError}</FormError> : null}
        <Button title="Join and sign in" busy={busy} onPress={submit} />
      </ScrollView>
    </>
  );
}
