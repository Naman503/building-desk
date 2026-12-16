import { useRouter } from 'expo-router';
import { Ticket } from 'lucide-react-native';
import { useState } from 'react';
import { ScrollView, useWindowDimensions, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { BrandHero } from '../../components/BrandHero';
import { Button, FormError, T, TextField } from '../../components/ui';
import { ApiError, signIn } from '../../lib/api';

export default function SignInScreen() {
  const router = useRouter();
  const { height } = useWindowDimensions();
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
    <>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={{ paddingBottom: 32 }}
      >
        <BrandHero height={Math.max(300, height * 0.42)}>
          <T v="display" color="#FFFFFF" accessibilityRole="header">
            Building Desk
          </T>
          <T
            color="rgba(255,255,255,0.78)"
            style={{ marginTop: 6, textAlign: 'center', paddingHorizontal: 40 }}
          >
            Report a problem at home and follow it until it is fixed.
          </T>
        </BrandHero>
        <Animated.View
          entering={FadeInDown.duration(420).springify()}
          style={{ padding: 24, gap: 18 }}
        >
          <TextField
            label="Email"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            textContentType="username"
            returnKeyType="next"
            placeholder="you@example.com"
          />
          <TextField
            label="Password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="go"
            onSubmitEditing={submit}
          />
          {error ? <FormError>{error}</FormError> : null}
          <View style={{ gap: 10, marginTop: 4 }}>
            <Button title="Sign in" busy={busy} onPress={submit} />
            <Button
              title="I have an invite code"
              variant="secondary"
              icon={Ticket}
              onPress={() => router.push('/invite')}
            />
          </View>
        </Animated.View>
      </ScrollView>
    </>
  );
}
