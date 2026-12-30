import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Applies all sorted D1 SQLite migrations in a single `prisma db execute` call.
 * Spawning Prisma CLI once instead of once per migration file prevents Windows
 * `beforeAll` hooks from exceeding the default 60s timeout as migrations grow.
 */
export function applyD1Migrations(
  dbUrl: string,
  tempDir: string,
  serverRoot: string = process.cwd(),
): string[] {
  const migrationsDir = resolve(serverRoot, 'migrations');
  const migrationFiles = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  if (migrationFiles.length === 0) {
    throw new Error(`No .sql migration files found in ${migrationsDir}`);
  }

  const parts: string[] = [];
  for (const file of migrationFiles) {
    const sql = readFileSync(resolve(migrationsDir, file), 'utf8').trim();
    if (!sql) {
      throw new Error(`Empty migration file: ${file}`);
    }
    parts.push(`-- ${file}\n${sql}\n`);
  }

  const combinedPath = resolve(tempDir, 'combined-d1-migrations.sql');
  writeFileSync(combinedPath, parts.join('\n'), 'utf8');

  const prismaCli = resolve(serverRoot, 'node_modules', 'prisma', 'build', 'index.js');
  execFileSync(
    process.execPath,
    [prismaCli, 'db', 'execute', '--file', combinedPath, '--url', dbUrl],
    { cwd: serverRoot, stdio: 'pipe' },
  );

  return migrationFiles;
}
