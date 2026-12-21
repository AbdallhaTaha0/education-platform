import { describe, expect, it } from 'vitest';
import { extractGradeMismatchDetails } from './CheckoutPage';

describe('CheckoutPage extractGradeMismatchDetails (SEC-01)', () => {
  it('parses courseGrade returned by POST /wallet/purchases and Paymob COURSE_PLAN', () => {
    expect(
      extractGradeMismatchDetails({
        studentGrade: 'FIRST_SECONDARY',
        courseGrade: 'SECOND_SECONDARY',
      }),
    ).toEqual({
      studentGrade: 'FIRST_SECONDARY',
      targetGrade: 'SECOND_SECONDARY',
    });
  });

  it('parses packageGrade returned by POST /wallet/package-purchases and Paymob PACKAGE', () => {
    expect(
      extractGradeMismatchDetails({
        studentGrade: 'SECOND_SECONDARY',
        packageGrade: 'FIRST_SECONDARY',
      }),
    ).toEqual({
      studentGrade: 'SECOND_SECONDARY',
      targetGrade: 'FIRST_SECONDARY',
    });
  });

  it('returns null when details are missing or incomplete', () => {
    expect(extractGradeMismatchDetails(undefined)).toBeNull();
    expect(extractGradeMismatchDetails({ studentGrade: 'FIRST_SECONDARY' })).toBeNull();
    expect(extractGradeMismatchDetails({ courseGrade: 'SECOND_SECONDARY' })).toBeNull();
  });
});
