import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { durationParts, formatDateTime, formatHours } from '../lib/format';
import { AdminOverviewPage } from './AdminOverviewPage';
import { JoinPage } from './JoinPage';
import { PeoplePage } from './PeoplePage';
import { SettingsPage } from './SettingsPage';

vi.mock('../lib/auth', () => ({
  useUser: () => ({
    id: 'a1',
    name: 'Asha Rao',
    role: 'admin',
    email: 'admin@example.com',
    unit: null,
    buildingIds: [],
  }),
  useAuth: () => ({ status: 'signed-out', user: null }),
}));

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const problem = (status: number, code: string, title: string) =>
  new Response(JSON.stringify({ title, status, code }), {
    status,
    headers: { 'content-type': 'application/problem+json' },
  });

const maple = { id: '11111111-1111-4111-8111-111111111111', name: 'Maple Court' };
const harbour = { id: '22222222-2222-4222-8222-222222222222', name: 'Harbour View' };

function renderAt(ui: ReactNode, route: string, path = '*') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route path={path} element={ui} />
          <Route path="/" element={<p>Home page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

type Handler = (url: string, init?: RequestInit) => Response | undefined;
const fetchMock = vi.fn<typeof fetch>();
let handler: Handler = () => undefined;
beforeEach(() => {
  fetchMock.mockReset();
  handler = () => undefined;
  fetchMock.mockImplementation(async (input, init) => {
    const url = String(input);
    const res = handler(url, init);
    if (res) return res;
    if (url.endsWith('/admin/buildings')) return json(200, [harbour, maple]);
    if (url.endsWith('/admin/invites')) return json(200, []);
    return json(404, {});
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());
const calls = () => fetchMock.mock.calls.map(([input]) => String(input));
const bodyOf = (path: string, method: string) => {
  const call = fetchMock.mock.calls.find(
    ([input, init]) => String(input).endsWith(path) && init?.method === method,
  );
  return call ? JSON.parse(String(call[1]?.body)) : undefined;
};

describe('durations', () => {
  it('splits a number from its unit', () => {
    expect(durationParts(0.005)).toEqual({ value: '<1', unit: 'min' });
    expect(durationParts(0.5)).toEqual({ value: '30', unit: 'min' });
    expect(durationParts(4.46)).toEqual({ value: '4.5', unit: 'h' });
    expect(durationParts(20)).toEqual({ value: '20', unit: 'h' });
    expect(durationParts(24 * 3)).toEqual({ value: '3', unit: 'days' });
    expect(formatHours(30)).toBe('30 h');
  });

  it('adds the year to dates outside this year', () => {
    const year = new Date().getFullYear();
    expect(formatDateTime(`${year}-03-04T10:00:00Z`)).not.toContain(String(year));
    expect(formatDateTime(`${year + 1}-03-04T10:00:00Z`)).toContain(String(year + 1));
  });
});

const overview = {
  people: { tenants: 3, technicians: 3, managers: 2, admins: 1, suspended: 0 },
  requests: { open: 4, emergencyOpen: 0, reported30: 9, fixed30: 5 },
  response: { firstResponseHours: 0.4, fixHours: null, answeredWithinDay: null },
  weekly: [],
  backlogAge: { underDay: 0, oneToThree: 0, threeToSeven: 0, overWeek: 0 },
  buildings: [],
  byCategory: [],
  technicians: [],
};

describe('the building the console opens on', () => {
  it('opens on the saved building and can still show every building', async () => {
    handler = (url) => {
      if (url.endsWith('/admin/preferences')) return json(200, { defaultBuildingId: maple.id });
      if (url.includes('/admin/overview')) return json(200, overview);
      return undefined;
    };
    renderAt(<AdminOverviewPage />, '/admin');
    expect(await screen.findByText('24')).toBeInTheDocument();
    expect(screen.getByText('min')).toBeInTheDocument();
    expect(calls().find((c) => c.includes('/admin/overview'))).toContain(`buildingId=${maple.id}`);
    expect(calls().find((c) => c.includes('/admin/overview'))).toMatch(/tz=/);
    expect(await screen.findByRole('button', { name: 'Maple Court' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    fireEvent.click(screen.getByRole('button', { name: 'All buildings' }));
    await waitFor(() =>
      expect(
        calls()
          .filter((c) => c.includes('/admin/overview'))
          .at(-1),
      ).not.toContain('buildingId'),
    );
  });

  it('is chosen on the Settings page and saved to the account', async () => {
    handler = (url, init) => {
      if (url.endsWith('/admin/preferences') && init?.method === 'PUT')
        return json(200, JSON.parse(String(init.body)));
      if (url.endsWith('/admin/preferences')) return json(200, { defaultBuildingId: null });
      return undefined;
    };
    renderAt(<SettingsPage />, '/settings');
    expect(await screen.findByRole('radio', { name: /Every building/ })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: /Harbour View/ }));
    fireEvent.click(screen.getByRole('radio', { name: /Maple Court/ }));
    await waitFor(() =>
      expect(bodyOf('/admin/preferences', 'PUT')).toEqual({ defaultBuildingId: maple.id }),
    );
    expect(await screen.findByRole('radio', { name: /Maple Court/ })).toBeChecked();
    // Moving through the choices quickly saves only where it stops.
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(1);
  });
});

describe('adding people', () => {
  const page = {
    items: [],
    total: 0,
    pageSize: 25,
    counts: { all: 0, tenant: 0, technician: 0, manager: 0, admin: 0 },
  };

  it('invites a technician to buildings and shows the code once, with where to use it', async () => {
    handler = (url, init) => {
      if (url.includes('/admin/people')) return json(200, page);
      if (url.endsWith('/admin/invites') && init?.method === 'POST')
        return json(201, {
          id: '33333333-3333-4333-8333-333333333333',
          name: 'Nia Brooks',
          email: 'nia@example.com',
          role: 'technician',
          place: 'Harbour View',
          status: 'pending',
          expiresAt: '2026-12-25T10:00:00.000Z',
          createdAt: '2026-12-18T10:00:00.000Z',
          invitedBy: 'Asha Rao',
          code: 'K7P2QX9M',
        });
      return undefined;
    };
    renderAt(<PeoplePage />, '/admin/people');
    fireEvent.click(await screen.findByRole('button', { name: /Add person/ }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Full name'), {
      target: { value: 'Nia Brooks' },
    });
    fireEvent.change(within(dialog).getByLabelText('Email'), {
      target: { value: 'nia@example.com' },
    });
    const create = within(dialog).getByRole('button', { name: 'Create invite' });
    expect(create).toBeDisabled();
    fireEvent.click(await within(dialog).findByRole('checkbox', { name: /Harbour View/ }));
    fireEvent.click(create);
    expect(await within(dialog).findByText('K7P2QX9M')).toBeInTheDocument();
    expect(bodyOf('/admin/invites', 'POST')).toMatchObject({
      role: 'technician',
      buildingIds: [harbour.id],
    });
    expect(within(dialog).getByText(/\/join/)).toBeInTheDocument();
  });

  it('offers only empty units for a tenant and explains a refusal', async () => {
    handler = (url, init) => {
      if (url.includes('/admin/people')) return json(200, page);
      if (url.endsWith('/admin/units'))
        return json(200, [
          {
            id: '44444444-4444-4444-8444-444444444444',
            label: '2A',
            building: maple,
            tenant: { id: 't', name: 'Ana Silva', email: 'a@x', phone: null },
            pendingInvite: null,
          },
          {
            id: '55555555-5555-4555-8555-555555555555',
            label: '3C',
            building: maple,
            tenant: null,
            pendingInvite: null,
          },
        ]);
      if (url.endsWith('/admin/invites') && init?.method === 'POST')
        return problem(409, 'account_exists', 'An account with this email already exists');
      return undefined;
    };
    renderAt(<PeoplePage />, '/admin/people');
    fireEvent.click(await screen.findByRole('button', { name: /Add person/ }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('radio', { name: /Tenant/ }));
    expect(
      await within(dialog).findByRole('option', { name: /2A · Ana Silva lives here/ }),
    ).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('Unit'), {
      target: { value: '55555555-5555-4555-8555-555555555555' },
    });
    fireEvent.change(within(dialog).getByLabelText('Full name'), { target: { value: 'Sam Lee' } });
    fireEvent.change(within(dialog).getByLabelText('Email'), {
      target: { value: 'sam@example.com' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create invite' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('already exists');
  });

  it('lists invites and cancels a waiting one', async () => {
    let revoked = false;
    handler = (url, init) => {
      if (url.includes('/admin/invites/') && init?.method === 'DELETE') {
        revoked = true;
        return new Response(null, { status: 204 });
      }
      if (url.endsWith('/admin/invites'))
        return json(200, [
          {
            id: '66666666-6666-4666-8666-666666666666',
            name: 'Rui Costa',
            email: 'rui@example.com',
            role: 'admin',
            place: 'Whole organisation',
            status: revoked ? 'revoked' : 'pending',
            expiresAt: '2026-12-25T10:00:00.000Z',
            createdAt: '2026-12-18T10:00:00.000Z',
            invitedBy: 'Asha Rao',
          },
        ]);
      if (url.includes('/admin/people')) return json(200, page);
      return undefined;
    };
    renderAt(<PeoplePage />, '/admin/people?view=invites');
    expect(await screen.findByText('Rui Costa')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Invites/ })).toHaveTextContent('1');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel the invite for Rui Costa' }));
    expect(await screen.findByText('Cancelled')).toBeInTheDocument();
  });

  it('changes where a technician works', async () => {
    const leo = {
      id: '77777777-7777-4777-8777-777777777777',
      name: 'Leo Martins',
      email: 'leo@example.com',
      phone: null,
      role: 'technician',
      status: 'active',
      buildings: ['Harbour View'],
      buildingIds: [harbour.id],
      unit: null,
      joinedAt: '2026-11-01T10:00:00.000Z',
      lastSeenAt: null,
      requests: { total: 2, open: 1 },
      movedOut: false,
      lockedReason: null,
    };
    handler = (url, init) => {
      if (url.endsWith('/buildings') && init?.method === 'PUT')
        return json(200, { ...leo, buildings: ['Harbour View', 'Maple Court'] });
      if (url.includes('/admin/people')) return json(200, { ...page, items: [leo], total: 1 });
      return undefined;
    };
    renderAt(<PeoplePage />, '/admin/people');
    fireEvent.click(await screen.findByRole('button', { name: /Leo Martins/ }));
    fireEvent.click(screen.getByRole('button', { name: /Change/ }));
    fireEvent.click(await screen.findByRole('checkbox', { name: /Maple Court/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(bodyOf(`/admin/people/${leo.id}/buildings`, 'PUT')).toEqual({
        buildingIds: [harbour.id, maple.id],
      }),
    );
  });
});

describe('JoinPage', () => {
  it('checks the password, creates the account and signs in', async () => {
    handler = (url) =>
      url.endsWith('/auth/invites/accept')
        ? json(200, {
            accessToken: 't',
            accessTokenExpiresAt: '2026-12-18T11:00:00.000Z',
            user: {
              id: 'n',
              name: 'Nia',
              email: 'nia@example.com',
              role: 'technician',
              unit: null,
              buildingIds: [],
            },
          })
        : undefined;
    renderAt(<JoinPage />, '/join', '/join');
    fireEvent.change(screen.getByLabelText('Invite code'), { target: { value: 'k7p2qx9m' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'nia@example.com' } });
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'short' } });
    expect(screen.getByText('Use at least 10 characters')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Create account/ })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'a strong pass 1' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Create account/ }));
    expect(await screen.findByText('Home page')).toBeInTheDocument();
    expect(bodyOf('/auth/invites/accept', 'POST')).toEqual({
      code: 'K7P2QX9M',
      email: 'nia@example.com',
      password: 'a strong pass 1',
      client: 'web',
    });
  });

  it('says why a code did not work', async () => {
    handler = (url) =>
      url.endsWith('/auth/invites/accept')
        ? problem(400, 'use_app', 'Tenant invites are used in the Building Desk app')
        : undefined;
    renderAt(<JoinPage />, '/join', '/join');
    fireEvent.change(screen.getByLabelText('Invite code'), { target: { value: 'ABCD2345' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'sam@example.com' } });
    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'a strong pass 1' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Create account/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Building Desk app');
  });
});
