import pg from 'pg';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { withStartupLock } from '../src/db/startup-lock';

// Two pools stand in for two API instances starting at the same moment.
const first = new pg.Pool({ connectionString: inject('databaseUrl') });
const second = new pg.Pool({ connectionString: inject('databaseUrl') });
afterAll(() => Promise.all([first.end(), second.end()]));

describe('start-up lock', () => {
  it('lets one instance run start-up work while the others wait their turn', async () => {
    const log: string[] = [];
    const task = (name: string) => async () => {
      log.push(`${name} start`);
      await new Promise((r) => setTimeout(r, 100));
      log.push(`${name} end`);
      return name;
    };
    const results = await Promise.all([
      withStartupLock(first, task('a')),
      withStartupLock(second, task('b')),
    ]);
    expect(results).toEqual(['a', 'b']);
    // Never interleaved: each task ends before the next one starts.
    const who = log.map((line) => line.split(' ')[0]);
    expect(log.map((line) => line.split(' ')[1])).toEqual(['start', 'end', 'start', 'end']);
    expect(who[0]).toBe(who[1]);
    expect(who[2]).toBe(who[3]);
  });

  it('releases the lock when the work fails', async () => {
    await expect(
      withStartupLock(first, async () => {
        throw new Error('migration failed');
      }),
    ).rejects.toThrow('migration failed');
    await expect(withStartupLock(second, async () => 'ran')).resolves.toBe('ran');
  });
});
