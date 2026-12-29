/**
 * Local-Only Grafana k6 Overload Suite (Up to 1,000 Concurrent VUs).
 * Refuses to run against any non-localhost URL.
 *
 * Run:
 *   k6 run scripts/load-test/overload-1k.k6.js
 *   k6 run -e TARGET_VUS=300 scripts/load-test/overload-1k.k6.js
 */
import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://127.0.0.1:8787';
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(BASE_URL)) {
  throw new Error(`REFUSED: Load test is strictly local-only. Got BASE_URL=${BASE_URL}`);
}

const PEAK_VUS = Number(__ENV.TARGET_VUS || 1000);
const PASSWORD = 'LoadTestPassword123!';
const RESOURCE_ID = '66660000-0000-4000-8000-000000000001';

export const options = {
  scenarios: {
    public_ssr: {
      executor: 'ramping-vus',
      exec: 'publicSsr',
      startVUs: 0,
      stages: [
        { duration: '1m', target: Math.round(PEAK_VUS * 0.1) },
        { duration: '2m', target: Math.round(PEAK_VUS * 0.25) },
        { duration: '2m', target: Math.round(PEAK_VUS * 0.25) },
        { duration: '30s', target: 0 },
      ],
    },
    student_learning: {
      executor: 'ramping-vus',
      exec: 'studentLearning',
      startVUs: 0,
      stages: [
        { duration: '1m', target: Math.round(PEAK_VUS * 0.2) },
        { duration: '2m', target: Math.round(PEAK_VUS * 0.65) },
        { duration: '2m', target: Math.round(PEAK_VUS * 0.65) },
        { duration: '30s', target: 0 },
      ],
    },
    heavy_pdf_downloads: {
      executor: 'ramping-vus',
      exec: 'heavyPdfDownload',
      startVUs: 0,
      stages: [
        { duration: '1m', target: Math.max(5, Math.round(PEAK_VUS * 0.04)) },
        { duration: '2m', target: Math.max(10, Math.round(PEAK_VUS * 0.1)) },
        { duration: '30s', target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{group:::ssr}': ['p(95)<500'],
    'http_req_duration{group:::api}': ['p(95)<800'],
  },
};

function vuIp() {
  const vu = __VU;
  return `10.0.${Math.floor(vu / 250) % 250}.${(vu % 250) + 1}`;
}

function loginStudent(index) {
  const email = `load-${String(((index - 1) % 5000) + 1).padStart(4, '0')}@local.test`;
  const headers = { 'CF-Connecting-IP': vuIp(), Origin: BASE_URL };
  const csrfRes = http.get(`${BASE_URL}/api/auth/csrf`, { headers });
  const csrf = csrfRes.cookies?.edu_csrf?.[0]?.value || '';
  const loginRes = http.post(
    `${BASE_URL}/api/auth/login`,
    JSON.stringify({ identifier: email, password: PASSWORD }),
    { headers: { ...headers, 'Content-Type': 'application/json', 'X-CSRF-Token': csrf } },
  );
  check(loginRes, { 'login 200': (r) => r.status === 200 });
  return { headers, csrf: loginRes.cookies?.edu_csrf?.[0]?.value || csrf };
}

export function publicSsr() {
  const headers = { 'CF-Connecting-IP': vuIp() };
  const r1 = http.get(`${BASE_URL}/ar`, { headers, tags: { group: 'ssr' } });
  check(r1, { 'ssr /ar 200': (r) => r.status === 200 });
  const r2 = http.get(`${BASE_URL}/api/catalog/courses`, { headers, tags: { group: 'api' } });
  check(r2, { 'catalog 200': (r) => r.status === 200 });
  sleep(1);
}

export function studentLearning() {
  const { headers } = loginStudent(__VU);
  const r1 = http.get(`${BASE_URL}/api/wallet/subscriptions`, { headers, tags: { group: 'api' } });
  check(r1, { 'my subscriptions 200': (r) => r.status === 200 });
  const r2 = http.get(`${BASE_URL}/api/wallet`, { headers, tags: { group: 'api' } });
  check(r2, { 'wallet 200': (r) => r.status === 200 });
  sleep(2);
}

export function heavyPdfDownload() {
  const { headers } = loginStudent(__VU + 2000);
  const res = http.get(`${BASE_URL}/api/learning/resources/${RESOURCE_ID}/download`, {
    headers,
    responseType: 'none',
    tags: { group: 'download' },
  });
  check(res, { '10MB PDF 200': (r) => r.status === 200 });
  sleep(2);
}
