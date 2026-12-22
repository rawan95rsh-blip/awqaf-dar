/**
 * إرسال البريد عند ضبط مفتاح خدمة البريد.
 *   EMAIL_API_KEY, EMAIL_FROM
 * بدون المفتاح لا يُرسل شيء، ورمز الهاتف يبقى المسار الأساسي.
 */
export type EmailResult = { sent: boolean; provider: 'resend' | 'log' | 'skipped' };

export function isEmailConfigured(): boolean {
  return Boolean(process.env.EMAIL_API_KEY && process.env.EMAIL_FROM);
}

export async function sendEmail(to: string, subject: string, text: string): Promise<EmailResult> {
  const apiKey = process.env.EMAIL_API_KEY;
  const from = process.env.EMAIL_FROM;

  if (!apiKey || !from) {
    return { sent: false, provider: 'skipped' };
  }

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ from, to: [to], subject, text }),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    console.error('[email:resend] failed', response.status, body.slice(0, 300));
    return { sent: false, provider: 'resend' };
  }

  return { sent: true, provider: 'resend' };
}
