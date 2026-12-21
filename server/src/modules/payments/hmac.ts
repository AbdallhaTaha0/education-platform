import { createHmac, timingSafeEqual } from 'node:crypto';

/** Canonical Paymob TRANSACTION webhook fields in exact lexicographical order. */
const PAYMOB_HMAC_PATHS: ReadonlyArray<ReadonlyArray<string>> = [
  ['amount_cents'],
  ['created_at'],
  ['currency'],
  ['error_occured'],
  ['has_parent_transaction'],
  ['id'],
  ['integration_id'],
  ['is_3d_secure'],
  ['is_auth'],
  ['is_capture'],
  ['is_refunded'],
  ['is_standalone_payment'],
  ['is_voided'],
  ['order', 'id'],
  ['owner'],
  ['pending'],
  ['source_data', 'pan'],
  ['source_data', 'sub_type'],
  ['source_data', 'type'],
  ['success'],
];

function serializeField(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return String(value);
}

function readPath(obj: Record<string, unknown>, path: ReadonlyArray<string>): unknown {
  let current: unknown = obj;
  for (const key of path) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

export function computePaymobTransactionHmac(
  transactionObj: Record<string, unknown>,
  hmacSecret: string,
): string {
  const concatenated = PAYMOB_HMAC_PATHS.map((path) => serializeField(readPath(transactionObj, path))).join('');
  return createHmac('sha512', hmacSecret).update(concatenated, 'utf8').digest('hex');
}

export function verifyPaymobTransactionHmac(
  transactionObj: unknown,
  receivedHmac: unknown,
  hmacSecret: string,
): boolean {
  if (
    !hmacSecret ||
    typeof receivedHmac !== 'string' ||
    !/^[0-9a-f]{128}$/i.test(receivedHmac.trim()) ||
    !transactionObj ||
    typeof transactionObj !== 'object'
  ) {
    return false;
  }
  const expectedHex = computePaymobTransactionHmac(
    transactionObj as Record<string, unknown>,
    hmacSecret,
  );
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const receivedBuf = Buffer.from(receivedHmac.trim().toLowerCase(), 'hex');
  if (expectedBuf.length !== receivedBuf.length) return false;
  return timingSafeEqual(expectedBuf, receivedBuf);
}
