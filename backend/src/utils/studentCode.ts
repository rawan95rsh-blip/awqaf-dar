import type { Types } from 'mongoose';
import { Center } from '../models/Center';
import { Student } from '../models/Student';

export const STUDENT_CODE_REGEX = /^\d{4}$/;

export function formatStudentCode(value: number): string {
  return String(value).padStart(4, '0');
}

function codeNumber(code: string | null | undefined): number {
  if (!code || !STUDENT_CODE_REGEX.test(code)) return 0;
  return Number(code);
}

/** يصدر الرقم التالي داخل المركز. الرقم لا يُعاد استخدامه بعد حذفه أو انتقال صاحبته. */
export async function allocateNextStudentCode(centerId: Types.ObjectId): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const center = await Center.findByIdAndUpdate(
      centerId,
      { $inc: { studentCodeSeq: 1 } },
      { new: true }
    );
    if (!center) {
      throw new Error('المركز غير موجود');
    }
    const next = center.studentCodeSeq ?? 0;
    if (next < 1 || next > 9999) {
      throw new Error('اكتمل ترقيم الطالبات في هذا المركز');
    }
    const studentCode = formatStudentCode(next);
    const taken = await Student.exists({ centerId, studentCode });
    if (!taken) return studentCode;
  }
  throw new Error('تعذّر إصدار رقم خاص للطالبة');
}

/** عند النقل: يبقى الرقم إن كان شاغراً في المركز الجديد، وإلا يصدر رقم جديد هناك. */
export async function resolveStudentCodeForCenter(
  centerId: Types.ObjectId,
  currentCode?: string | null
): Promise<string> {
  if (currentCode && STUDENT_CODE_REGEX.test(currentCode)) {
    const taken = await Student.exists({ centerId, studentCode: currentCode });
    if (!taken) {
      const numeric = codeNumber(currentCode);
      await Center.updateOne({ _id: centerId }, { $max: { studentCodeSeq: numeric } });
      return currentCode;
    }
  }
  return allocateNextStudentCode(centerId);
}

/** كل طالبة بلا رقم تأخذ التالي بالتسلسل داخل مركزها، حسب تاريخ إنشائها. */
export async function assignMissingStudentCodes(): Promise<void> {
  const centerIds = await Student.distinct('centerId');
  for (const centerId of centerIds) {
    const students = await Student.find({ centerId }).sort({ createdAt: 1, _id: 1 });
    let seq = 0;
    for (const student of students) {
      seq = Math.max(seq, codeNumber(student.studentCode));
    }
    for (const student of students) {
      if (student.studentCode && STUDENT_CODE_REGEX.test(student.studentCode)) continue;
      seq += 1;
      if (seq > 9999) {
        throw new Error('اكتمل ترقيم الطالبات في هذا المركز');
      }
      const studentCode = formatStudentCode(seq);
      await Student.updateOne({ _id: student._id }, { $set: { studentCode } });
      student.studentCode = studentCode;
    }
    if (seq > 0) {
      await Center.updateOne({ _id: centerId }, { $max: { studentCodeSeq: seq } });
    }
  }
}
