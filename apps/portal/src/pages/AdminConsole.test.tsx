import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { allowed, homeFor } from '../App';
import { ActivityPage } from './ActivityPage';
import { AdminOverviewPage } from './AdminOverviewPage';
import { PeoplePage } from './PeoplePage';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const problem = (status: number, title: string) =>
  new Response(JSON.stringify({ title, status }), {
    status,
    headers: { 'content-type': 'application/problem+json' },
  });

function renderAt(ui: ReactNode, route = '/') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const fetchMock = vi.fn<typeof fetch>();
let preferences: { defaultBuildingId: string | null } = { defaultBuildingId: null };
beforeEach(() => {
  fetchMock.mockReset();
  preferences = { defaultBuildingId: null };
  // Pages around the one under test ask for these; each test mocks the rest.
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const get = (init?.method ?? 'GET') === 'GET';
    if (url.endsWith('/admin/preferences') && get) {
      return Promise.resolve(json(200, preferences));
    }
    if (url.endsWith('/admin/invites') && get) return Promise.resolve(json(200, []));
    return fetchMock(input, init);
  });
});
afterEach(() => vi.unstubAllGlobals());
const calls = () => fetchMock.mock.calls.map(([input]) => String(input));

describe('who opens what', () => {
  it('lets the admin read requests but not work them', () => {
    expect(allowed('admin', 'readers')).toBe(true);
    expect(allowed('admin', 'staff')).toBe(false);
    expect(allowed('admin', 'admin')).toBe(true);
    expect(allowed('manager', 'readers')).toBe(true);
    expect(allowed('technician', 'readers')).toBe(true);
    expect(allowed('tenant', 'readers')).toBe(false);
    expect(allowed('manager', 'admin')).toBe(false);
    expect(homeFor('admin')).toBe('/admin');
    expect(homeFor('manager')).toBe('/');
  });
});

const maple = { id: '11111111-1111-4111-8111-111111111111', name: 'Maple Court' };
const harbour = { id: '22222222-2222-4222-8222-222222222222', name: 'Harbour View' };
const buildings = [maple, harbour];

function overview(open = 4) {
  return {
    people: { tenants: 3, technicians: 3, managers: 2, admins: 1, suspended: 1 },
    requests: { open, emergencyOpen: 1, reported30: 9, fixed30: 5 },
    response: { firstResponseHours: 3.5, fixHours: 30, answeredWithinDay: 0.8 },
    weekly: Array.from({ length: 12 }, (_, i) => ({
      weekStart: `2026-10-${String(1 + i * 2).padStart(2, '0')}`,
      reported: i,
      fixed: i % 3,
      fixHours: null,
    })),
    backlogAge: { underDay: 1, oneToThree: 1, threeToSeven: 1, overWeek: 1 },
    buildings: [
      { ...maple, units: 6, occupied: 3, technicians: 2, open: 3, fixed30: 4, fixHours: 20 },
    ],
    byCategory: [{ category: 'plumbing', reported90: 4, fixHours: 12 }],
    technicians: [{ id: 't1', name: 'Priya Shah', open: 2, fixed30: 3, fixHours: 18 }],
  };
}

describe('AdminOverviewPage', () => {
  it('shows a skeleton, then the figures, and narrows to one building', async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/admin/buildings')) return json(200, buildings);
      return json(200, overview(url.includes('buildingId') ? 1 : 4));
    });
    renderAt(<AdminOverviewPage />, '/admin');
    expect(screen.getByRole('status', { name: 'Loading overview' })).toBeInTheDocument();
    expect(await screen.findByText('1 emergency')).toBeInTheDocument();
    expect(screen.getByText('80%')).toBeInTheDocument();
    expect(screen.getByText('Priya Shah')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Maple Court' })).toHaveAttribute(
      'href',
      `/requests?building=${maple.id}`,
    );
    expect(screen.getByRole('link', { name: '1 suspended' })).toBeInTheDocument();

    fireEvent.click(await screen.findByRole('button', { name: 'Harbour View' }));
    await waitFor(() =>
      expect(calls().some((c) => c.includes(`buildingId=${harbour.id}`))).toBe(true),
    );
    expect(screen.getByRole('button', { name: 'Harbour View' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('offers a retry when the figures cannot load', async () => {
    fetchMock.mockImplementation(async (input) =>
      String(input).endsWith('/admin/buildings')
        ? json(200, buildings)
        : problem(500, 'Something went wrong'),
    );
    renderAt(<AdminOverviewPage />, '/admin');
    expect(await screen.findByRole('button', { name: /Try again/ })).toBeInTheDocument();
  });
});

function person(overrides: Record<string, unknown> = {}) {
  return {
    id: '33333333-3333-4333-8333-333333333333',
    name: 'Ben Carter',
    email: 'ben@example.com',
    phone: '+44 7700 900123',
    role: 'tenant',
    status: 'active',
    buildings: ['Maple Court'],
    unit: '3B',
    joinedAt: '2026-11-01T10:00:00.000Z',
    lastSeenAt: null,
    requests: { total: 2, open: 1 },
    movedOut: false,
    lockedReason: null,
    ...overrides,
  };
}
const page = (items: unknown[]) => ({
  items,
  total: items.length,
  pageSize: 25,
  counts: { all: 9, tenant: 3, technician: 3, manager: 2, admin: 1 },
});

describe('PeoplePage', () => {
  it('lists people with counts, and suspends only after a confirmation', async () => {
    let status = 'active';
    fetchMock.mockImplementation(async (_input, init) => {
      if (init?.method === 'PUT') {
        status = JSON.parse(String(init.body)).status;
        return json(200, person({ status }));
      }
      return json(200, page([person({ status })]));
    });
    renderAt(<PeoplePage />, '/admin/people');
    expect(screen.getByRole('status', { name: 'Loading people' })).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: /Ben Carter/ }));
    expect(screen.getByRole('tab', { name: /Tenants/ })).toHaveTextContent('3');

    const panel = screen.getByRole('region', { name: "Ben Carter's details" });
    expect(within(panel).getByText('+44 7700 900123')).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole('button', { name: /Suspend access/ }));
    expect(within(panel).getByRole('button', { name: 'Suspend Ben' })).toHaveFocus();
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false);
    fireEvent.click(within(panel).getByRole('button', { name: 'Suspend Ben' }));
    await waitFor(() => expect(status).toBe('disabled'));
    expect(
      await within(panel).findByRole('button', { name: /Restore access/ }),
    ).toBeInTheDocument();
  });

  it('explains why an account cannot be suspended', async () => {
    fetchMock.mockResolvedValue(
      json(
        200,
        page([
          person({
            name: 'Asha Rao',
            role: 'admin',
            lockedReason: 'You cannot suspend your own account.',
          }),
        ]),
      ),
    );
    renderAt(<PeoplePage />, '/admin/people');
    fireEvent.click(await screen.findByRole('button', { name: /Asha Rao/ }));
    expect(screen.getByText('You cannot suspend your own account.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Suspend access/ })).not.toBeInTheDocument();
  });

  it('shows a moved-out tenant as such, with no way to restore them', async () => {
    fetchMock.mockResolvedValue(
      json(
        200,
        page([
          person({
            status: 'disabled',
            movedOut: true,
            buildings: [],
            unit: null,
            lockedReason: 'Their tenancy has ended. A manager can invite them to a unit again.',
          }),
        ]),
      ),
    );
    renderAt(<PeoplePage />, '/admin/people');
    expect(await screen.findByText('Moved out')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Ben Carter/ }));
    expect(screen.getByText(/tenancy has ended/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Restore access/ })).not.toBeInTheDocument();
  });

  it('says when nobody matches, and filters by role through the address', async () => {
    fetchMock.mockResolvedValue(json(200, page([])));
    renderAt(<PeoplePage />, '/admin/people');
    expect(await screen.findByText('Nobody matches')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Managers/ }));
    await waitFor(() => expect(calls()).toContain('/v1/admin/people?role=manager&page=1'));
  });

  it('offers a retry when the list cannot load', async () => {
    fetchMock.mockResolvedValue(problem(500, 'Something went wrong'));
    renderAt(<PeoplePage />, '/admin/people');
    expect(await screen.findByRole('button', { name: /Try again/ })).toBeInTheDocument();
  });
});

function item(overrides: Record<string, unknown> = {}) {
  return {
    id: crypto.randomUUID(),
    kind: 'requests',
    action: 'created',
    at: '2026-12-17T09:30:00.000Z',
    actor: { id: 'a', name: 'Ana Silva', role: 'tenant' },
    request: { id: 'r1', ref: 'BD-1001', title: 'Leaking tap' },
    subject: null,
    detail: null,
    internal: false,
    ...overrides,
  };
}

describe('ActivityPage', () => {
  it('groups by day, words each change, and loads older entries', async () => {
    fetchMock.mockImplementation(async (input) =>
      String(input).includes('before=')
        ? json(200, {
            items: [
              item({
                action: 'account_suspended',
                kind: 'accounts',
                request: null,
                subject: 'Ben Carter',
                at: '2026-12-10T12:00:00.000Z',
                actor: { id: 'x', name: 'Asha Rao', role: 'admin' },
              }),
            ],
            nextBefore: null,
          })
        : json(200, {
            items: [
              item(),
              item({
                action: 'comment',
                internal: true,
                actor: { id: 'm', name: 'Maya Lopez', role: 'manager' },
              }),
            ],
            nextBefore: 'cursor|33333333-3333-4333-8333-333333333333',
          }),
    );
    renderAt(<ActivityPage />, '/admin/activity');
    expect(await screen.findByText(/reported/)).toBeInTheDocument();
    expect(screen.getByText(/left a staff note on/)).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /BD-1001/ })[0]).toHaveAttribute(
      'href',
      '/requests/r1',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show older' }));
    expect(await screen.findByText(/suspended Ben Carter/)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: /10 December/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show older' })).not.toBeInTheDocument();
  });

  it('filters by kind and says when there is nothing', async () => {
    fetchMock.mockResolvedValue(json(200, { items: [], nextBefore: null }));
    renderAt(<ActivityPage />, '/admin/activity');
    expect(await screen.findByText('Nothing yet')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    await waitFor(() => expect(calls()).toContain('/v1/admin/activity?kind=settings'));
  });

  it('offers a retry when the log cannot load', async () => {
    fetchMock.mockResolvedValue(problem(500, 'Something went wrong'));
    renderAt(<ActivityPage />, '/admin/activity');
    expect(await screen.findByRole('button', { name: /Try again/ })).toBeInTheDocument();
  });
});
