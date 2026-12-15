import type { RequestDetail } from '@building-desk/shared';
import { ApiError } from './api';
import { createOutbox, type OutboxItem, type OutboxStorage } from './outbox';

jest.mock('expo-secure-store', () => ({}));
jest.mock('./config', () => ({ apiBaseUrl: () => 'http://api.test' }));

function memoryStorage(): OutboxStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getString: (k) => data.get(k),
    set: (k, v) => void data.set(k, v),
    remove: (k) => data.delete(k),
  };
}

const body = (title: string) => ({
  title,
  description: 'Water is dripping from the ceiling.',
  category: 'plumbing' as const,
  urgency: 'high' as const,
});
const ok = async () => ({}) as RequestDetail;
const offline = () => new ApiError(0, 'network_error', 'No connection');

test('keeps waiting reports on the device, per user', () => {
  const storage = memoryStorage();
  const outbox = createOutbox(storage);
  outbox.add('ana', 'k1', body('Leak'));

  expect(createOutbox(storage).read('ana')).toMatchObject([{ key: 'k1', status: 'waiting' }]);
  expect(createOutbox(storage).read('ben')).toEqual([]);
});

test('sends oldest first with the key each report was first given, then removes it', async () => {
  const outbox = createOutbox(memoryStorage());
  outbox.add('ana', 'k1', body('First'));
  outbox.add('ana', 'k2', body('Second'));
  const sent: string[] = [];

  await expect(
    outbox.flush('ana', async (i) => {
      sent.push(i.key);
      return ok();
    }),
  ).resolves.toBe(2);
  expect(sent).toEqual(['k1', 'k2']);
  expect(outbox.read('ana')).toEqual([]);
});

test('stops at the first temporary failure and keeps everything for later', async () => {
  const outbox = createOutbox(memoryStorage());
  outbox.add('ana', 'k1', body('First'));
  outbox.add('ana', 'k2', body('Second'));
  const send = jest.fn(async () => {
    throw offline();
  });

  await expect(outbox.flush('ana', send)).resolves.toBe(0);
  expect(send).toHaveBeenCalledTimes(1);
  expect(outbox.read('ana').map((i) => i.status)).toEqual(['waiting', 'waiting']);
});

test('marks a refused report failed with the reason and carries on with the rest', async () => {
  const outbox = createOutbox(memoryStorage());
  outbox.add('ana', 'k1', body('Bad'));
  outbox.add('ana', 'k2', body('Good'));
  const send = async (i: OutboxItem) => {
    if (i.key === 'k1') throw new ApiError(400, 'validation_failed', 'Title is too short');
    return ok();
  };

  await expect(outbox.flush('ana', send)).resolves.toBe(1);
  expect(outbox.read('ana')).toMatchObject([
    { key: 'k1', status: 'failed', error: 'Title is too short' },
  ]);

  outbox.retry('ana', 'k1');
  expect(outbox.read('ana')[0]?.status).toBe('waiting');
  outbox.discard('ana', 'k1');
  expect(outbox.read('ana')).toEqual([]);
});

test('a report retried after a lost response is sent with the same key, so it is created once', async () => {
  const outbox = createOutbox(memoryStorage());
  outbox.add('ana', 'k1', body('Leak'));
  const keys: string[] = [];
  let calls = 0;
  const send = async (i: OutboxItem) => {
    keys.push(i.key);
    if (++calls === 1) throw offline(); // reached the server, but the answer was lost
    return ok();
  };

  await outbox.flush('ana', send);
  await outbox.flush('ana', send);
  expect(keys).toEqual(['k1', 'k1']);
  expect(outbox.read('ana')).toEqual([]);
});

test('runs one flush at a time', async () => {
  const outbox = createOutbox(memoryStorage());
  outbox.add('ana', 'k1', body('Leak'));
  const send = jest.fn(ok);

  await Promise.all([outbox.flush('ana', send), outbox.flush('ana', send)]);
  expect(send).toHaveBeenCalledTimes(1);
});

test('notifies subscribers and clears on sign-out', () => {
  const storage = memoryStorage();
  const outbox = createOutbox(storage);
  const listener = jest.fn();
  outbox.subscribe(listener);
  outbox.add('ana', 'k1', body('Leak'));
  outbox.clear('ana');

  expect(listener).toHaveBeenCalledTimes(2);
  expect(storage.data.size).toBe(0);
});

test('a report discarded while another is sending is never sent', async () => {
  const outbox = createOutbox(memoryStorage());
  outbox.add('ana', 'k1', body('First'));
  outbox.add('ana', 'k2', body('Second'));
  const sent: string[] = [];
  const run = outbox.flush('ana', async (item) => {
    sent.push(item.key);
    if (item.key === 'k1') outbox.discard('ana', 'k2');
    return ok();
  });

  expect(await run).toBe(1);
  expect(sent).toEqual(['k1']);
});

test('clearing on sign-out stops a running flush before its next send', async () => {
  const outbox = createOutbox(memoryStorage());
  outbox.add('ana', 'k1', body('First'));
  outbox.add('ana', 'k2', body('Second'));
  const sent: string[] = [];
  await outbox.flush('ana', async (item) => {
    sent.push(item.key);
    outbox.clear('ana');
    return ok();
  });

  expect(sent).toEqual(['k1']);
  expect(outbox.read('ana')).toEqual([]);
});

test("one tenant's flush does not swallow another tenant's", async () => {
  const outbox = createOutbox(memoryStorage());
  outbox.add('ana', 'a1', body('Ana'));
  outbox.add('ben', 'b1', body('Ben'));
  let release: () => void = () => {};
  const anaRun = outbox.flush(
    'ana',
    () => new Promise((r) => (release = () => r({} as RequestDetail))),
  );

  expect(await outbox.flush('ben', ok)).toBe(1);
  release();
  expect(await anaRun).toBe(1);
});
