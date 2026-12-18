import type { Category, Urgency } from './enums';

/** A problem tenants often report, with the kind and urgency it usually has. */
export type Problem = { title: string; category: Category; urgency: Urgency; words: string };

export const COMMON_PROBLEMS: readonly Problem[] = [
  { title: 'Tap dripping', category: 'plumbing', urgency: 'low', words: 'leak water faucet' },
  {
    title: 'Tap will not turn off',
    category: 'plumbing',
    urgency: 'high',
    words: 'leak water running faucet',
  },
  {
    title: 'Leak under the sink',
    category: 'plumbing',
    urgency: 'medium',
    words: 'water drip kitchen',
  },
  {
    title: 'Leak from the ceiling',
    category: 'plumbing',
    urgency: 'high',
    words: 'water drip roof',
  },
  {
    title: 'Toilet will not flush',
    category: 'plumbing',
    urgency: 'high',
    words: 'loo wc blocked',
  },
  {
    title: 'Drain blocked',
    category: 'plumbing',
    urgency: 'medium',
    words: 'sink shower bath clogged',
  },
  { title: 'No hot water', category: 'hvac', urgency: 'high', words: 'boiler shower cold' },
  {
    title: 'Heating not working',
    category: 'hvac',
    urgency: 'high',
    words: 'radiator cold boiler',
  },
  {
    title: 'Air conditioning not cooling',
    category: 'hvac',
    urgency: 'medium',
    words: 'ac hot fan',
  },
  { title: 'Light not working', category: 'electrical', urgency: 'medium', words: 'lamp bulb' },
  {
    title: 'Socket not working',
    category: 'electrical',
    urgency: 'medium',
    words: 'plug power outlet',
  },
  {
    title: 'Power keeps tripping',
    category: 'electrical',
    urgency: 'high',
    words: 'fuse breaker electricity',
  },
  {
    title: 'Fridge not cooling',
    category: 'appliance',
    urgency: 'high',
    words: 'freezer refrigerator',
  },
  {
    title: 'Washing machine not draining',
    category: 'appliance',
    urgency: 'medium',
    words: 'washer laundry',
  },
  {
    title: 'Oven not heating',
    category: 'appliance',
    urgency: 'medium',
    words: 'cooker stove hob',
  },
  { title: 'Door lock stuck', category: 'security', urgency: 'high', words: 'key front door' },
  {
    title: 'Window will not close',
    category: 'structural',
    urgency: 'medium',
    words: 'draught glass',
  },
  {
    title: 'Damp or mould on a wall',
    category: 'structural',
    urgency: 'medium',
    words: 'mold wet',
  },
  {
    title: 'Mice or insects',
    category: 'pest_control',
    urgency: 'medium',
    words: 'pests cockroach rats ants',
  },
  { title: 'Lift not working', category: 'common_area', urgency: 'high', words: 'elevator' },
];

/** Words that mean someone may be in danger now: the emergency line comes first. */
const DANGER = /\b(flood(ing)?|gas|fire|smoke|burst|sparks?|sparking)\b/i;
export const soundsLikeEmergency = (text: string) => DANGER.test(text);

const words = (text: string) => text.toLowerCase().match(/[a-z]+/g) ?? [];

/**
 * Keyword triage, used when no AI provider is set up or it fails: the common problem whose
 * words appear most in the description. Danger words raise the urgency to emergency.
 * Null when nothing matches, so the tenant chooses without a wrong guess.
 */
export function ruleTriage(
  description: string,
): { title: string; category: Category; urgency: Urgency } | null {
  const said = new Set(words(description));
  let best: { problem: Problem; score: number } | null = null;
  for (const problem of COMMON_PROBLEMS) {
    const score = words(`${problem.title} ${problem.words}`).filter(
      (w) => w.length >= 3 && said.has(w),
    ).length;
    if (score > 0 && (!best || score > best.score)) best = { problem, score };
  }
  if (!best) return null;
  const { title, category, urgency } = best.problem;
  return { title, category, urgency: soundsLikeEmergency(description) ? 'emergency' : urgency };
}
