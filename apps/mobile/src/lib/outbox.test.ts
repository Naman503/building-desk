import type { RequestDetail } from '@building-desk/shared';
import { ApiError } from './api';
import {
  createOutbox,
  type OutboxItem,
  type OutboxStorage,
  PhotosNotSent,
  referencedPhotos,
  sendOrSave,
  sendReport,
  uploadPhotos,
} from './outbox';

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

describe('photos', () => {
  const photo = (n: number) => ({ uri: `file:///docs/report-photos/${n}.jpg`, key: `p${n}` });
  const detail = (id: string) => ({ id }) as RequestDetail;
  const refused = () => new ApiError(409, 'request_closed', 'This request is closed');

  test('sends the report, then each photo with its own key', async () => {
    const calls: string[] = [];
    const result = await sendReport(
      {
        key: 'k1',
        body: body('Leak'),
        photos: [photo(1), photo(2)],
        createdAt: '',
        status: 'waiting',
      },
      {
        create: async (item) => {
          calls.push(`create ${item.key}`);
          return detail('r1');
        },
        upload: async (id, p) => {
          calls.push(`upload ${id} ${p.key}`);
          return detail('r1');
        },
      },
    );
    expect(calls).toEqual(['create k1', 'upload r1 p1', 'upload r1 p2']);
    expect(result).toEqual({ detail: detail('r1'), skipped: [] });
  });

  test('stops at a photo that could not be sent yet, so the whole report is tried again', async () => {
    const item: OutboxItem = {
      key: 'k1',
      body: body('Leak'),
      photos: [photo(1), photo(2)],
      createdAt: '',
      status: 'waiting',
    };
    const upload = jest.fn(async (_id: string, p: { key: string }) => {
      if (p.key === 'p2') throw offline();
      return detail('r1');
    });
    const err = await sendReport(item, { create: async () => detail('r1'), upload }).catch(
      (e: unknown) => e,
    );
    // The report exists: the error says so, and which photos are still to send.
    expect(err).toBeInstanceOf(PhotosNotSent);
    expect((err as PhotosNotSent).detail).toEqual(detail('r1'));
    expect((err as PhotosNotSent).remaining).toEqual([photo(2)]);
    expect(upload).toHaveBeenCalledTimes(2);
  });

  test('a report that was never created fails with the original error', async () => {
    const item: OutboxItem = { key: 'k1', body: body('Leak'), createdAt: '', status: 'waiting' };
    const err = await sendReport(item, {
      create: async () => {
        throw offline();
      },
      upload: async () => detail('r1'),
    }).catch((e: unknown) => e);
    expect(err).not.toBeInstanceOf(PhotosNotSent);
    expect((err as ApiError).isNetwork).toBe(true);
  });

  test('a report with photos still to send stays in the outbox and is retried', async () => {
    const outbox = createOutbox(memoryStorage());
    outbox.add('ana', 'k1', body('Leak'), [photo(1)]);
    const sent = await outbox.flush('ana', async () => {
      throw new PhotosNotSent(detail('r1'), [photo(1)], offline());
    });
    expect(sent).toBe(0);
    expect(outbox.read('ana')[0]?.status).toBe('waiting');
  });

  test('uploads photos one by one and reports each one that needs no further attempt', async () => {
    const done: string[] = [];
    const upload = jest.fn(async (_id: string, p: { key: string }) => {
      if (p.key === 'p2') throw refused();
      if (p.key === 'p3') throw offline();
      return detail('r1');
    });
    const err = await uploadPhotos('r1', [photo(1), photo(2), photo(3), photo(4)], upload, (p) =>
      done.push(p.key),
    ).catch((e: unknown) => e);
    // p1 was sent and p2 refused for good: both are finished. p3 and p4 wait for a retry.
    expect(done).toEqual(['p1', 'p2']);
    expect((err as PhotosNotSent).remaining).toEqual([photo(3), photo(4)]);
  });

  test('skips a photo the server refuses for good: the report itself is in', async () => {
    const upload = jest.fn(async (_id: string, p: { key: string }) => {
      if (p.key === 'p1') throw refused();
      return detail('r1');
    });
    const item: OutboxItem = {
      key: 'k1',
      body: body('Leak'),
      photos: [photo(1), photo(2)],
      createdAt: '',
      status: 'waiting',
    };
    await expect(sendReport(item, { create: async () => detail('r1'), upload })).resolves.toEqual({
      detail: detail('r1'),
      skipped: ['This request is closed'],
    });
    expect(upload).toHaveBeenCalledTimes(2);
  });

  test('keeps photo files while their report waits and drops them once it is sent', async () => {
    const dropped: string[] = [];
    const storage = memoryStorage();
    const outbox = createOutbox(storage, (uris) => dropped.push(...uris));
    outbox.add('ana', 'k1', body('Leak'), [photo(1), photo(2)]);
    expect(createOutbox(storage).read('ana')[0]?.photos).toEqual([photo(1), photo(2)]);

    await outbox.flush('ana', async () => {
      throw offline();
    });
    expect(dropped).toEqual([]);

    await outbox.flush('ana', ok);
    expect(dropped.sort()).toEqual([photo(1).uri, photo(2).uri]);
  });

  test('drops the photo files of a discarded report and of everything on sign-out', () => {
    const dropped: string[] = [];
    const outbox = createOutbox(memoryStorage(), (uris) => dropped.push(...uris));
    outbox.add('ana', 'k1', body('Leak'), [photo(1)]);
    outbox.add('ana', 'k2', body('Door'), [photo(2)]);
    outbox.add('ana', 'k3', body('Tap'));

    outbox.discard('ana', 'k1');
    expect(dropped).toEqual([photo(1).uri]);
    outbox.clear('ana');
    expect(dropped).toEqual([photo(1).uri, photo(2).uri]);
  });

  test('keeps photo files when a refused report is marked failed and retried', async () => {
    const dropped: string[] = [];
    const outbox = createOutbox(memoryStorage(), (uris) => dropped.push(...uris));
    outbox.add('ana', 'k1', body('Leak'), [photo(1)]);
    await outbox.flush('ana', async () => {
      throw new ApiError(400, 'validation_error', 'Invalid');
    });
    outbox.retry('ana', 'k1');
    expect(outbox.read('ana')[0]?.status).toBe('waiting');
    expect(dropped).toEqual([]);
  });

  test('finds every photo a saved report still needs, for every tenant on the phone', () => {
    const storage = memoryStorage();
    const outbox = createOutbox(storage);
    outbox.add('ana', 'k1', body('Leak'), [photo(1), photo(2)]);
    outbox.add('ben', 'k2', body('Draught'), [photo(3)]);
    storage.set('unrelated', 'not json');
    const all = Object.assign(storage, { getAllKeys: () => [...storage.data.keys()] });
    expect(referencedPhotos(all)).toEqual(new Set([photo(1).uri, photo(2).uri, photo(3).uri]));
  });

  describe('sending a new report from the form', () => {
    const item: OutboxItem = {
      key: 'k1',
      body: body('Leak'),
      photos: [photo(1)],
      createdAt: '',
      status: 'waiting',
    };
    const fail = (err: unknown) => async () => {
      throw err;
    };

    test('hands a report whose photos did not get through to the outbox, with its keys', async () => {
      const saved: OutboxItem[] = [];
      const result = await sendOrSave(
        item,
        fail(new PhotosNotSent(detail('r1'), [photo(1)], offline())),
        (i) => saved.push(i) > 0,
      );
      // The report is in, so the form leaves; the outbox finishes the photos with the same keys.
      expect(result).toEqual({ status: 'saved', detail: detail('r1') });
      expect(saved).toEqual([item]);
    });

    test('saves a report for later when there is no connection', async () => {
      const saved: OutboxItem[] = [];
      const result = await sendOrSave(item, fail(offline()), (i) => saved.push(i) > 0);
      expect(result).toEqual({ status: 'saved', detail: undefined });
      expect(saved).toHaveLength(1);
    });

    test('keeps a refused report on the form, so the tenant can fix it', async () => {
      const saveForLater = jest.fn(() => true);
      const invalid = new ApiError(400, 'validation_error', 'Invalid');
      await expect(sendOrSave(item, fail(invalid), saveForLater)).rejects.toBe(invalid);
      expect(saveForLater).not.toHaveBeenCalled();
    });

    test('passes the error on when there is no outbox to take the report', async () => {
      const err = new PhotosNotSent(detail('r1'), [photo(1)], offline());
      await expect(sendOrSave(item, fail(err), () => false)).rejects.toBe(err);
    });
  });
});
