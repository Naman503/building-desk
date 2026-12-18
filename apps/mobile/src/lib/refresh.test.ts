import { MIN_SPIN_MS, REFRESH_TEXT, refreshOutcome, remainingSpin } from './refresh';

describe('pull to refresh', () => {
  it('says offline first, then failed, else up to date', () => {
    expect(refreshOutcome({ offline: true, failed: true })).toBe('offline');
    expect(refreshOutcome({ offline: false, failed: true })).toBe('failed');
    expect(refreshOutcome({ offline: false, failed: false })).toBe('updated');
    expect(REFRESH_TEXT.offline).toMatch(/offline/);
  });

  it('keeps a quick refresh spinning for the minimum, and a slow one not at all longer', () => {
    expect(remainingSpin(1000, 1100)).toBe(MIN_SPIN_MS - 100);
    expect(remainingSpin(1000, 1000 + MIN_SPIN_MS + 50)).toBe(0);
  });
});
