const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 31_536_000],
  ['month', 2_592_000],
  ['week', 604_800],
  ['day', 86_400],
  ['hour', 3_600],
  ['minute', 60],
];

/** "3 hours ago", "yesterday", "just now". */
export function timeAgo(iso: string, now = Date.now()) {
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit);
  }
  return 'just now';
}

const dateTime = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});
const dateTimeYear = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
/** "16 Dec, 00:20"; the year is added when it is not this year, so a date is never ambiguous. */
export function formatDateTime(iso: string) {
  const date = new Date(iso);
  return (date.getFullYear() === new Date().getFullYear() ? dateTime : dateTimeYear).format(date);
}

/**
 * A duration split into a number and its unit, so the number can be large and the unit small:
 * "35" min, "4.5" h, "3" days. Under a minute reads "<1" min.
 */
export function durationParts(h: number): { value: string; unit: string } {
  const minutes = h * 60;
  if (minutes < 1) return { value: '<1', unit: 'min' };
  if (minutes < 60) return { value: String(Math.round(minutes)), unit: 'min' };
  if (h < 10) return { value: String(Math.round(h * 10) / 10), unit: 'h' };
  if (h < 48) return { value: String(Math.round(h)), unit: 'h' };
  const days = Math.round(h / 24);
  return { value: String(days), unit: days === 1 ? 'day' : 'days' };
}

/** "35 min", "4.5 h" or "3 days". */
export function formatHours(h: number) {
  const { value, unit } = durationParts(h);
  return `${value} ${unit}`;
}
