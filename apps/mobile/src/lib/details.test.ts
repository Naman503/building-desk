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
    expect(toggleDetail('A. Dripping. B.', 'Dripping')).toBe('A. B.');
  });

  it('sees a phrase added after ! or ?, so a second tap takes it out', () => {
    const added = toggleDetail('It drips!', 'Started today');
    expect(hasDetail(added, 'Started today')).toBe(true);
    expect(toggleDetail(added, 'Started today')).toBe('It drips!');
    expect(hasDetail('Is it safe? Dripping.', 'Dripping')).toBe(true);
  });

  it('keeps the line breaks the tenant typed', () => {
    expect(toggleDetail('Under the sink.\nDripping.\nSince Monday.', 'Dripping')).toBe(
      'Under the sink.\nSince Monday.',
    );
  });

  it('treats phrases with special characters as plain text', () => {
    expect(hasDetail('Is it (safe)? No.', '(safe)?')).toBe(false);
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
