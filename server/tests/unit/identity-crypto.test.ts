import { describe, expect, it } from 'vitest';
import {
  hashPassword,
  needsPasswordRehash,
  verifyPassword,
} from '../../src/modules/identity/password.js';
import {
  generateRefreshSecret,
  sha256Hex,
  signAccessToken,
  verifyAccessToken,
} from '../../src/modules/identity/tokens.js';
import {
  issueCsrfToken,
  verifyAnonymousCsrf,
  verifySessionCsrf,
  csrfDigest,
} from '../../src/modules/identity/csrf.js';
import { ApiError } from '../../src/modules/identity/errors.js';

const FAST_ARGON = { memoryKb: 1024, timeCost: 1, parallelism: 1 };
const TOKEN_CONFIG = {
  secret: 'test-secret-that-is-long-enough-32',
  issuer: 'edu-test',
  audience: 'edu-web',
};

describe('pbkdf2-sha256 password hashing', () => {
  it('hashes to pbkdf2-sha256 and verifies (wrong password fails)', async () => {
    const hash = await hashPassword('correct horse battery staple', FAST_ARGON);
    expect(hash.startsWith('$pbkdf2-sha256$')).toBe(true);
    expect(hash).not.toContain('correct horse');
    expect(await verifyPassword(hash, 'correct horse battery staple')).toBe(true);
    expect(await verifyPassword(hash, 'wrong password here!')).toBe(false);
    expect(await verifyPassword('not-a-hash', 'whatever password')).toBe(false);
  });

  it('supports optional HMAC-SHA256 peppered hashes ($pbkdf2-sha256-p1$) and transparent rehash checks', async () => {
    const pepper = 'p'.repeat(32);
    const otherPepper = 'q'.repeat(32);
    const pepperedParams = { ...FAST_ARGON, pepper };

    const legacyHash = await hashPassword('correct horse battery staple', FAST_ARGON);
    expect(legacyHash.startsWith('$pbkdf2-sha256$')).toBe(true);
    // Legacy hashes continue verifying whether or not pepper is supplied.
    expect(await verifyPassword(legacyHash, 'correct horse battery staple')).toBe(true);
    expect(await verifyPassword(legacyHash, 'correct horse battery staple', pepper)).toBe(true);
    // Rehash is required when pepper is enabled on an unpeppered legacy hash.
    expect(needsPasswordRehash(legacyHash, FAST_ARGON)).toBe(false);
    expect(needsPasswordRehash(legacyHash, pepperedParams)).toBe(true);

    const pepperedHash = await hashPassword('correct horse battery staple', pepperedParams);
    expect(pepperedHash.startsWith('$pbkdf2-sha256-p1$')).toBe(true);
    expect(await verifyPassword(pepperedHash, 'correct horse battery staple', pepper)).toBe(true);
    expect(await verifyPassword(pepperedHash, 'wrong password here!', pepper)).toBe(false);
    // Fail closed when pepper is missing or mismatched.
    expect(await verifyPassword(pepperedHash, 'correct horse battery staple')).toBe(false);
    expect(await verifyPassword(pepperedHash, 'correct horse battery staple', otherPepper)).toBe(false);
    // Current peppered hash at matching iterations does not need rehash; lower iterations does.
    expect(needsPasswordRehash(pepperedHash, pepperedParams)).toBe(false);
    expect(needsPasswordRehash(pepperedHash, { ...pepperedParams, iterations: 100_000 })).toBe(true);
  });
});

describe('access tokens', () => {
  it('round-trips sub/role/sid/jti with issuer/audience', () => {
    const at = 1_700_000_000_000;
    const { token, jti } = signAccessToken(
      { sub: 'user-1', role: 'STUDENT', sid: 'sess-1' },
      TOKEN_CONFIG,
      at,
    );
    const claims = verifyAccessToken(token, TOKEN_CONFIG, at);
    expect(claims).toMatchObject({ sub: 'user-1', role: 'STUDENT', sid: 'sess-1', jti });
  });

  it('rejects expiry via injected time (no sleeps)', () => {
    const at = 1_700_000_000_000;
    const { token } = signAccessToken({ sub: 'u', role: 'ADMIN', sid: 's' }, TOKEN_CONFIG, at);
    expect(() => verifyAccessToken(token, TOKEN_CONFIG, at + 15 * 60 * 1000 + 1000)).toThrowError(
      expect.objectContaining({ code: 'SESSION_EXPIRED' }),
    );
  });

  it('rejects wrong secret, issuer, audience, and malformed tokens', () => {
    const at = 1_700_000_000_000;
    const { token } = signAccessToken({ sub: 'u', role: 'STUDENT', sid: 's' }, TOKEN_CONFIG, at);
    expect(() =>
      verifyAccessToken(token, { ...TOKEN_CONFIG, secret: 'x'.repeat(32) }, at),
    ).toThrowError(expect.objectContaining({ code: 'TOKEN_INVALID' }));
    expect(() => verifyAccessToken(token, { ...TOKEN_CONFIG, issuer: 'evil' }, at)).toThrowError(
      expect.objectContaining({ code: 'TOKEN_INVALID' }),
    );
    expect(() => verifyAccessToken(token, { ...TOKEN_CONFIG, audience: 'evil' }, at)).toThrowError(
      expect.objectContaining({ code: 'TOKEN_INVALID' }),
    );
    expect(() => verifyAccessToken('garbage.token.here', TOKEN_CONFIG, at)).toThrowError(
      expect.objectContaining({ code: 'TOKEN_INVALID' }),
    );
  });

  it('supports zero-downtime dual-secret verification via previousSecret', () => {
    const at = 1_700_000_000_000;
    const prevSecret = 'previous-secret-that-is-at-least-32-chars';
    const nextSecret = 'next-secret-that-is-also-at-least-32-chars';
    const thirdSecret = 'unrelated-third-secret-at-least-32-chars!';
    const rotatedConfig = {
      ...TOKEN_CONFIG,
      secret: nextSecret,
      previousSecret: prevSecret,
    };

    // Tokens signed with previousSecret verify cleanly during rotation.
    const { token: prevToken, jti: prevJti } = signAccessToken(
      { sub: 'u-prev', role: 'STUDENT', sid: 's-prev' },
      { ...TOKEN_CONFIG, secret: prevSecret },
      at,
    );
    expect(verifyAccessToken(prevToken, rotatedConfig, at)).toMatchObject({
      sub: 'u-prev',
      role: 'STUDENT',
      sid: 's-prev',
      jti: prevJti,
    });

    // Expired tokens signed with previousSecret still fail with SESSION_EXPIRED.
    expect(() =>
      verifyAccessToken(prevToken, rotatedConfig, at + 15 * 60 * 1000 + 1000),
    ).toThrowError(expect.objectContaining({ code: 'SESSION_EXPIRED' }));

    // Tokens signed with a wrong third secret fail with TOKEN_INVALID.
    const { token: thirdToken } = signAccessToken(
      { sub: 'u-third', role: 'STUDENT', sid: 's-third' },
      { ...TOKEN_CONFIG, secret: thirdSecret },
      at,
    );
    expect(() => verifyAccessToken(thirdToken, rotatedConfig, at)).toThrowError(
      expect.objectContaining({ code: 'TOKEN_INVALID' }),
    );

    // Newly signed tokens always use primary secret (not previousSecret).
    const { token: newToken } = signAccessToken(
      { sub: 'u-new', role: 'ADMIN', sid: 's-new' },
      rotatedConfig,
      at,
    );
    expect(verifyAccessToken(newToken, { ...TOKEN_CONFIG, secret: nextSecret }, at)).toMatchObject({
      sub: 'u-new',
    });
    expect(() =>
      verifyAccessToken(newToken, { ...TOKEN_CONFIG, secret: prevSecret }, at),
    ).toThrowError(expect.objectContaining({ code: 'TOKEN_INVALID' }));
  });
});

describe('refresh secrets', () => {
  it('carry 256 bits of randomness; only digests persist', () => {
    const a = generateRefreshSecret();
    const b = generateRefreshSecret();
    expect(a).not.toBe(b);
    expect(Buffer.from(a, 'base64url').length).toBe(32);
    expect(sha256Hex(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(sha256Hex(a)).not.toContain(a);
  });
});

describe('csrf synchronizer', () => {
  it('issues 256-bit values and double-submits them', () => {
    const token = issueCsrfToken();
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(verifyAnonymousCsrf(token, token)).toBe(token);
    expect(() => verifyAnonymousCsrf(token, issueCsrfToken())).toThrowError(
      expect.objectContaining({ code: 'CSRF_INVALID' }),
    );
    expect(() => verifyAnonymousCsrf(undefined, token)).toThrowError(
      expect.objectContaining({ code: 'CSRF_INVALID' }),
    );
  });

  it('binds to the session digest', () => {
    const token = issueCsrfToken();
    expect(verifySessionCsrf(token, token, csrfDigest(token))).toBe(token);
    expect(() => verifySessionCsrf(token, token, csrfDigest(issueCsrfToken()))).toThrowError(
      expect.objectContaining({ code: 'CSRF_INVALID' }),
    );
    expect(() => verifySessionCsrf(token, token, null)).toThrowError(
      expect.objectContaining({ code: 'CSRF_INVALID' }),
    );
  });

  it('ApiError carries status without secrets', () => {
    const err = new ApiError(403, 'CSRF_INVALID', 'Request verification failed.');
    expect(err.status).toBe(403);
    expect(JSON.stringify(err)).not.toContain('secret');
  });
});
