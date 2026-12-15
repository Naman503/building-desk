import { Stack } from 'expo-router';
import { colors } from '../../lib/theme';

export const unstable_settings = { anchor: 'index' };

export default function SignedInLayout() {
  return (
    <Stack
      screenOptions={{
        headerTintColor: colors.teal,
        headerTitleStyle: { color: colors.ink },
        contentStyle: { backgroundColor: colors.paper },
        headerBackButtonDisplayMode: 'minimal',
      }}
    >
      <Stack.Screen name="index" options={{ title: 'My requests', headerLargeTitle: true }} />
      <Stack.Screen name="requests/[id]" options={{ title: '' }} />
      <Stack.Screen name="new" options={{ title: 'Report a problem', presentation: 'modal' }} />
      <Stack.Screen name="profile" options={{ title: 'Account' }} />
    </Stack>
  );
}
