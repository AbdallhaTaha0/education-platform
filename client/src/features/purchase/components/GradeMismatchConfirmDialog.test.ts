import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LanguageProvider } from '../../../i18n';
import {
  GradeMismatchConfirmDialog,
  canAdvanceStep2,
  canSubmitStep3,
} from './GradeMismatchConfirmDialog';

describe('GradeMismatchConfirmDialog gating logic', () => {
  it('blocks step 2 advancement until both acknowledgements are checked', () => {
    expect(canAdvanceStep2({ ackDifferentGrade: false, ackResponsibility: false })).toBe(false);
    expect(canAdvanceStep2({ ackDifferentGrade: true, ackResponsibility: false })).toBe(false);
    expect(canAdvanceStep2({ ackDifferentGrade: false, ackResponsibility: true })).toBe(false);
    expect(canAdvanceStep2({ ackDifferentGrade: true, ackResponsibility: true })).toBe(true);
  });

  it('blocks step 3 final submission unless step === 3 and all 3 checkboxes are checked', () => {
    expect(
      canSubmitStep3({
        step: 2,
        ackDifferentGrade: true,
        ackResponsibility: true,
        ackFinal: true,
      }),
    ).toBe(false);
    expect(
      canSubmitStep3({
        step: 3,
        ackDifferentGrade: true,
        ackResponsibility: true,
        ackFinal: false,
      }),
    ).toBe(false);
    expect(
      canSubmitStep3({
        step: 3,
        ackDifferentGrade: true,
        ackResponsibility: true,
        ackFinal: true,
      }),
    ).toBe(true);
  });

  it('unmounts inner state completely when open is false (M4 clean re-open reset)', () => {
    const html = renderToStaticMarkup(
      createElement(LanguageProvider, {
        initialLang: 'ar',
        children: createElement(GradeMismatchConfirmDialog, {
          open: false,
          itemType: 'course',
          itemTitle: 'كورس الفيزياء',
          studentGrade: 'FIRST_SECONDARY',
          targetGrade: 'SECOND_SECONDARY',
          pricePiastres: 15000,
          lang: 'ar',
          onCancel: () => undefined,
          onConfirm: () => undefined,
        }),
      }),
    );
    expect(html).toBe('');
  });

  it('renders step 1 warning with both grades explicitly in Arabic & English', () => {
    const arHtml = renderToStaticMarkup(
      createElement(LanguageProvider, {
        initialLang: 'ar',
        children: createElement(GradeMismatchConfirmDialog, {
          open: true,
          itemType: 'course',
          itemTitle: 'كورس الفيزياء',
          studentGrade: 'FIRST_SECONDARY',
          targetGrade: 'SECOND_SECONDARY',
          pricePiastres: 15000,
          lang: 'ar',
          onCancel: () => undefined,
          onConfirm: () => undefined,
        }),
      }),
    );
    expect(arHtml).toContain('الصف الأول الثانوي');
    expect(arHtml).toContain('الصف الثاني الثانوي');
    expect(arHtml).toContain('تحذير ١ من ٣');
    expect(arHtml).toContain('data-step="1"');
    expect(arHtml).toContain('aria-live="polite"');

    const enHtml = renderToStaticMarkup(
      createElement(LanguageProvider, {
        initialLang: 'en',
        children: createElement(GradeMismatchConfirmDialog, {
          open: true,
          itemType: 'package',
          itemTitle: 'Physics Bundle',
          studentGrade: 'SECOND_SECONDARY',
          targetGrade: 'FIRST_SECONDARY',
          pricePiastres: 25000,
          lang: 'en',
          onCancel: () => undefined,
          onConfirm: () => undefined,
        }),
      }),
    );
    expect(enHtml).toContain('2nd Secondary');
    expect(enHtml).toContain('1st Secondary');
    expect(enHtml).toContain('Warning 1 of 3');
  });

  it('renders step 2 and step 3 with disabled proceed/confirm buttons until acknowledged', () => {
    const step2Html = renderToStaticMarkup(
      createElement(LanguageProvider, {
        initialLang: 'ar',
        children: createElement(GradeMismatchConfirmDialog, {
          open: true,
          initialStep: 2,
          itemType: 'course',
          itemTitle: 'كورس الفيزياء',
          studentGrade: 'FIRST_SECONDARY',
          targetGrade: 'SECOND_SECONDARY',
          pricePiastres: 15000,
          lang: 'ar',
          onCancel: () => undefined,
          onConfirm: () => undefined,
        }),
      }),
    );
    expect(step2Html).toContain('data-step="2"');
    expect(step2Html).toContain('data-testid="grade-mismatch-ack-different"');
    expect(step2Html).toContain('data-testid="grade-mismatch-ack-responsibility"');
    expect(step2Html).toMatch(/data-testid="grade-mismatch-step2-next"[^>]*disabled=""/);

    const step3Html = renderToStaticMarkup(
      createElement(LanguageProvider, {
        initialLang: 'ar',
        children: createElement(GradeMismatchConfirmDialog, {
          open: true,
          initialStep: 3,
          itemType: 'course',
          itemTitle: 'كورس الفيزياء',
          studentGrade: 'FIRST_SECONDARY',
          targetGrade: 'SECOND_SECONDARY',
          pricePiastres: 15000,
          lang: 'ar',
          onCancel: () => undefined,
          onConfirm: () => undefined,
        }),
      }),
    );
    expect(step3Html).toContain('data-step="3"');
    expect(step3Html).toContain('data-testid="grade-mismatch-ack-final"');
    expect(step3Html).toMatch(/data-testid="grade-mismatch-final-confirm"[^>]*disabled=""/);
    expect(step3Html).toMatch(/<svg[^>]*aria-hidden="true"/);

    const step3EnHtml = renderToStaticMarkup(
      createElement(LanguageProvider, {
        initialLang: 'en',
        children: createElement(GradeMismatchConfirmDialog, {
          open: true,
          initialStep: 3,
          itemType: 'course',
          itemTitle: 'Physics October',
          studentGrade: 'FIRST_SECONDARY',
          targetGrade: 'SECOND_SECONDARY',
          pricePiastres: 15000,
          lang: 'en',
          onCancel: () => undefined,
          onConfirm: () => undefined,
        }),
      }),
    );
    expect(step3EnHtml).toMatch(/<svg[^>]*aria-hidden="true"/);
    expect(step3EnHtml).not.toContain('←');
  });
});
