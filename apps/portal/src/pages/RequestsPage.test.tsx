import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RequestsPage } from './RequestsPage';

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

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function renderPage(route = '/requests') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[route]}>
        <RequestsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const summary = {
  id: '6f1c1c3e-1111-4c1c-9c1c-111111111111',
  ref: 'BD-1003',
  title: 'No heating in bedroom',
  category: 'hvac',
  urgency: 'high',
  status: 'open',
  location: 'Bedroom',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  building: { id: 'b', name: 'Maple Court' },
  unit: { id: 'u', label: '3B' },
  tenant: { id: 't', name: 'Ben' },
  assignee: null,
  duplicateOf: null,
  attachmentCount: 0,
};

describe('RequestsPage', () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  function respond(list: () => Response) {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith('/v1/requests')) return list();
      if (url === '/v1/stats')
        return json(200, {
          byStatus: {},
          activeByUrgency: {},
          unassigned: 1,
          medianResolutionHours: null,
        });
      return json(200, []);
    });
  }

  it('shows requests with their reference, unit and status', async () => {
    respond(() => json(200, { items: [summary], nextCursor: null }));
    renderPage();
    expect(await screen.findByText('No heating in bedroom')).toBeInTheDocument();
    expect(screen.getByText(/BD-1003/)).toBeInTheDocument();
    expect(screen.getByText('Unassigned', { selector: 'span' })).toBeInTheDocument();
  });

  it('explains an empty list', async () => {
    respond(() => json(200, { items: [], nextCursor: null }));
    renderPage();
    expect(await screen.findByText('Nothing here')).toBeInTheDocument();
  });

  it('offers to clear filters when filters hide everything', async () => {
    respond(() => json(200, { items: [], nextCursor: null }));
    renderPage('/requests?urgency=emergency');
    expect(await screen.findByText('No requests match these filters')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeInTheDocument();
  });

  it('shows the error and a retry button when loading fails', async () => {
    respond(() => json(500, { code: 'internal_error', title: 'Something went wrong' }));
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
