#!/usr/bin/env node
/**
 * ULTIMATE 1,000-VU SIMULTANEOUS LOCAL OVERLOAD STORM FOR FAYQ
 * Runs 100% locally against http://127.0.0.1:8787 (refuses any non-localhost URL).
 *
 * Simultaneous 1,000-VU traffic mix:
 *   - 500 VUs: Public SSR & Catalog (/ar, /en, /api/catalog/courses, 110-lesson outline)
 *   - 300 VUs: Authenticated Student Learning (/api/wallet, /api/wallet/subscriptions, 110-lesson outline)
 *   - 150 VUs: Flash-Sale Coupon Rush on 50-use FLASH50 (all 150 racing simultaneously!)
 *   -  40 VUs: Concurrent 10 MiB PDF Downloads (400 MiB streamed simultaneously from R2)
 *   -  10 VUs: Admin Heavy Ops (At-Risk Radar, 5,000-row CSV exports, ALL 5,000-student announcement)
 */
import { execSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';

const BASE = 'http://127.0.0.1:8787';
const ORIGIN = 'http://localhost:8080';
const PASSWORD = 'LoadTestPassword123!';
const RESOURCE_ID = '66660000-0000-4000-8000-000000000001';
const COURSE2_PLAN_ID = '44440000-0000-4000-8000-000000000002';

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx].toFixed(1));
}

function sampleWorkerdRamMb() {
  if (process.platform !== 'win32') return 0;
  try {
    const out = execSync(
      'powershell -NoProfile -Command "(Get-Process workerd -ErrorAction SilentlyContinue | Measure-Object WorkingSet64 -Sum).Sum"',
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    ).trim();
    const bytes = Number(out || 0);
    return Number.isFinite(bytes) ? Number((bytes / (1024 * 1024)).toFixed(1)) : 0;
  } catch {
    return 0;
  }
}

function extractCookies(res) {
  const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  const jar = {};
  for (const line of raw) {
    const pair = line.split(';')[0];
    const eq = pair.indexOf('=');
    if (eq > 0) jar[pair.slice(0, eq).trim()] = pair.slice(eq + 1).trim();
  }
  return jar;
}

function cookieHeader(jar) {
  return Object.entries(jar)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

async function login(email, ip, attempt = 0) {
  const baseHeaders = { 'CF-Connecting-IP': ip, Origin: ORIGIN };
  const csrfRes = await fetch(`${BASE}/api/auth/csrf`, { headers: baseHeaders });
  const jar = extractCookies(csrfRes);
  const csrf = jar['edu_csrf'] || '';
  const loginRes = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: {
      ...baseHeaders,
      'Content-Type': 'application/json',
      Cookie: cookieHeader(jar),
      'X-CSRF-Token': csrf,
    },
    body: JSON.stringify({ identifier: email, password: PASSWORD }),
  });
  const loginJar = { ...jar, ...extractCookies(loginRes) };
  if (loginRes.status === 503 && attempt < 3) {
    await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
    return login(email, ip, attempt + 1);
  }
  if (loginRes.status !== 200) {
    throw new Error(`Login failed for ${email}: HTTP ${loginRes.status}`);
  }
  return {
    headers: {
      ...baseHeaders,
      Cookie: cookieHeader(loginJar),
      'X-CSRF-Token': loginJar['edu_csrf'] || csrf,
    },
  };
}

function createStats(name) {
  return { name, latencies: [], statuses: {}, ok: 0, fail: 0, http500: 0 };
}

async function track(stats, fn) {
  const t0 = performance.now();
  try {
    const status = await fn();
    stats.latencies.push(performance.now() - t0);
    stats.statuses[status] = (stats.statuses[status] || 0) + 1;
    if (status >= 200 && status < 400) stats.ok++;
    else stats.fail++;
    if (status === 500) stats.http500++;
  } catch {
    stats.latencies.push(performance.now() - t0);
    stats.statuses['NET_ERR'] = (stats.statuses['NET_ERR'] || 0) + 1;
    stats.fail++;
  }
}

function summarize(stats, elapsedSec) {
  stats.latencies.sort((a, b) => a - b);
  const total = stats.ok + stats.fail;
  return {
    scenario: stats.name,
    requests: total,
    rps: Number((total / Math.max(elapsedSec, 0.001)).toFixed(1)),
    p50Ms: percentile(stats.latencies, 50),
    p95Ms: percentile(stats.latencies, 95),
    p99Ms: percentile(stats.latencies, 99),
    http500: stats.http500,
    statuses: stats.statuses,
  };
}

async function main() {
  console.log('[ultimate-1000vu] Pre-authenticating 490 student VUs + 1 admin VU (waves of 20)...');
  const studentSessions = [];
  for (let offset = 0; offset < 490; offset += 20) {
    const wave = await Promise.all(
      Array.from({ length: Math.min(20, 490 - offset) }, (_, idx) => {
        const n = offset + idx + 1;
        return login(
          `load-${String(n).padStart(4, '0')}@local.test`,
          `10.5.${Math.floor(n / 250)}.${(n % 250) + 1}`,
        );
      }),
    );
    studentSessions.push(...wave);
  }
  const admin = await login('load-admin@local.test', '10.9.0.1');

  const sPublic = createStats('1_public_ssr_catalog_500vu');
  const sStudent = createStats('2_student_learning_300vu');
  const sFlash = createStats('3_flash_coupon_race_150vu_for_50');
  const sPdf = createStats('4_10mb_pdf_stream_40vu_400mb');
  const sAdmin = createStats('5_admin_heavy_ops_10vu');

  let peakRamMb = sampleWorkerdRamMb();
  const ramTimer = setInterval(() => {
    const cur = sampleWorkerdRamMb();
    if (cur > peakRamMb) peakRamMb = cur;
  }, 400);

  console.log('[ultimate-1000vu] LAUNCHING 1,000 SIMULTANEOUS VIRTUAL USERS...');
  const stormStart = performance.now();

  await Promise.all([
    // 500 concurrent public SSR/Catalog VUs (2 requests each = 1,000 reqs)
    ...Array.from({ length: 500 }, (_, w) =>
      (async () => {
        const ip = `10.10.${Math.floor(w / 250)}.${(w % 250) + 1}`;
        const urls = [
          `${BASE}/ar`,
          `${BASE}/en`,
          `${BASE}/api/catalog/courses`,
          `${BASE}/api/catalog/courses/load-course-1/outline`,
        ];
        for (let i = 0; i < 2; i++) {
          await track(sPublic, async () => {
            const res = await fetch(urls[(w + i) % urls.length], {
              headers: { 'CF-Connecting-IP': ip },
            });
            await res.arrayBuffer();
            return res.status;
          });
        }
      })(),
    ),

    // 300 concurrent authenticated students (2 requests each = 600 reqs)
    ...Array.from({ length: 300 }, (_, w) =>
      (async () => {
        const sess = studentSessions[w];
        const urls = [
          `${BASE}/api/wallet`,
          `${BASE}/api/wallet/subscriptions`,
          `${BASE}/api/catalog/courses/load-course-1/outline`,
        ];
        for (let i = 0; i < 2; i++) {
          await track(sStudent, async () => {
            const res = await fetch(urls[(w + i) % urls.length], { headers: sess.headers });
            await res.arrayBuffer();
            return res.status;
          });
        }
      })(),
    ),

    // 150 concurrent students ALL racing for the 50-use FLASH50 coupon
    ...Array.from({ length: 150 }, (_, w) =>
      track(sFlash, async () => {
        const sess = studentSessions[300 + w];
        const res = await fetch(`${BASE}/api/wallet/purchases`, {
          method: 'POST',
          headers: { ...sess.headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            planId: COURSE2_PLAN_ID,
            couponCode: 'FLASH50',
            idempotencyKey: `ultimate-flash-${w}-${Date.now()}`,
          }),
        });
        await res.arrayBuffer();
        return res.status;
      }),
    ),

    // 40 concurrent 10 MiB PDF downloads (400 MiB streamed simultaneously!)
    ...Array.from({ length: 40 }, (_, w) =>
      track(sPdf, async () => {
        const sess = studentSessions[450 + w];
        const res = await fetch(`${BASE}/api/learning/resources/${RESOURCE_ID}/download`, {
          headers: sess.headers,
        });
        if (res.body) {
          for await (const _chunk of res.body) {
            // drain stream
          }
        }
        return res.status;
      }),
    ),

    // 10 concurrent Admin heavy ops (At-Risk Radar, 5k CSV exports, 1 ALL 5k announcement)
    ...Array.from({ length: 10 }, (_, w) =>
      track(sAdmin, async () => {
        if (w === 0) {
          const res = await fetch(`${BASE}/api/admin/ops/announcements`, {
            method: 'POST',
            headers: { ...admin.headers, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              audience: 'ALL',
              titleAr: 'اختبار العاصفة 1000 مستخدم',
              titleEn: '1000-VU Storm Broadcast',
              bodyAr: 'رسالة اختبار ضغط متزامن.',
              bodyEn: 'Concurrent overload test message.',
            }),
          });
          await res.arrayBuffer();
          return res.status;
        }
        const url =
          w % 2 === 0
            ? `${BASE}/api/admin/ops/exports/subscriptions`
            : `${BASE}/api/admin/ops/at-risk-students?inactiveDays=7&limit=50`;
        const res = await fetch(url, { headers: admin.headers });
        await res.arrayBuffer();
        return res.status;
      }),
    ),
  ]);

  const elapsedSec = (performance.now() - stormStart) / 1000;
  clearInterval(ramTimer);
  peakRamMb = Math.max(peakRamMb, sampleWorkerdRamMb());

  const all = [sPublic, sStudent, sFlash, sPdf, sAdmin];
  const totalReqs = all.reduce((acc, s) => acc + s.ok + s.fail, 0);
  const total500 = all.reduce((acc, s) => acc + s.http500, 0);

  console.log('\n=== ULTIMATE 1,000-VU SIMULTANEOUS STORM SUMMARY ===');
  for (const s of all) {
    console.log(JSON.stringify(summarize(s, elapsedSec)));
  }
  console.log(
    JSON.stringify({
      totalVirtualUsers: 1000,
      totalRequests: totalReqs,
      stormDurationSec: Number(elapsedSec.toFixed(2)),
      aggregateRps: Number((totalReqs / Math.max(elapsedSec, 0.001)).toFixed(1)),
      totalHttp500: total500,
      peakWorkerdRamMb: peakRamMb,
    }),
  );
}

main().catch((err) => {
  console.error('[ultimate-1000vu] ERROR:', err);
  process.exit(1);
});
