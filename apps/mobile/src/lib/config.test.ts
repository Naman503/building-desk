import { apiBaseUrl } from './config';

jest.mock('expo-constants', () => ({ expoConfig: { hostUri: '192.168.1.20:8081' } }));

const g = globalThis as unknown as { __DEV__: boolean };
const original = { dev: g.__DEV__, url: process.env.EXPO_PUBLIC_API_URL };

afterEach(() => {
  g.__DEV__ = original.dev;
  process.env.EXPO_PUBLIC_API_URL = original.url;
});

test('in development the app talks to the API on the machine serving its JavaScript', () => {
  g.__DEV__ = true;
  delete process.env.EXPO_PUBLIC_API_URL;
  expect(apiBaseUrl()).toBe('http://192.168.1.20:3000');
});

test('release builds refuse to send tokens anywhere but an https API', () => {
  g.__DEV__ = false;
  delete process.env.EXPO_PUBLIC_API_URL;
  expect(() => apiBaseUrl()).toThrow(/https/);
  process.env.EXPO_PUBLIC_API_URL = 'http://api.example.com';
  expect(() => apiBaseUrl()).toThrow(/https/);
  process.env.EXPO_PUBLIC_API_URL = 'https://api.example.com/';
  expect(apiBaseUrl()).toBe('https://api.example.com');
});
