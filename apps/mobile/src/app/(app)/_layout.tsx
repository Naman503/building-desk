import { Stack } from 'expo-router';
import { font, useTheme } from '../../lib/theme';

export const unstable_settings = { anchor: 'index' };

export default function SignedInLayout() {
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
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen
        name="requests/[id]"
        options={{ title: '', headerTitleStyle: { fontFamily: font.mono, color: c.muted } }}
      />
      <Stack.Screen
        name="new"
        options={{
          title: 'Report a problem',
          presentation: 'modal',
          headerStyle: { backgroundColor: c.paper },
        }}
      />
      <Stack.Screen name="profile" options={{ title: 'Account' }} />
      <Stack.Screen name="find" options={{ headerShown: false, animation: 'fade' }} />
    </Stack>
  );
}
