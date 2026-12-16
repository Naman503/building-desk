import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DashboardPage } from './DashboardPage';

vi.mock('../lib/auth', () => ({
  useUser: () => ({
    id: 'u1',
    name: 'Maya Fernandes',
    role: 'manager',
    email: 'm@x',
    unit: null,
    buildingIds: ['b'],
  }),
}));

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const heating = {
  id: '6f1c1c3e-1111-4c1c-9c1c-111111111111',
  ref: 'BD-1003',
  title: 'No heating in bedroom',
  category: 'hvac',
  urgency: 'high',
  status: 'open',
  location: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  resolvedAt: null,
  building: { id: 'b', name: 'Maple Court' },
  unit: { id: 'u', label: '3B' },
  tenant: { id: 't', name: 'Ben' },
  assignee: null,
  duplicateOf: null,
  attachmentCount: 0,
};
const empty = { items: [], total: 0 };
const day = (i: number) => ({
  date: new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10),
  created: i === 0 ? 2 : 0,
  resolved: 0,
});
const dashboard = (queues: object, needsAttention = 0) => ({
  needsAttention,
  queues: { urgent: empty, unassigned: empty, stale: empty, resolved: empty, ...queues },
  trend: Array.from({ length: 14 }, (_, i) => day(13 - i)),
  activeByCategory: { hvac: 1 },
  activity: [
    {
      id: '6f1c1c3e-2222-4c1c-9c1c-111111111111',
      type: 'created',
      createdAt: new Date().toISOString(),
      actor: { name: 'Ben Carter', role: 'tenant' },
      request: { id: heating.id, ref: 'BD-1003', title: heating.title },
      internal: false,
      to: null,
      excerpt: null,
    },
  ],
});

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('DashboardPage', () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  function respond(body: () => Response) {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith('/v1/dashboard?tz=')) return body();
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

  it('opens on the first queue with work and says how much needs attention', async () => {
    respond(() =>
      json(
        200,
        dashboard(
          { urgent: { items: [heating], total: 1 }, unassigned: { items: [heating], total: 1 } },
          1,
        ),
      ),
    );
    renderPage();
    expect(await screen.findByText('1 thing needs your attention.')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Urgent/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('link', { name: 'No heating in bedroom' })).toBeInTheDocument();
    expect(screen.getByText('2 reported, 0 fixed')).toBeInTheDocument();

    // Arrow keys move between queues, as tabs should.
    fireEvent.keyDown(screen.getByRole('tab', { name: /Urgent/ }), { key: 'ArrowRight' });
    const next = screen.getByRole('tab', { name: /Needs a technician/ });
    expect(next).toHaveAttribute('aria-selected', 'true');
    expect(next).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Assign' })).toBeInTheDocument();
  });

  it('says when nothing needs attention', async () => {
    respond(() => json(200, dashboard({})));
    renderPage();
    expect(await screen.findByText('Nothing needs you right now. Nice work.')).toBeInTheDocument();
    expect(screen.getByText('All clear')).toBeInTheDocument();
  });

  it('offers a retry when the dashboard cannot load', async () => {
    respond(() => json(500, { code: 'internal_error', title: 'Something went wrong' }));
    renderPage();
    expect(await screen.findByText('Could not load the dashboard.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
