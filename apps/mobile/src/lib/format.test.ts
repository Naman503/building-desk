import { timeAgo } from './format';

const now = Date.parse('2026-12-15T12:00:00Z');

test.each([
  ['2026-12-15T11:59:40Z', 'just now'],
  ['2026-12-15T11:55:00Z', '5 minutes ago'],
  ['2026-12-15T09:00:00Z', '3 hours ago'],
  ['2026-12-14T12:00:00Z', 'yesterday'],
  ['2026-12-01T12:00:00Z', '2 weeks ago'],
])('%s reads as "%s"', (iso, expected) => {
  expect(timeAgo(iso, now)).toBe(expected);
});

test('does not depend on Intl.RelativeTimeFormat, which Hermes lacks', () => {
  const original = Object.getOwnPropertyDescriptor(Intl, 'RelativeTimeFormat');
  // Simulate the Hermes runtime.
  Reflect.deleteProperty(Intl, 'RelativeTimeFormat');
  try {
    expect(timeAgo('2026-12-15T09:00:00Z', now)).toBe('3 hours ago');
    expect(timeAgo('2026-12-15T11:00:00Z', now)).toBe('1 hour ago');
  } finally {
    if (original) Object.defineProperty(Intl, 'RelativeTimeFormat', original);
  }
});
