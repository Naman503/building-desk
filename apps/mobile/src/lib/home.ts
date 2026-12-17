import type { RequestSummary } from '@building-desk/shared';
import { isActive } from './search';

/**
 * Splits the tenant's requests into the home screen's parts: a repair waiting for their answer
 * shows only as its question card, the most recently updated request still moving gets the big
 * card, and everything else is a row.
 */
export function homeSections(items: RequestSummary[], awaiting: RequestSummary[]) {
  const asking = new Set(awaiting.map((r) => r.id));
  const shown = items.filter((r) => !asking.has(r.id));
  const hero = shown[0] && isActive(shown[0]) ? shown[0] : null;
  return { hero, rest: hero ? shown.slice(1) : shown };
}

/**
 * Which request's card draws the building: Home shows it once, in the card of the repair under
 * way, or else in the first repair waiting for the tenant's answer (its window green).
 */
export function buildingCardId(hero: RequestSummary | null, awaiting: RequestSummary[]) {
  return hero?.id ?? awaiting[0]?.id ?? null;
}
