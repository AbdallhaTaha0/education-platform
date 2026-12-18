import { Prisma, type PrismaClient } from '@prisma/client';
import { chunkForIn } from '../../infra/d1-chunk.js';

const DAY_MS = 86_400_000;

export interface RetentionCleanupResult {
  playbackReferences: number;
  practiceRuns: number;
  auditEvents: number;
}

/**
 * Bounded daily retention cleanup for append-only operational tables on D1.
 * Keeps M10VideoViewSession untouched because parent/teacher reports read historical views.
 */
export async function cleanupOperationalRetention(
  prisma: PrismaClient,
  nowMs: number = Date.now(),
  batchLimit = 500,
): Promise<RetentionCleanupResult> {
  const playbackCutoff = new Date(nowMs - 90 * DAY_MS);
  const practiceCutoff = new Date(nowMs - 90 * DAY_MS);
  const auditCutoff = new Date(nowMs - 365 * DAY_MS);

  const [oldPlayback, oldAudit] = await Promise.all([
    prisma.playbackReference.findMany({
      where: {
        status: { in: ['ENDED', 'TERMINATED'] },
        endedAt: { lt: playbackCutoff },
      },
      select: { id: true },
      orderBy: { endedAt: 'asc' },
      take: batchLimit,
    }),
    prisma.auditEvent.findMany({
      where: { createdAt: { lt: auditCutoff } },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
      take: batchLimit,
    }),
  ]);

  let playbackReferences = 0;
  for (const chunk of chunkForIn(oldPlayback.map((r) => r.id), 2)) {
    const res = await prisma.playbackReference.deleteMany({ where: { id: { in: chunk } } });
    playbackReferences += res.count;
  }

  const practiceRuns = await prisma.$executeRaw(
    Prisma.sql`DELETE FROM "PracticeRun" WHERE rowid IN (
      SELECT rowid FROM "PracticeRun" WHERE "createdAt" < ${practiceCutoff} ORDER BY "createdAt" ASC LIMIT ${batchLimit}
    )`,
  );

  let auditEvents = 0;
  for (const chunk of chunkForIn(oldAudit.map((r) => r.id), 2)) {
    const res = await prisma.auditEvent.deleteMany({ where: { id: { in: chunk } } });
    auditEvents += res.count;
  }

  return { playbackReferences, practiceRuns: Number(practiceRuns), auditEvents };
}
