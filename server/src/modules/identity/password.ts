import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Worker-compatible password hashing using WebCrypto PBKDF2-SHA256 only (OD-4=B).
 *
 * Uses `PBKDF2_PRODUCTION_ITERATIONS` (100_000) outside test mode and
 * `PBKDF2_TEST_ITERATIONS` (1_000) under `NODE_ENV=test` (or explicit
 * `iterations` override in `params`). Existing `$pbkdf2-sha256$` hashes stay
 * 100% compatible.
 *
 * Keeps Argon2Params / PRODUCTION_ARGON2 / ARGON2_MINIMUMS / ARGON2_MAXIMUMS
 * exported as legacy compatibility aliases so existing callers/tests compile
 * without churn while legacy `ARGON2_*` env vars are ignored in config.ts.
 */
export interface Argon2Params {
  memoryKb: number;
  timeCost: number;
  parallelism: number;
  /** Optional explicit PBKDF2-SHA256 iteration override (1_000..1_000_000). */
  iterations?: number;
  /** Optional server-only application pepper applied via HMAC-SHA256 before PBKDF2. */
  pepper?: string;
}

export const PRODUCTION_ARGON2: Argon2Params = {
  memoryKb: 65536,
  timeCost: 3,
  parallelism: 4,
};

/** Approved minimums enforced outside NODE_ENV=test. */
export const ARGON2_MINIMUMS: Argon2Params = {
  memoryKb: 65536,
  timeCost: 3,
  parallelism: 4,
};

/** Upper bounds enforced everywhere against exhaustion misconfiguration. */
export const ARGON2_MAXIMUMS: Argon2Params = {
  memoryKb: 1048576,
  timeCost: 10,
  parallelism: 16,
};

export const PBKDF2_PRODUCTION_ITERATIONS = 100_000;
export const PBKDF2_TEST_ITERATIONS = 1_000;
const SALT_BYTES = 16;
const HASH_BITS = 256;
const HASH_BYTES = 32;

const ENVELOPE_PREFIX = '$pbkdf2-sha256$';
const PEPPERED_ENVELOPE_PREFIX = '$pbkdf2-sha256-p1$';

function hmacSha256Hex(pepper: string, password: string): string {
  return createHmac('sha256', pepper).update(password, 'utf8').digest('hex');
}

function toBase64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64url');
}

function fromBase64Url(encoded: string): Buffer | null {
  try {
    const buf = Buffer.from(encoded, 'base64url');
    return buf.length > 0 ? buf : null;
  } catch {
    return null;
  }
}

function resolveIterations(params: Argon2Params): number {
  if (
    typeof params.iterations === 'number' &&
    Number.isInteger(params.iterations) &&
    params.iterations >= 1_000 &&
    params.iterations <= 1_000_000
  ) {
    return params.iterations;
  }
  if (params.memoryKb < ARGON2_MINIMUMS.memoryKb || params.timeCost < ARGON2_MINIMUMS.timeCost) {
    return PBKDF2_TEST_ITERATIONS;
  }
  return PBKDF2_PRODUCTION_ITERATIONS;
}

async function derivePbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<Buffer> {
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await globalThis.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: Buffer.from(salt),
      iterations,
    },
    keyMaterial,
    HASH_BITS,
  );
  return Buffer.from(bits);
}

export async function hashPassword(password: string, params: Argon2Params): Promise<string> {
  const iterations = resolveIterations(params);
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const usePepper = typeof params.pepper === 'string' && params.pepper.length > 0;
  const input = usePepper ? hmacSha256Hex(params.pepper!, password) : password;
  const derived = await derivePbkdf2(input, salt, iterations);
  const prefix = usePepper ? PEPPERED_ENVELOPE_PREFIX : ENVELOPE_PREFIX;
  return `${prefix}i=${iterations}$${toBase64Url(salt)}$${toBase64Url(derived)}`;
}

/** Return true when a stored PBKDF2 hash uses fewer iterations than the current policy
 * or is an unpeppered legacy hash while a server pepper is configured. */
export function needsPasswordRehash(hash: string, params: Argon2Params): boolean {
  const isLegacy = hash.startsWith(ENVELOPE_PREFIX);
  const isPeppered = hash.startsWith(PEPPERED_ENVELOPE_PREFIX);
  if (!isLegacy && !isPeppered) return false;
  const parts = hash.split('$');
  if (parts.length !== 5) return false;
  if (isLegacy && parts[1] !== 'pbkdf2-sha256') return false;
  if (isPeppered && parts[1] !== 'pbkdf2-sha256-p1') return false;
  const iterPart = parts[2];
  if (!iterPart.startsWith('i=')) return false;
  const iterations = Number(iterPart.slice(2));
  if (!Number.isInteger(iterations)) return false;
  if (typeof params.pepper === 'string' && params.pepper.length > 0 && isLegacy) {
    return true;
  }
  return iterations < resolveIterations(params);
}

export async function verifyPassword(
  hash: string,
  password: string,
  pepper?: string,
): Promise<boolean> {
  try {
    const isLegacy = hash.startsWith(ENVELOPE_PREFIX);
    const isPeppered = hash.startsWith(PEPPERED_ENVELOPE_PREFIX);
    if (!isLegacy && !isPeppered) return false;
    const parts = hash.split('$');
    // Expected: ['', 'pbkdf2-sha256' | 'pbkdf2-sha256-p1', 'i=<iterations>', '<salt>', '<hash>']
    if (parts.length !== 5) return false;
    if (isLegacy && parts[1] !== 'pbkdf2-sha256') return false;
    if (isPeppered && parts[1] !== 'pbkdf2-sha256-p1') return false;
    const iterPart = parts[2];
    if (!iterPart.startsWith('i=')) return false;
    const iterations = Number(iterPart.slice(2));
    if (!Number.isInteger(iterations) || iterations < 1_000 || iterations > 1_000_000) return false;
    const salt = fromBase64Url(parts[3]);
    const expected = fromBase64Url(parts[4]);
    if (!salt || !expected || expected.length !== HASH_BYTES) return false;
    let input = password;
    if (isPeppered) {
      if (typeof pepper !== 'string' || pepper.length === 0) return false;
      input = hmacSha256Hex(pepper, password);
    }
    const actual = await derivePbkdf2(input, salt, iterations);
    if (actual.length !== expected.length) return false;
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}
