import { resolveMx } from 'node:dns/promises';

const EMAIL_SHAPE =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

const MX_TIMEOUT_MS = 4000;

export type EmailCheck =
  | { ok: true; email?: string }
  | { ok: false; message: string };

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/** الحقل اختياري. إن كُتب بريد، يلزم شكل كامل ونطاق يستقبل بريداً. */
export async function checkOptionalEmail(value: unknown): Promise<EmailCheck> {
  if (value == null) return { ok: true };
  if (typeof value !== 'string') return { ok: false, message: 'البريد الإلكتروني غير صالح' };

  const email = value.trim().toLowerCase();
  if (!email) return { ok: true };

  if (!email.includes('@') || email.startsWith('@') || email.endsWith('@') || !email.split('@')[1]?.includes('.')) {
    return { ok: false, message: 'أكملي البريد الإلكتروني' };
  }
  if (email.length > 254 || !EMAIL_SHAPE.test(email) || email.includes('..')) {
    return { ok: false, message: 'البريد الإلكتروني غير صالح' };
  }

  const domain = email.split('@')[1];
  try {
    const records = await withTimeout(resolveMx(domain), MX_TIMEOUT_MS);
    const acceptsMail = records.some((record) => record.exchange && record.exchange !== '.');
    if (!acceptsMail) {
      return { ok: false, message: 'نطاق البريد لا يستقبل رسائل' };
    }
  } catch {
    return { ok: false, message: 'نطاق البريد لا يستقبل رسائل' };
  }

  return { ok: true, email };
}
