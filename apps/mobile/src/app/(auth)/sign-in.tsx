import { useRouter } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, styles } from '../../components/ui';
import { ApiError, signIn } from '../../lib/api';
import { colors } from '../../lib/theme';

export default function SignInScreen() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!email.trim() || !password) {
      setError('Enter your email and password.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await signIn(email.trim(), password);
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 401
          ? 'That email and password do not match.'
          : err instanceof Error
            ? err.message
            : 'Could not sign in. Try again.',
      );
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={{ padding: 24, paddingTop: 56, gap: 18 }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={{ marginBottom: 12 }}>
            <View
              style={{
                width: 44,
                height: 6,
                borderRadius: 3,
                backgroundColor: colors.safety,
                marginBottom: 20,
              }}
            />
            <Text style={{ fontSize: 32, fontWeight: '700', color: colors.ink }}>
              Building Desk
            </Text>
            <Text style={{ fontSize: 17, color: colors.muted, marginTop: 6, lineHeight: 23 }}>
              Report a problem in your home and follow it until it is fixed.
            </Text>
          </View>
          <View>
            <Text style={styles.label}>Email</Text>
            <TextInput
              style={styles.input}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              textContentType="username"
              accessibilityLabel="Email"
              returnKeyType="next"
            />
          </View>
          <View>
            <Text style={styles.label}>Password</Text>
            <TextInput
              style={styles.input}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoComplete="current-password"
              textContentType="password"
              accessibilityLabel="Password"
              returnKeyType="go"
              onSubmitEditing={submit}
            />
          </View>
          {error ? (
            <Text style={styles.formError} accessibilityRole="alert">
              {error}
            </Text>
          ) : null}
          <Button title="Sign in" busy={busy} onPress={submit} />
          <Button
            title="I have an invite code"
            variant="secondary"
            onPress={() => router.push('/invite')}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
