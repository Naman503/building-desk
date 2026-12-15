import { Stack } from 'expo-router';
import { colors } from '../../lib/theme';

/** Signed-out users always land on sign-in, with "join with an invite code" one step away. */
export const unstable_settings = { anchor: 'sign-in' };

export default function SignedOutLayout() {
  return (
    <Stack
      screenOptions={{
        headerTintColor: colors.teal,
        headerTitleStyle: { color: colors.ink },
        contentStyle: { backgroundColor: colors.paper },
        headerBackButtonDisplayMode: 'minimal',
      }}
    >
      <Stack.Screen name="sign-in" options={{ headerShown: false }} />
      <Stack.Screen name="invite" options={{ title: 'Join your building' }} />
    </Stack>
  );
}
