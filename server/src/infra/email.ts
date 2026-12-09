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

export function setWorkerEmailBinding(binding: WorkerEmailBinding | null): void {
  workerEmailBinding = binding;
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
 * Email clients cannot read CSS variables; only the brand Obsidian (#070a0d)
 * header and Cyan (#00c8dc) button hex colors are used per plan §6.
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
<body style="margin:0;padding:24px;background-color:#f7fafb;font-family:Arial,Helvetica,sans-serif;color:#070a0d;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #d7e2e7;">
    <tr>
      <td style="background-color:#070a0d;padding:20px 24px;text-align:center;">
        <span style="font-size:24px;font-weight:800;letter-spacing:2px;color:#ffffff;">FAY<span style="color:#00c8dc;">Q</span></span>
      </td>
    </tr>
    <tr>
      <td dir="rtl" style="padding:28px 24px;text-align:right;line-height:1.75;font-size:16px;color:#070a0d;">
        <p style="margin:0 0 12px 0;font-weight:700;">أهلاً ${safeName} 👋</p>
        <p style="margin:0 0 20px 0;">حد طلب تغيير كلمة المرور لحسابك على FAYQ.</p>
        <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto 20px auto;">
          <tr>
            <td style="border-radius:8px;background-color:#00c8dc;text-align:center;">
              <a href="${safeUrl}" style="display:inline-block;padding:12px 24px;font-size:16px;font-weight:700;color:#070a0d;text-decoration:none;border-radius:8px;">اعمل كلمة مرور جديدة</a>
            </td>
          </tr>
        </table>
        <p style="margin:0 0 10px 0;font-size:14px;color:#3b4b54;">اللينك شغال لمدة 30 دقيقة ولمرة واحدة بس.</p>
        <p style="margin:0;font-size:14px;color:#3b4b54;">لو مش إنت اللي طلبت، تجاهل الرسالة دي، وحسابك في أمان.</p>
      </td>
    </tr>
    <tr>
      <td dir="ltr" style="padding:20px 24px;border-top:1px solid #e5eef2;text-align:left;line-height:1.6;font-size:14px;color:#3b4b54;">
        <p style="margin:0 0 8px 0;font-weight:700;color:#070a0d;">Hi ${safeName},</p>
        <p style="margin:0 0 12px 0;">Someone requested a password reset for your FAYQ account. This link expires in 30 minutes and can only be used once.</p>
        <p style="margin:0 0 12px 0;"><a href="${safeUrl}" style="color:#006b7a;font-weight:700;">Set a new password</a></p>
        <p style="margin:0;">If you didn't request this, you can safely ignore this email.</p>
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
<body style="margin:0;padding:24px;background-color:#f7fafb;font-family:Arial,Helvetica,sans-serif;color:#070a0d;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #d7e2e7;">
    <tr>
      <td style="background-color:#070a0d;padding:20px 24px;text-align:center;">
        <span style="font-size:24px;font-weight:800;letter-spacing:2px;color:#ffffff;">FAY<span style="color:#00c8dc;">Q</span></span>
      </td>
    </tr>
    <tr>
      <td dir="rtl" style="padding:28px 24px;text-align:right;line-height:1.75;font-size:16px;color:#070a0d;">
        <p style="margin:0 0 12px 0;font-weight:700;">أهلاً ${safeName} 👋</p>
        <p style="margin:0;">اتغيّرت كلمة المرور بتاعة حسابك. لو مش إنت اللي غيّرتها، كلّم الدعم فورًا.</p>
      </td>
    </tr>
    <tr>
      <td dir="ltr" style="padding:20px 24px;border-top:1px solid #e5eef2;text-align:left;line-height:1.6;font-size:14px;color:#3b4b54;">
        <p style="margin:0 0 8px 0;font-weight:700;color:#070a0d;">Hi ${safeName},</p>
        <p style="margin:0;">Your FAYQ account password was changed. If you did not make this change, contact support immediately.</p>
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
