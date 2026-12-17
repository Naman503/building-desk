// Stress test: raises the request rate step by step to find where the API starts to slow down.
// Mixed reads and writes like api.js, but with no pauses: k6 starts requests at a set rate.
import { check } from 'k6';
import http from 'k6/http';

const BASE = __ENV.TARGET ?? 'http://api:3000';
const sessions = JSON.parse(open('./.tokens.json'));

export const options = {
  scenarios: {
    ramp: {
      executor: 'ramping-arrival-rate',
      startRate: 50,
      timeUnit: '1s',
      preAllocatedVUs: 200,
      maxVUs: 1500,
      stages: [
        { duration: '30s', target: 200 },
        { duration: '30s', target: 400 },
        { duration: '30s', target: 800 },
        { duration: '30s', target: 1200 },
        { duration: '30s', target: 1600 },
      ],
    },
  },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
};

export default function () {
  const token = sessions.tenants[Math.floor(Math.random() * sessions.tenants.length)];
  const params = {
    headers: {
      authorization: `Bearer ${token}`,
      'accept-encoding': 'gzip',
      'content-type': 'application/json',
    },
  };
  if (Math.random() < 0.1) {
    const res = http.post(
      `${BASE}/v1/requests`,
      JSON.stringify({
        title: 'Hallway light is out',
        description: 'The light outside the flat has stopped working.',
        category: 'electrical',
        urgency: 'low',
      }),
      { ...params, headers: { ...params.headers, 'idempotency-key': crypto.randomUUID() } },
    );
    check(res, {
      'create ok (201, or 429 at the per-user limit)': (r) => [201, 429].includes(r.status),
    });
  } else {
    const res = http.get(`${BASE}/v1/requests`, params);
    check(res, { 'list 200': (r) => r.status === 200 });
  }
}
