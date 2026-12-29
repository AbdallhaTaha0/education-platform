#!/usr/bin/env node
/**
 * Zero-dependency Local-Only Load & Cloudflare $5-Plan Limit Benchmark Runner for FAYQ.
 * Runs against http://127.0.0.1:8787 (refuses any non-localhost URL).
 *
 * Usage:
 *   node scripts/load-test/run-local-load.mjs [--base=http://127.0.0.1:8787] [--concurrency=50]
 */
import { execSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';

const baseArg = process.argv.find((a) => a.startsWith('--base='));
const BASE = baseArg ? baseArg.split('=')[1] : 'http://127.0.0.1:8787';
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(BASE)) {
  console.error(`REFUSED: Load runner is strictly local-only. Got ${BASE}`);
  process.exit(1);
}

const originArg = process.argv.find((a) => a.startsWith('--origin='));
const ORIGIN = originArg ? originArg.split('=')[1] : 'http://localhost:8080';
const concArg = process.argv.find((a) => a.startsWith('--concurrency='));
const CONCURRENCY = concArg ? Math.max(5, Math.min(500, Number(concArg.split('=')[1]))) : 40;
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

async function login(email, ip) {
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
  if (loginRes.status !== 200) {
    throw new Error(`Login failed for ${email}: HTTP ${loginRes.status} ${await loginRes.text()}`);
  }
  return {
    headers: {
      ...baseHeaders,
      Cookie: cookieHeader(loginJar),
      'X-CSRF-Token': loginJar['edu_csrf'] || csrf,
    },
  };
}

async function runStage(name, concurrency, iterationsPerWorker, taskFn) {
  const latencies = [];
  let okCount = 0;
  let errCount = 0;
  const statuses = {};
  let peakRamMb = sampleWorkerdRamMb();

  const ramTimer = setInterval(() => {
    const current = sampleWorkerdRamMb();
    if (current > peakRamMb) peakRamMb = current;
  }, 400);

  const started = performance.now();
  await Promise.all(
    Array.from({ length: concurrency }, async (_, workerIdx) => {
      for (let i = 0; i < iterationsPerWorker; i++) {
        const t0 = performance.now();
        try {
          const status = await taskFn(workerIdx, i);
          const dt = performance.now() - t0;
          latencies.push(dt);
          statuses[status] = (statuses[status] || 0) + 1;
          if (status >= 200 && status < 400) okCount++;
          else errCount++;
        } catch {
          latencies.push(performance.now() - t0);
          statuses['NET_ERR'] = (statuses['NET_ERR'] || 0) + 1;
          errCount++;
        }
      }
    }),
  );
  const elapsedSec = (performance.now() - started) / 1000;
  clearInterval(ramTimer);
  peakRamMb = Math.max(peakRamMb, sampleWorkerdRamMb());

  latencies.sort((a, b) => a - b);
  const total = okCount + errCount;
  const result = {
    stage: name,
    concurrency,
    totalRequests: total,
    rps: Number((total / Math.max(elapsedSec, 0.001)).toFixed(1)),
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    p99Ms: percentile(latencies, 99),
    errorRatePct: Number(((errCount / Math.max(total, 1)) * 100).toFixed(2)),
    peakWorkerdRamMb: peakRamMb,
    statuses,
  };
  console.log(JSON.stringify(result));
  return result;
}

async function main() {
  console.log(`[local-load] Target: ${BASE} | Base concurrency: ${CONCURRENCY}`);
  const health = await fetch(`${BASE}/api/health/ready`);
  if (health.status !== 200) {
    throw new Error(`Health check failed: HTTP ${health.status}`);
  }

  // Stage 1: Heavy Public SSR + Catalog Surge (e.g. 200 concurrent × 5 = 1,000 reqs)
  await runStage('1_public_ssr_and_catalog', CONCURRENCY, 5, async (w, i) => {
    const ip = `10.1.${Math.floor(w / 250)}.${(w % 250) + 1}`;
    const url = i % 2 === 0 ? `${BASE}/ar` : `${BASE}/api/catalog/courses`;
    const res = await fetch(url, { headers: { 'CF-Connecting-IP': ip } });
    await res.arrayBuffer();
    return res.status;
  });

  // Stage 2: 100 Concurrent Authenticated Students (Login + My Courses + Wallet + 110-Lesson Outline)
  const authWorkers = Math.min(100, CONCURRENCY);
  const authSessions = [];
  // Batch logins in waves of 25 to avoid local ephemeral socket exhaustion during login handshake
  for (let offset = 0; offset < authWorkers; offset += 25) {
    const slice = await Promise.all(
      Array.from({ length: Math.min(25, authWorkers - offset) }, (_, idx) => {
        const n = offset + idx + 1;
        return login(`load-${String(n).padStart(4, '0')}@local.test`, `10.2.${Math.floor(n / 250)}.${(n % 250) + 1}`);
      }),
    );
    authSessions.push(...slice);
  }
  await runStage('2_authenticated_student_learning_burst', authWorkers, 3, async (w, i) => {
    const endpoints = [
      `${BASE}/api/wallet`,
      `${BASE}/api/wallet/subscriptions`,
      `${BASE}/api/catalog/courses/load-course-1/outline`,
    ];
    const res = await fetch(endpoints[i % endpoints.length], {
      headers: authSessions[w].headers,
    });
    await res.arrayBuffer();
    return res.status;
  });

  // Stage 3: 80 Concurrent Students Racing for 50-Use FLASH50 Coupon (MutexDO + D1 Balance Integrity Stress)
  const raceWorkers = Math.min(80, authSessions.length);
  await runStage('3_flash_coupon_race_80_for_50', raceWorkers, 1, async (w) => {
    const res = await fetch(`${BASE}/api/wallet/purchases`, {
      method: 'POST',
      headers: { ...authSessions[w].headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        planId: COURSE2_PLAN_ID,
        couponCode: 'FLASH50',
        idempotencyKey: `load-flash-race-${w}-${Date.now()}`,
      }),
    });
    await res.arrayBuffer();
    return res.status;
  });

  // Stage 4: 25 Concurrent 10 MiB PDF Downloads (250 MiB Streamed Concurrently from Local R2)
  const pdfWorkers = Math.min(25, authSessions.length);
  await runStage('4_concurrent_10mb_pdf_downloads', pdfWorkers, 1, async (w) => {
    const res = await fetch(`${BASE}/api/learning/resources/${RESOURCE_ID}/download`, {
      headers: authSessions[w].headers,
    });
    if (res.body) {
      for await (const _chunk of res.body) {
        // drain
      }
    }
    return res.status;
  });

  // Stage 5: Admin Heavy Queries on 5,000-Student Dataset (At-Risk Radar + 5k CSV Export)
  const admin = await login('load-admin@local.test', '10.3.0.1');
  await runStage('5_admin_at_risk_radar_5k', 4, 2, async () => {
    const res = await fetch(`${BASE}/api/admin/ops/at-risk-students?inactiveDays=7&limit=50`, {
      headers: admin.headers,
    });
    await res.arrayBuffer();
    return res.status;
  });

  await runStage('6_admin_csv_export_5k', 2, 1, async () => {
    const res = await fetch(`${BASE}/api/admin/ops/exports/subscriptions`, {
      headers: admin.headers,
    });
    await res.arrayBuffer();
    return res.status;
  });

  // Stage 7: Admin Bulk Announcement to ALL 5,000 Students
  await runStage('7_admin_bulk_announcement_5k', 1, 1, async () => {
    const res = await fetch(`${BASE}/api/admin/ops/announcements`, {
      method: 'POST',
      headers: { ...admin.headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        audience: 'ALL',
        titleAr: 'اختبار ضغط 5000 طالب',
        titleEn: '5000-Student Load Test',
        bodyAr: 'رسالة تجريبية لقياس الأداء المحلي.',
        bodyEn: 'Synthetic message for local performance measurement.',
      }),
    });
    await res.arrayBuffer();
    return res.status;
  });

  // Stage 5: Single-IP Brute-Force Rate-Limit Verification
  let hit429 = false;
  for (let i = 0; i < 15; i++) {
    const res = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST',
      headers: {
        'CF-Connecting-IP': '10.99.99.99',
        Origin: ORIGIN,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ identifier: 'nobody@local.test', password: 'wrong' }),
    });
    if (res.status === 429) {
      hit429 = true;
      break;
    }
  }
  console.log(JSON.stringify({ stage: '6_rate_limit_abuse_check', triggered429: hit429 }));
}

main().catch((err) => {
  console.error('[local-load] ERROR:', err);
  process.exit(1);
});
