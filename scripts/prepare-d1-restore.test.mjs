import test from 'node:test';
import assert from 'node:assert/strict';
import { reorderD1ExportSql, splitSqlStatements } from './prepare-d1-restore.mjs';

test('reorders interleaved CREATE TABLE / INSERT / CREATE INDEX so FK targets exist first', () => {
  const interleaved = [
    'PRAGMA defer_foreign_keys=TRUE;',
    'CREATE TABLE "Course" ("id" TEXT PRIMARY KEY, "coverId" TEXT, FOREIGN KEY ("coverId") REFERENCES "CourseCover"("id"));',
    'CREATE INDEX "Course_cover_idx" ON "Course"("coverId");',
    'INSERT INTO "Course" VALUES (\'c1\', \'cov1\');',
    'CREATE TABLE "CourseCover" ("id" TEXT PRIMARY KEY);',
    'INSERT INTO "CourseCover" VALUES (\'cov1\');',
  ].join('\n');

  const ordered = reorderD1ExportSql(interleaved);
  const stmts = splitSqlStatements(ordered);

  assert.equal(stmts[0], 'PRAGMA defer_foreign_keys=TRUE;');
  assert.match(stmts[1], /^CREATE TABLE "Course"/);
  assert.match(stmts[2], /^CREATE TABLE "CourseCover"/);
  assert.match(stmts[3], /^INSERT INTO "Course"/);
  assert.match(stmts[4], /^INSERT INTO "CourseCover"/);
  assert.match(stmts[5], /^CREATE INDEX "Course_cover_idx"/);
});

test('preserves semicolons and SQL keywords inside single-quoted string literals', () => {
  const sql = [
    'CREATE TABLE "Note" ("id" TEXT PRIMARY KEY, "body" TEXT);',
    "INSERT INTO \"Note\" VALUES ('n1', 'hello; ''CREATE TABLE fake''; -- not a comment');",
  ].join('\n');

  const stmts = splitSqlStatements(sql);
  assert.equal(stmts.length, 2);
  assert.match(stmts[1], /''CREATE TABLE fake''; -- not a comment/);
});

test('splits oversized hex BLOB literals into unhex(hex(col) || chunk) updates', () => {
  const hex = 'FFD800E0AABBCCDD11223344'; // 24 hex chars (12 bytes)
  const sql = [
    'CREATE TABLE "CourseCover" ("id" TEXT NOT NULL PRIMARY KEY, "bytes" BLOB, "mime" TEXT);',
    `INSERT INTO CourseCover VALUES('cov-1',X'${hex}','image/jpeg');`,
  ].join('\n');

  const ordered = reorderD1ExportSql(sql, 10);
  const stmts = splitSqlStatements(ordered);

  assert.equal(stmts[0], 'PRAGMA defer_foreign_keys=TRUE;');
  assert.match(stmts[1], /^CREATE TABLE "CourseCover"/);
  assert.equal(stmts[2], `INSERT INTO "CourseCover" VALUES ('cov-1', X'FFD800E0AA', 'image/jpeg');`);
  assert.equal(stmts[3], `UPDATE "CourseCover" SET "bytes" = unhex(hex("bytes") || 'BBCCDD1122') WHERE "id" = 'cov-1';`);
  assert.equal(stmts[4], `UPDATE "CourseCover" SET "bytes" = unhex(hex("bytes") || '3344') WHERE "id" = 'cov-1';`);
});

test('splits oversized TEXT literals without breaking escaped single quotes', () => {
  const sql = [
    'CREATE TABLE "Essay" ("id" TEXT NOT NULL PRIMARY KEY, "body" TEXT);',
    "INSERT INTO Essay VALUES('e1','abc''def''ghi');",
  ].join('\n');

  const ordered = reorderD1ExportSql(sql, 4);
  const stmts = splitSqlStatements(ordered);

  assert.equal(stmts[2], "INSERT INTO \"Essay\" VALUES ('e1', 'abc');");
  assert.equal(stmts[3], "UPDATE \"Essay\" SET \"body\" = \"body\" || '''de' WHERE \"id\" = 'e1';");
  assert.equal(stmts[4], "UPDATE \"Essay\" SET \"body\" = \"body\" || 'f''g' WHERE \"id\" = 'e1';");
  assert.equal(stmts[5], "UPDATE \"Essay\" SET \"body\" = \"body\" || 'hi' WHERE \"id\" = 'e1';");
});
