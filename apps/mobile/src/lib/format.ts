// Hermes (the app's JavaScript engine) does not ship Intl.RelativeTimeFormat, so relative
// times are written out here. English only, like the rest of the app.
const UNITS: [string, number][] = [
  ['year', 31_536_000],
  ['month', 2_592_000],
  ['week', 604_800],
  ['day', 86_400],
  ['hour', 3_600],
  ['minute', 60],
];

export function timeAgo(iso: string, now = Date.now()) {
  const seconds = Math.round((now - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return 'just now';
  for (const [unit, size] of UNITS) {
    if (seconds >= size) {
      const n = Math.round(seconds / size);
      if (n === 1) return unit === 'day' ? 'yesterday' : `1 ${unit} ago`;
      return `${n} ${unit}s ago`;
    }
  }
  return 'just now';
}
