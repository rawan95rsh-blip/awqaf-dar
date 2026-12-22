import type { Types } from 'mongoose';
import { Center } from '../models/Center';
import { Level } from '../models/Level';
import {
  LEVEL_TRACK_RANGES,
  levelFullName,
  levelShortName,
  type LevelTrack,
} from '../constants/tracks';

/** مدة الترم (أشهر) — قاعدة منتج؛ الترقية يدوية وليست تلقائية */
export const MUTOR_TERM_MONTHS = 3;

export type LevelSeed = {
  track: LevelTrack;
  order: number;
  shortName: string;
  fullName: string;
  openForRegistration: boolean;
};

function seedsForTrack(track: LevelTrack): LevelSeed[] {
  const { min, max } = LEVEL_TRACK_RANGES[track];
  const items: LevelSeed[] = [];
  for (let order = min; order <= max; order += 1) {
    items.push({
      track,
      order,
      shortName: levelShortName(track, order),
      fullName: levelFullName(track, order),
      openForRegistration: false,
    });
  }
  return items;
}

/** سلّم المستويات الافتراضي: تمهيدي ١–٦ ثم مطور ١–٨ */
export const DEFAULT_LEVELS: LevelSeed[] = [...seedsForTrack('preparatory'), ...seedsForTrack('mutor')];

/** سلّم الدعوة: دعوة ١–٤، ويُنشأ فقط إذا كان تخصص المركز دعوة */
export const DAWA_LEVELS: LevelSeed[] = seedsForTrack('dawa');

/** ينشئ المستويات الناقصة فقط — لا يغيّر أسماء عدّلها المركز */
export async function ensureDefaultLevelsForCenter(centerId: Types.ObjectId): Promise<void> {
  const center = await Center.findById(centerId).select('specializations').lean();
  const seeds = [...DEFAULT_LEVELS];
  if (center?.specializations?.includes('dawa')) {
    seeds.push(...DAWA_LEVELS);
  }

  const existing = await Level.find({ centerId }).select('track order').lean();
  const keys = new Set(existing.map((level) => `${level.track ?? 'mutor'}:${level.order}`));
  const missing = seeds.filter((seed) => !keys.has(`${seed.track}:${seed.order}`));
  if (!missing.length) return;
  await Level.insertMany(
    missing.map((seed) => ({ ...seed, centerId })),
    { ordered: false }
  ).catch(() => undefined);
}

/** للتوافق مع الكود القديم */
export const ensureAllDefaultLevelsForCenter = ensureDefaultLevelsForCenter;
export const ensureGeneralLevelsForCenter = ensureDefaultLevelsForCenter;

/** المستوى التالي في السلّم: تمهيدي سادس ← مطور أول. دعوة ٤ آخر سلّم الدعوة */
export async function findNextLevel(
  centerId: Types.ObjectId,
  current: { track?: string | null; order: number }
) {
  const track = (current.track ?? 'mutor') as LevelTrack;
  const range = LEVEL_TRACK_RANGES[track];
  if (current.order < range.max) {
    return Level.findOne({ centerId, track, order: current.order + 1 });
  }
  if (track === 'preparatory') {
    return Level.findOne({ centerId, track: 'mutor', order: LEVEL_TRACK_RANGES.mutor.min });
  }
  return null;
}
