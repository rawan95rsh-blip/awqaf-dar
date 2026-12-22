import { randomInt } from 'node:crypto';
import type { Request, Response } from 'express';
import bcrypt from 'bcrypt';
import type { HydratedDocument } from 'mongoose';
import { User, type UserDocument } from '../models/User';
import { Student } from '../models/Student';
import { PasswordResetCode } from '../models/PasswordResetCode';
import { sendError, sendSuccess } from '../utils/response';
import { parsePhoneInput, phoneLookupCandidates } from '../utils/phone';
import { isKuwaitCivilId, KUWAIT_CIVIL_ID_ERROR_AR, normalizeIdNumber } from '../utils/idNumber';
import { isDigitsOnlyPassword, PASSWORD_DIGITS_ERROR_AR } from '../utils/password';
import { checkOptionalEmail } from '../utils/email';
import { isSmsConfigured, sendSms } from '../services/smsService';
import { isEmailConfigured, sendEmail } from '../services/emailService';

const RESET_TTL_MS = 15 * 60 * 1000;
const RESEND_WAIT_MS = 2 * 60 * 1000;
const DAILY_LIMIT = 5;
const PURGE_AFTER_MS = 2 * 24 * 60 * 60 * 1000;

const GENERIC_SENT = 'إن كان الحساب موجوداً، سيصلكِ رمز من 6 أرقام على هاتف الحساب.';
const SEND_UNAVAILABLE = 'إرسال الرمز غير متاح حالياً';

type ResetIdentity =
  | { ok: true; method: 'phone'; identifier: string; phoneCandidates: string[] }
  | { ok: true; method: 'civil'; identifier: string }
  | { ok: false; error: string };

function generateResetCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

function canDeliverResetSms(): boolean {
  return isSmsConfigured() || process.env.NODE_ENV === 'development';
}

function readIdentity(body: {
  phone?: unknown;
  countryCode?: unknown;
  idNumber?: unknown;
}): ResetIdentity {
  const hasPhone = typeof body.phone === 'string' && body.phone.trim().length > 0;
  const hasIdNumber = typeof body.idNumber === 'string' && body.idNumber.trim().length > 0;

  if (!hasPhone && !hasIdNumber) {
    return { ok: false, error: 'رقم الهاتف أو الرقم المدني مطلوب' };
  }
  if (hasPhone && hasIdNumber) {
    return { ok: false, error: 'استخدمي رقم الهاتف أو الرقم المدني — وليس الاثنين' };
  }

  if (hasIdNumber) {
    const identifier = normalizeIdNumber(String(body.idNumber));
    if (!isKuwaitCivilId(identifier)) {
      return { ok: false, error: KUWAIT_CIVIL_ID_ERROR_AR };
    }
    return { ok: true, method: 'civil', identifier };
  }

  const parsed = parsePhoneInput(body.phone, body.countryCode);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  return {
    ok: true,
    method: 'phone',
    identifier: parsed.phone,
    phoneCandidates: phoneLookupCandidates(body.phone, body.countryCode),
  };
}

type ResetUser = HydratedDocument<UserDocument>;

async function findResetUser(identity: Extract<ResetIdentity, { ok: true }>): Promise<ResetUser | null> {
  if (identity.method === 'phone') {
    return User.findOne({
      phone: { $in: identity.phoneCandidates },
      role: 'center_admin',
      isActive: true,
    });
  }

  const student = await Student.findOne({ idNumber: identity.identifier, deletedAt: null });
  if (!student) return null;
  return User.findOne({ studentId: student._id, role: 'student', isActive: true });
}

async function deliverResetCode(user: ResetUser, code: string): Promise<boolean> {
  const message = `رمز إعادة كلمة المرور في دور القرآن: ${code}. صالح لمدة 15 دقيقة.`;

  if (isSmsConfigured()) {
    const sms = await sendSms(user.phone, message);
    if (!sms.sent) return false;
  } else if (process.env.NODE_ENV === 'development') {
    console.log(`[password-reset] +${user.phone} ${code}`);
  } else {
    return false;
  }

  if (user.email && isEmailConfigured()) {
    const checked = await checkOptionalEmail(user.email);
    if (checked.ok && checked.email) {
      await sendEmail(checked.email, 'رمز إعادة كلمة المرور — دور القرآن', message);
    }
  }

  return true;
}

async function findActiveResetCode(userId: ResetUser['_id'], code: string) {
  return PasswordResetCode.findOne({
    userId,
    code,
    usedAt: null,
    expiresAt: { $gt: new Date() },
  }).sort({ createdAt: -1 });
}

export async function requestPasswordReset(req: Request, res: Response): Promise<void> {
  try {
    if (!canDeliverResetSms()) {
      sendError(res, SEND_UNAVAILABLE, 503);
      return;
    }

    const identity = readIdentity(req.body as { phone?: unknown; countryCode?: unknown; idNumber?: unknown });
    if (!identity.ok) {
      sendError(res, identity.error, 400);
      return;
    }

    const user = await findResetUser(identity);
    if (!user) {
      sendSuccess(res, { message: GENERIC_SENT });
      return;
    }

    const latest = await PasswordResetCode.findOne({ userId: user._id }).sort({ createdAt: -1 });
    if (latest?.createdAt && Date.now() - latest.createdAt.getTime() < RESEND_WAIT_MS) {
      sendError(res, 'انتظري دقيقتين قبل طلب رمز جديد', 429);
      return;
    }

    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const sentToday = await PasswordResetCode.countDocuments({
      userId: user._id,
      createdAt: { $gt: dayAgo },
    });
    if (sentToday >= DAILY_LIMIT) {
      sendError(res, 'بلغتِ الحد اليومي لطلبات الرمز', 429);
      return;
    }

    await PasswordResetCode.updateMany(
      { userId: user._id, usedAt: null, expiresAt: { $gt: new Date() } },
      { $set: { expiresAt: new Date() } }
    );

    const code = generateResetCode();
    const record = await PasswordResetCode.create({
      userId: user._id,
      method: identity.method,
      identifier: identity.identifier,
      code,
      expiresAt: new Date(Date.now() + RESET_TTL_MS),
      purgeAt: new Date(Date.now() + PURGE_AFTER_MS),
    });

    const delivered = await deliverResetCode(user, code);
    if (!delivered) {
      await PasswordResetCode.deleteOne({ _id: record._id });
      sendError(res, SEND_UNAVAILABLE, 503);
      return;
    }

    sendSuccess(res, { message: GENERIC_SENT });
  } catch (err) {
    console.error('[requestPasswordReset]', err);
    sendError(res, 'حدث خطأ في الخادم', 500);
  }
}

export async function verifyPasswordResetCode(req: Request, res: Response): Promise<void> {
  try {
    const identity = readIdentity(req.body as { phone?: unknown; countryCode?: unknown; idNumber?: unknown });
    if (!identity.ok) {
      sendError(res, identity.error, 400);
      return;
    }

    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    if (!/^\d{6}$/.test(code)) {
      sendError(res, 'الرمز يجب أن يكون 6 أرقام', 400);
      return;
    }

    const user = await findResetUser(identity);
    const record = user ? await findActiveResetCode(user._id, code) : null;
    if (!record) {
      sendError(res, 'الرمز غير صحيح أو انتهت صلاحيته', 400);
      return;
    }

    sendSuccess(res, { message: 'الرمز صحيح' });
  } catch (err) {
    console.error('[verifyPasswordResetCode]', err);
    sendError(res, 'حدث خطأ في الخادم', 500);
  }
}

export async function resetPassword(req: Request, res: Response): Promise<void> {
  try {
    const identity = readIdentity(req.body as { phone?: unknown; countryCode?: unknown; idNumber?: unknown });
    if (!identity.ok) {
      sendError(res, identity.error, 400);
      return;
    }

    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!/^\d{6}$/.test(code)) {
      sendError(res, 'الرمز يجب أن يكون 6 أرقام', 400);
      return;
    }
    if (!isDigitsOnlyPassword(newPassword)) {
      sendError(res, PASSWORD_DIGITS_ERROR_AR, 400);
      return;
    }

    const user = await findResetUser(identity);
    const record = user ? await findActiveResetCode(user._id, code) : null;
    if (!user || !record) {
      sendError(res, 'الرمز غير صحيح أو انتهت صلاحيته', 400);
      return;
    }

    user.passwordHash = await bcrypt.hash(newPassword, 10);
    await user.save();

    record.usedAt = new Date();
    record.expiresAt = new Date();
    await record.save();
    await PasswordResetCode.updateMany(
      { userId: user._id, usedAt: null },
      { $set: { usedAt: new Date(), expiresAt: new Date() } }
    );

    sendSuccess(res, { message: 'تم تغيير كلمة المرور. يمكنكِ الدخول الآن.' });
  } catch (err) {
    console.error('[resetPassword]', err);
    sendError(res, 'حدث خطأ في الخادم', 500);
  }
}
