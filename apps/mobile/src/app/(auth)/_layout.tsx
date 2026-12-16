import { Stack } from 'expo-router';
import { font, useTheme } from '../../lib/theme';

/** Signed-out users always land on sign-in, with "join with an invite code" one step away. */
export const unstable_settings = { anchor: 'sign-in' };

export default function SignedOutLayout() {
  const { c } = useTheme();
  return (
    <Stack
      screenOptions={{
        headerTintColor: c.brandText,
        headerTitleStyle: { fontFamily: font.semibold, color: c.ink },
        headerShadowVisible: false,
        headerStyle: { backgroundColor: c.paper },
        contentStyle: { backgroundColor: c.paper },
        headerBackButtonDisplayMode: 'minimal',
      }}
    >
      <Stack.Screen name="sign-in" options={{ headerShown: false }} />
      <Stack.Screen name="invite" options={{ title: 'Join your building' }} />
    </Stack>
  );
}
