import type { Category } from '@building-desk/shared';
import type { DrawnIconName } from '../components/icons';

/** Short phrases a tenant can tap to add to the details, picked for the kind of problem. */
const DETAILS: Record<Category | 'any', string[]> = {
  plumbing: [
    'Dripping',
    'Water on the floor',
    'Started today',
    'Getting worse',
    'Smells bad',
    'No water at all',
  ],
  electrical: [
    'No power',
    'Sparks or burning smell',
    'Flickering',
    'One socket only',
    'Breaker keeps tripping',
  ],
  hvac: ['No heat', 'Too hot', 'Strange noise', 'Radiator cold', 'Started today'],
  appliance: ['Will not turn on', 'Leaking', 'Strange noise', 'Error on display', 'Started today'],
  structural: ['Will not close', 'Cracked', 'Draught', 'Damp or mould', 'Getting worse'],
  pest_control: [
    'Seen today',
    'Seen several times',
    'Droppings',
    'In the kitchen',
    'Getting worse',
  ],
  security: [
    'Lock is stuck',
    'Key will not turn',
    'Door will not lock',
    'Lost key',
    'Intercom broken',
  ],
  common_area: ['Lift', 'Stairs', 'Entrance', 'Lights out', 'Bins'],
  other: ['Started today', 'Getting worse', 'Happens sometimes', 'Safe to wait'],
  any: ['Started today', 'Getting worse', 'Happens sometimes', 'Safe to wait'],
};

export function detailChips(category: Category | null): string[] {
  return DETAILS[category ?? 'any'];
}

const sentences = (text: string) =>
  text
    .split(/(?<=\.)\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
const asSentence = (phrase: string) => `${phrase}.`;

/** True when the details already contain the phrase as its own sentence. */
export function hasDetail(text: string, phrase: string): boolean {
  const target = asSentence(phrase).toLowerCase();
  return sentences(text).some((s) => s.toLowerCase() === target);
}

/** Adds the phrase as a sentence at the end, or takes it out again if it is there. */
export function toggleDetail(text: string, phrase: string): string {
  if (hasDetail(text, phrase)) {
    const target = asSentence(phrase).toLowerCase();
    return sentences(text)
      .filter((s) => s.toLowerCase() !== target)
      .join(' ');
  }
  const base = text.trim();
  if (!base) return asSentence(phrase);
  return `${/[.!?]$/.test(base) ? base : `${base}.`} ${asSentence(phrase)}`;
}

/** Rooms offered as one-tap answers to "Where in your home?". */
export const ROOMS: { label: string; icon: DrawnIconName }[] = [
  { label: 'Kitchen', icon: 'kitchen' },
  { label: 'Bathroom', icon: 'bathroom' },
  { label: 'Bedroom', icon: 'bedroom' },
  { label: 'Living room', icon: 'living' },
  { label: 'Hallway', icon: 'hallway' },
  { label: 'Balcony', icon: 'balcony' },
];

export const roomFor = (location: string) =>
  ROOMS.find((r) => r.label.toLowerCase() === location.trim().toLowerCase()) ?? null;
