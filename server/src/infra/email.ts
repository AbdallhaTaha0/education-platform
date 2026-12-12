import { randomUUID } from 'node:crypto';
import { getLogger } from '../logger.js';

export interface WorkerEmailBinding {
  send(message: {
    to: string | string[];
    from: string | { email: string; name?: string };
    subject: string;
    html?: string;
    text?: string;
  }): Promise<{ messageId?: string } | void>;
}

export interface EmailConfig {
  driver: 'cloudflare' | 'binding' | 'console';
  fromAddress: string;
  fromName: string;
  appPublicUrl: string;
  cfAccountId?: string;
  cfEmailApiToken?: string;
}

let workerEmailBinding: WorkerEmailBinding | null = null;
let backgroundRunner: ((promise: Promise<unknown>) => void) | null = null;

export function setWorkerEmailBinding(binding: WorkerEmailBinding | null): void {
  workerEmailBinding = binding;
}

export function setEmailBackgroundRunner(runner: ((promise: Promise<unknown>) => void) | null): void {
  backgroundRunner = runner;
}

export function runEmailInBackground(promise: Promise<unknown>): void {
  if (backgroundRunner) {
    backgroundRunner(promise);
  }
}

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface SentEmailRecord {
  id: string;
  to: string;
  from: { address: string; name: string };
  subject: string;
  html: string;
  text: string;
  sentAt: string;
}

export interface SendEmailResult {
  messageId: string;
  status: 'sent' | 'console';
}

const EMAIL_TIMEOUT_MS = 5000;
const EMAIL_MAX_RETRIES = 2;
const consoleOutbox: SentEmailRecord[] = [];

export function getEmailOutbox(): readonly SentEmailRecord[] {
  return consoleOutbox;
}

export function clearEmailOutbox(): void {
  consoleOutbox.length = 0;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status <= 599);
}

/**
 * Transactional email sender.
 * - `console`: pushes into an in-memory outbox for Docker dev/tests and logs
 *   ONLY the messageId and status (never body, token, or reset links).
 * - `cloudflare`: calls the Cloudflare Email Sending REST API with 5s timeout
 *   and up to 2 retries on 429 / 5xx (no retry on 4xx).
 */
export async function sendEmail(
  config: EmailConfig,
  message: EmailMessage,
  fetchFn: typeof fetch = fetch,
): Promise<SendEmailResult> {
  const logger = getLogger();

  if (config.driver === 'console') {
    const messageId = `console-${randomUUID()}`;
    consoleOutbox.push({
      id: messageId,
      to: message.to,
      from: { address: config.fromAddress, name: config.fromName },
      subject: message.subject,
      html: message.html,
      text: message.text,
      sentAt: new Date().toISOString(),
    });
    if (consoleOutbox.length > 200) {
      consoleOutbox.splice(0, consoleOutbox.length - 200);
    }
    logger.info({ messageId, status: 'console' }, 'email dispatched');
    return { messageId, status: 'console' };
  }

  if (config.driver === 'binding') {
    if (!workerEmailBinding) {
      throw new Error('Cloudflare send_email binding (EMAIL) is not configured.');
    }
    const result = await workerEmailBinding.send({
      to: message.to,
      from: { email: config.fromAddress, name: config.fromName },
      subject: message.subject,
      html: message.html,
      text: message.text,
    });
    const messageId =
      result && typeof result === 'object' && typeof result.messageId === 'string'
        ? result.messageId
        : randomUUID();
    logger.info({ messageId, status: 'sent' }, 'email dispatched');
    return { messageId, status: 'sent' };
  }

  if (!config.cfAccountId || !config.cfEmailApiToken) {
    throw new Error('Cloudflare email driver requires CF_ACCOUNT_ID and CF_EMAIL_API_TOKEN.');
  }

  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(config.cfAccountId)}/email/sending/send`;
  const payload = JSON.stringify({
    to: [message.to],
    from: { address: config.fromAddress, name: config.fromName },
    subject: message.subject,
    html: message.html,
    text: message.text,
  });

  let lastError: unknown;
  for (let attempt = 0; attempt <= EMAIL_MAX_RETRIES; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), EMAIL_TIMEOUT_MS);
    try {
      const response = await fetchFn(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.cfEmailApiToken}`,
          'Content-Type': 'application/json',
        },
        body: payload,
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (response.ok) {
        let messageId: string = randomUUID();
        try {
          const parsed = (await response.json()) as {
            result?: { message_id?: string; id?: string };
          };
          messageId = parsed.result?.message_id ?? parsed.result?.id ?? messageId;
        } catch {
          /* response body optional */
        }
        logger.info({ messageId, status: response.status }, 'email dispatched');
        return { messageId, status: 'sent' };
      }

      logger.warn({ status: response.status, attempt }, 'email dispatch failed');
      if (!isRetryableStatus(response.status) || attempt === EMAIL_MAX_RETRIES) {
        throw new Error(`Cloudflare Email Sending failed with status ${response.status}.`);
      }
      lastError = new Error(`Cloudflare Email Sending failed with status ${response.status}.`);
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      const retryableNetwork =
        err instanceof Error &&
        (err.name === 'AbortError' || err.name === 'TypeError' || /fetch|network|timeout/i.test(err.message));
      if (!retryableNetwork || attempt === EMAIL_MAX_RETRIES) {
        throw err;
      }
      logger.warn({ attempt }, 'email dispatch retry after network error');
    }
    await sleep(200 * (attempt + 1));
  }

  throw lastError instanceof Error ? lastError : new Error('Email dispatch failed.');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Bilingual (Arabic primary RTL + English) password reset email.
 * Email clients cannot read CSS variables; uses a clean single-column table
 * layout with the FAYQ Obsidian (#070a0d) header and Cyan (#00c8dc) CTA.
 */
export function buildPasswordResetEmail(input: {
  displayName: string;
  resetUrl: string;
}): { subject: string; html: string; text: string } {
  const safeName = escapeHtml(input.displayName);
  const safeUrl = escapeHtml(input.resetUrl);
  const subject = 'FAYQ | لينك تغيير كلمة المرور';

  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
</head>
<body style="margin:0;padding:0;background-color:#f2f6f8;font-family:'Segoe UI',Tahoma,Arial,sans-serif;color:#070a0d;-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">
    لينك تغيير كلمة المرور لحسابك على منصة FAYQ — شغال لمدة 30 دقيقة ولمرة واحدة فقط.
  </div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f2f6f8;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background-color:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #d9e4e8;box-shadow:0 8px 24px rgba(7,10,13,0.06);">
          <!-- Header -->
          <tr>
            <td style="background-color:#070a0d;padding:28px 32px;text-align:center;border-bottom:3px solid #00c8dc;">
              <div style="font-size:28px;font-weight:900;letter-spacing:3px;color:#ffffff;line-height:1;">FAY<span style="color:#00c8dc;">Q</span></div>
              <div style="margin-top:8px;font-size:12px;font-weight:600;color:#9fb0bc;letter-spacing:0.5px;">منصة فايق التعليمية · FAYQ Education</div>
            </td>
          </tr>

          <!-- Arabic Primary Body (RTL) -->
          <tr>
            <td dir="rtl" style="padding:32px 32px 24px 32px;text-align:right;line-height:1.8;font-size:16px;color:#070a0d;">
              <div style="display:inline-block;padding:4px 12px;border-radius:999px;background-color:#e6f9fb;color:#006b7a;font-size:12px;font-weight:700;margin-bottom:14px;">
                استعادة كلمة المرور
              </div>
              <h1 style="margin:0 0 12px 0;font-size:22px;font-weight:800;color:#070a0d;line-height:1.4;">
                أهلاً ${safeName} 👋
              </h1>
              <p style="margin:0 0 24px 0;color:#2c3a42;font-size:15px;">
                وصلنا طلب لتغيير كلمة المرور الخاصة بحسابك على منصة <strong>FAYQ</strong>. اضغط على الزر بالأسفل لاختيار كلمة مرور جديدة:
              </p>

              <!-- Primary CTA -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px 0;">
                <tr>
                  <td align="center">
                    <a href="${safeUrl}" style="display:inline-block;padding:14px 32px;border-radius:10px;background-color:#00c8dc;color:#070a0d;font-size:16px;font-weight:800;text-decoration:none;letter-spacing:0.2px;">
                      اعمل كلمة مرور جديدة
                    </a>
                  </td>
                </tr>
              </table>

              <!-- Security Callout -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px 0;background-color:#f7fafb;border-radius:10px;border:1px solid #e1ecef;">
                <tr>
                  <td dir="rtl" style="padding:14px 18px;font-size:13px;line-height:1.7;color:#3b4b54;">
                    <div style="margin-bottom:4px;">⏱️ <strong style="color:#070a0d;">اللينك شغال لمدة 30 دقيقة ولمرة واحدة بس.</strong></div>
                    <div>🛡️ لو مش إنت اللي طلبت التغيير، تجاهل الرسالة دي وهيفضل حسابك في أمان.</div>
                  </td>
                </tr>
              </table>

              <!-- Fallback URL -->
              <p style="margin:0;font-size:12px;color:#627580;line-height:1.6;">
                لو الزر مش شغال، انسخ اللينك ده وافتحه في المتصفح:<br />
                <a href="${safeUrl}" dir="ltr" style="display:inline-block;margin-top:4px;color:#006b7a;word-break:break-all;font-size:12px;">${safeUrl}</a>
              </p>
            </td>
          </tr>

          <!-- English Secondary Body (LTR) -->
          <tr>
            <td dir="ltr" style="padding:22px 32px 28px 32px;background-color:#fafcfd;border-top:1px solid #e5eef2;text-align:left;line-height:1.65;font-size:13px;color:#4a5c66;">
              <p style="margin:0 0 6px 0;font-weight:800;font-size:14px;color:#070a0d;">Hi ${safeName},</p>
              <p style="margin:0 0 12px 0;">
                Someone requested a password reset for your <strong>FAYQ</strong> account. This link is valid for <strong>30 minutes</strong> and can only be used once.
              </p>
              <p style="margin:0 0 10px 0;">
                <a href="${safeUrl}" style="color:#006b7a;font-weight:700;text-decoration:underline;">Set a new password &rarr;</a>
              </p>
              <p style="margin:0;font-size:12px;color:#627580;">
                If you didn't request this, you can safely ignore this email — your account remains secure.
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color:#070a0d;padding:16px 24px;text-align:center;font-size:12px;color:#8fa1ad;">
              FAYQ Education Platform · <a href="https://fayqedu.com" style="color:#00c8dc;text-decoration:none;font-weight:700;">fayqedu.com</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    `أهلاً ${input.displayName}`,
    'حد طلب تغيير كلمة المرور لحسابك على FAYQ.',
    `اعمل كلمة مرور جديدة: ${input.resetUrl}`,
    'اللينك شغال لمدة 30 دقيقة ولمرة واحدة بس.',
    'لو مش إنت اللي طلبت، تجاهل الرسالة دي، وحسابك في أمان.',
    '',
    '---',
    '',
    `Hi ${input.displayName},`,
    'Someone requested a password reset for your FAYQ account.',
    `Set a new password: ${input.resetUrl}`,
    'This link expires in 30 minutes and can only be used once.',
    "If you didn't request this, you can safely ignore this email.",
  ].join('\n');

  return { subject, html, text };
}

export function buildPasswordChangedEmail(input: {
  displayName: string;
}): { subject: string; html: string; text: string } {
  const safeName = escapeHtml(input.displayName);
  const subject = 'FAYQ | تم تغيير كلمة المرور';

  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
</head>
<body style="margin:0;padding:0;background-color:#f2f6f8;font-family:'Segoe UI',Tahoma,Arial,sans-serif;color:#070a0d;-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">
    تم تغيير كلمة المرور الخاصة بحسابك على منصة FAYQ بنجاح.
  </div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f2f6f8;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background-color:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #d9e4e8;box-shadow:0 8px 24px rgba(7,10,13,0.06);">
          <tr>
            <td style="background-color:#070a0d;padding:28px 32px;text-align:center;border-bottom:3px solid #00c8dc;">
              <div style="font-size:28px;font-weight:900;letter-spacing:3px;color:#ffffff;line-height:1;">FAY<span style="color:#00c8dc;">Q</span></div>
              <div style="margin-top:8px;font-size:12px;font-weight:600;color:#9fb0bc;letter-spacing:0.5px;">منصة فايق التعليمية · FAYQ Education</div>
            </td>
          </tr>
          <tr>
            <td dir="rtl" style="padding:32px 32px 24px 32px;text-align:right;line-height:1.8;font-size:16px;color:#070a0d;">
              <div style="display:inline-block;padding:4px 12px;border-radius:999px;background-color:#e6f9fb;color:#006b7a;font-size:12px;font-weight:700;margin-bottom:14px;">
                تنبيه أمان الحساب
              </div>
              <h1 style="margin:0 0 12px 0;font-size:22px;font-weight:800;color:#070a0d;line-height:1.4;">
                أهلاً ${safeName} 👋
              </h1>
              <p style="margin:0 0 20px 0;color:#2c3a42;font-size:15px;">
                اتغيّرت كلمة المرور بتاعة حسابك على منصة <strong>FAYQ</strong> وتم تسجيل الخروج من كل الأجهزة الأخرى لحماية حسابك.
              </p>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f7fafb;border-radius:10px;border:1px solid #e1ecef;">
                <tr>
                  <td dir="rtl" style="padding:14px 18px;font-size:13px;line-height:1.7;color:#3b4b54;">
                    ⚠️ <strong style="color:#070a0d;">لو مش إنت اللي غيّرتها، كلّم فريق الدعم فورًا.</strong>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td dir="ltr" style="padding:22px 32px 28px 32px;background-color:#fafcfd;border-top:1px solid #e5eef2;text-align:left;line-height:1.65;font-size:13px;color:#4a5c66;">
              <p style="margin:0 0 6px 0;font-weight:800;font-size:14px;color:#070a0d;">Hi ${safeName},</p>
              <p style="margin:0;">
                Your <strong>FAYQ</strong> account password was changed and all other active sessions were signed out. If you did not make this change, contact support immediately.
              </p>
            </td>
          </tr>
          <tr>
            <td style="background-color:#070a0d;padding:16px 24px;text-align:center;font-size:12px;color:#8fa1ad;">
              FAYQ Education Platform · <a href="https://fayqedu.com" style="color:#00c8dc;text-decoration:none;font-weight:700;">fayqedu.com</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    `أهلاً ${input.displayName}`,
    'اتغيّرت كلمة المرور بتاعة حسابك. لو مش إنت اللي غيّرتها، كلّم الدعم فورًا.',
    '',
    '---',
    '',
    `Hi ${input.displayName},`,
    'Your FAYQ account password was changed. If you did not make this change, contact support immediately.',
  ].join('\n');

  return { subject, html, text };
}
