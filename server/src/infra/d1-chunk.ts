/**
 * Cloudflare D1 enforces a strict limit of 100 bound SQL parameters per query
 * (@prisma/adapter-d1 reserves headroom around 98).
 * Use these helpers for write `IN (...)` lists, multi-IN queries, raw `Prisma.join`,
 * and `createMany` batches so no single query exceeds the D1 bind limit.
 */
export const D1_SAFE_MAX_PARAMS = 80;

export function chunkArray<T>(items: readonly T[], chunkSize: number): T[][] {
  if (items.length === 0) return [];
  const size = Math.max(1, Math.floor(chunkSize));
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

/** Chunk an array for a SQL `IN (...)` clause leaving room for `fixedParams` extra binds. */
export function chunkForIn<T>(items: readonly T[], fixedParams = 10): T[][] {
  return chunkArray(items, Math.max(1, D1_SAFE_MAX_PARAMS - fixedParams));
}

/** Chunk rows for Prisma `createMany` based on how many bound columns each row emits. */
export function chunkForCreateMany<T>(rows: readonly T[], colsPerRow: number): T[][] {
  return chunkArray(rows, Math.max(1, Math.floor(D1_SAFE_MAX_PARAMS / Math.max(1, colsPerRow))));
}
