/**
 * Server-only configuration.
 *
 * DATABASE_URL, REDIS_URL and any DRM credentials must never leave the
 * server: they are not exposed through responses, logs (only redacted hosts),
 * or frontend bundles. Browser-safe settings live in client/.env* (VITE_*).
 */

import type { EmailConfig } from './infra/email.js';
import { parseCodingIdeEnabled } from './modules/assessments/availability.js';
import { parseStudentDataKeys, type StudentDataKeys } from './modules/identity/student-data.js';
import type { Argon2Params } from './modules/identity/password.js';
import {
  PBKDF2_PRODUCTION_ITERATIONS,
  PBKDF2_TEST_ITERATIONS,
  PRODUCTION_ARGON2,
} from './modules/identity/password.js';

export const DRM_TIMEOUT_DEFAULT_MS = 5000;
export const DRM_TIMEOUT_MIN_MS = 250;
export const DRM_TIMEOUT_MAX_MS = 30000;
export const DRM_RETRIES_DEFAULT = 2;
export const DRM_RETRIES_MIN = 0;
/** M5 assertion lifetime bounds; the ceiling is the external maximum. */
export const DRM_ASSERTION_MAX_LIFETIME_DEFAULT_SEC = 120;
export const DRM_ASSERTION_MAX_LIFETIME_MIN_SEC = 30;
export const DRM_ASSERTION_MAX_LIFETIME_CEILING_SEC = 300;
export const DRM_RETRIES_MAX = 3;

/** Private storage defaults. */
export const STORAGE_TIMEOUT_DEFAULT_MS = 5000;
export const STORAGE_TIMEOUT_MIN_MS = 250;
export const STORAGE_TIMEOUT_MAX_MS = 30000;
export const STORAGE_RETRIES_DEFAULT = 2;
export const STORAGE_RETRIES_MIN = 0;
export const STORAGE_RETRIES_MAX = 3;

/** M4 approved manual-funding channel identifier. */
export type PaymentChannelId = 'INSTAPAY' | 'BANK_TRANSFER' | 'MOBILE_WALLET';

export const PAYMENT_CHANNEL_IDS: PaymentChannelId[] = [
  'INSTAPAY',
  'BANK_TRANSFER',
  'MOBILE_WALLET',
];

/**
 * M4 receiving-channel configuration. Values are deployment configuration
 * (receiving identifiers + localized student instructions), never code.
 * Absent/empty means payments are explicitly UNCONFIGURED: submission and
 * instruction endpoints fail with a safe category instead of guessing.
 */
export interface PaymentChannelConfig {
  qrUrl?: string;
  channel: PaymentChannelId;
  accountLabel: string;
  instructionsAr: string;
  instructionsEn: string;
}

export interface ServerConfig {
  studentDataKeys?: StudentDataKeys;
  nodeEnv: string;
  port: number;
  databaseUrl: string;
  redisUrl: string;
  logLevel: string;
  serviceName: string;
  serviceVersion: string;
  /** Bounded per-dependency timeout (ms) for readiness checks. */
  readyTimeoutMs: number;
  /** Optional external DRM base URL. Absence must NOT fail readiness (M1). */
  drmBaseUrl?: string;
  drmClientId?: string;
  drmClientSecret?: string;
  /** Bounded DRM HTTP timeout (ms) and retry budget (M3). */
  drmRequestTimeoutMs: number;
  drmMaxRetries: number;
  /** Platform-owned private object storage (S3-compatible). Separate from DRM video storage. */
  storageEndpoint?: string;
  storageRegion?: string;
  storageAccessKeyId?: string;
  storageSecretAccessKey?: string;
  storageBucket?: string;
  /** Bounded storage HTTP timeout (ms) and retry budget. */
  storageRequestTimeoutMs: number;
  storageMaxRetries: number;
  /** Identity/auth settings below. Production fails closed on any weakness. */
  isProduction: boolean;
  /** Strong server-only access-token signing secret (min 32 chars). */
  jwtSecret: string;
  /** Optional previous access-token signing secret for zero-downtime key rotation (min 32 chars). */
  jwtSecretPrevious?: string;
  authIssuer: string;
  authAudience: string;
  /** Exact approved origins for state-changing identity requests. */
  allowedOrigins: string[];
  /** Secure cookie flag. Production requires explicit true. */
  cookieSecure: boolean;
  /**
   * PBKDF2-SHA256 iteration count (OD-4=B: PBKDF2-only; 100_000 prod / 1_000 test).
   * `argon2` carries the matching compatibility descriptor for existing callers.
   */
  pbkdf2Iterations?: number;
  argon2: Argon2Params;
  /** Optional Google OAuth client for verifying student Gmail accounts on registration. */
  googleOAuth?: { clientId: string; clientSecret: string };
  /** Transactional email settings (Cloudflare Email Sending or console outbox). */
  email?: EmailConfig;
  /** M4 manual-funding channels. Empty array = explicitly unconfigured. */
  paymentChannels: PaymentChannelConfig[];
  /** M5 playback-assertion issuer; must equal the configured DRM expectation. */
  drmAssertionIssuer?: string;
  /** M5 playback-assertion audience. */
  drmAssertionAudience?: string;
  /** M5 playback-assertion algorithm. Real DRM uses RS256 + JWKS. */
  drmAssertionAlgorithm?: 'HS256' | 'RS256';
  /** Server-only signing key: RSA PKCS#8 PEM, or an explicit test-fixture HMAC secret. */
  drmAssertionSigningKey?: string;
  /** Public JWKS key identifier for RS256 assertions. */
  drmAssertionKeyId?: string;
  /** M5 assertion lifetime in seconds; never exceeds the DRM maximum. */
  drmAssertionMaxLifetimeSec: number;
  /**
   * Browser-facing DRM origin. The DRM returns relative manifest/license
   * paths, so the platform resolves and validates them against this origin
   * before returning them to the player. Absent means the server-side base URL
   * is used and the platform refuses to hand out cross-origin media URLs.
   */
  drmPublicBaseUrl?: string;
}

function parsePort(raw: string | undefined): number {
  const port = Number(raw ?? '3000');
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT (expected 1-65535): ${JSON.stringify(raw)}`);
  }
  return port;
}

function parsePositiveInt(raw: string | undefined, fallback: number, name: string): number {
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`Invalid ${name} (expected positive integer ms): ${JSON.stringify(raw)}`);
  }
  return value;
}

function parseBoundedInt(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
  name: string,
): number {
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`Invalid ${name} (expected integer ${min}–${max}): ${JSON.stringify(raw)}`);
  }
  return value;
}

function optionalEnv(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const value = env[name];
  if (value === undefined || value.trim() === '') return undefined;
  return value;
}

function requiredEnv(env: NodeJS.ProcessEnv, name: string, what: string): string {
  const value = optionalEnv(env, name);
  if (!value) {
    throw new Error(`Missing required ${name} (${what}). See .env.example.`);
  }
  return value;
}

function parseOrigins(raw: string): string[] {
  const origins = raw
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter((o) => o.length > 0);
  if (origins.length === 0) {
    throw new Error('Invalid ALLOWED_ORIGINS (at least one origin is required).');
  }
  for (const origin of origins) {
    if (origin.includes('*')) {
      throw new Error(`Invalid ALLOWED_ORIGINS (wildcards are forbidden): ${origin}`);
    }
    let url: URL;
    try {
      url = new URL(origin);
    } catch {
      throw new Error(`Invalid ALLOWED_ORIGINS (not a URL): ${origin}`);
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new Error(`Invalid ALLOWED_ORIGINS (http/https only): ${origin}`);
    }
  }
  return origins;
}

function parsePaymentChannels(env: NodeJS.ProcessEnv): PaymentChannelConfig[] {
  const raw = optionalEnv(env, 'PAYMENT_CHANNELS');
  // Absent configuration is an explicit unconfigured state, not a startup
  // error: M4 endpoints report PAYMENT_UNCONFIGURED instead of guessing
  // receiving identifiers. Malformed configuration fails startup closed.
  if (raw === undefined) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Invalid PAYMENT_CHANNELS (must be a JSON array).');
  }
  if (!Array.isArray(parsed) || parsed.length === 0 || parsed.length > 3) {
    throw new Error('Invalid PAYMENT_CHANNELS (expected a JSON array of 1-3 channels).');
  }
  const seen = new Set<string>();
  return parsed.map((entry: unknown, index: number) => {
    const where = `PAYMENT_CHANNELS[${index}]`;
    if (typeof entry !== 'object' || entry === null) {
      throw new Error(`Invalid ${where} (expected an object).`);
    }
    const { channel, accountLabel, instructionsAr, instructionsEn } = entry as Record<
      string,
      unknown
    >;
    if (channel !== 'INSTAPAY' && channel !== 'BANK_TRANSFER' && channel !== 'MOBILE_WALLET') {
      throw new Error(
        `Invalid ${where}.channel (expected INSTAPAY, BANK_TRANSFER or MOBILE_WALLET).`,
      );
    }
    if (seen.has(channel))
      throw new Error(`Invalid ${where}.channel (duplicate channel ${channel}).`);
    seen.add(channel);
    for (const [field, value, max] of [
      ['accountLabel', accountLabel, 120],
      ['instructionsAr', instructionsAr, 2000],
      ['instructionsEn', instructionsEn, 2000],
    ] as const) {
      if (typeof value !== 'string' || value.trim().length === 0 || value.length > max) {
        throw new Error(`Invalid ${where}.${field} (expected 1-${max} chars).`);
      }
    }
    return {
      channel,
      accountLabel: (accountLabel as string).trim(),
      instructionsAr: (instructionsAr as string).trim(),
      instructionsEn: (instructionsEn as string).trim(),
    };
  });
}

function parseIdentifierValue(raw: string | undefined, name: string): string {
  const value = (raw ?? '').trim();
  if (value.length === 0 || value.includes('*')) {
    throw new Error(`Invalid ${name} (non-empty value without wildcards is required).`);
  }
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  parseCodingIdeEnabled(env.CODING_IDE_ENABLED);
  const databaseUrl = optionalEnv(env, 'DATABASE_URL');
  if (!databaseUrl) {
    throw new Error(
      'Missing required DATABASE_URL (platform PostgreSQL). See .env.example for the local Docker value.',
    );
  }
  const redisUrl = optionalEnv(env, 'REDIS_URL');
  if (!redisUrl) {
    throw new Error(
      'Missing required REDIS_URL (platform Redis). See .env.example for the local Docker value.',
    );
  }
  const nodeEnv = env['NODE_ENV'] ?? 'development';
  const isProduction = nodeEnv === 'production';
  const studentDataKeys = parseStudentDataKeys(env);

  const jwtSecret = requiredEnv(env, 'AUTH_JWT_SECRET', 'server-only access-token signing secret');
  if (jwtSecret.length < 32) {
    throw new Error('Invalid AUTH_JWT_SECRET (at least 32 characters are required).');
  }
  const jwtSecretPrevious = optionalEnv(env, 'AUTH_JWT_SECRET_PREVIOUS');
  if (jwtSecretPrevious !== undefined && jwtSecretPrevious.length < 32) {
    throw new Error('Invalid AUTH_JWT_SECRET_PREVIOUS (at least 32 characters are required when set).');
  }
  const passwordPepper = optionalEnv(env, 'PASSWORD_PEPPER');
  if (passwordPepper !== undefined && passwordPepper.length < 32) {
    throw new Error('Invalid PASSWORD_PEPPER (at least 32 characters are required when set).');
  }
  const cookieSecureRaw = (env['COOKIE_SECURE'] ?? '').trim().toLowerCase();
  if (isProduction && cookieSecureRaw !== 'true') {
    throw new Error('Invalid COOKIE_SECURE (production requires explicit COOKIE_SECURE=true).');
  }
  if (cookieSecureRaw !== '' && cookieSecureRaw !== 'true' && cookieSecureRaw !== 'false') {
    throw new Error("Invalid COOKIE_SECURE (expected 'true' or 'false').");
  }
  // Password hashing is WebCrypto PBKDF2-SHA256 only (OD-4=B): 100_000
  // iterations outside NODE_ENV=test and 1_000 iterations under explicit
  // NODE_ENV=test. Legacy ARGON2_* env vars are accepted and ignored so
  // existing tests and deployments do not break.
  const isTest = nodeEnv === 'test';
  const pbkdf2Iterations = isTest ? PBKDF2_TEST_ITERATIONS : PBKDF2_PRODUCTION_ITERATIONS;
  const argon2: Argon2Params = isTest
    ? {
        memoryKb: 1024,
        timeCost: 1,
        parallelism: 1,
        iterations: pbkdf2Iterations,
        ...(passwordPepper !== undefined ? { pepper: passwordPepper } : {}),
      }
    : {
        ...PRODUCTION_ARGON2,
        iterations: pbkdf2Iterations,
        ...(passwordPepper !== undefined ? { pepper: passwordPepper } : {}),
      };
  // No DRM configuration is read on this branch.
  const drmBaseUrl = undefined;
  const drmClientId = undefined;
  const drmClientSecret = undefined;
  const drmRequestTimeoutMs = DRM_TIMEOUT_DEFAULT_MS;
  const drmMaxRetries = DRM_RETRIES_DEFAULT;

  const storageEndpoint = optionalEnv(env, 'STORAGE_ENDPOINT');
  const storageRegion = optionalEnv(env, 'STORAGE_REGION');
  const storageAccessKeyId = optionalEnv(env, 'STORAGE_ACCESS_KEY_ID');
  const storageSecretAccessKey = optionalEnv(env, 'STORAGE_SECRET_ACCESS_KEY');
  const storageBucket = optionalEnv(env, 'STORAGE_BUCKET');
  const storageConfiguredCount = [storageEndpoint, storageRegion, storageAccessKeyId, storageSecretAccessKey, storageBucket].filter(
    (v) => v !== undefined,
  ).length;
  // All-or-none: partial storage configuration fails startup in every env.
  if (storageConfiguredCount > 0 && storageConfiguredCount < 5) {
    throw new Error(
      'Invalid storage configuration (STORAGE_ENDPOINT, STORAGE_REGION, STORAGE_ACCESS_KEY_ID, STORAGE_SECRET_ACCESS_KEY and STORAGE_BUCKET are all-or-none).',
    );
  }
  const storageRequestTimeoutMs = parseBoundedInt(
    env['STORAGE_REQUEST_TIMEOUT_MS'],
    STORAGE_TIMEOUT_DEFAULT_MS,
    STORAGE_TIMEOUT_MIN_MS,
    STORAGE_TIMEOUT_MAX_MS,
    'STORAGE_REQUEST_TIMEOUT_MS',
  );
  const storageMaxRetries = parseBoundedInt(
    env['STORAGE_MAX_RETRIES'],
    STORAGE_RETRIES_DEFAULT,
    STORAGE_RETRIES_MIN,
    STORAGE_RETRIES_MAX,
    'STORAGE_MAX_RETRIES',
  );
  if (storageConfiguredCount === 5) {
    let storageUrl: URL;
    try {
      storageUrl = new URL(storageEndpoint as string);
    } catch {
      throw new Error('Invalid STORAGE_ENDPOINT (must be a parseable HTTP/HTTPS URL).');
    }
    if (storageUrl.protocol !== 'http:' && storageUrl.protocol !== 'https:') {
      throw new Error('Invalid STORAGE_ENDPOINT (must be an HTTP/HTTPS URL).');
    }
    if (storageUrl.username || storageUrl.password || storageUrl.search || storageUrl.hash) throw new Error('Invalid STORAGE_ENDPOINT (credentials/query/fragment are not permitted).');
    if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(storageBucket as string)) throw new Error('Invalid STORAGE_BUCKET.');
    if (isProduction && storageUrl.protocol !== 'https:') {
      throw new Error('Invalid STORAGE_ENDPOINT (production requires an HTTPS base URL).');
    }
  }
  // Video upload and playback are unavailable without private object storage.
  // Fail closed in production instead of accepting traffic with a broken media path.
  if (isProduction && storageConfiguredCount !== 5) {
    throw new Error(
      'Invalid storage configuration (STORAGE_ENDPOINT, STORAGE_REGION, STORAGE_ACCESS_KEY_ID, STORAGE_SECRET_ACCESS_KEY and STORAGE_BUCKET are required in production).',
    );
  }
  if (isProduction && !studentDataKeys) {
    throw new Error(
      'Invalid student data configuration (STUDENT_DATA_ENCRYPTION_KEY_B64 and STUDENT_DATA_INDEX_KEY_B64 are required in production).',
    );
  }

  // Assertion signing and DRM public origins are unused in no-DRM mode.
  const drmAssertionIssuer = undefined;
  const drmAssertionAudience = undefined;
  const drmAssertionAlgorithm = undefined;
  const drmAssertionSigningKey = undefined;
  const drmAssertionKeyId = undefined;
  const drmAssertionMaxLifetimeSec = DRM_ASSERTION_MAX_LIFETIME_DEFAULT_SEC;
  const drmPublicBaseUrl = undefined;
  const googleClientId = env['GOOGLE_CLIENT_ID']?.trim() || undefined;
  const googleClientSecret = env['GOOGLE_CLIENT_SECRET']?.trim() || undefined;
  const googleOAuth =
    googleClientId && googleClientSecret
      ? { clientId: googleClientId, clientSecret: googleClientSecret }
      : undefined;
  const allowedOrigins = parseOrigins(
    requiredEnv(env, 'ALLOWED_ORIGINS', 'exact approved origins for identity requests'),
  );
  const emailDriverRaw = (env['EMAIL_DRIVER']?.trim() || 'console').toLowerCase();
  if (emailDriverRaw !== 'console' && emailDriverRaw !== 'cloudflare' && emailDriverRaw !== 'binding') {
    throw new Error(`Invalid EMAIL_DRIVER (expected "console", "binding", or "cloudflare"): ${JSON.stringify(env['EMAIL_DRIVER'])}`);
  }
  const emailFrom = env['EMAIL_FROM']?.trim() || 'no-reply@fayqedu.com';
  const emailFromName = env['EMAIL_FROM_NAME']?.trim() || 'FAYQ';
  const appPublicUrlRaw = (env['APP_PUBLIC_URL']?.trim() || env['PUBLIC_BASE_URL']?.trim() || allowedOrigins[0] || 'https://fayqedu.com').replace(/\/+$/, '');
  let parsedPublicUrl: URL;
  try {
    parsedPublicUrl = new URL(appPublicUrlRaw);
  } catch {
    throw new Error('Invalid APP_PUBLIC_URL (must be a valid HTTP/HTTPS URL).');
  }
  if (parsedPublicUrl.protocol !== 'http:' && parsedPublicUrl.protocol !== 'https:') {
    throw new Error('Invalid APP_PUBLIC_URL (must be an HTTP/HTTPS URL).');
  }
  const cfAccountId = env['CF_ACCOUNT_ID']?.trim() || undefined;
  const cfEmailApiToken = env['CF_EMAIL_API_TOKEN']?.trim() || undefined;
  if (emailDriverRaw === 'cloudflare' && (!cfAccountId || !cfEmailApiToken)) {
    throw new Error('EMAIL_DRIVER=cloudflare requires CF_ACCOUNT_ID and CF_EMAIL_API_TOKEN.');
  }
  const email: EmailConfig = {
    driver: emailDriverRaw,
    fromAddress: emailFrom,
    fromName: emailFromName,
    appPublicUrl: `${parsedPublicUrl.origin}${parsedPublicUrl.pathname === '/' ? '' : parsedPublicUrl.pathname.replace(/\/+$/, '')}`,
    ...(cfAccountId ? { cfAccountId } : {}),
    ...(cfEmailApiToken ? { cfEmailApiToken } : {}),
  };
  return {
    ...(studentDataKeys ? { studentDataKeys } : {}),
    nodeEnv,
    port: parsePort(env['PORT']),
    databaseUrl,
    redisUrl,
    logLevel: env['LOG_LEVEL'] ?? 'info',
    serviceName: 'education-platform-server',
    serviceVersion: env['SERVICE_VERSION'] ?? '0.4.0-m4',
    readyTimeoutMs: parsePositiveInt(env['READY_TIMEOUT_MS'], 2000, 'READY_TIMEOUT_MS'),
    drmBaseUrl,
    drmClientId,
    drmClientSecret,
    drmRequestTimeoutMs,
    drmMaxRetries,
    storageEndpoint,
    storageRegion,
    storageAccessKeyId,
    storageSecretAccessKey,
    storageBucket,
    storageRequestTimeoutMs,
    storageMaxRetries,
    isProduction,
    jwtSecret,
    ...(jwtSecretPrevious !== undefined ? { jwtSecretPrevious } : {}),
    authIssuer: parseIdentifierValue(env['AUTH_ISSUER'], 'AUTH_ISSUER'),
    authAudience: parseIdentifierValue(env['AUTH_AUDIENCE'], 'AUTH_AUDIENCE'),
    allowedOrigins,
    cookieSecure: cookieSecureRaw === 'true',
    pbkdf2Iterations,
    argon2,
    ...(googleOAuth !== undefined ? { googleOAuth } : {}),
    email,
    paymentChannels: parsePaymentChannels(env),
    ...(drmAssertionIssuer !== undefined ? { drmAssertionIssuer } : {}),
    ...(drmAssertionAudience !== undefined ? { drmAssertionAudience } : {}),
    ...(drmAssertionAlgorithm !== undefined ? { drmAssertionAlgorithm } : {}),
    ...(drmAssertionSigningKey !== undefined ? { drmAssertionSigningKey } : {}),
    ...(drmAssertionKeyId !== undefined ? { drmAssertionKeyId } : {}),
    drmAssertionMaxLifetimeSec,
    ...(drmPublicBaseUrl !== undefined ? { drmPublicBaseUrl } : {}),
  };
}

/**
 * Host-only redaction for logs/status payloads. Connection strings and
 * secrets must never appear in responses or log lines.
 */
export function redactUrlForLog(url: string): string {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname || 'unknown-host';
    return `${parsed.protocol}//${host}${parsed.port ? `:${parsed.port}` : ''}`;
  } catch {
    return 'unparseable-url';
  }
}
