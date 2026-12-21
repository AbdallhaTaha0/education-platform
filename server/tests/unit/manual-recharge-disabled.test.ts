import express from 'express';
import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import type { ServerConfig } from '../../src/config.js';
import { InMemoryCache } from '../../src/infra/redis.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { csrfDigest, issueCsrfToken } from '../../src/modules/identity/csrf.js';
import { signAccessToken } from '../../src/modules/identity/tokens.js';
import {
  createWalletStudentRouter,
  isManualRechargeEnabled,
} from '../../src/modules/wallet/routes/student.js';

describe('SEC-03: dormant manual wallet recharge student endpoints fail closed', () => {
  const jwtSecret = 'unit-test-secret-key-at-least-32-chars-long!!';
  const issuer = 'fayq-test';
  const audience = 'fayq-test';
  const origin = 'https://fayqedu.com';
  const csrfToken = issueCsrfToken();
  const userId = '11111111-1111-4111-8111-111111111111';
  const sessionId = '22222222-2222-4222-8222-222222222222';
  const accessToken = signAccessToken(
    { sub: userId, role: 'STUDENT', sid: sessionId },
    { secret: jwtSecret, issuer, audience },
  ).token;

  let server: Server;
  let baseUrl = '';

  const fakePrisma = {
    authSession: {
      findUnique: async () => ({
        id: sessionId,
        userId,
        revokedAt: null,
        absoluteExpiresAt: new Date(Date.now() + 60 * 60_000),
        csrfHash: csrfDigest(csrfToken),
        user: {
          id: userId,
          email: 'stu@fayq.local',
          phone: '+201000000001',
          displayName: 'Test Student',
          role: 'STUDENT',
          disabledAt: null,
          mustChangePassword: false,
          legalConsentAt: new Date(),
          createdAt: new Date(),
        },
      }),
    },
  } as unknown as PrismaClient;

  const fakeRedis = new InMemoryCache();

  const fakeConfig = {
    paymentChannels: [
      {
        channel: 'INSTAPAY',
        accountLabel: 'should-not-leak',
        instructionsAr: 'ar',
        instructionsEn: 'en',
      },
    ],
  } as unknown as ServerConfig;

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.set('identity', {
      prisma: fakePrisma,
      redis: fakeRedis,
      auth: {
        secret: jwtSecret,
        issuer,
        audience,
        allowedOrigins: [origin],
      },
    });
    app.use(
      '/wallet',
      createWalletStudentRouter({
        prisma: fakePrisma,
        config: fakeConfig,
        env: {}, // default: MANUAL_RECHARGE_ENABLED unset
      }),
    );
    app.use(errorHandler);
    server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const cookieHeader = `edu_access=${encodeURIComponent(accessToken)}; edu_csrf=${csrfToken}`;

  it('defaults isManualRechargeEnabled to false unless explicitly true', () => {
    expect(isManualRechargeEnabled({})).toBe(false);
    expect(isManualRechargeEnabled({ MANUAL_RECHARGE_ENABLED: 'false' })).toBe(false);
    expect(isManualRechargeEnabled({ MANUAL_RECHARGE_ENABLED: 'TRUE' })).toBe(true);
  });

  it('returns 410 MANUAL_RECHARGE_DISABLED on GET /wallet/instructions', async () => {
    const res = await fetch(`${baseUrl}/wallet/instructions`, {
      headers: { Cookie: cookieHeader },
    });
    expect(res.status).toBe(410);
    const body = (await res.json()) as { error?: { code?: string } };
    expect(body.error?.code).toBe('MANUAL_RECHARGE_DISABLED');
  });

  it('returns 410 MANUAL_RECHARGE_DISABLED on GET /wallet/payment-settings/instapay/qr', async () => {
    const res = await fetch(`${baseUrl}/wallet/payment-settings/instapay/qr`, {
      headers: { Cookie: cookieHeader },
    });
    expect(res.status).toBe(410);
    const body = (await res.json()) as { error?: { code?: string } };
    expect(body.error?.code).toBe('MANUAL_RECHARGE_DISABLED');
  });

  it('returns 410 MANUAL_RECHARGE_DISABLED on POST /wallet/recharge-requests even when legacy channels exist', async () => {
    const res = await fetch(`${baseUrl}/wallet/recharge-requests`, {
      method: 'POST',
      headers: {
        Origin: origin,
        Cookie: cookieHeader,
        'x-csrf-token': csrfToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ amountPiastres: 10000, channel: 'INSTAPAY' }),
    });
    expect(res.status).toBe(410);
    const body = (await res.json()) as { error?: { code?: string } };
    expect(body.error?.code).toBe('MANUAL_RECHARGE_DISABLED');
  });
});
