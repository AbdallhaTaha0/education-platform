export interface PaymobConfig {
  enabled: boolean;
  secretKey: string;
  publicKey: string;
  hmacSecret: string;
  integrationIds: number[];
  apiBase: string;
  appPublicUrl: string;
}

function parseIntegrationIds(raw: string | undefined): number[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((part) => Number.parseInt(part.trim(), 10))
    .filter((id) => Number.isSafeInteger(id) && id > 0);
}

export function readPaymobConfig(env: NodeJS.ProcessEnv = process.env): PaymobConfig {
  const secretKey = (env['PAYMOB_SECRET_KEY'] ?? '').trim();
  const publicKey = (env['PAYMOB_PUBLIC_KEY'] ?? '').trim();
  const hmacSecret = (env['PAYMOB_HMAC_SECRET'] ?? '').trim();
  const integrationIds = parseIntegrationIds(env['PAYMOB_INTEGRATION_IDS']);
  const flag = (env['PAYMOB_ENABLED'] ?? 'false').trim().toLowerCase() === 'true';
  const apiBase = (env['PAYMOB_API_BASE'] ?? 'https://accept.paymob.com').trim().replace(/\/+$/, '');
  const appPublicUrl = (env['APP_PUBLIC_URL'] ?? 'https://fayqedu.com').trim().replace(/\/+$/, '');

  const enabled =
    flag &&
    secretKey.length > 0 &&
    publicKey.length > 0 &&
    hmacSecret.length > 0 &&
    integrationIds.length > 0;

  return {
    enabled,
    secretKey,
    publicKey,
    hmacSecret,
    integrationIds,
    apiBase,
    appPublicUrl,
  };
}

export function isPaymobEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return readPaymobConfig(env).enabled;
}
