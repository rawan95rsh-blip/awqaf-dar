/**
 * المسارات والمستويات
 * - تمهيدي: ٦ مستويات (تمهيدي أول … تمهيدي سادس)
 * - مطور: ٨ مستويات (مطور أول … مطور ثامن)
 * - دعوة: ٤ مستويات (دعوة ١ … دعوة ٤) عند تخصص الدعوة
 * - دورات / أخرى: مسارات بلا سلّم مستويات
 */

/** مسارات لها سلّم مستويات */
export const LEVEL_TRACKS = ['preparatory', 'mutor', 'dawa'] as const;
export type LevelTrack = (typeof LEVEL_TRACKS)[number];

/** مسار انضمام الطالبة */
export const STUDENT_TRACKS = ['preparatory', 'mutor', 'dawa', 'courses', 'other'] as const;
export type StudentTrack = (typeof STUDENT_TRACKS)[number];

export const TRACK_LABELS_AR: Record<StudentTrack, string> = {
  preparatory: 'تمهيدي',
  mutor: 'مطور',
  dawa: 'دعوة',
  courses: 'دورات',
  other: 'أخرى',
};

export const LEVEL_TRACK_RANGES: Record<LevelTrack, { min: number; max: number }> = {
  preparatory: { min: 1, max: 6 },
  mutor: { min: 1, max: 8 },
  dawa: { min: 1, max: 4 },
};

const ORDINALS_AR = ['أول', 'ثاني', 'ثالث', 'رابع', 'خامس', 'سادس', 'سابع', 'ثامن'] as const;
const DAWA_DIGITS = ['١', '٢', '٣', '٤'] as const;

export function levelShortName(track: LevelTrack, order: number): string {
  if (track === 'dawa') return `دعوة ${DAWA_DIGITS[order - 1] ?? order}`;
  const prefix = track === 'preparatory' ? 'تمهيدي' : 'مطور';
  return `${prefix} ${ORDINALS_AR[order - 1] ?? order}`;
}

export function levelFullName(track: LevelTrack, order: number): string {
  if (track === 'dawa') return `المستوى دعوة ${DAWA_DIGITS[order - 1] ?? order}`;
  const ordinal = ORDINALS_AR[order - 1] ?? String(order);
  return track === 'preparatory'
    ? `المستوى التمهيدي ال${ordinal}`
    : `المستوى ال${ordinal} مطور`;
}

export function isLevelTrack(value: unknown): value is LevelTrack {
  return typeof value === 'string' && (LEVEL_TRACKS as readonly string[]).includes(value);
}

export function isStudentTrack(value: unknown): value is StudentTrack {
  return typeof value === 'string' && (STUDENT_TRACKS as readonly string[]).includes(value);
}

/** هل يتطلب المسار اختيار مستوى؟ */
export function trackRequiresLevel(track: StudentTrack): track is LevelTrack {
  return track === 'preparatory' || track === 'mutor' || track === 'dawa';
}

export function isValidLevelOrder(track: LevelTrack, order: number): boolean {
  const range = LEVEL_TRACK_RANGES[track];
  return Number.isInteger(order) && order >= range.min && order <= range.max;
}

export function levelChoiceError(track: LevelTrack): string {
  if (track === 'preparatory') return 'اختاري مستوى التمهيدي';
  if (track === 'dawa') return 'اختاري مستوى الدعوة';
  return 'اختاري مستوى المطور';
}
