import Constants from 'expo-constants';

/**
 * Where the API lives. In development the app talks to the machine running the Expo dev
 * server (the same host it loaded its JavaScript from), so a phone on the same Wi-Fi works
 * without any setup. EXPO_PUBLIC_API_URL overrides it.
 */
export function apiBaseUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL;
  if (fromEnv) return fromEnv.replace(/\/$/, '');
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  return `http://${host ?? 'localhost'}:3000`;
}
