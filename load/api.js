// Load test for the Building Desk API (k6). Run with load/run.sh, which prepares data first.
//
// It plays what a busy hour looks like for a 5,000-tenant estate: a few hundred tenants in the
// app at once (opening their list, reading a request, sometimes reporting or commenting), and
// staff on the portal (filtered lists, search, the dashboard). Everyone pauses between actions
// like a person does. TARGET sets the base URL; PEAK the number of tenants at once.
import { check, sleep } from 'k6';
import http from 'k6/http';

const BASE = __ENV.TARGET ?? 'http://api:3000';
const PEAK = Number(__ENV.PEAK ?? 200);
const sessions = JSON.parse(open('./.tokens.json'));

export const options = {
  scenarios: {
    tenants: {
      executor: 'ramping-vus',
      exec: 'tenant',
      stages: [
        { duration: '30s', target: PEAK },
        { duration: '2m', target: PEAK },
        { duration: '20s', target: 0 },
      ],
    },
    staff: {
      executor: 'constant-vus',
      exec: 'staff',
      vus: 12,
      duration: '2m50s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{kind:read}': ['p(95)<300'],
    'http_req_duration{kind:write}': ['p(95)<500'],
  },
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

const headers = (token, extra = {}) => ({
  headers: {
    authorization: `Bearer ${token}`,
    'accept-encoding': 'gzip',
    'content-type': 'application/json',
    ...extra,
  },
});
const read = { kind: 'read' };
const write = { kind: 'write' };
const pause = (min, max) => sleep(min + Math.random() * (max - min));

export function tenant() {
  // Each virtual user is one tenant for the whole test.
  const token = sessions.tenants[(__VU - 1) % sessions.tenants.length];
  const list = http.get(`${BASE}/v1/requests`, {
    ...headers(token),
    tags: { ...read, name: 'list' },
  });
  check(list, { 'list 200': (r) => r.status === 200 });
  pause(1, 3);

  const items = list.status === 200 ? list.json('items') : [];
  if (items.length) {
    const pick = items[Math.floor(Math.random() * items.length)];
    const detail = http.get(`${BASE}/v1/requests/${pick.id}`, {
      ...headers(token),
      tags: { ...read, name: 'detail' },
    });
    check(detail, { 'detail 200': (r) => r.status === 200 });
    pause(2, 5);

    if (Math.random() < 0.1) {
      const comment = http.post(
        `${BASE}/v1/requests/${pick.id}/comments`,
        JSON.stringify({ body: 'I am home all afternoon if that helps.' }),
        { ...headers(token), tags: { ...write, name: 'comment' } },
      );
      check(comment, { 'comment 201': (r) => r.status === 201 });
    }
  }

  if (Math.random() < 0.15) {
    const created = http.post(
      `${BASE}/v1/requests`,
      JSON.stringify({
        title: 'Radiator is cold',
        description: 'The bedroom radiator stays cold even with the heating on.',
        category: 'hvac',
        urgency: 'medium',
        entryAllowed: true,
        bestTime: 'morning',
      }),
      {
        ...headers(token, { 'idempotency-key': crypto.randomUUID() }),
        tags: { ...write, name: 'create' },
      },
    );
    check(created, { 'create 201': (r) => r.status === 201 });
  }
  pause(3, 8);
}

const FILTERS = [
  'status=open',
  'status=active',
  'urgency=urgent',
  'q=load',
  'category=plumbing',
  '',
];

export function staff() {
  const managers = __VU % 3 !== 0;
  const pool = managers ? sessions.managers : sessions.technicians;
  const token = pool[__VU % pool.length];
  const filter = FILTERS[Math.floor(Math.random() * FILTERS.length)];
  const list = http.get(`${BASE}/v1/requests?limit=50&${filter}`, {
    ...headers(token),
    tags: { ...read, name: 'staff list' },
  });
  check(list, { 'staff list 200': (r) => r.status === 200 });
  if (managers) {
    const dash = http.get(`${BASE}/v1/dashboard`, {
      ...headers(token),
      tags: { ...read, name: 'dashboard' },
    });
    check(dash, { 'dashboard 200': (r) => r.status === 200 });
  }
  pause(2, 5);
}
