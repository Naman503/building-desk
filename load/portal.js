// Many staff opening the portal at once: the page, then the script and style it links,
// as a browser with an empty cache would. Served by nginx (gzip on).
import { check } from 'k6';
import http from 'k6/http';

const BASE = __ENV.PORTAL ?? 'http://portal:80';

export const options = {
  scenarios: {
    openings: {
      executor: 'constant-arrival-rate',
      rate: 300,
      timeUnit: '1s',
      duration: '60s',
      preAllocatedVUs: 100,
      maxVUs: 400,
    },
  },
  thresholds: { http_req_failed: ['rate<0.01'], http_req_duration: ['p(95)<200'] },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
};

const gzip = { headers: { 'accept-encoding': 'gzip' } };

export default function () {
  const page = http.get(`${BASE}/`, { ...gzip, tags: { name: 'page' } });
  check(page, { 'page 200': (r) => r.status === 200 });
  const assets = [...String(page.body).matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => [
    'GET',
    `${BASE}${m[1]}`,
    null,
    { ...gzip, tags: { name: 'asset' } },
  ]);
  for (const res of http.batch(assets)) {
    check(res, { 'asset 200': (r) => r.status === 200 });
  }
}
