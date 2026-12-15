import Constants from 'expo-constants';

/**
 * Where the API lives. In development the app talks to the machine running the Expo dev
 * server (the same host it loaded its JavaScript from), so a phone on the same Wi-Fi works
 * without any setup. EXPO_PUBLIC_API_URL overrides it, and release builds must set it to an
 * https URL: requests carry bearer tokens and tenants' own words about their homes.
 */
export function apiBaseUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, '');
  if (!__DEV__ && !fromEnv?.startsWith('https://')) {
    throw new Error('Release builds need EXPO_PUBLIC_API_URL set to an https URL.');
  }
  if (fromEnv) return fromEnv;
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  return `http://${host ?? 'localhost'}:3000`;
}
