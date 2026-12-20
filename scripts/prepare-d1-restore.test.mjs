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
