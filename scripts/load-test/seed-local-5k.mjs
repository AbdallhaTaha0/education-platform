#!/usr/bin/env node
/**
 * Local-Only 5,000-Student Load-Test Seeder for FAYQ (Cloudflare Wrangler Local D1 + R2).
 * NEVER runs against remote/production. Always passes `--local` to wrangler.
 *
 * Usage:
 *   node scripts/load-test/seed-local-5k.mjs [--students=5000]
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const ROOT = resolve(process.cwd());
const TMP_DIR = join(ROOT, '.wrangler', 'tmp-load-seed');
const SQL_FILE = join(TMP_DIR, 'seed-5k.sql');
const PDF_FILE = join(TMP_DIR, 'load-handout-10mb.pdf');

const studentsArg = process.argv.find((a) => a.startsWith('--students='));
const STUDENT_COUNT = studentsArg ? Math.max(100, Math.min(20_000, Number(studentsArg.split('=')[1]))) : 5000;
const TEST_PASSWORD = 'LoadTestPassword123!';

function makePbkdf2Hash(password) {
  const salt = randomBytes(16);
  const derived = pbkdf2Sync(password, salt, 100_000, 32, 'sha256');
  return `$pbkdf2-sha256$i=100000$${salt.toString('base64')}$${derived.toString('base64')}`;
}

function uuid(prefix, n) {
  const hex = String(n).padStart(12, '0');
  return `${prefix}-0000-4000-8000-${hex}`;
}

function runWrangler(args) {
  const wranglerBin = join(ROOT, 'server', 'node_modules', 'wrangler', 'bin', 'wrangler.js');
  execFileSync(process.execPath, [wranglerBin, ...args, '--local', '--config', 'wrangler.toml'], {
    cwd: ROOT,
    stdio: 'inherit',
  });
}

console.log(`[seed-local-5k] Generating local-only dataset (${STUDENT_COUNT} students)...`);
mkdirSync(TMP_DIR, { recursive: true });

const passwordHash = makePbkdf2Hash(TEST_PASSWORD);
const nowIso = new Date().toISOString();
const futureIso = new Date(Date.now() + 180 * 86_400_000).toISOString();
const pastIso = new Date(Date.now() - 10 * 86_400_000).toISOString();

const lines = [];
lines.push('PRAGMA foreign_keys = OFF;');
lines.push('BEGIN TRANSACTION;');

// Clean previous load-test fixtures idempotently
lines.push("DELETE FROM \"NotificationAudience\" WHERE \"recipientId\" LIKE '11110000-0000-4000-8000-%';");
lines.push("DELETE FROM \"M10VideoViewSession\" WHERE \"studentId\" LIKE '11110000-0000-4000-8000-%';");
lines.push("DELETE FROM \"Subscription\" WHERE \"studentId\" LIKE '11110000-0000-4000-8000-%';");
lines.push("DELETE FROM \"WalletLedgerEntry\" WHERE \"walletId\" LIKE '22220000-0000-4000-8000-%';");
lines.push("DELETE FROM \"Wallet\" WHERE \"id\" LIKE '22220000-0000-4000-8000-%';");
lines.push("DELETE FROM \"StudentProfile\" WHERE \"userId\" LIKE '11110000-0000-4000-8000-%';");
lines.push("DELETE FROM \"User\" WHERE \"id\" LIKE '11110000-0000-4000-8000-%' OR \"id\" = '99990000-0000-4000-8000-000000000001';");
lines.push("DELETE FROM \"LessonResource\" WHERE \"id\" = '66660000-0000-4000-8000-000000000001';");
lines.push("DELETE FROM \"MaterialObject\" WHERE \"storageKey\" = 'resources/55550000-0000-4000-8000-000000000001/66660000-0000-4000-8000-000000000001';");
lines.push("DELETE FROM \"SubscriptionPlan\" WHERE \"id\" LIKE '44440000-0000-4000-8000-%';");
lines.push("DELETE FROM \"Lesson\" WHERE \"id\" LIKE '55550000-0000-4000-8000-%';");
lines.push("DELETE FROM \"CourseSection\" WHERE \"id\" LIKE '33330000-0000-4000-8000-%';");
lines.push("DELETE FROM \"Course\" WHERE \"id\" LIKE '30000000-0000-4000-8000-%';");
lines.push("DELETE FROM \"Subject\" WHERE \"id\" = '30000000-0000-4000-8000-999999999901';");
lines.push("DELETE FROM \"Teacher\" WHERE \"id\" = '30000000-0000-4000-8000-999999999902';");
lines.push("DELETE FROM \"CouponRedemption\" WHERE \"couponId\" = '77770000-0000-4000-8000-000000000001';");
lines.push("DELETE FROM \"Coupon\" WHERE \"id\" = '77770000-0000-4000-8000-000000000001';");

// Admin user
const adminId = '99990000-0000-4000-8000-000000000001';
lines.push(
  `INSERT INTO "User" ("id","email","phone","displayName","passwordHash","role","mustChangePassword","legalConsentAt","createdAt","updatedAt") VALUES ('${adminId}','load-admin@local.test','+201099990001','Load Test Admin','${passwordHash}','ADMIN',0,'${nowIso}','${nowIso}','${nowIso}');`,
);

// Subject + Teacher
const subjectId = '30000000-0000-4000-8000-999999999901';
const teacherId = '30000000-0000-4000-8000-999999999902';
lines.push(
  `INSERT INTO "Subject" ("id","slug","nameAr","nameEn","createdAt","updatedAt") VALUES ('${subjectId}','load-programming-ai','برمجة وذكاء اصطناعي','Programming & AI','${nowIso}','${nowIso}');`,
);
lines.push(
  `INSERT INTO "Teacher" ("id","slug","nameAr","nameEn","createdAt","updatedAt") VALUES ('${teacherId}','load-fayq-team','فريق فايق','FAYQ Team','${nowIso}','${nowIso}');`,
);

// Primary Stress Course (with 110 lessons + 10 MiB PDF resource on lesson 1) + 9 additional courses
const course1Id = uuid('30000000', 1);
for (let c = 1; c <= 10; c++) {
  const cid = uuid('30000000', c);
  const secId = uuid('33330000', c);
  const planId = uuid('44440000', c);
  lines.push(
    `INSERT INTO "Course" ("id","slug","titleAr","titleEn","descriptionAr","descriptionEn","status","academicYear","grade","term","courseKind","subjectId","teacherId","publishedAt","firstPublicationAt","createdAt","updatedAt") VALUES ('${cid}','load-course-${c}','دورة اختبار الضغط ${c}','Load Test Course ${c}','دورة تجريبية لاختبار الأداء','Synthetic load testing course','PUBLISHED','2026-2027','FIRST_SECONDARY',1,'MONTHLY','${subjectId}','${teacherId}','${nowIso}','${nowIso}','${nowIso}','${nowIso}');`,
  );
  lines.push(
    `INSERT INTO "CourseSection" ("id","courseId","titleAr","titleEn","position","createdAt","updatedAt") VALUES ('${secId}','${cid}','الوحدة الأولى','Unit 1',1,'${nowIso}','${nowIso}');`,
  );
  lines.push(
    `INSERT INTO "SubscriptionPlan" ("id","courseId","accessMode","durationDays","currentPricePiastres","createdAt","updatedAt") VALUES ('${planId}','${cid}','DURATION',180,10000,'${nowIso}','${nowIso}');`,
  );
  const lessonCount = c === 1 ? 110 : 5;
  for (let l = 1; l <= lessonCount; l++) {
    const lid = uuid('55550000', (c - 1) * 200 + l);
    lines.push(
      `INSERT INTO "Lesson" ("id","sectionId","titleAr","titleEn","position","isFreePreview","createdAt","updatedAt") VALUES ('${lid}','${secId}','الدرس ${l}','Lesson ${l}',${l},${l === 1 ? 1 : 0},'${nowIso}','${nowIso}');`,
    );
  }
}

// 10 MiB PDF Resource on Course 1 Lesson 1
const lesson1Id = uuid('55550000', 1);
const resource1Id = '66660000-0000-4000-8000-000000000001';
const resourceKey = `resources/${lesson1Id}/${resource1Id}`;
const PDF_BYTES = 10 * 1024 * 1024;
lines.push(
  `INSERT INTO "MaterialObject" ("storageKey","state","createdAt","updatedAt") VALUES ('${resourceKey}','LIVE','${nowIso}','${nowIso}');`,
);
lines.push(
  `INSERT INTO "LessonResource" ("id","lessonId","labelAr","labelEn","fileName","mimeType","byteSize","storageKey","createdAt","updatedAt") VALUES ('${resource1Id}','${lesson1Id}','ملخص 10 ميجا','10MB Handout','load-handout-10mb.pdf','application/pdf',${PDF_BYTES},'${resourceKey}','${nowIso}','${nowIso}');`,
);

// 50-use flash coupon
lines.push(
  `INSERT INTO "Coupon" ("id","code","discountType","discountValue","maxRedemptions","redeemedCount","active","createdAt","updatedAt") VALUES ('77770000-0000-4000-8000-000000000001','FLASH50','FIXED_PIASTRE',2000,50,0,1,'${nowIso}','${nowIso}');`,
);

// Batch insert 5,000 students, profiles, wallets, ledger entries, subscriptions, and sample view sessions
const BATCH = 250;
for (let start = 1; start <= STUDENT_COUNT; start += BATCH) {
  const end = Math.min(STUDENT_COUNT, start + BATCH - 1);
  const userVals = [];
  const profileVals = [];
  const walletVals = [];
  const ledgerVals = [];
  const subVals = [];
  const viewVals = [];

  for (let i = start; i <= end; i++) {
    const sid = uuid('11110000', i);
    const wid = uuid('22220000', i);
    const lid = uuid('22221000', i);
    const subId = uuid('22222000', i);
    const phone = `+2010${String(10000000 + i).slice(-8)}`;
    const parentPhone = `+2011${String(10000000 + i).slice(-8)}`;
    const schoolYear = i % 2 === 0 ? 'SECOND_SECONDARY' : 'FIRST_SECONDARY';

    userVals.push(
      `('${sid}','load-${String(i).padStart(4, '0')}@local.test','${phone}','Student ${i}','${passwordHash}','STUDENT',0,'${nowIso}','${nowIso}','${nowIso}')`,
    );
    profileVals.push(
      `('${sid}','${schoolYear}','${parentPhone}','Load Test High School','${nowIso}','${nowIso}')`,
    );
    walletVals.push(`('${wid}','${sid}',50000,'${nowIso}','${nowIso}')`);
    ledgerVals.push(
      `('${lid}','${wid}',50000,'RECHARGE_CREDIT','load_seed','${sid}','${nowIso}')`,
    );
    // Enroll every student in Course 1 (5,000 active subscriptions!)
    subVals.push(
      `('${subId}','${sid}','${course1Id}','${pastIso}','${futureIso}','${nowIso}')`,
    );
    // Give half of students a recent view session so At-Risk Radar has a realistic 50/50 split
    if (i % 2 === 0) {
      const vid = uuid('22223000', i);
      viewVals.push(
        `('${vid}','${sid}','${course1Id}','${lesson1Id}','media-load-1','ext-load-1','pb-load-${i}','${nowIso}','${nowIso}',120000)`,
      );
    }
  }

  lines.push(
    `INSERT INTO "User" ("id","email","phone","displayName","passwordHash","role","mustChangePassword","legalConsentAt","createdAt","updatedAt") VALUES ${userVals.join(',')};`,
  );
  lines.push(
    `INSERT INTO "StudentProfile" ("userId","schoolYear","parentPhone","schoolName","createdAt","updatedAt") VALUES ${profileVals.join(',')};`,
  );
  lines.push(
    `INSERT INTO "Wallet" ("id","userId","balancePiastres","createdAt","updatedAt") VALUES ${walletVals.join(',')};`,
  );
  lines.push(
    `INSERT INTO "WalletLedgerEntry" ("id","walletId","amountPiastres","entryType","refType","refId","createdAt") VALUES ${ledgerVals.join(',')};`,
  );
  lines.push(
    `INSERT INTO "Subscription" ("id","studentId","courseId","startsAt","expiresAt","createdAt") VALUES ${subVals.join(',')};`,
  );
  if (viewVals.length > 0) {
    lines.push(
      `INSERT INTO "M10VideoViewSession" ("id","studentId","courseId","lessonId","mediaAssetId","mediaExternalAssetId","playbackReferenceId","startedAt","countedAt","playedMilliseconds") VALUES ${viewVals.join(',')};`,
    );
  }
}

lines.push('COMMIT;');
lines.push('PRAGMA foreign_keys = ON;');
writeFileSync(SQL_FILE, lines.join('\n'), 'utf8');

// Create valid 10 MiB PDF file (%PDF-1.4 ... %%EOF)
const header = Buffer.from('%PDF-1.4\n% Load test 10MiB fixture\n');
const trailer = Buffer.from('\n%%EOF\n');
const padding = Buffer.alloc(PDF_BYTES - header.length - trailer.length, 0x20);
writeFileSync(PDF_FILE, Buffer.concat([header, padding, trailer]));

function findLocalD1Sqlite() {
  const dir = join(ROOT, '.wrangler', 'state', 'v3', 'd1', 'miniflare-D1DatabaseObject');
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.sqlite'))
    .map((f) => ({ path: join(dir, f), size: statSync(join(dir, f)).size }))
    .sort((a, b) => b.size - a.size);
  if (files.length === 0) {
    throw new Error('No local D1 sqlite file found. Run `npm run cf:migrate:local` first.');
  }
  return files[0].path;
}

console.log('[seed-local-5k] Applying SQL seed directly to LOCAL D1 SQLite...');
const sqlitePath = findLocalD1Sqlite();
const db = new DatabaseSync(sqlitePath);
try {
  db.exec(lines.join('\n'));
} finally {
  db.close();
}

console.log('[seed-local-5k] Uploading 10 MiB PDF fixture to LOCAL R2...');
runWrangler(['r2', 'object', 'put', `fayq-lesson-files-prod/${resourceKey}`, '--file', PDF_FILE, '--content-type', 'application/pdf']);

rmSync(TMP_DIR, { recursive: true, force: true });
console.log(`[seed-local-5k] DONE: ${STUDENT_COUNT} local students, 10 courses (110 lessons on course 1), 10 MiB R2 PDF, FLASH50 coupon seeded.`);
console.log(`[seed-local-5k] Credentials: load-0001@local.test .. load-${String(STUDENT_COUNT).padStart(4, '0')}@local.test / ${TEST_PASSWORD}`);
console.log(`[seed-local-5k] Admin: load-admin@local.test / ${TEST_PASSWORD}`);
