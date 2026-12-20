#!/usr/bin/env node
/**
 * Prepares a Cloudflare `wrangler d1 export` SQL dump for reliable restore via
 * `wrangler d1 execute --file` (local or remote):
 *   1. Prepends `PRAGMA defer_foreign_keys=TRUE;`.
 *   2. Reorders statements: CREATE TABLE -> INSERT/DELETE/UPDATE -> CREATE INDEX/VIEW/TRIGGER
 *      (prevents `no such table: main.<FKTarget>` when FK targets appear later in export).
 *   3. Splits oversized BLOB (`X'...'`) and TEXT (`'...'`) literals inside INSERT statements
 *      into <= 60 KB chunks via `UPDATE ... SET col = unhex(hex(col) || '...')` / `col || '...'`
 *      (prevents `SQLITE_TOOBIG` / D1 100 KB statement limits on large covers/proofs).
 *
 * Usage: node scripts/prepare-d1-restore.mjs <input.sql> <output.sql>
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const DEFAULT_MAX_LITERAL_CHARS = 60_000;

export function splitSqlStatements(sql) {
  const statements = [];
  let start = 0;
  let i = 0;
  const len = sql.length;

  while (i < len) {
    const ch = sql[i];
    const next = i + 1 < len ? sql[i + 1] : '';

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

    if (ch === '-' && next === '-') {
      i += 2;
      while (i < len && sql[i] !== '\n') i += 1;
      continue;
    }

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

function unquoteIdent(raw) {
  const s = raw.trim();
  if (s.startsWith('"') && s.endsWith('"')) return s.slice(1, -1).replace(/""/g, '"');
  if (s.startsWith('`') && s.endsWith('`')) return s.slice(1, -1).replace(/``/g, '`');
  if (s.startsWith('[') && s.endsWith(']')) return s.slice(1, -1);
  return s;
}

function quoteIdent(name) {
  return `"${name.replace(/"/g, '""')}"`;
}

function splitTopLevelCsv(body) {
  const parts = [];
  let start = 0;
  let depth = 0;
  let i = 0;
  while (i < body.length) {
    const ch = body[i];
    if (ch === "'") {
      i += 1;
      while (i < body.length) {
        if (body[i] === "'") {
          if (body[i + 1] === "'") {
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
    if (ch === '"') {
      i += 1;
      while (i < body.length) {
        if (body[i] === '"') {
          if (body[i + 1] === '"') {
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
    if (ch === '(') depth += 1;
    else if (ch === ')') depth -= 1;
    else if (ch === ',' && depth === 0) {
      parts.push(body.slice(start, i).trim());
      start = i + 1;
    }
    i += 1;
  }
  const tail = body.slice(start).trim();
  if (tail.length > 0) parts.push(tail);
  return parts;
}

function parseCreateTableMeta(stmt) {
  const clean = stripLeadingComments(stmt);
  const m = clean.match(/^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?("[^"]+"|`[^`]+`|\[[^\]]+\]|[^\s(]+)\s*\(([\s\S]*)\)\s*;?$/i);
  if (!m) return null;
  const tableName = unquoteIdent(m[1]);
  const defs = splitTopLevelCsv(m[2]);
  const columns = [];
  let pkCols = [];

  for (const def of defs) {
    const upper = def.trim().toUpperCase();
    if (
      upper.startsWith('CONSTRAINT ') ||
      upper.startsWith('FOREIGN KEY') ||
      upper.startsWith('UNIQUE') ||
      upper.startsWith('CHECK')
    ) {
      continue;
    }
    if (upper.startsWith('PRIMARY KEY')) {
      const pkMatch = def.match(/\(([^)]+)\)/);
      if (pkMatch) pkCols = splitTopLevelCsv(pkMatch[1]).map(unquoteIdent);
      continue;
    }
    const colMatch = def.match(/^("[^"]+"|`[^`]+`|\[[^\]]+\]|[^\s]+)/);
    if (!colMatch) continue;
    const colName = unquoteIdent(colMatch[1]);
    columns.push(colName);
    if (/\bPRIMARY\s+KEY\b/i.test(def)) {
      pkCols = [colName];
    }
  }
  if (pkCols.length === 0 && columns.length > 0) {
    pkCols = [columns[0]];
  }
  return { tableName, columns, pkCols };
}

function chunkSqlTextInner(inner, maxChars) {
  const chunks = [];
  let i = 0;
  while (i < inner.length) {
    let end = Math.min(inner.length, i + maxChars);
    // Never split between an escaped '' quote pair
    if (end < inner.length) {
      let trailingQuotes = 0;
      for (let k = end - 1; k >= i && inner[k] === "'"; k -= 1) trailingQuotes += 1;
      if (trailingQuotes % 2 === 1) end -= 1;
    }
    if (end <= i) end = Math.min(inner.length, i + 2);
    chunks.push(inner.slice(i, end));
    i = end;
  }
  return chunks;
}

function splitOversizedInsert(stmt, tableSchemas, maxLiteralChars) {
  if (stmt.length <= maxLiteralChars) return [stmt];
  const clean = stripLeadingComments(stmt);
  const m = clean.match(
    /^INSERT\s+(?:OR\s+\w+\s+)?INTO\s+("[^"]+"|`[^`]+`|\[[^\]]+\]|[^\s(]+)\s*(?:\(([^)]+)\)\s*)?VALUES\s*\(([\s\S]*)\)\s*;?$/i,
  );
  if (!m) return [stmt];

  const tableName = unquoteIdent(m[1]);
  const schema = tableSchemas.get(tableName.toLowerCase());
  const colNames = m[2] ? splitTopLevelCsv(m[2]).map(unquoteIdent) : schema?.columns;
  if (!colNames || colNames.length === 0) return [stmt];

  const values = splitTopLevelCsv(m[3]);
  if (values.length !== colNames.length) return [stmt];

  const pkCols = schema?.pkCols?.length ? schema.pkCols : [colNames[0]];
  const whereClauses = [];
  for (const pk of pkCols) {
    const idx = colNames.findIndex((c) => c.toLowerCase() === pk.toLowerCase());
    if (idx === -1 || values[idx].length > maxLiteralChars) return [stmt];
    whereClauses.push(`${quoteIdent(colNames[idx])} = ${values[idx]}`);
  }
  const whereSql = whereClauses.join(' AND ');

  const initialValues = [...values];
  const followUpUpdates = [];
  const evenHexChunk = maxLiteralChars - (maxLiteralChars % 2);

  for (let idx = 0; idx < values.length; idx += 1) {
    const val = values[idx];
    if (val.length <= maxLiteralChars) continue;

    // Hex BLOB literal: X'...' or x'...'
    if ((val.startsWith("X'") || val.startsWith("x'")) && val.endsWith("'")) {
      const hex = val.slice(2, -1);
      initialValues[idx] = `X'${hex.slice(0, evenHexChunk)}'`;
      for (let off = evenHexChunk; off < hex.length; off += evenHexChunk) {
        const chunk = hex.slice(off, off + evenHexChunk);
        const qCol = quoteIdent(colNames[idx]);
        followUpUpdates.push(
          `UPDATE ${quoteIdent(tableName)} SET ${qCol} = unhex(hex(${qCol}) || '${chunk}') WHERE ${whereSql};`,
        );
      }
      continue;
    }

    // Single-quoted TEXT literal: '...'
    if (val.startsWith("'") && val.endsWith("'")) {
      const inner = val.slice(1, -1);
      const chunks = chunkSqlTextInner(inner, maxLiteralChars);
      initialValues[idx] = `'${chunks[0]}'`;
      const qCol = quoteIdent(colNames[idx]);
      for (let c = 1; c < chunks.length; c += 1) {
        followUpUpdates.push(
          `UPDATE ${quoteIdent(tableName)} SET ${qCol} = ${qCol} || '${chunks[c]}' WHERE ${whereSql};`,
        );
      }
    }
  }

  if (followUpUpdates.length === 0) return [stmt];
  const colListSql = m[2] ? ` (${colNames.map(quoteIdent).join(', ')})` : '';
  const initialInsert = `INSERT INTO ${quoteIdent(tableName)}${colListSql} VALUES (${initialValues.join(', ')});`;
  return [initialInsert, ...followUpUpdates];
}

export function reorderD1ExportSql(sql, maxLiteralChars = DEFAULT_MAX_LITERAL_CHARS) {
  const statements = splitSqlStatements(sql);
  const tables = [];
  const tableSchemas = new Map();
  const rawData = [];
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
      const meta = parseCreateTableMeta(stmt);
      if (meta) tableSchemas.set(meta.tableName.toLowerCase(), meta);
    } else if (head.startsWith('INSERT') || head.startsWith('DELETE') || head.startsWith('UPDATE') || head.startsWith('REPLACE')) {
      rawData.push(stmt);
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

  const data = [];
  for (const stmt of rawData) {
    data.push(...splitOversizedInsert(stmt, tableSchemas, maxLiteralChars));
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
