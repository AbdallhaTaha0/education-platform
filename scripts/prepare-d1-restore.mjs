#!/usr/bin/env node
/**
 * Reorders a Cloudflare `wrangler d1 export` SQL dump so that:
 *   1. PRAGMA defer_foreign_keys=TRUE;
 *   2. All CREATE TABLE statements run first (prevents `no such table: main.<FKTarget>`),
 *   3. All data statements (DELETE / INSERT / UPDATE) run next,
 *   4. All CREATE INDEX / VIEW / TRIGGER statements run last.
 *
 * Uses a SQLite-aware lexical splitter so semicolons inside quoted strings or
 * comments never corrupt statements.
 *
 * Usage: node scripts/prepare-d1-restore.mjs <input.sql> <output.sql>
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function splitSqlStatements(sql) {
  const statements = [];
  let start = 0;
  let i = 0;
  const len = sql.length;

  while (i < len) {
    const ch = sql[i];
    const next = i + 1 < len ? sql[i + 1] : '';

    // Single-quoted string literal ('...' with '' escapes)
    if (ch === "'") {
      i += 1;
      while (i < len) {
        if (sql[i] === "'") {
          if (i + 1 < len && sql[i + 1] === "'") {
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }

    // Double-quoted identifier ("..." with "" escapes)
    if (ch === '"') {
      i += 1;
      while (i < len) {
        if (sql[i] === '"') {
          if (i + 1 < len && sql[i + 1] === '"') {
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }

    // Line comment (-- ...)
    if (ch === '-' && next === '-') {
      i += 2;
      while (i < len && sql[i] !== '\n') i += 1;
      continue;
    }

    // Block comment (/* ... */)
    if (ch === '/' && next === '*') {
      i += 2;
      while (i + 1 < len && !(sql[i] === '*' && sql[i + 1] === '/')) i += 1;
      i = Math.min(len, i + 2);
      continue;
    }

    if (ch === ';') {
      const stmt = sql.slice(start, i + 1).trim();
      if (stmt.length > 0 && stmt !== ';') {
        statements.push(stmt);
      }
      start = i + 1;
    }
    i += 1;
  }

  const tail = sql.slice(start).trim();
  if (tail.length > 0) {
    statements.push(tail.endsWith(';') ? tail : `${tail};`);
  }
  return statements;
}

function stripLeadingComments(stmt) {
  let s = stmt.trim();
  while (s.length > 0) {
    if (s.startsWith('--')) {
      const nl = s.indexOf('\n');
      s = nl === -1 ? '' : s.slice(nl + 1).trim();
    } else if (s.startsWith('/*')) {
      const end = s.indexOf('*/');
      s = end === -1 ? '' : s.slice(end + 2).trim();
    } else {
      break;
    }
  }
  return s;
}

export function reorderD1ExportSql(sql) {
  const statements = splitSqlStatements(sql);
  const tables = [];
  const data = [];
  const indexesAndViews = [];
  const other = [];

  for (const stmt of statements) {
    const head = stripLeadingComments(stmt).toUpperCase();
    if (!head) continue;
    if (head.startsWith('PRAGMA DEFER_FOREIGN_KEYS') || head.startsWith('PRAGMA FOREIGN_KEYS')) {
      continue;
    }
    if (head.startsWith('CREATE TABLE') || head.startsWith('CREATE VIRTUAL TABLE')) {
      tables.push(stmt);
    } else if (head.startsWith('INSERT') || head.startsWith('DELETE') || head.startsWith('UPDATE') || head.startsWith('REPLACE')) {
      data.push(stmt);
    } else if (
      head.startsWith('CREATE INDEX') ||
      head.startsWith('CREATE UNIQUE INDEX') ||
      head.startsWith('CREATE VIEW') ||
      head.startsWith('CREATE TRIGGER')
    ) {
      indexesAndViews.push(stmt);
    } else {
      other.push(stmt);
    }
  }

  return [
    'PRAGMA defer_foreign_keys=TRUE;',
    ...tables,
    ...data,
    ...indexesAndViews,
    ...other,
  ].join('\n') + '\n';
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const [inputPath, outputPath] = process.argv.slice(2);
  if (!inputPath || !outputPath) {
    console.error('Usage: node scripts/prepare-d1-restore.mjs <input.sql> <output.sql>');
    process.exit(1);
  }
  const raw = readFileSync(inputPath, 'utf8');
  const ordered = reorderD1ExportSql(raw);
  writeFileSync(outputPath, ordered, 'utf8');
}
