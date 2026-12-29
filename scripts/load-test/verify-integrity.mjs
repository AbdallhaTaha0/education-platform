#!/usr/bin/env node
/**
 * Post-Test Local D1 Data Integrity Verifier for FAYQ.
 * Always runs against `--local` D1 only.
 */
import { readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const ROOT = resolve(process.cwd());
const dir = join(ROOT, '.wrangler', 'state', 'v3', 'd1', 'miniflare-D1DatabaseObject');
const files = readdirSync(dir)
  .filter((f) => f.endsWith('.sqlite'))
  .map((f) => ({ path: join(dir, f), size: statSync(join(dir, f)).size }))
  .sort((a, b) => b.size - a.size);
if (files.length === 0) {
  throw new Error('No local D1 sqlite file found.');
}
const db = new DatabaseSync(files[0].path, { readOnly: true });

function queryLocalD1(sql) {
  return db.prepare(sql).all();
}

const checks = [
  {
    name: 'negative_wallets',
    sql: 'SELECT COUNT(*) AS cnt FROM "Wallet" WHERE "balancePiastres" < 0;',
  },
  {
    name: 'wallet_ledger_mismatch',
    sql: 'SELECT COUNT(*) AS cnt FROM "Wallet" w WHERE w."balancePiastres" != COALESCE((SELECT SUM(e."amountPiastres") FROM "WalletLedgerEntry" e WHERE e."walletId" = w."id"), 0);',
  },
  {
    name: 'oversold_coupons',
    sql: 'SELECT COUNT(*) AS cnt FROM "Coupon" WHERE "maxRedemptions" IS NOT NULL AND "redeemedCount" > "maxRedemptions";',
  },
  {
    name: 'duplicate_active_subscriptions',
    sql: 'SELECT COUNT(*) AS cnt FROM (SELECT "studentId", "courseId", COUNT(*) c FROM "Subscription" WHERE "revokedAt" IS NULL GROUP BY "studentId", "courseId" HAVING c > 1);',
  },
];

let failed = false;
for (const c of checks) {
  const rows = queryLocalD1(c.sql);
  const cnt = Number(rows[0]?.cnt ?? 0);
  const pass = cnt === 0;
  if (!pass) failed = true;
  console.log(`[integrity] ${c.name}: ${cnt} (${pass ? 'PASS' : 'FAIL'})`);
}

if (failed) process.exit(1);
console.log('[integrity] ALL LOCAL D1 INTEGRITY CHECKS PASSED.');
