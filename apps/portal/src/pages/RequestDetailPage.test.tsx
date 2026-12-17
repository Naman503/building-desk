import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RequestDetailPage } from './RequestDetailPage';

vi.mock('../lib/auth', () => ({
  useUser: () => ({
    id: 'u1',
    name: 'Maya',
    role: 'manager',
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
