// Photo uploads while tenants browse: shows whether processing photos (re-encoding, removing
// location data, thumbnails) slows everyone else down. Upload size matches what the app sends.
import { check, sleep } from 'k6';
import http from 'k6/http';

const BASE = __ENV.TARGET ?? 'http://api:3000';
const sessions = JSON.parse(open('./.tokens.json'));
const photo = open('./photo.jpg', 'b');

export const options = {
  scenarios: {
    uploads: { executor: 'constant-vus', exec: 'upload', vus: 30, duration: '90s' },
    browsing: {
      executor: 'constant-vus',
      exec: 'browse',
      vus: 150,
      duration: '90s',
      startTime: '0s',
    },
  },
  thresholds: {
    'http_req_duration{name:list}': ['p(95)<300'],
    'http_req_duration{name:upload}': ['p(95)<3000'],
  },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
};

const auth = (token) => ({ authorization: `Bearer ${token}` });

export function upload() {
  // Uploaders are the last 30 tenants, so they do not share limits with the browsers.
  const token = sessions.tenants[sessions.tenants.length - __VU];
  const list = http.get(`${BASE}/v1/requests`, {
    headers: auth(token),
    tags: { name: 'own list' },
  });
  const items = list.status === 200 ? list.json('items') : [];
  if (!items.length) return;
  const res = http.post(
    `${BASE}/v1/requests/${items[__ITER % items.length].id}/attachments`,
    { file: http.file(photo, 'photo.jpg', 'image/jpeg') },
    {
      headers: { ...auth(token), 'idempotency-key': crypto.randomUUID() },
      tags: { name: 'upload' },
    },
  );
  check(res, {
    'upload ok (201, or 409/429 at the photo limits)': (r) => [201, 409, 429].includes(r.status),
  });
  sleep(4 + Math.random() * 2);
}

export function browse() {
  const token = sessions.tenants[__VU % 400];
  const res = http.get(`${BASE}/v1/requests`, {
    headers: { ...auth(token), 'accept-encoding': 'gzip' },
    tags: { name: 'list' },
  });
  check(res, { 'list 200': (r) => r.status === 200 });
  sleep(1 + Math.random() * 2);
}
