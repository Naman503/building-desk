import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AdaptiveRefresh, FRESH_MS } from '../components/DataSaver';
import { SpinningLogo } from '../components/Logo';
import { ApiError } from '../lib/api';
import { AuthProvider, useAuth } from '../lib/auth';
import { useLiveUpdates } from '../lib/live';
import { OutboxProvider } from '../lib/offline';
import { fontFiles, navigationTheme, useTheme } from '../lib/theme';

// The native splash stays up until the fonts are ready, so text never jumps between faces.
void SplashScreen.preventAutoHideAsync();
SplashScreen.setOptions({ fade: true, duration: 250 });

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: FRESH_MS.normal,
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

/**
 * While the saved session is checked: the logo turning on the same colour as the native splash
 * screen (app.json), so the splash hands over without a visible jump.
 */
function Starting() {
  const { dark } = useTheme();
  return (
    <View
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: dark ? '#0B0E14' : '#1535C9',
      }}
      accessibilityLabel="Loading Building Desk"
    >
      <SpinningLogo size={120} />
    </View>
  );
}

function RootStack() {
  const auth = useAuth();
  if (auth.status === 'loading') return <Starting />;
  const signedIn = auth.status === 'signed-in';
  return (
    <>
      {signedIn ? <LiveUpdates /> : null}
      {signedIn ? <AdaptiveRefresh /> : null}
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="(app)" />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const [queryClient] = useState(makeQueryClient);
  const theme = useTheme();
  // If a font cannot load the app still starts, in the system font.
  const [fontsLoaded, fontError] = useFonts(fontFiles);
  const ready = fontsLoaded || !!fontError;
  useEffect(() => {
    if (ready) SplashScreen.hide();
  }, [ready]);
  if (!ready) return null;

  return (
    <SafeAreaProvider>
      <ThemeProvider value={navigationTheme(theme)}>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <OutboxProvider>
              <StatusBar style={theme.dark ? 'light' : 'dark'} />
              <RootStack />
            </OutboxProvider>
          </AuthProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
