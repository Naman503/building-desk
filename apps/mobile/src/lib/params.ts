import { CATEGORIES, type Category, URGENCIES, type Urgency } from '@building-desk/shared';
import { z } from 'zod';

// Route params come from links anyone can write, so each one is checked before it is used.
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** A category from a link such as /new?category=plumbing, or null if it is not one we know. */
export function categoryFromParam(value: string | string[] | undefined): Category | null {
  const r = z.enum(CATEGORIES).safeParse(first(value));
  return r.success ? r.data : null;
}

/** An urgency from a link such as /new?urgency=emergency, or null if it is not one we know. */
export function urgencyFromParam(value: string | string[] | undefined): Urgency | null {
  const r = z.enum(URGENCIES).safeParse(first(value));
  return r.success ? r.data : null;
}

/** A title from a link, trimmed to what the form accepts. */
export function titleFromParam(value: string | string[] | undefined, max = 120): string {
  const r = z.string().safeParse(first(value));
  return r.success ? r.data.trim().slice(0, max) : '';
}

/** True only for the exact flag value "1", as in /requests/[id]?compose=1. */
export function flagFromParam(value: string | string[] | undefined): boolean {
  return z.literal('1').safeParse(first(value)).success;
}

/** The higher of two urgencies, so a suggestion never lowers one the tenant arrived with. */
export function higherUrgency(a: Urgency, b: Urgency): Urgency {
  return URGENCIES.indexOf(a) >= URGENCIES.indexOf(b) ? a : b;
}
