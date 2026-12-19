import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import {
  reorderCourseSectionsSafely,
  reorderSectionLessonsSafely,
} from '../../src/modules/platform-ops/routes.js';

function assertUnique(
  rows: Array<{ courseId?: string; sectionId?: string; position: number }>,
  parentKey: 'courseId' | 'sectionId',
  table: string,
): void {
  const seen = new Set<string>();
  for (const row of rows) {
    const key = `${row[parentKey]}:${row.position}`;
    if (seen.has(key)) {
      throw new Error(`UNIQUE constraint failed: ${table}.${parentKey}, ${table}.position (${key})`);
    }
    seen.add(key);
  }
}

function makeFakeReorderPrisma(opts: {
  initialSections?: Array<{ id: string; courseId: string; position: number }>;
  initialLessons?: Array<{ id: string; sectionId: string; position: number }>;
  failOnUpdateCall?: number;
}) {
  const sections = (opts.initialSections ?? []).map((r) => ({ ...r }));
  const lessons = (opts.initialLessons ?? []).map((r) => ({ ...r }));
  let updateCallCount = 0;

  const prisma = {
    courseSection: {
      findFirst: vi.fn(async ({ where }: { where: { id: string; courseId: string } }) => {
        const found = sections.find((s) => s.id === where.id && s.courseId === where.courseId);
        return found ? { id: found.id } : null;
      }),
      findMany: vi.fn(async ({ where }: { where: { courseId: string } }) =>
        sections
          .filter((s) => s.courseId === where.courseId)
          .map((s) => ({ id: s.id, position: s.position })),
      ),
      updateMany: vi.fn(
        async ({ where, data }: { where: { id: string; courseId: string }; data: { position: number } }) => {
          updateCallCount += 1;
          if (opts.failOnUpdateCall && updateCallCount === opts.failOnUpdateCall) {
            throw new Error('D1 transient write error');
          }
          const next = sections.map((row) =>
            row.id === where.id && row.courseId === where.courseId
              ? { ...row, position: data.position }
              : row,
          );
          assertUnique(next, 'courseId', 'CourseSection');
          let count = 0;
          for (let i = 0; i < sections.length; i += 1) {
            if (sections[i]!.position !== next[i]!.position) {
              sections[i]!.position = next[i]!.position;
              count += 1;
            }
          }
          return { count };
        },
      ),
    },
    lesson: {
      findMany: vi.fn(async ({ where }: { where: { sectionId: string } }) =>
        lessons
          .filter((l) => l.sectionId === where.sectionId)
          .map((l) => ({ id: l.id, position: l.position })),
      ),
      updateMany: vi.fn(
        async ({ where, data }: { where: { id: string; sectionId: string }; data: { position: number } }) => {
          updateCallCount += 1;
          if (opts.failOnUpdateCall && updateCallCount === opts.failOnUpdateCall) {
            throw new Error('D1 transient write error');
          }
          const next = lessons.map((row) =>
            row.id === where.id && row.sectionId === where.sectionId
              ? { ...row, position: data.position }
              : row,
          );
          assertUnique(next, 'sectionId', 'Lesson');
          let count = 0;
          for (let i = 0; i < lessons.length; i += 1) {
            if (lessons[i]!.position !== next[i]!.position) {
              lessons[i]!.position = next[i]!.position;
              count += 1;
            }
          }
          return { count };
        },
      ),
    },
    $executeRaw: vi.fn(async (sql: { strings?: readonly string[]; values?: readonly unknown[] }) => {
      const text = (sql.strings ?? []).join('?');
      const targetId = String(sql.values?.[0] ?? '');
      const deltaMatch = text.match(/position\s*\+\s*(\d+)/);
      const delta = deltaMatch ? Number(deltaMatch[1]) : 100000;
      const onlyBelow100k = text.includes('position < 100000');
      if (text.includes('"CourseSection"')) {
        const next = sections.map((row) =>
          row.courseId === targetId && (!onlyBelow100k || row.position < 100000)
            ? { ...row, position: row.position + delta }
            : row,
        );
        assertUnique(next, 'courseId', 'CourseSection');
        for (let i = 0; i < sections.length; i += 1) {
          sections[i]!.position = next[i]!.position;
        }
      } else if (text.includes('"Lesson"')) {
        const next = lessons.map((row) =>
          row.sectionId === targetId && (!onlyBelow100k || row.position < 100000)
            ? { ...row, position: row.position + delta }
            : row,
        );
        assertUnique(next, 'sectionId', 'Lesson');
        for (let i = 0; i < lessons.length; i += 1) {
          lessons[i]!.position = next[i]!.position;
        }
      }
      return 0;
    }),
  };

  return {
    prisma: prisma as unknown as PrismaClient,
    sections,
    lessons,
    resetFailures: () => {
      opts.failOnUpdateCall = undefined;
    },
  };
}

describe('reorder atomicity and compensating rollback', () => {
  it('reorders course sections deterministically from 1..N', async () => {
    const fake = makeFakeReorderPrisma({
      initialSections: [
        { id: 's1', courseId: 'c1', position: 1 },
        { id: 's2', courseId: 'c1', position: 2 },
        { id: 's3', courseId: 'c1', position: 3 },
      ],
    });
    await reorderCourseSectionsSafely(fake.prisma, 'c1', ['s3', 's1', 's2']);
    expect(fake.sections.map((s) => [s.id, s.position])).toEqual([
      ['s1', 2],
      ['s2', 3],
      ['s3', 1],
    ]);
  });

  it('rolls back section positions with zero >=100001 residue on mid-loop failure and converges on retry', async () => {
    const fake = makeFakeReorderPrisma({
      initialSections: [
        { id: 's1', courseId: 'c1', position: 1 },
        { id: 's2', courseId: 'c1', position: 2 },
        { id: 's3', courseId: 'c1', position: 3 },
      ],
      failOnUpdateCall: 2,
    });
    await expect(
      reorderCourseSectionsSafely(fake.prisma, 'c1', ['s3', 's1', 's2']),
    ).rejects.toThrow('D1 transient write error');

    expect(fake.sections.every((s) => s.position < 100000)).toBe(true);
    expect(fake.sections.map((s) => [s.id, s.position])).toEqual([
      ['s1', 1],
      ['s2', 2],
      ['s3', 3],
    ]);

    fake.resetFailures();
    await reorderCourseSectionsSafely(fake.prisma, 'c1', ['s3', 's1', 's2']);
    expect(fake.sections.map((s) => [s.id, s.position])).toEqual([
      ['s1', 2],
      ['s2', 3],
      ['s3', 1],
    ]);
  });

  it('rolls back lesson positions with zero >=100001 residue on mid-loop failure and converges on retry', async () => {
    const fake = makeFakeReorderPrisma({
      initialSections: [{ id: 's1', courseId: 'c1', position: 1 }],
      initialLessons: [
        { id: 'l1', sectionId: 's1', position: 1 },
        { id: 'l2', sectionId: 's1', position: 2 },
        { id: 'l3', sectionId: 's1', position: 3 },
      ],
      failOnUpdateCall: 2,
    });
    await expect(
      reorderSectionLessonsSafely(fake.prisma, 'c1', 's1', ['l2', 'l3', 'l1']),
    ).rejects.toThrow('D1 transient write error');

    expect(fake.lessons.every((l) => l.position < 100000)).toBe(true);
    expect(fake.lessons.map((l) => [l.id, l.position])).toEqual([
      ['l1', 1],
      ['l2', 2],
      ['l3', 3],
    ]);

    fake.resetFailures();
    await reorderSectionLessonsSafely(fake.prisma, 'c1', 's1', ['l2', 'l3', 'l1']);
    expect(fake.lessons.map((l) => [l.id, l.position])).toEqual([
      ['l1', 3],
      ['l2', 1],
      ['l3', 2],
    ]);
  });
});
