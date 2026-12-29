#!/usr/bin/env node
/**
 * CHAOS / BREAKING-POINT DESTRUCTION TEST — 20,000 SEEDED STUDENTS (LOCAL-ONLY)
 * Strictly targets http://127.0.0.1:8787 (refuses any non-localhost URL).
 *
 * Intentionally attacks every known architectural weak point to find exact breaking limits:
 *   Attack 1: Synchronous ALL-student announcement to 20,000 students (600+ sequential D1 queries in 1 HTTP req)
 *   Attack 2: 30 simultaneous 5 MiB Base64 JSON recharge proof uploads (~210 MiB JSON RAM explosion)
 *   Attack 3: 500-way simultaneous single-coupon (FLASH50) + same-student wallet lock storm
 *   Attack 4: Admin At-Risk Radar & 20,000-row CSV Export silent-truncation / memory stress
 *   Attack 5: 1,500 simultaneous public SSR + 110-lesson outline storm (saturation cliff)
 */
import { execSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';

const BASE = 'http://127.0.0.1:8787';
const ORIGIN = 'http://localhost:8080';
const PASSWORD = 'LoadTestPassword123!';
const COURSE2_PLAN_ID = '44440000-0000-4000-8000-000000000002';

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
    await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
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

function makeFakeJpegBase64(targetBytes) {
  // Valid JPEG SOI (FF D8 FF E0) ... EOI (FF D9)
  const buf = Buffer.alloc(targetBytes, 0x42);
  buf[0] = 0xff;
  buf[1] = 0xd8;
  buf[2] = 0xff;
  buf[3] = 0xe0;
  buf[targetBytes - 2] = 0xff;
  buf[targetBytes - 1] = 0xd9;
  return buf.toString('base64');
}

function p(arr, pct) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return Number(s[Math.min(s.length - 1, Math.floor((pct / 100) * s.length))].toFixed(1));
}

async function main() {
  console.log('=== BREAK-THE-SITE CHAOS TEST (20,000 SEEDED STUDENTS) ===');
  const admin = await login('load-admin@local.test', '10.99.0.1');

  // ── ATTACK 1: Synchronous ALL-student announcement to 20,000 students ──
  console.log('\n[ATTACK 1] Synchronous ALL-student announcement to 20,000 students...');
  {
    const ramBefore = sampleWorkerdRamMb();
    const t0 = performance.now();
    try {
      const res = await fetch(`${BASE}/api/admin/ops/announcements`, {
        method: 'POST',
        headers: { ...admin.headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audience: 'ALL',
          titleAr: 'اختبار كسر 20 الف طالب',
          titleEn: '20,000-Student Breaking Broadcast',
          bodyAr: 'اختبار الحد الأقصى للاستعلامات المتزامنة.',
          bodyEn: 'Testing Cloudflare 1,000-subrequest & wall-time ceiling.',
        }),
      });
      const bodyText = await res.text();
      const dt = Number((performance.now() - t0).toFixed(1));
      console.log(
        JSON.stringify({
          attack: '1_bulk_announcement_20k',
          status: res.status,
          durationMs: dt,
          ramBeforeMb: ramBefore,
          ramAfterMb: sampleWorkerdRamMb(),
          bodyPreview: bodyText.slice(0, 180),
        }),
      );
    } catch (err) {
      console.log(JSON.stringify({ attack: '1_bulk_announcement_20k', crashed: String(err) }));
    }
  }

  // ── ATTACK 2: Admin At-Risk Radar & 20,000-Row CSV Export Truncation ──
  console.log('\n[ATTACK 2] At-Risk Radar & CSV Export on 20,000 active subscriptions...');
  {
    const t0 = performance.now();
    const atRiskRes = await fetch(`${BASE}/api/admin/ops/at-risk-students?inactiveDays=7&limit=100`, {
      headers: admin.headers,
    });
    const atRiskJson = await atRiskRes.json().catch(() => ({}));
    const atRiskMs = Number((performance.now() - t0).toFixed(1));

    const t1 = performance.now();
    const csvRes = await fetch(`${BASE}/api/admin/ops/exports/subscriptions`, {
      headers: admin.headers,
    });
    const csvText = await csvRes.text();
    const csvMs = Number((performance.now() - t1).toFixed(1));
    const csvRowCount = Math.max(0, csvText.trim().split('\n').length - 1);

    console.log(
      JSON.stringify({
        attack: '2_admin_20k_visibility_and_export',
        atRiskStatus: atRiskRes.status,
        atRiskMs,
        atRiskReportedTotal: atRiskJson?.data?.total ?? null,
        actualInactiveStudentsInDb: 10000,
        csvStatus: csvRes.status,
        csvMs,
        csvRowsReturned: csvRowCount,
        csvTruncatedHeader: csvRes.headers.get('x-export-truncated'),
        actualSubscriptionsInDb: 20000,
      }),
    );
  }

  // ── ATTACK 3: 30 Simultaneous 4.8 MiB Base64 JSON Recharge Proof Uploads (~195 MiB JSON!) ──
  console.log('\n[ATTACK 3] 30 simultaneous 4.8 MiB Base64 JSON recharge proof uploads...');
  {
    const uploadSessions = [];
    for (let i = 1; i <= 30; i++) {
      uploadSessions.push(
        await login(`load-${String(i).padStart(5, '0').slice(-4)}@local.test`, `10.70.0.${i}`),
      );
    }
    const bigB64 = makeFakeJpegBase64(4.8 * 1024 * 1024); // ~6.4 MiB base64 JSON string
    const today = new Date().toISOString().slice(0, 10);
    const statuses = {};
    const lats = [];
    let peakRam = sampleWorkerdRamMb();
    const timer = setInterval(() => {
      peakRam = Math.max(peakRam, sampleWorkerdRamMb());
    }, 200);
    const t0 = performance.now();

    await Promise.all(
      uploadSessions.map(async (sess, idx) => {
        const s0 = performance.now();
        try {
          const res = await fetch(`${BASE}/api/wallet/recharge-requests`, {
            method: 'POST',
            headers: { ...sess.headers, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              amountPiastres: 10000,
              channel: 'INSTAPAY',
              senderName: `Load Student ${idx}`,
              senderPhone: `+20101234${String(1000 + idx)}`,
              transferDate: today,
              referenceNumber: `BREAK-PROOF-${Date.now()}-${idx}`,
              idempotencyKey: `break-proof-key-${Date.now()}-${idx}`,
              proof: {
                filename: `proof-${idx}.jpg`,
                mimeType: 'image/jpeg',
                base64: bigB64,
              },
            }),
          });
          await res.arrayBuffer();
          statuses[res.status] = (statuses[res.status] || 0) + 1;
        } catch {
          statuses['NET_ERR'] = (statuses['NET_ERR'] || 0) + 1;
        }
        lats.push(performance.now() - s0);
      }),
    );
    clearInterval(timer);
    peakRam = Math.max(peakRam, sampleWorkerdRamMb());
    console.log(
      JSON.stringify({
        attack: '3_30x_5mb_base64_proof_uploads',
        totalDurationMs: Number((performance.now() - t0).toFixed(1)),
        p50Ms: p(lats, 50),
        p95Ms: p(lats, 95),
        peakWorkerdRamMb: peakRam,
        cloudflareIsolateLimitMb: 128,
        statuses,
      }),
    );
  }

  // ── ATTACK 4: 300-Way Same-Coupon Flash Race + 50-Way Same-Student Double-Spend Attack ──
  console.log('\n[ATTACK 4] 300-way FLASH50 coupon stampede + 50-way same-student double-spend attack...');
  {
    const raceSessions = [];
    for (let offset = 31; offset <= 330; offset += 25) {
      const wave = await Promise.all(
        Array.from({ length: Math.min(25, 331 - offset) }, (_, idx) => {
          const n = offset + idx;
          return login(
            `load-${String(n).padStart(4, '0')}@local.test`,
            `10.80.${Math.floor(n / 250)}.${(n % 250) + 1}`,
          );
        }),
      );
      raceSessions.push(...wave);
    }

    const couponStatuses = {};
    const doubleSpendStatuses = {};
    const lats = [];
    const t0 = performance.now();

    await Promise.all([
      // 300 distinct students fighting for 50-use FLASH50 coupon
      ...raceSessions.map(async (sess, idx) => {
        const s0 = performance.now();
        try {
          const res = await fetch(`${BASE}/api/wallet/purchases`, {
            method: 'POST',
            headers: { ...sess.headers, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              planId: COURSE2_PLAN_ID,
              couponCode: 'FLASH50',
              idempotencyKey: `break-flash-${idx}-${Date.now()}`,
            }),
          });
          await res.arrayBuffer();
          couponStatuses[res.status] = (couponStatuses[res.status] || 0) + 1;
        } catch {
          couponStatuses['NET_ERR'] = (couponStatuses['NET_ERR'] || 0) + 1;
        }
        lats.push(performance.now() - s0);
      }),
      // 50 simultaneous purchase attempts by the EXACT SAME student (different idempotency keys)
      ...Array.from({ length: 50 }, async (_, idx) => {
        const sess = raceSessions[0];
        try {
          const res = await fetch(`${BASE}/api/wallet/purchases`, {
            method: 'POST',
            headers: { ...sess.headers, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              planId: '44440000-0000-4000-8000-000000000003',
              idempotencyKey: `break-doublespend-${idx}-${Date.now()}`,
            }),
          });
          await res.arrayBuffer();
          doubleSpendStatuses[res.status] = (doubleSpendStatuses[res.status] || 0) + 1;
        } catch {
          doubleSpendStatuses['NET_ERR'] = (doubleSpendStatuses['NET_ERR'] || 0) + 1;
        }
      }),
    ]);

    console.log(
      JSON.stringify({
        attack: '4_300way_coupon_and_50way_doublespend',
        totalDurationMs: Number((performance.now() - t0).toFixed(1)),
        p50Ms: p(lats, 50),
        p95Ms: p(lats, 95),
        couponRaceStatuses: couponStatuses,
        sameStudentDoubleSpendStatuses: doubleSpendStatuses,
        peakWorkerdRamMb: sampleWorkerdRamMb(),
      }),
    );
  }

  // ── ATTACK 5: 1,500 Simultaneous Public SSR + 110-Lesson Outline Hammer ──
  console.log('\n[ATTACK 5] 1,500 simultaneous public SSR + 110-lesson outline requests...');
  {
    const statuses = {};
    const lats = [];
    let peakRam = sampleWorkerdRamMb();
    const timer = setInterval(() => {
      peakRam = Math.max(peakRam, sampleWorkerdRamMb());
    }, 250);
    const t0 = performance.now();

    await Promise.all(
      Array.from({ length: 1500 }, async (_, i) => {
        const ip = `10.90.${Math.floor(i / 250)}.${(i % 250) + 1}`;
        const url =
          i % 3 === 0
            ? `${BASE}/ar`
            : i % 3 === 1
              ? `${BASE}/api/catalog/courses`
              : `${BASE}/api/catalog/courses/load-course-1/outline`;
        const s0 = performance.now();
        try {
          const res = await fetch(url, { headers: { 'CF-Connecting-IP': ip } });
          await res.arrayBuffer();
          statuses[res.status] = (statuses[res.status] || 0) + 1;
        } catch {
          statuses['NET_ERR'] = (statuses['NET_ERR'] || 0) + 1;
        }
        lats.push(performance.now() - s0);
      }),
    );
    clearInterval(timer);
    peakRam = Math.max(peakRam, sampleWorkerdRamMb());
    console.log(
      JSON.stringify({
        attack: '5_1500_simultaneous_ssr_and_outline',
        totalDurationMs: Number((performance.now() - t0).toFixed(1)),
        p50Ms: p(lats, 50),
        p95Ms: p(lats, 95),
        p99Ms: p(lats, 99),
        peakWorkerdRamMb: peakRam,
        statuses,
      }),
    );
  }
}

main().catch((err) => {
  console.error('[break-20k] FATAL:', err);
  process.exit(1);
});
