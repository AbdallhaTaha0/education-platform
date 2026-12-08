import { describe, expect, it } from 'vitest';
import {
  parseInboxQuery,
  parseReadAll,
  parseReadState,
  parseSequence,
} from '../../src/modules/notifications/validation.js';
import {
  presentNotification,
  type PresentationRow,
} from '../../src/modules/notifications/presentation.js';

describe('notification boundary validation', () => {
  it('keeps signed 64-bit sequences exact and rejects ambiguous representations', () => {
    expect(parseSequence('9223372036854775807')).toBe(9223372036854775807n);
    expect(parseSequence('0')).toBe(0n);
    for (const value of [
      '9223372036854775808',
      '-1',
      '01',
      '+1',
      '1e3',
      ' 1',
      '1.0',
      '',
      1,
      ['1'],
    ]) {
      expect(() => parseSequence(value)).toThrow();
    }
    expect(() => parseSequence('0', false)).toThrow();
  });
  it('bounds pages and rejects query multiplicity and recipient authority', () => {
    expect(parseInboxQuery({})).toEqual({ limit: 20, unreadOnly: false });
    expect(
      parseInboxQuery({ limit: '50', cursor: '9007199254740993', unreadOnly: 'true' }),
    ).toEqual({ limit: 50, before: 9007199254740993n, unreadOnly: true });
    for (const query of [
      { limit: '0' },
      { limit: '51' },
      { limit: ['1', '2'] },
      { cursor: ['1'] },
      { cursor: '0' },
      { unreadOnly: '1' },
      { unreadOnly: ['true'] },
      { recipientId: 'other' },
    ]) {
      expect(() => parseInboxQuery(query)).toThrow();
    }
  });
  it('accepts only the exact mutation fields and their documented types', () => {
    expect(parseReadState({ read: false })).toBe(false);
    expect(parseReadAll({ throughSequence: '0' })).toBe(0n);
    for (const body of [null, [], {}, { read: 'true' }, { read: true, recipientId: 'other' }]) {
      expect(() => parseReadState(body)).toThrow();
    }
    for (const body of [{ throughSequence: 1 }, { throughSequence: '1', read: true }]) {
      expect(() => parseReadAll(body)).toThrow();
    }
  });
});

describe('notification safe presentation', () => {
  const base: PresentationRow = {
    id: 'public-notice-id',
    recipientSequence: 9007199254740993n,
    createdAt: new Date(0),
    occurredAt: new Date(0),
    expiresAt: new Date(180 * 86400000),
    readAt: null,
    audience: { event: { type: 'RECHARGE_APPROVED', courseId: null, schemaVersion: 1 } },
  };
  it('projects bilingual copy and exact decimal sequence without internal fields', () => {
    const item = presentNotification(
      { ...base, internalSecret: 'secret' } as PresentationRow,
      new Map(),
    );
    expect(item.sequence).toBe('9007199254740993');
    expect(item.target).toEqual({ kind: 'WALLET' });
    expect(item.titleAr).toBeTruthy();
    expect(item.bodyEn).toBeTruthy();
    expect(JSON.stringify(item)).not.toContain('secret');
    expect(Object.keys(item).sort()).toEqual(
      [
        'id',
        'type',
        'schemaVersion',
        'sequence',
        'titleAr',
        'titleEn',
        'bodyAr',
        'bodyEn',
        'createdAt',
        'occurredAt',
        'expiresAt',
        'readAt',
        'target',
      ].sort(),
    );
  });
  it('only offers a course target when the caller resolved a currently public course', () => {
    for (const type of ['COURSE_PUBLISHED', 'SUBSCRIPTION_EXPIRED'] as const) {
      const row = {
        ...base,
        audience: { event: { type, courseId: 'course-id', schemaVersion: 1 } },
      };
      expect(presentNotification(row, new Map()).target).toBeNull();
      expect(presentNotification(row, new Map([['course-id', 'safe-course']])).target).toEqual({
        kind: 'COURSE_OFFER',
        slug: 'safe-course',
      });
    }
  });
  it('includes the student display name in admin assignment notifications without leaking eventKey', () => {
    const subId = '11111111-1111-4111-8111-111111111111';
    const submitted = presentNotification(
      {
        ...base,
        audience: {
          event: {
            eventKey: `assessment:submission:${subId}:submitted`,
            type: 'ASSESSMENT_SUBMITTED',
            courseId: '22222222-2222-4222-8222-222222222222',
            schemaVersion: 1,
          },
        },
      },
      new Map(),
      new Map([[subId, 'Ahmed Ali']]),
    );
    expect(submitted.bodyAr).toContain('Ahmed Ali');
    expect(submitted.bodyEn).toContain('Ahmed Ali');
    expect(submitted.target).toEqual({
      kind: 'ADMIN_ASSESSMENTS',
      courseId: '22222222-2222-4222-8222-222222222222',
    });
    expect(JSON.stringify(submitted)).not.toContain('eventKey');
  });

  it('enriches admin assignment notification target with exact review deep-link IDs', () => {
    const subId = '11111111-1111-4111-8111-111111111111';
    const courseId = '22222222-2222-4222-8222-222222222222';
    const sectionId = '33333333-3333-4333-8333-333333333333';
    const lessonId = '44444444-4444-4444-8444-444444444444';
    const assessmentId = '55555555-5555-4555-8555-555555555555';
    const submitted = presentNotification(
      {
        ...base,
        audience: {
          event: {
            eventKey: `assessment:submission:${subId}:submitted`,
            type: 'ASSESSMENT_SUBMITTED',
            courseId,
            schemaVersion: 1,
          },
        },
      },
      new Map(),
      new Map([[subId, 'Ahmed Ali']]),
      new Map([[subId, { sectionId, lessonId, assessmentId }]]),
    );
    expect(submitted.target).toEqual({
      kind: 'ADMIN_ASSESSMENTS',
      courseId,
      sectionId,
      lessonId,
      assessmentId,
      submissionId: subId,
    });
  });

  it('deep-links ASSESSMENT_REJECTED and ASSESSMENT_APPROVED and respects required flag', () => {
    const subId = '11111111-1111-4111-8111-111111111111';
    const courseId = '22222222-2222-4222-8222-222222222222';
    const sectionId = '33333333-3333-4333-8333-333333333333';
    const lessonId = '44444444-4444-4444-8444-444444444444';
    const assessmentId = '55555555-5555-4555-8555-555555555555';
    const targets = new Map([[subId, { sectionId, lessonId, assessmentId, required: false }]]);
    const courses = new Map([[courseId, 'python-basics']]);

    const rejectedOptional = presentNotification(
      {
        ...base,
        audience: {
          event: {
            eventKey: `assessment:submission:${subId}:reviewed:1700000000000`,
            type: 'ASSESSMENT_REJECTED',
            courseId,
            schemaVersion: 1,
          },
        },
      },
      courses,
      undefined,
      targets,
    );
    expect(rejectedOptional.target).toEqual({
      kind: 'STUDENT_ASSESSMENT',
      assessmentId,
    });
    expect(rejectedOptional.bodyEn).not.toContain('locked');
    expect(rejectedOptional.bodyAr).not.toContain('إقفال');

    const approved = presentNotification(
      {
        ...base,
        audience: {
          event: {
            eventKey: `assessment:submission:${subId}:reviewed:1700000000001`,
            type: 'ASSESSMENT_APPROVED',
            courseId,
            schemaVersion: 1,
          },
        },
      },
      courses,
      undefined,
      targets,
    );
    expect(approved.target).toEqual({
      kind: 'COURSE_LEARN',
      slug: 'python-basics',
      lessonId,
    });

    const recharge = presentNotification(
      {
        ...base,
        audience: { event: { type: 'RECHARGE_SUBMITTED', courseId: null, schemaVersion: 1 } },
      },
      courses,
    );
    expect(recharge.target).toEqual({ kind: 'ADMIN_RECHARGE' });

    const granted = presentNotification(
      {
        ...base,
        audience: { event: { type: 'SUBSCRIPTION_GRANTED', courseId, schemaVersion: 1 } },
      },
      courses,
    );
    expect(granted.target).toEqual({ kind: 'COURSE_LEARN', slug: 'python-basics' });
  });
});
