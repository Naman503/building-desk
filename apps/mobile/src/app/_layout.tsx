import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Loading } from '../components/ui';
import { ApiError } from '../lib/api';
import { AuthProvider, useAuth } from '../lib/auth';
import { useLiveUpdates } from '../lib/live';
import { OutboxProvider } from '../lib/offline';
import { colors } from '../lib/theme';

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        // Client errors will not fix themselves on retry; network blips might.
        retry: (count, err) =>
          count < 2 && !(err instanceof ApiError && err.status >= 400 && err.status < 500),
      },
    },
  });
}

/** Live updates run only for a signed-in tenant. */
function LiveUpdates() {
  useLiveUpdates();
  return null;
}

function RootStack() {
  const auth = useAuth();
  if (auth.status === 'loading') return <Loading label="Loading Building Desk" />;
  const signedIn = auth.status === 'signed-in';
  return (
    <>
      {signedIn ? <LiveUpdates /> : null}
      <Stack
        screenOptions={{
          headerTintColor: colors.teal,
          headerTitleStyle: { color: colors.ink },
          contentStyle: { backgroundColor: colors.paper },
          headerBackButtonDisplayMode: 'minimal',
        }}
      >
        <Stack.Protected guard={signedIn}>
          <Stack.Screen
            name="(app)/index"
            options={{ title: 'My requests', headerLargeTitle: true }}
          />
          <Stack.Screen name="(app)/requests/[id]" options={{ title: '' }} />
          <Stack.Screen
            name="(app)/new"
            options={{ title: 'Report a problem', presentation: 'modal' }}
          />
          <Stack.Screen name="(app)/profile" options={{ title: 'Account' }} />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="(auth)/sign-in" options={{ headerShown: false }} />
          <Stack.Screen name="(auth)/invite" options={{ title: 'Join your building' }} />
        </Stack.Protected>
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const [queryClient] = useState(makeQueryClient);
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <OutboxProvider>
            <StatusBar style="dark" />
            <RootStack />
          </OutboxProvider>
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
