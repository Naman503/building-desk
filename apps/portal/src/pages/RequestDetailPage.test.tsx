import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RequestDetailPage } from './RequestDetailPage';

const signedIn = vi.hoisted(() => ({ role: 'manager' }));

vi.mock('../lib/auth', () => ({
  useUser: () => ({
    id: 'u1',
    name: 'Maya',
    role: signedIn.role,
    email: 'm@x',
    unit: null,
    buildingIds: ['b'],
  }),
}));

const id = '6f1c1c3e-1111-4c1c-9c1c-111111111111';
const photoId = '7a2d2d4f-2222-4d2d-8d2d-222222222222';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function detail(overrides: Record<string, unknown> = {}) {
  return {
    id,
    ref: 'BD-1003',
    title: 'No heating in bedroom',
    description: 'The radiator stays cold.',
    category: 'hvac',
    urgency: 'high',
    status: 'assigned',
    location: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    resolvedAt: null,
    building: { id: 'b', name: 'Maple Court' },
    unit: { id: 'u', label: '3B' },
    tenant: { id: 't', name: 'Ben' },
    assignee: { id: 'tech', name: 'Tom' },
    duplicateOf: null,
    attachmentCount: 1,
    allowedTransitions: [],
    canAssign: false,
    canEdit: false,
    events: [],
    attachments: [
      {
        id: photoId,
        status: 'ready',
        width: 300,
        height: 400,
        createdAt: new Date().toISOString(),
        uploadedBy: { id: 't', name: 'Ben' },
      },
    ],
    canAddPhotos: true,
    access: { entryAllowed: null, bestTime: null },
    ...overrides,
  };
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/requests/${id}`]}>
        <Routes>
          <Route path="/requests/:id" element={<RequestDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('RequestDetailPage access', () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => vi.stubGlobal('fetch', fetchMock));
  afterEach(() => vi.unstubAllGlobals());

  it('tells staff how to get in and when to come', async () => {
    fetchMock.mockImplementation(async (input) =>
      String(input).includes('/attachments/')
        ? new Response('jpeg', { status: 200 })
        : json(200, detail({ access: { entryAllowed: true, bestTime: 'afternoon' } })),
    );
    vi.stubGlobal(
      'URL',
      Object.assign(URL, { createObjectURL: () => 'blob:photo', revokeObjectURL: () => {} }),
    );
    renderPage();
    expect(await screen.findByText('OK to come in with the building key')).toBeInTheDocument();
    expect(screen.getByText('Best time: Afternoon')).toBeInTheDocument();
  });

  it('says nothing about access for requests reported before the app asked', async () => {
    fetchMock.mockImplementation(async () => json(200, detail()));
    renderPage();
    expect(await screen.findByText('Ben')).toBeInTheDocument();
    expect(screen.queryByText(/building key|let you in/)).not.toBeInTheDocument();
  });
});

describe('RequestDetailPage for an admin', () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => {
    signedIn.role = 'admin';
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    signedIn.role = 'manager';
    vi.unstubAllGlobals();
  });

  it('is view only: no reply box, no AI helpers, no staff list', async () => {
    fetchMock.mockImplementation(async () =>
      json(200, detail({ attachments: [], canAddPhotos: false })),
    );
    renderPage();
    expect(await screen.findByText(/View only/)).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByText('Add photo')).not.toBeInTheDocument();
    const paths = fetchMock.mock.calls.map(([input]) => String(input));
    expect(paths.some((p) => p.includes('/staff') || p.includes('/ai/'))).toBe(false);
  });
});

describe('RequestDetailPage photos', () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal(
      'URL',
      Object.assign(URL, { createObjectURL: () => 'blob:photo', revokeObjectURL: () => {} }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('loads thumbnails through the API, since they need the access token', async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/attachments/'))
        return new Response('jpeg', { status: 200, headers: { 'content-type': 'image/jpeg' } });
      return json(200, detail());
    });
    renderPage();

    const thumb = await screen.findByRole('button', { name: /photo added by ben/i });
    await waitFor(() => expect(thumb.querySelector('img')?.getAttribute('src')).toBe('blob:photo'));
    expect(fetchMock).toHaveBeenCalledWith(
      `/v1/requests/${id}/attachments/${photoId}?size=thumb`,
      expect.anything(),
    );
    expect(screen.getByText('1 of 5')).toBeInTheDocument();
  });

  it('shows a photo that is still being prepared without trying to load it', async () => {
    const queued = detail();
    queued.attachments = queued.attachments.map((a) => ({ ...a, status: 'processing' as const }));
    fetchMock.mockImplementation(async () => json(200, queued));
    renderPage();
    expect(await screen.findByRole('img', { name: /being prepared/ })).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/attachments/'))).toBe(false);
  });

  it('turns away a file that is too big or not a photo before uploading it', async () => {
    fetchMock.mockImplementation(async () => json(200, detail({ attachments: [] })));
    renderPage();
    const input = (await screen.findByText('Add photo')).querySelector('input') as HTMLInputElement;

    fireEvent.change(input, {
      target: { files: [new File(['x'], 'notes.pdf', { type: 'application/pdf' })] },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('JPEG, PNG or WebP');

    const big = new File([new Uint8Array(8 * 1024 * 1024 + 1)], 'big.jpg', { type: 'image/jpeg' });
    fireEvent.change(input, { target: { files: [big] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('over 8 MB');
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  });

  it('uploads a photo as multipart form data', async () => {
    fetchMock.mockImplementation(async (_input, init) =>
      init?.method === 'POST' ? json(201, detail()) : json(200, detail({ attachments: [] })),
    );
    renderPage();
    const input = (await screen.findByText('Add photo')).querySelector('input') as HTMLInputElement;
    fireEvent.change(input, {
      target: { files: [new File(['jpeg'], 'leak.jpg', { type: 'image/jpeg' })] },
    });

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        `/v1/requests/${id}/attachments`,
        expect.objectContaining({ method: 'POST', body: expect.any(FormData) }),
      ),
    );
    const [, init] = fetchMock.mock.calls.find(([, i]) => i?.method === 'POST') ?? [];
    expect(init?.headers).not.toHaveProperty('content-type');
  });

  it('resends a lost upload with the same Idempotency-Key, so it is stored once', async () => {
    let posts = 0;
    fetchMock.mockImplementation(async (_input, init) => {
      if (init?.method !== 'POST') return json(200, detail({ attachments: [] }));
      posts++;
      // The first attempt and both automatic retries are lost; "Try again" gets through.
      if (posts <= 3) throw new TypeError('Failed to fetch');
      return json(201, detail());
    });
    renderPage();
    const input = (await screen.findByText('Add photo')).querySelector('input') as HTMLInputElement;
    fireEvent.change(input, {
      target: { files: [new File(['jpeg'], 'leak.jpg', { type: 'image/jpeg' })] },
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }, { timeout: 6000 }));
    await waitFor(() => expect(posts).toBe(4));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument(),
    );
    const keys = fetchMock.mock.calls
      .filter(([, i]) => i?.method === 'POST')
      .map(([, i]) => (i?.headers as Record<string, string> | undefined)?.['idempotency-key']);
    expect(keys).toHaveLength(4);
    expect(keys[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(new Set(keys).size).toBe(1);
  }, 10_000);

  it('hides the upload control once the request cannot take more photos', async () => {
    fetchMock.mockImplementation(async (input) =>
      String(input).includes('/attachments/')
        ? new Response('jpeg', { status: 200, headers: { 'content-type': 'image/jpeg' } })
        : json(200, detail({ canAddPhotos: false })),
    );
    renderPage();
    await screen.findByRole('button', { name: /photo added by ben/i });
    expect(screen.queryByText('Add photo')).not.toBeInTheDocument();
  });
});

describe('RequestDetailPage AI helpers', () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal(
      'URL',
      Object.assign(URL, { createObjectURL: () => 'blob:photo', revokeObjectURL: () => {} }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  const otherId = '8b3e3e5a-3333-4e3e-9e3e-333333333333';
  function serve(opts: { helpers: boolean; hint?: unknown }) {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/attachments/')) return new Response('jpeg', { status: 200 });
      if (url.endsWith('/ai/features'))
        return json(200, { triage: true, duplicates: true, helpers: opts.helpers });
      if (url.endsWith('/duplicate-hint')) return json(200, { hint: opts.hint ?? null });
      if (url.endsWith('/ai/reply')) return json(200, { text: 'Thanks, Tom is booked for today.' });
      if (url.endsWith('/staff')) return json(200, []);
      if (url.endsWith('/ai/summary'))
        return json(200, { summary: 'Cold radiator; Tom assigned.' });
      return json(200, detail({ canAssign: true }));
    });
  }

  it('warns the manager about a likely duplicate, with a link to it', async () => {
    serve({
      helpers: false,
      hint: {
        request: { id: otherId, ref: 'BD-1001', title: 'Radiator cold', status: 'open' },
        reason: 'Both describe the cold bedroom radiator.',
        source: 'ai',
      },
    });
    renderPage();
    const banner = await screen.findByRole('complementary', { name: 'Possible duplicate' });
    expect(banner).toHaveTextContent('Both describe the cold bedroom radiator.');
    expect(screen.getByRole('link', { name: 'BD-1001' })).toHaveAttribute(
      'href',
      `/requests/${otherId}`,
    );
  });

  it('shows no banner when nothing looks alike', async () => {
    serve({ helpers: false });
    renderPage();
    await screen.findByText('Ben');
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        `/v1/requests/${id}/duplicate-hint`,
        expect.anything(),
      ),
    );
    expect(screen.queryByRole('complementary', { name: 'Possible duplicate' })).toBeNull();
  });

  it('drafts a reply into the comment box for staff to edit, when helpers are on', async () => {
    serve({ helpers: true });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Draft reply' }));
    expect(await screen.findByDisplayValue('Thanks, Tom is booked for today.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Summarize' }));
    expect(await screen.findByText('Cold radiator; Tom assigned.')).toBeInTheDocument();
  });

  it('never puts a draft for one request on another request opened meanwhile', async () => {
    let finishDraft: (r: Response) => void = () => {};
    serve({
      helpers: true,
      hint: {
        request: { id: otherId, ref: 'BD-1001', title: 'Radiator cold', status: 'open' },
        reason: 'Same radiator.',
        source: 'ai',
      },
    });
    const base = fetchMock.getMockImplementation();
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/ai/reply')) return new Promise<Response>((done) => (finishDraft = done));
      if (url.endsWith(`/requests/${otherId}`))
        return json(200, detail({ id: otherId, ref: 'BD-1001', canAssign: true }));
      return (base as typeof fetch)(input, init);
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Draft reply' }));
    fireEvent.click(await screen.findByRole('link', { name: 'BD-1001' }));
    // The second request's page has replaced the first: its reference is in the header.
    await waitFor(() =>
      expect(document.querySelector('span.font-mono')).toHaveTextContent('BD-1001'),
    );
    finishDraft(json(200, { text: 'A reply about the first request.' }));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByDisplayValue('A reply about the first request.')).toBeNull();
  });

  it('hides the AI buttons when helpers are off', async () => {
    serve({ helpers: false });
    renderPage();
    await screen.findByText('Ben');
    expect(screen.queryByRole('button', { name: 'Draft reply' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Summarize' })).toBeNull();
  });
});
