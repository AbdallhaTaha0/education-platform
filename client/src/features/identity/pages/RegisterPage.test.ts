import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../../i18n';

vi.mock('../../../auth', () => ({
  useAuth: () => ({ reload: vi.fn() }),
  apiFetch: vi.fn(() => new Promise(() => undefined)),
  ApiError: class ApiError extends Error {
    code = 'SERVICE_ERROR';
    details?: Record<string, unknown>;
  },
}));

import { RegisterScreen } from './RegisterPage';

describe('RegisterScreen 2-step Google verification UX', () => {
  it('shows a loading skeleton while Google auth status is in flight', () => {
    const html = renderToStaticMarkup(
      createElement(LanguageProvider, {
        initialLang: 'en',
        children: createElement(RegisterScreen, { onDone: vi.fn() }),
      }),
    );
    expect(html).toContain('aria-busy="true"');
    expect(html).not.toContain('Fields marked with * are required.');
    expect(html).not.toContain('id="reg-email"');
    expect(html).not.toContain('data-testid="register-google-verify"');
  });

  it('does not flash required-fields subtitle in Arabic while Google auth status is loading', () => {
    const html = renderToStaticMarkup(
      createElement(LanguageProvider, {
        initialLang: 'ar',
        children: createElement(RegisterScreen, { onDone: vi.fn() }),
      }),
    );
    expect(html).toContain('aria-busy="true"');
    expect(html).not.toContain('الحقول المعلّمة بـ * مطلوبة');
  });

  it('Step 1 (Google enabled, unverified): shows Verify with Google CTA and hides form & email input', () => {
    const html = renderToStaticMarkup(
      createElement(LanguageProvider, {
        initialLang: 'en',
        children: createElement(RegisterScreen, {
          onDone: vi.fn(),
          initialGoogleState: { enabled: true, verifiedEmail: null },
        }),
      }),
    );
    expect(html).toContain('Step 1 of 2');
    expect(html).toContain('data-testid="register-google-verify"');
    expect(html).toContain('Verify with Google');
    expect(html).not.toContain('id="reg-email"');
    expect(html).not.toContain('id="reg-first-name"');
  });

  it('Step 2 (Google enabled, verified): shows verified email pill + Change link and omits email input', () => {
    const html = renderToStaticMarkup(
      createElement(LanguageProvider, {
        initialLang: 'en',
        children: createElement(RegisterScreen, {
          onDone: vi.fn(),
          initialGoogleState: { enabled: true, verifiedEmail: 'student@gmail.com' },
        }),
      }),
    );
    expect(html).toContain('Step 2 of 2');
    expect(html).toContain('student@gmail.com');
    expect(html).toContain('dir="ltr"');
    expect(html).toContain('Change');
    expect(html).toContain('id="reg-first-name"');
    expect(html).not.toContain('id="reg-email"');
  });

  it('Fallback (Google disabled): renders editable email input', () => {
    const html = renderToStaticMarkup(
      createElement(LanguageProvider, {
        initialLang: 'en',
        children: createElement(RegisterScreen, {
          onDone: vi.fn(),
          initialGoogleState: { enabled: false, verifiedEmail: null },
        }),
      }),
    );
    expect(html).toContain('id="reg-email"');
    expect(html).not.toContain('data-testid="register-google-verify"');
  });

  it('Already-registered Google account: shows EN/AR warning banner with Sign in link and stays on Step 1', () => {
    const enHtml = renderToStaticMarkup(
      createElement(LanguageProvider, {
        initialLang: 'en',
        children: createElement(RegisterScreen, {
          onDone: vi.fn(),
          initialGoogleState: { enabled: true, verifiedEmail: null },
          initialErrorCode: 'GOOGLE_ACCOUNT_EXISTS',
        }),
      }),
    );
    expect(enHtml).toContain('This Google account is already registered.');
    expect(enHtml).toContain('href="#/login"');
    expect(enHtml).toContain('Sign in');
    expect(enHtml).toContain('data-testid="register-google-verify"');
    expect(enHtml).not.toContain('id="reg-first-name"');

    const arHtml = renderToStaticMarkup(
      createElement(LanguageProvider, {
        initialLang: 'ar',
        children: createElement(RegisterScreen, {
          onDone: vi.fn(),
          initialGoogleState: { enabled: true, verifiedEmail: null },
          initialErrorCode: 'GOOGLE_ACCOUNT_EXISTS',
        }),
      }),
    );
    expect(arHtml).toContain('هذا الحساب مسجّل بالفعل في المنصة.');
    expect(arHtml).toContain('href="#/login"');
    expect(arHtml).toContain('تسجيل الدخول');
    expect(arHtml).toContain('data-testid="register-google-verify"');
    expect(arHtml).not.toContain('id="reg-first-name"');
  });
});
