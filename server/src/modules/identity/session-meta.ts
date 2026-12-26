export type DeviceClass = 'mobile' | 'tablet' | 'desktop' | 'unknown';

export interface SessionMeta {
  deviceClass: DeviceClass;
  deviceSignature: string;
  cfAsn: number | null;
  cfCountry: string | null;
  cfCity: string | null;
}

function readHeader(
  headers: Record<string, string | string[] | undefined> | undefined,
  name: string,
): string | null {
  if (!headers) return null;
  const raw = headers[name.toLowerCase()] ?? headers[name];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function detectOs(ua: string): string {
  if (/ipad/i.test(ua)) return 'ipados';
  if (/iphone|ipod/i.test(ua)) return 'ios';
  if (/android/i.test(ua)) return 'android';
  if (/cros/i.test(ua)) return 'chromeos';
  if (/windows/i.test(ua)) return 'windows';
  if (/mac os x|macintosh/i.test(ua)) return 'macos';
  if (/linux/i.test(ua)) return 'linux';
  return 'other';
}

function detectBrowser(ua: string): string {
  if (/edg(?:e|a|ios)?\//i.test(ua)) return 'edge';
  if (/opr\/|opera/i.test(ua)) return 'opera';
  if (/firefox|fxios/i.test(ua)) return 'firefox';
  if (/crios|chrome\//i.test(ua)) return 'chrome';
  if (/safari\//i.test(ua) && !/chrome|crios|android/i.test(ua)) return 'safari';
  return 'other';
}

function detectDeviceClass(ua: string, os: string): DeviceClass {
  if (!ua) return 'unknown';
  if (os === 'ipados' || /tablet|playbook|silk/i.test(ua)) return 'tablet';
  if (os === 'android' && !/mobile/i.test(ua)) return 'tablet';
  if (os === 'ios' || /mobile|iphone|ipod|android/i.test(ua)) return 'mobile';
  if (os === 'windows' || os === 'macos' || os === 'linux' || os === 'chromeos') return 'desktop';
  return 'unknown';
}

/**
 * Extract privacy-safe, normalized device and coarse Cloudflare network
 * metadata from an Express/Node request. Never stores raw IP or raw User-Agent.
 */
export function extractSessionMeta(req: {
  headers?: Record<string, string | string[] | undefined>;
}): SessionMeta {
  const ua = readHeader(req.headers, 'user-agent') ?? '';
  const os = detectOs(ua);
  const browser = detectBrowser(ua);
  const deviceClass = detectDeviceClass(ua, os);
  const deviceSignature = `${os}:${browser}:${deviceClass}`.slice(0, 64);

  const rawAsn = readHeader(req.headers, 'x-fayq-cf-asn');
  let cfAsn: number | null = null;
  if (rawAsn && /^\d+$/.test(rawAsn)) {
    const parsed = Number(rawAsn);
    if (Number.isInteger(parsed) && parsed > 0 && parsed <= 2_147_483_647) {
      cfAsn = parsed;
    }
  }

  const rawCountry = readHeader(req.headers, 'x-fayq-cf-country');
  const upperCountry =
    rawCountry && /^[A-Za-z]{2}$/.test(rawCountry) ? rawCountry.toUpperCase() : null;
  // Ignore Cloudflare unknown/Tor sentinel country codes so they cannot trigger MULTI_COUNTRY.
  const cfCountry = upperCountry && upperCountry !== 'XX' && upperCountry !== 'T1' ? upperCountry : null;

  const rawCity = readHeader(req.headers, 'x-fayq-cf-city');
  const cfCity = rawCity ? rawCity.slice(0, 64) : null;

  return { deviceClass, deviceSignature, cfAsn, cfCountry, cfCity };
}
