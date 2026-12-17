import { CATEGORY_LABELS, type RequestSummary } from '@building-desk/shared';
import {
  find,
  highlight,
  likelyDuplicate,
  matches,
  soundsLikeEmergency,
  suggestProblems,
} from './search';

const request = (over: Partial<RequestSummary>): RequestSummary =>
  ({
    id: 'r1',
    ref: 'BD-1001',
    title: 'Kitchen tap leaking',
    category: 'plumbing',
    urgency: 'medium',
    status: 'in_progress',
    assignee: { id: 'u9', name: 'Tom Okafor' },
    createdAt: '2026-12-10T10:00:00Z',
    updatedAt: '2026-12-16T10:00:00Z',
    resolvedAt: null,
    ...over,
  }) as RequestSummary;

describe('matches', () => {
  it('matches words from their start, not inside other words', () => {
    expect(matches('hot', 'No hot water')).toBe(true);
    expect(matches('hot', 'Add a photo')).toBe(false);
  });

  it('needs every typed word', () => {
    expect(matches('tap leak', 'Kitchen tap leaking')).toBe(true);
    expect(matches('tap boiler', 'Kitchen tap leaking')).toBe(false);
  });

  it('finds a request by its reference', () => {
    expect(matches('bd-10', 'BD-1001')).toBe(true);
    expect(matches('BD-1001', 'BD-1001')).toBe(true);
  });

  it('finds a request by its number alone', () => {
    expect(matches('1001', 'BD-1001')).toBe(true);
    expect(matches('100', 'BD-1001')).toBe(true);
    expect(matches('2001', 'BD-1001')).toBe(false);
  });

  it('matches nothing for an empty query', () => {
    expect(matches('  ', 'anything')).toBe(false);
  });
});

describe('highlight', () => {
  it('splits around the matched word', () => {
    expect(highlight('Kitchen tap leaking', 'tap')).toEqual(['Kitchen ', 'tap', ' leaking']);
    expect(highlight('Tap dripping', 'tap')).toEqual(['', 'Tap', ' dripping']);
  });

  it('marks the whole phrase when it appears', () => {
    expect(highlight('No hot water', 'no hot')).toEqual(['', 'No hot', ' water']);
    expect(highlight('Leak under the sink', 'sink leak')).toEqual(['Leak under the ', 'sink', '']);
  });

  it('returns the label whole when nothing matches', () => {
    expect(highlight('Tap dripping', 'oven')).toEqual(['', '', 'Tap dripping']);
  });
});

describe('suggestProblems', () => {
  it('suggests common problems with their kind and urgency', () => {
    const [first] = suggestProblems('no hot');
    expect(first).toMatchObject({ title: 'No hot water', category: 'hvac', urgency: 'high' });
  });

  it('also matches other words people use', () => {
    expect(suggestProblems('elevator').map((p) => p.title)).toEqual(['Lift not working']);
  });

  it('keeps to the limit', () => {
    expect(suggestProblems('leak', 2)).toHaveLength(2);
  });
});

describe('soundsLikeEmergency', () => {
  it('spots words that mean danger now', () => {
    expect(soundsLikeEmergency('smell of gas in the hall')).toBe(true);
    expect(soundsLikeEmergency('bathroom flooding')).toBe(true);
    expect(soundsLikeEmergency('tap dripping')).toBe(false);
  });
});

describe('likelyDuplicate', () => {
  it('does not count common words such as "not working"', () => {
    const socket = request({ title: 'Socket not working' });
    expect(likelyDuplicate('Light not working', [socket])).toBeNull();
    expect(likelyDuplicate('Kitchen socket not working', [socket])).toBe(socket);
  });

  const open = request({});

  it('points at an open request about the same thing', () => {
    expect(likelyDuplicate('kitchen tap still dripping', [open])).toBe(open);
  });

  it('needs two shared words for a longer description', () => {
    expect(likelyDuplicate('bathroom tap dripping', [open])).toBeNull();
  });

  it('never matches a title made only of common words', () => {
    expect(likelyDuplicate('kitchen tap', [request({ title: 'Not working' })])).toBeNull();
  });

  it('ignores requests that are already closed', () => {
    expect(likelyDuplicate('kitchen tap', [request({ status: 'closed' })])).toBeNull();
  });
});

describe('find', () => {
  const tap = request({});
  const light = request({
    id: 'r2',
    ref: 'BD-1002',
    title: 'Hallway light flickers',
    category: 'electrical',
    status: 'resolved',
    assignee: { id: 'u8', name: 'Priya Shah' },
  });

  it('groups requests, actions and new problems', () => {
    const g = find('tap', [tap, light], CATEGORY_LABELS);
    expect(g.requests).toEqual([{ kind: 'request', request: tap }]);
    expect(g.actions).toEqual([{ kind: 'message', request: tap, person: 'Tom' }]);
    expect(g.problems.length).toBeGreaterThan(0);
  });

  it('offers to confirm a repair that was marked fixed', () => {
    expect(find('light', [tap, light], CATEGORY_LABELS).actions).toEqual([
      { kind: 'confirm', request: light },
    ]);
  });

  it('finds requests by technician and by kind', () => {
    expect(find('tom', [tap, light], CATEGORY_LABELS).requests).toHaveLength(1);
    expect(find('electrical', [tap, light], CATEGORY_LABELS).requests[0]).toMatchObject({
      request: light,
    });
  });

  it('flags danger even when nothing else matches', () => {
    expect(find('gas smell', [tap], CATEGORY_LABELS)).toMatchObject({
      requests: [],
      emergency: true,
    });
  });

  it('returns nothing for an empty query', () => {
    expect(find('', [tap], CATEGORY_LABELS).requests).toEqual([]);
  });
});
