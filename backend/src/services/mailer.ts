import { config } from '../config.js';

export type EmailProvider = 'resend' | 'brevo' | 'console';

export function getEmailProvider(): EmailProvider {
  if (config.resendApiKey) return 'resend';
  if (config.brevoApiKey) return 'brevo';
  return 'console';
}

export function isEmailProviderConfigured(): boolean {
  return getEmailProvider() !== 'console';
}

function parseFromHeader(raw: string): { name: string; email: string } {
  const match = raw.match(/^(.*?)<([^>]+)>$/);
  if (match) {
    return {
      name: (match[1] ?? '').trim() || 'Staff Portal',
      email: (match[2] ?? '').trim(),
    };
  }
  return { name: 'Staff Portal', email: raw.trim() };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

interface MailPayload {
  to: string;
  subject: string;
  text: string;
  html: string;
  consoleSummary: string;
}

async function deliverEmail(payload: MailPayload): Promise<void> {
  const provider = getEmailProvider();

  if (provider === 'resend' && config.resendApiKey) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: config.emailFrom,
        to: [payload.to],
        subject: payload.subject,
        text: payload.text,
        html: payload.html,
      }),
    });
    if (!res.ok) {
      const errText = await res.text();
      console.error(`[mailer:resend] HTTP ${res.status}: ${errText}`);
      throw new Error('Failed to send email via Resend');
    }
    return;
  }

  if (provider === 'brevo' && config.brevoApiKey) {
    const sender = parseFromHeader(config.emailFrom);
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': config.brevoApiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sender,
        to: [{ email: payload.to }],
        subject: payload.subject,
        textContent: payload.text,
        htmlContent: payload.html,
      }),
    });
    if (!res.ok) {
      const errText = await res.text();
      console.error(`[mailer:brevo] HTTP ${res.status}: ${errText}`);
      throw new Error('Failed to send email via Brevo');
    }
    return;
  }

  // Console fallback when RESEND_API_KEY / BREVO_API_KEY are not yet configured
  console.log(
    [
      '',
      '========================================================================',
      `[MAILER:CONSOLE] To: ${payload.to}`,
      `[MAILER:CONSOLE] Subject: ${payload.subject}`,
      `[MAILER:CONSOLE] ${payload.consoleSummary}`,
      '========================================================================',
      '',
    ].join('\n'),
  );
}

export async function sendVerificationEmail(
  to: string,
  fullName: string,
  code: string,
): Promise<void> {
  const safeName = escapeHtml(fullName);
  const safeCode = escapeHtml(code);

  await deliverEmail({
    to,
    subject: `${code} is your Staff Portal verification code`,
    text: `Hi ${fullName},\n\nYour Staff Portal email verification code is: ${code}\n\nThis code expires in 15 minutes. If you did not create an account, you can safely ignore this email.`,
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; color: #18181b;">
        <h2 style="margin: 0 0 12px; font-size: 18px;">Verify your Staff Portal email</h2>
        <p style="margin: 0 0 16px; font-size: 14px; color: #52525b;">Hi ${safeName}, enter the 6-digit verification code below to activate your workspace:</p>
        <div style="background: #f4f4f5; border: 1px solid #e4e4e7; border-radius: 8px; padding: 16px; text-align: center; font-family: monospace; font-size: 28px; font-weight: 700; letter-spacing: 6px; color: #0f766e;">
          ${safeCode}
        </div>
        <p style="margin: 16px 0 0; font-size: 12px; color: #71717a;">This code expires in 15 minutes.</p>
      </div>
    `,
    consoleSummary: `Verification Code (valid 15m): ${code}`,
  });
}

export async function sendPasswordResetEmail(
  to: string,
  fullName: string,
  resetUrl: string,
): Promise<void> {
  const safeName = escapeHtml(fullName);
  const safeUrl = escapeHtml(resetUrl);

  await deliverEmail({
    to,
    subject: 'Reset your Staff Portal password',
    text: `Hi ${fullName},\n\nWe received a request to reset your Staff Portal password. Open the link below within 30 minutes to choose a new password:\n\n${resetUrl}\n\nIf you did not request a password reset, you can safely ignore this email.`,
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; color: #18181b;">
        <h2 style="margin: 0 0 12px; font-size: 18px;">Reset your Staff Portal password</h2>
        <p style="margin: 0 0 20px; font-size: 14px; color: #52525b;">Hi ${safeName}, click the button below within 30 minutes to set a new password:</p>
        <p style="margin: 0 0 20px;">
          <a href="${safeUrl}" style="display: inline-block; background: #0f766e; color: #ffffff; text-decoration: none; font-size: 14px; font-weight: 600; padding: 10px 18px; border-radius: 6px;">
            Reset Password
          </a>
        </p>
        <p style="margin: 0; font-size: 12px; color: #71717a; word-break: break-all;">Or copy this link: ${safeUrl}</p>
      </div>
    `,
    consoleSummary: `Password Reset Link (valid 30m): ${resetUrl}`,
  });
}
