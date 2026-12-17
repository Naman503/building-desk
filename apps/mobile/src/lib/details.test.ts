import { detailChips, hasDetail, roomFor, toggleDetail } from './details';

describe('detailChips', () => {
  it('offers phrases for the kind of problem, and general ones before a kind is picked', () => {
    expect(detailChips('plumbing')).toContain('Dripping');
    expect(detailChips(null)).toContain('Started today');
    expect(detailChips(null)).not.toContain('Dripping');
  });
});

describe('toggleDetail', () => {
  it('adds a phrase as a sentence after what was typed', () => {
    expect(toggleDetail('', 'Dripping')).toBe('Dripping.');
    expect(toggleDetail('Under the sink', 'Dripping')).toBe('Under the sink. Dripping.');
    expect(toggleDetail('It drips!', 'Started today')).toBe('It drips! Started today.');
  });

  it('takes the phrase out again and leaves the rest', () => {
    expect(toggleDetail('Dripping. Started today.', 'Dripping')).toBe('Started today.');
    expect(toggleDetail('Under the sink. Dripping.', 'dripping')).toBe('Under the sink.');
  });

  it('only counts the phrase as its own sentence', () => {
    expect(hasDetail('Dripping slowly.', 'Dripping')).toBe(false);
    expect(hasDetail('Slow leak. Dripping.', 'Dripping')).toBe(true);
  });
});

describe('roomFor', () => {
  it('matches a room whatever the case', () => {
    expect(roomFor(' kitchen ')?.icon).toBe('kitchen');
    expect(roomFor('Garage')).toBeNull();
  });
});
