import {
  ACTIVE_STATUSES,
  type Category,
  type RequestSummary,
  type Urgency,
} from '@building-desk/shared';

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

const tokens = (text: string) =>
  text
    .toLowerCase()
    .split(/[^a-z0-9-]+/)
    .filter(Boolean);

/**
 * True when every word typed starts a word in the text. "hot" finds "No hot water" but not
 * "photo". A request number such as "bd-10" matches anywhere in the reference.
 */
export function matches(query: string, ...texts: (string | null | undefined)[]): boolean {
  const typed = tokens(query);
  if (typed.length === 0) return false;
  const words = texts.flatMap((t) => (t ? tokens(t) : []));
  // "1001" finds BD-1001: tenants usually type only the number.
  const numbers = words.flatMap((w) => w.match(/\d+/g) ?? []);
  return typed.every(
    (q) =>
      words.some((w) => w.startsWith(q)) ||
      (/^\d+$/.test(q) && numbers.some((n) => n.startsWith(q))),
  );
}

/** Splits a label around the first word the query starts, for showing the match in bold. */
export function highlight(label: string, query: string): [string, string, string] {
  const lower = label.toLowerCase();
  // The whole phrase when it is there ("no hot" in "No hot water"), else the first word found.
  const phrase = query.trim().toLowerCase().replace(/\s+/g, ' ');
  for (const q of [phrase, ...tokens(query)]) {
    if (!q) continue;
    const at = lower.startsWith(q) ? 0 : lower.indexOf(` ${q}`) + 1;
    if (at > 0 || lower.startsWith(q)) {
      return [label.slice(0, at), label.slice(at, at + q.length), label.slice(at + q.length)];
    }
  }
  return ['', '', label];
}

/** Common problems that fit what was typed, best first, for suggestions in the report form. */
export function suggestProblems(query: string, limit = 3): Problem[] {
  return COMMON_PROBLEMS.filter((p) => matches(query, p.title, p.words)).slice(0, limit);
}

export const isActive = (r: RequestSummary) =>
  (ACTIVE_STATUSES as readonly string[]).includes(r.status);

// Words too common in problem titles to say two reports are about the same thing.
const COMMON = new Set(
  'not working broken will won does doesn the and from with there stopped keeps still any all'.split(
    ' ',
  ),
);
const meaningful = (w: string) => w.length >= 3 && !COMMON.has(w);

/**
 * An open request that sounds like the same problem, shown before a second report is filed.
 * Common words such as "not working" don't count. Two shared words are needed, or one when
 * either side has only one word that means anything ("Socket not working").
 */
export function likelyDuplicate(text: string, requests: RequestSummary[]): RequestSummary | null {
  const typed = new Set(tokens(text).filter(meaningful));
  if (typed.size === 0) return null;
  for (const r of requests) {
    if (!isActive(r)) continue;
    const theirs = new Set(tokens(r.title).filter(meaningful));
    if (theirs.size === 0) continue;
    const shared = [...theirs].filter((w) => typed.has(w)).length;
    if (shared >= Math.min(2, typed.size, theirs.size)) return r;
  }
  return null;
}

/** One thing Quick find can take you to. */
export type FindResult =
  | { kind: 'request'; request: RequestSummary }
  | { kind: 'message'; request: RequestSummary; person: string }
  | { kind: 'confirm'; request: RequestSummary }
  | { kind: 'problem'; problem: Problem };

export type FindGroups = {
  requests: FindResult[];
  actions: FindResult[];
  problems: FindResult[];
  emergency: boolean;
};

/**
 * Everything that matches what was typed, in three groups: requests, things to do now, and
 * new problems to report. Requests match on title, reference, kind and technician.
 */
export function find(
  query: string,
  requests: RequestSummary[],
  labels: Record<Category, string>,
): FindGroups {
  const q = query.trim();
  const emergency = soundsLikeEmergency(q);
  if (!q) return { requests: [], actions: [], problems: [], emergency };
  const hits = requests.filter((r) =>
    matches(q, r.title, r.ref, labels[r.category], r.assignee?.name),
  );
  const actions: FindResult[] = [];
  for (const r of hits) {
    if (r.status === 'resolved') actions.push({ kind: 'confirm', request: r });
    else if (isActive(r) && r.assignee)
      actions.push({
        kind: 'message',
        request: r,
        person: r.assignee.name.split(' ')[0] ?? r.assignee.name,
      });
  }
  return {
    requests: hits.slice(0, 4).map((request) => ({ kind: 'request', request })),
    actions: actions.slice(0, 3),
    problems: suggestProblems(q).map((problem) => ({ kind: 'problem', problem })),
    emergency,
  };
}
