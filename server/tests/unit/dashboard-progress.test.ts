import { describe, expect, it } from 'vitest';
import {
  computeCourseNextAction,
  computeRemainingDurationSeconds,
  computeStudySummary,
  type CourseLessonSummaryInput,
  type CourseProgressRowInput,
} from '../../src/modules/learning/dashboard/service.js';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('dashboard Tier 1 progress helpers', () => {
  it('computes 7-day watch time, weekly completions, and Cairo-day streak', () => {
    const nowMs = Date.parse('2026-10-10T14:00:00Z');
    const summary = computeStudySummary({
      nowMs,
      viewSessions: [
        { startedAt: new Date(nowMs - 2 * 60 * 60 * 1000), playedMilliseconds: 900_000 }, // today: 15m
        { startedAt: new Date(nowMs - 1 * DAY_MS), playedMilliseconds: 600_000 }, // yesterday: 10m
        { startedAt: new Date(nowMs - 2 * DAY_MS), playedMilliseconds: 300_000 }, // 2d ago: 5m
        { startedAt: new Date(nowMs - 10 * DAY_MS), playedMilliseconds: 1_800_000 }, // >7d ago, ignored for 7d watch
      ],
      completedDates: [
        new Date(nowMs - 1 * 60 * 60 * 1000),
        new Date(nowMs - 10 * DAY_MS),
      ],
      passedDates: [new Date(nowMs - 2 * DAY_MS)],
    });

    expect(summary.watchSecondsLast7Days).toBe(1800);
    expect(summary.lessonsCompletedLast7Days).toBe(1);
    expect(summary.assessmentsPassedLast7Days).toBe(1);
    expect(summary.streakDays).toBe(3);
    expect(summary.activeDaysLast7Days).toBe(3);
  });

  it('preserves streak when the student studied yesterday but not yet today', () => {
    const nowMs = Date.parse('2026-10-10T08:00:00Z');
    const summary = computeStudySummary({
      nowMs,
      viewSessions: [
        { startedAt: new Date(nowMs - 1 * DAY_MS), playedMilliseconds: 120_000 },
        { startedAt: new Date(nowMs - 2 * DAY_MS), playedMilliseconds: 120_000 },
      ],
      completedDates: [],
      passedDates: [],
    });

    expect(summary.streakDays).toBe(2);
    expect(summary.activeDaysLast7Days).toBe(2);
  });

  it('computes remaining duration subtracting saved watch position on incomplete lessons', () => {
    const lessons: CourseLessonSummaryInput[] = [
      {
        id: 'l1',
        titleAr: 'درس 1',
        titleEn: 'Lesson 1',
        sectionPosition: 1,
        lessonPosition: 1,
        playable: true,
        durationSeconds: 600,
        requiredAssessmentIds: [],
      },
      {
        id: 'l2',
        titleAr: 'درس 2',
        titleEn: 'Lesson 2',
        sectionPosition: 1,
        lessonPosition: 2,
        playable: true,
        durationSeconds: 900,
        requiredAssessmentIds: [],
      },
      {
        id: 'l3',
        titleAr: 'درس 3',
        titleEn: 'Lesson 3',
        sectionPosition: 1,
        lessonPosition: 3,
        playable: true,
        durationSeconds: 300,
        requiredAssessmentIds: [],
      },
    ];
    const progress = new Map<string, CourseProgressRowInput>([
      ['l1', { lessonId: 'l1', positionSeconds: 600, completedAt: new Date(), lastAccessedAt: new Date() }],
      ['l2', { lessonId: 'l2', positionSeconds: 200, completedAt: null, lastAccessedAt: new Date() }],
    ]);

    expect(computeRemainingDurationSeconds(lessons, progress)).toBe(1000);
  });

  it('routes nextAction to RESUME_LESSON, COMPLETE_ASSESSMENT when blocked, and COMPLETED when done', () => {
    const lessons: CourseLessonSummaryInput[] = [
      {
        id: 'l1',
        titleAr: 'المقدمة',
        titleEn: 'Intro',
        sectionPosition: 1,
        lessonPosition: 1,
        playable: true,
        durationSeconds: 600,
        requiredAssessmentIds: ['a1'],
      },
      {
        id: 'l2',
        titleAr: 'المتغيرات',
        titleEn: 'Variables',
        sectionPosition: 1,
        lessonPosition: 2,
        playable: true,
        durationSeconds: 900,
        requiredAssessmentIds: [],
      },
    ];

    // 1. In-progress lesson 1 -> RESUME_LESSON
    expect(
      computeCourseNextAction({
        orderedLessons: lessons,
        progressRowsDesc: [
          { lessonId: 'l1', positionSeconds: 125, completedAt: null, lastAccessedAt: new Date() },
        ],
        passedAssessmentIds: new Set(),
        pendingReviewAssessmentIds: new Set(),
        preservedLessonIds: new Set(),
      }),
    ).toEqual({
      kind: 'RESUME_LESSON',
      lessonId: 'l1',
      lessonTitleAr: 'المقدمة',
      lessonTitleEn: 'Intro',
      positionSeconds: 125,
    });

    // 2. Lesson 1 done, required assessment a1 not passed -> COMPLETE_ASSESSMENT
    expect(
      computeCourseNextAction({
        orderedLessons: lessons,
        progressRowsDesc: [
          { lessonId: 'l1', positionSeconds: 600, completedAt: new Date(), lastAccessedAt: new Date() },
        ],
        passedAssessmentIds: new Set(),
        pendingReviewAssessmentIds: new Set(),
        preservedLessonIds: new Set(),
      }),
    ).toEqual({
      kind: 'COMPLETE_ASSESSMENT',
      assessmentId: 'a1',
      lessonId: 'l1',
      lessonTitleAr: 'المقدمة',
      lessonTitleEn: 'Intro',
    });

    // 3. PENDING_REVIEW provisionally unlocks lesson 2 -> START_LESSON l2
    expect(
      computeCourseNextAction({
        orderedLessons: lessons,
        progressRowsDesc: [
          { lessonId: 'l1', positionSeconds: 600, completedAt: new Date(), lastAccessedAt: new Date() },
        ],
        passedAssessmentIds: new Set(),
        pendingReviewAssessmentIds: new Set(['a1']),
        preservedLessonIds: new Set(),
      }),
    ).toEqual({
      kind: 'START_LESSON',
      lessonId: 'l2',
      lessonTitleAr: 'المتغيرات',
      lessonTitleEn: 'Variables',
    });

    // 4. All lessons completed and assessment passed -> COMPLETED
    expect(
      computeCourseNextAction({
        orderedLessons: lessons,
        progressRowsDesc: [
          { lessonId: 'l2', positionSeconds: 900, completedAt: new Date(), lastAccessedAt: new Date() },
          { lessonId: 'l1', positionSeconds: 600, completedAt: new Date(), lastAccessedAt: new Date() },
        ],
        passedAssessmentIds: new Set(['a1']),
        pendingReviewAssessmentIds: new Set(),
        preservedLessonIds: new Set(),
      }),
    ).toEqual({ kind: 'COMPLETED' });
  });
});
