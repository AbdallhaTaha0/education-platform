import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { chunkArray, chunkForCreateMany, chunkForIn, D1_SAFE_MAX_PARAMS } from '../../src/infra/d1-chunk.js';
import { deterministicPurchaseId } from '../../src/modules/wallet/purchase/service.js';
import { compensateEntry, postEntry } from '../../src/modules/wallet/ledger.js';
import { materializeNotification, materializeNotificationsBatch } from '../../src/modules/notifications/store.js';
import { assertLessonUnlocked } from '../../src/modules/assessments/progression.js';

describe('D1 hardening regressions', () => {
  describe('D1-02 bound parameter chunking', () => {
    it('keeps every IN chunk within D1 safe parameter ceiling', () => {
      const ids = Array.from({ length: 250 }, (_, i) => `id-${i}`);
      const chunks = chunkForIn(ids, 6);
      expect(chunks.length).toBeGreaterThan(3);
      expect(chunks.flat()).toEqual(ids);
      for (const c of chunks) {
        expect(c.length + 6).toBeLessThanOrEqual(D1_SAFE_MAX_PARAMS);
      }
    });

    it('keeps every createMany chunk within D1 safe parameter ceiling', () => {
      const rows = Array.from({ length: 120 }, (_, i) => ({ a: i, b: i, c: i, d: i, e: i, f: i, g: i, h: i, i }));
      const chunks = chunkForCreateMany(rows, 9);
      expect(chunks.flat()).toHaveLength(120);
      for (const c of chunks) {
        expect(c.length * 9).toBeLessThanOrEqual(D1_SAFE_MAX_PARAMS);
      }
      expect(chunkArray([], 10)).toEqual([]);
    });
  });

  describe('D1-07/08 deterministic purchase IDs', () => {
    it('generates stable valid UUIDs scoped by type, student, and idempotency key', () => {
      const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/;
      const a1 = deterministicPurchaseId('purchase', 'student-1', 'key-1');
      const a2 = deterministicPurchaseId('purchase', 'student-1', 'key-1');
      const b = deterministicPurchaseId('package-purchase', 'student-1', 'key-1');
      const c = deterministicPurchaseId('purchase', 'student-2', 'key-1');
      expect(a1).toMatch(uuidRe);
      expect(a1).toBe(a2);
      expect(a1).not.toBe(b);
      expect(a1).not.toBe(c);
    });
  });

  describe('D1-09 postEntry compensation on D1 error', () => {
    it('deletes the inserted ledger entry when balance UPDATE throws', async () => {
      const deleteMock = vi.fn().mockResolvedValue({ id: 'entry-1' });
      const tx = {
        walletLedgerEntry: {
          create: vi.fn().mockResolvedValue({ id: 'entry-1' }),
          delete: deleteMock,
        },
        $executeRaw: vi.fn().mockRejectedValue(new Error('D1_NETWORK_ERROR')),
      };
      await expect(
        postEntry(tx as never, 'wallet-1', -500, 'DEBIT_PURCHASE', 'PURCHASE', 'p-1'),
      ).rejects.toThrow('D1_NETWORK_ERROR');
      expect(deleteMock).toHaveBeenCalledWith({ where: { id: 'entry-1' } });
    });

    it('restores wallet balance BEFORE deleting ledger entry in compensateEntry (fail-safe order)', async () => {
      const order: string[] = [];
      const tx = {
        walletLedgerEntry: {
          findUnique: vi.fn().mockResolvedValue({ id: 'entry-1', walletId: 'wallet-1' }),
          deleteMany: vi.fn().mockImplementation(async () => {
            order.push('ledger.deleteMany');
            return { count: 1 };
          }),
        },
        $executeRaw: vi.fn().mockImplementation(async () => {
          order.push('wallet.restoreBalance');
          return 1;
        }),
      };
      await compensateEntry(tx as never, 'wallet-1', -500, 'PURCHASE', 'p-1');
      expect(order).toEqual(['wallet.restoreBalance', 'ledger.deleteMany']);
    });
  });

  describe('D1-10 & D1-14 notification sequence-first and batch materialization', () => {
    it('claims sequence via UPDATE RETURNING before inserting Notification', async () => {
      const order: string[] = [];
      const future = new Date(Date.now() + 60_000);
      const tx = {
        notificationInboxState: {
          upsert: vi.fn().mockResolvedValue({ lastSequence: 4n, revision: 4n }),
        },
        notificationAudience: {
          findUnique: vi.fn().mockResolvedValue({
            eventId: 'ev-1',
            recipientId: 'u-1',
            materializedAt: null,
            event: { id: 'ev-1', recordedAt: new Date(), occurredAt: new Date(), expiresAt: future },
          }),
          update: vi.fn().mockImplementation(async () => {
            order.push('audience.update');
          }),
        },
        notification: {
          findUnique: vi.fn().mockResolvedValue(null),
          create: vi.fn().mockImplementation(async ({ data }: { data: { recipientSequence: bigint } }) => {
            order.push(`notification.create:${data.recipientSequence}`);
            return { id: 'n-1', recipientSequence: data.recipientSequence };
          }),
        },
        $queryRaw: vi.fn().mockImplementation(async () => {
          order.push('inbox.claimSequence');
          return [{ lastSequence: 5n, revision: 5n }];
        }),
      };
      const prisma = {
        $transaction: async (fn: (t: unknown) => Promise<unknown>) => fn(tx),
      } as unknown as PrismaClient;

      const res = await materializeNotification(prisma, 'ev-1', 'u-1');
      expect(res).toEqual({ id: 'n-1', sequence: '5', created: true });
      expect(order).toEqual(['inbox.claimSequence', 'notification.create:5', 'audience.update']);
    });

    it('batch-materializes 25 recipients in chunked bulk queries without per-recipient locks', async () => {
      const recipientIds = Array.from({ length: 25 }, (_, i) => `user-${i}`);
      const future = new Date(Date.now() + 60_000);
      const createManyNotif = vi.fn().mockResolvedValue({ count: 10 });
      const updateManyAudience = vi.fn().mockResolvedValue({ count: 25 });
      const prisma = {
        notificationEvent: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'ev-batch',
            recordedAt: new Date(),
            occurredAt: new Date(),
            expiresAt: future,
          }),
        },
        notification: {
          findMany: vi.fn().mockResolvedValue([]),
          createMany: createManyNotif,
        },
        notificationInboxState: {
          findMany: vi.fn().mockResolvedValue(recipientIds.map((userId) => ({ userId }))),
          createMany: vi.fn(),
        },
        notificationAudience: {
          updateMany: updateManyAudience,
        },
        $queryRaw: vi.fn().mockResolvedValue(recipientIds.map((userId, idx) => ({ userId, lastSequence: BigInt(idx + 1) }))),
      } as unknown as PrismaClient;

      const count = await materializeNotificationsBatch(prisma, 'ev-batch', recipientIds);
      expect(count).toBe(25);
      // 25 rows × 8 cols -> chunk size 10 -> 3 createMany calls (all <= 80 params).
      expect(createManyNotif).toHaveBeenCalledTimes(3);
      expect(updateManyAudience).toHaveBeenCalledTimes(1);
    });
  });

  describe('D1-28 prefix-scoped assertLessonUnlocked', () => {
    it('skips pass, submission, and version queries when no prior lessons have required assessments', async () => {
      const passFindMany = vi.fn();
      const versionFindMany = vi.fn();
      const db = {
        lesson: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'l-2',
            position: 2,
            section: { courseId: 'c-1', position: 1 },
          }),
          findMany: vi.fn().mockResolvedValue([
            { id: 'l-1', position: 1, section: { position: 1 }, assessments: [] },
            { id: 'l-2', position: 2, section: { position: 1 }, assessments: [{ id: 'a-2', version: 1 }] },
          ]),
        },
        preservedLessonUnlock: {
          findUnique: vi.fn().mockResolvedValue(null),
        },
        assessmentPass: { findMany: passFindMany },
        assessmentVersion: { findMany: versionFindMany },
      } as unknown as PrismaClient;

      await expect(assertLessonUnlocked(db, 's-1', 'c-1', 'l-2')).resolves.toBeUndefined();
      expect(passFindMany).not.toHaveBeenCalled();
      expect(versionFindMany).not.toHaveBeenCalled();
    });

    it('blocks when an earlier lesson has an unearned available required assessment, and unblocks via preserved unlock', async () => {
      const makeDb = (preservedRows: Array<{ lesson: { position: number; section: { position: number } } }>) =>
        ({
          lesson: {
            findUnique: vi.fn().mockResolvedValue({
              id: 'l-3',
              position: 3,
              section: { courseId: 'c-1', position: 1 },
            }),
            findMany: vi.fn().mockResolvedValue([
              { id: 'l-1', position: 1, section: { position: 1 }, assessments: [{ id: 'a-1', version: 1 }] },
              { id: 'l-2', position: 2, section: { position: 1 }, assessments: [] },
              { id: 'l-3', position: 3, section: { position: 1 }, assessments: [] },
            ]),
          },
          preservedLessonUnlock: {
            findUnique: vi.fn().mockResolvedValue(null),
            findMany: vi.fn().mockResolvedValue(preservedRows),
          },
          assessmentPass: { findMany: vi.fn().mockResolvedValue([]) },
          assessmentSubmission: { findMany: vi.fn().mockResolvedValue([]) },
          assessmentVersion: {
            findMany: vi.fn().mockResolvedValue([
              {
                assessmentId: 'a-1',
                version: 1,
                content: { titleAr: 'س', titleEn: 'Q', questions: [{ id: 'q1', type: 'ESSAY', promptAr: 'a', promptEn: 'b' }] },
              },
            ]),
          },
        }) as unknown as PrismaClient;

      await expect(assertLessonUnlocked(makeDb([]), 's-1', 'c-1', 'l-3')).rejects.toThrow(/Pass the required assessments/);
      // Preserved unlock at l-2 waives l-1's required assessment so l-3 is unlocked.
      await expect(
        assertLessonUnlocked(makeDb([{ lesson: { position: 2, section: { position: 1 } } }]), 's-1', 'c-1', 'l-3'),
      ).resolves.toBeUndefined();
    });
  });

  describe('0009_d1_hardening.sql migration integrity', () => {
    it('contains NotificationRollout seed, ISO normalization, duplicate drops, and new indexes', () => {
      const sql = readFileSync(resolve(__dirname, '../../migrations/0009_d1_hardening.sql'), 'utf8');
      expect(sql).toContain('INSERT OR IGNORE INTO "NotificationRollout"');
      expect(sql).toContain('replace("legalConsentAt", \' \', \'T\')');
      expect(sql).toContain('DROP INDEX IF EXISTS "CourseSection_courseId_position_idx"');
      expect(sql).toContain('DROP INDEX IF EXISTS "M10VideoViewSession_studentId_courseId_idx"');
      expect(sql).toContain('CREATE INDEX IF NOT EXISTS "AuditEvent_entityId_action_createdAt_idx"');
      expect(sql).toContain('CREATE INDEX IF NOT EXISTS "AuthSession_userId_revokedAt_idx"');
    });
  });
});
