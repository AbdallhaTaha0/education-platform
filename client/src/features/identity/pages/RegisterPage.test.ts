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
    expect(html).not.toContain('id="reg-email"');
    expect(html).not.toContain('data-testid="register-google-verify"');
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
});
