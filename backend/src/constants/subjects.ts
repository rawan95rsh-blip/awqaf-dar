export const SUBJECT_COUNT = 7;

export const MIN_SUBJECT_INDEX = 0;
/** المواد السبع 0–6، والمواد التي تسميها المشرفة تبدأ من 7 */
export const CUSTOM_SUBJECT_INDEX_START = SUBJECT_COUNT;
export const MAX_SUBJECT_INDEX = 99;

export function isValidSubjectIndex(value: number): boolean {
  return Number.isInteger(value) && value >= MIN_SUBJECT_INDEX && value <= MAX_SUBJECT_INDEX;
}

export function isStandardSubjectIndex(value: number): boolean {
  return Number.isInteger(value) && value >= MIN_SUBJECT_INDEX && value < SUBJECT_COUNT;
}
