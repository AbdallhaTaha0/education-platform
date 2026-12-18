import { Prisma, type PrismaClient } from '@prisma/client';
import { chunkForIn } from '../../infra/d1-chunk.js';

const DAY_MS = 86_400_000;

export interface RetentionCleanupResult {
  playbackReferences: number;
  practiceRuns: number;
  auditEvents: number;
  abandonedUploads: number;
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
  const pendingUploadCutoff = new Date(nowMs - DAY_MS);

  const [oldPlayback, oldAudit, stalePendingMedia] = await Promise.all([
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
    prisma.mediaMapping.findMany({
      where: {
        status: 'UPLOAD_PENDING',
        uploadCompletedAt: null,
        retiredAt: null,
        createdAt: { lt: pendingUploadCutoff },
      },
      select: { id: true, assetId: true },
      orderBy: { createdAt: 'asc' },
      take: 50,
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

  let abandonedUploads = 0;
  if (stalePendingMedia.length > 0) {
    // Delete stale UPLOAD_PENDING mappings first via RETURNING so an upload
    // completed concurrently in that window is never queued for deletion.
    const deletedAssetIds: string[] = [];
    for (const chunk of chunkForIn(stalePendingMedia.map((m) => m.id), 4)) {
      const rows = await prisma.$queryRaw<Array<{ assetId: string | null }>>(
        Prisma.sql`DELETE FROM "MediaMapping"
          WHERE "id" IN (${Prisma.join(chunk)})
            AND "status" = 'UPLOAD_PENDING'
            AND "uploadCompletedAt" IS NULL
          RETURNING "assetId"`,
      );
      abandonedUploads += rows.length;
      for (const r of rows) {
        if (r.assetId) deletedAssetIds.push(r.assetId);
      }
    }
    for (const assetId of deletedAssetIds) {
      const storageKey = `lesson-videos/${assetId}`;
      await prisma.materialObject
        .upsert({
          where: { storageKey },
          create: { storageKey, state: 'DELETE' },
          update: { state: 'DELETE' },
        })
        .catch(() => undefined);
    }
  }

  return { playbackReferences, practiceRuns: Number(practiceRuns), auditEvents, abandonedUploads };
}
