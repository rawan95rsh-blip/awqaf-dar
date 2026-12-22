import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import {
  CLASS_TRACK_LABELS_AR,
  classTrackRequiresLevel,
  isClassTrack,
  nextOccurrence,
  parseTimeHHMM,
  WEEKDAY_LABELS_AR,
  type ClassTrack,
} from '../constants/classOffers';
import { CUSTOM_SUBJECT_INDEX_START, isStandardSubjectIndex } from '../constants/subjects';
import { ClassOffer } from '../models/ClassOffer';
import { Level } from '../models/Level';
import { Session } from '../models/Session';
import type { GradeWeights } from '../constants/grades';
import { sendError, sendSuccess } from '../utils/response';

const SUBJECT_NAMES_AR = [
  'السيرة',
  'العقيدة',
  'الحديث',
  'التجويد',
  'القران',
  'التفسير',
  'النحو',
] as const;

function minutesOfTime(time: { hours: number; minutes: number }): number {
  return time.hours * 60 + time.minutes;
}

/** يوحّد الكتابة: «القرآن» = «القران»، ويحذف «ال» التعريف للمقارنة */
function normalizeArabic(value: string): string {
  return value.trim().replace(/[آأإ]/g, 'ا').replace(/[ًٌٍَُِّْ]/g, '');
}

function standardSubjectIndex(subjectName: string, explicitIndex?: unknown): number | null {
  if (typeof explicitIndex === 'number' && isStandardSubjectIndex(explicitIndex)) {
    return explicitIndex;
  }
  const trimmed = normalizeArabic(subjectName);
  const exact = SUBJECT_NAMES_AR.findIndex((name) => normalizeArabic(name) === trimmed);
  return exact >= 0 ? exact : null;
}

async function allocateCustomSubjectIndex(
  centerId: mongoose.Types.ObjectId,
  levelId: mongoose.Types.ObjectId | null,
  subjectName: string
): Promise<number> {
  const existing = await ClassOffer.find({
    centerId,
    levelId,
    subjectIndex: { $gte: CUSTOM_SUBJECT_INDEX_START },
  })
    .select('subjectIndex subjectName')
    .lean();
  const sameName = existing.find((offer) => normalizeArabic(offer.subjectName) === normalizeArabic(subjectName));
  if (sameName) return sameName.subjectIndex;
  const highest = existing.reduce((max, offer) => Math.max(max, offer.subjectIndex), CUSTOM_SUBJECT_INDEX_START - 1);
  return highest + 1;
}

type ScheduleInput = {
  weekday: number | null;
  startTime: string;
  endTime: string;
};

function readSchedule(body: {
  weekday?: unknown;
  startTime?: unknown;
  endTime?: unknown;
}): { ok: true; schedule: ScheduleInput } | { ok: false; message: string } {
  const weekdayMissing = body.weekday == null || body.weekday === '';
  const startMissing = typeof body.startTime !== 'string' || !body.startTime.trim();
  const endMissing = typeof body.endTime !== 'string' || !body.endTime.trim();
  if (weekdayMissing && startMissing && endMissing) {
    return { ok: true, schedule: { weekday: null, startTime: '', endTime: '' } };
  }
  if (weekdayMissing || startMissing || endMissing) {
    return { ok: false, message: 'أكملي اليوم ووقت البداية ووقت النهاية معاً، أو اتركي الموعد فارغاً' };
  }
  if (typeof body.weekday !== 'number' || !Number.isInteger(body.weekday) || body.weekday < 0 || body.weekday > 6) {
    return { ok: false, message: 'يوم الأسبوع غير صالح' };
  }
  const parsedStart = parseTimeHHMM(body.startTime);
  const parsedEnd = parseTimeHHMM(body.endTime);
  if (!parsedStart || !parsedEnd) {
    return { ok: false, message: 'صيغة الوقت غير صالحة — استخدمي مثل 10:00' };
  }
  if (minutesOfTime(parsedEnd) <= minutesOfTime(parsedStart)) {
    return { ok: false, message: 'وقت النهاية يجب أن يكون بعد وقت البداية' };
  }
  return {
    ok: true,
    schedule: { weekday: body.weekday, startTime: parsedStart.formatted, endTime: parsedEnd.formatted },
  };
}

function hasSchedule(offer: { weekday?: number | null; startTime?: string; endTime?: string }): boolean {
  return offer.weekday != null && !!offer.startTime && !!offer.endTime;
}

async function findScheduleClash(options: {
  centerId: mongoose.Types.ObjectId;
  levelId: mongoose.Types.ObjectId | null;
  weekday: number;
  startTime: string;
  endTime: string;
  excludeIds?: mongoose.Types.ObjectId[];
}) {
  if (!options.levelId) return null;
  return ClassOffer.findOne({
    centerId: options.centerId,
    levelId: options.levelId,
    weekday: options.weekday,
    startTime: { $lt: options.endTime },
    endTime: { $gt: options.startTime },
    ...(options.excludeIds?.length ? { _id: { $nin: options.excludeIds } } : {}),
  }).lean();
}

async function replaceFutureSessions(offer: {
  _id: mongoose.Types.ObjectId;
  centerId: mongoose.Types.ObjectId;
  levelId?: mongoose.Types.ObjectId | null;
  track: string;
  subjectName: string;
  subjectIndex: number;
  mode: string;
  weekday?: number | null;
  startTime?: string;
  endTime?: string;
  teacherName?: string;
  createdBy: mongoose.Types.ObjectId;
}): Promise<string | null> {
  const now = new Date();
  await Session.deleteMany({
    classOfferId: offer._id,
    centerId: offer.centerId,
    startAt: { $gte: now },
    status: 'scheduled',
  });
  if (!hasSchedule(offer) || offer.weekday == null) return null;
  const parsedStart = parseTimeHHMM(offer.startTime);
  const parsedEnd = parseTimeHHMM(offer.endTime);
  if (!parsedStart || !parsedEnd) return null;
  const { startAt, endAt } = nextOccurrence(offer.weekday, parsedStart, parsedEnd, now);
  const trackLabel = CLASS_TRACK_LABELS_AR[offer.track as ClassTrack] ?? '';
  const session = await Session.create({
    centerId: offer.centerId,
    levelId: offer.levelId ?? null,
    classOfferId: offer._id,
    subjectIndex: offer.subjectIndex,
    title: `${offer.subjectName} — ${trackLabel}`,
    startAt,
    endAt,
    mode: offer.mode === 'online' ? 'online' : 'in_person',
    teacherName: offer.teacherName ?? '',
    notes: `فصل ${trackLabel} | ${WEEKDAY_LABELS_AR[offer.weekday]} | ${parsedStart.formatted}–${parsedEnd.formatted}`,
    status: 'scheduled',
    createdBy: offer.createdBy,
  });
  return session._id.toString();
}

function parseClassGradeWeights(raw: unknown): GradeWeights | null {
  if (!raw || typeof raw !== 'object') return null;
  const weights = raw as Record<string, unknown>;
  const fields = ['attendance', 'shortExam', 'participation', 'final'] as const;
  const normalized: GradeWeights = {
    attendance: 0,
    shortExam: 0,
    participation: 0,
    final: 0,
  };
  for (const field of fields) {
    const value = weights[field];
    if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value)) {
      return null;
    }
    if (value < 0 || value > 100) return null;
    normalized[field] = value;
  }
  const total =
    normalized.attendance +
    normalized.shortExam +
    normalized.participation +
    normalized.final;
  if (total !== 100) return null;
  return normalized;
}

function formatClassOffer(
  offer: {
    _id: mongoose.Types.ObjectId;
    centerId: mongoose.Types.ObjectId;
    track: string;
    levelId?: mongoose.Types.ObjectId | null;
    subjectName: string;
    subjectIndex: number;
    mode: string;
    weekday?: number | null;
    startTime?: string;
    endTime?: string;
    teacherName?: string;
    gradeWeights: GradeWeights;
    createdBy: mongoose.Types.ObjectId;
    createdAt?: Date;
    updatedAt?: Date;
  },
  extras?: { levelLabel?: string | null; nextSessionId?: string | null }
) {
  return {
    id: offer._id.toString(),
    centerId: offer.centerId.toString(),
    track: offer.track,
    levelId: offer.levelId ? offer.levelId.toString() : null,
    levelLabel: extras?.levelLabel ?? null,
    subjectName: offer.subjectName,
    subjectIndex: offer.subjectIndex,
    mode: offer.mode,
    weekday: offer.weekday ?? null,
    weekdayLabel: offer.weekday == null ? 'بدون موعد' : (WEEKDAY_LABELS_AR[offer.weekday] ?? String(offer.weekday)),
    startTime: offer.startTime ?? '',
    endTime: offer.endTime ?? '',
    teacherName: offer.teacherName ?? '',
    hasSchedule: offer.weekday != null && !!offer.startTime && !!offer.endTime,
    gradeWeights: {
      attendance: offer.gradeWeights.attendance,
      shortExam: offer.gradeWeights.shortExam,
      participation: offer.gradeWeights.participation,
      final: offer.gradeWeights.final,
    },
    nextSessionId: extras?.nextSessionId ?? null,
    createdBy: offer.createdBy.toString(),
    createdAt: offer.createdAt?.toISOString(),
    updatedAt: offer.updatedAt?.toISOString(),
  };
}

async function resolveLevelLabel(
  levelId: mongoose.Types.ObjectId | null | undefined
): Promise<string | null> {
  if (!levelId) return null;
  const level = await Level.findById(levelId).select('shortName fullName').lean();
  if (!level) return null;
  return level.shortName || level.fullName || null;
}

async function latestSessionIdForOffer(
  classOfferId: mongoose.Types.ObjectId
): Promise<string | null> {
  const session = await Session.findOne({ classOfferId })
    .sort({ startAt: 1 })
    .select('_id')
    .lean();
  return session?._id.toString() ?? null;
}

export async function listClassOffers(req: Request, res: Response): Promise<void> {
  try {
    if (!req.user?.centerId) {
      sendError(res, 'غير مصرح', 403);
      return;
    }

    const filter: Record<string, unknown> = { centerId: req.user.centerId };

    const track = typeof req.query.track === 'string' ? req.query.track.trim() : '';
    if (track) {
      if (!isClassTrack(track)) {
        sendError(res, 'نوع الفصل غير صالح', 400);
        return;
      }
      filter.track = track;
    }

    const levelId = typeof req.query.levelId === 'string' ? req.query.levelId.trim() : '';
    if (levelId) {
      if (!mongoose.isValidObjectId(levelId)) {
        sendError(res, 'معرّف المستوى غير صالح', 400);
        return;
      }
      filter.levelId = levelId;
    }

    const offers = await ClassOffer.find(filter).sort({ createdAt: -1 }).lean();
    const payload = await Promise.all(
      offers.map(async (offer) =>
        formatClassOffer(offer, {
          levelLabel: await resolveLevelLabel(offer.levelId),
          nextSessionId: await latestSessionIdForOffer(offer._id),
        })
      )
    );
    sendSuccess(res, payload);
  } catch (err) {
    console.error('[listClassOffers]', err);
    sendError(res, 'حدث خطأ في الخادم', 500);
  }
}

export async function getClassOfferById(req: Request, res: Response): Promise<void> {
  try {
    if (!req.user?.centerId) {
      sendError(res, 'غير مصرح', 403);
      return;
    }

    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      sendError(res, 'معرّف الفصل غير صالح', 400);
      return;
    }

    const offer = await ClassOffer.findOne({ _id: id, centerId: req.user.centerId }).lean();
    if (!offer) {
      sendError(res, 'الفصل غير موجود', 404);
      return;
    }

    sendSuccess(
      res,
      formatClassOffer(offer, {
        levelLabel: await resolveLevelLabel(offer.levelId),
        nextSessionId: await latestSessionIdForOffer(offer._id),
      })
    );
  } catch (err) {
    console.error('[getClassOfferById]', err);
    sendError(res, 'حدث خطأ في الخادم', 500);
  }
}

export async function createClassOffer(req: Request, res: Response): Promise<void> {
  try {
    if (!req.user?.centerId || !req.user._id) {
      sendError(res, 'غير مصرح', 403);
      return;
    }

    const {
      track,
      levelId,
      subjectName,
      mode,
      weekday,
      startTime,
      endTime,
      teacherName,
      gradeWeights,
    } = req.body as {
      track?: string;
      levelId?: string | null;
      subjectName?: string;
      mode?: string;
      weekday?: number;
      startTime?: string;
      endTime?: string;
      teacherName?: string;
      gradeWeights?: unknown;
    };

    if (!track || !isClassTrack(track)) {
      sendError(res, 'نوع الفصل مطلوب — تمهيدي أو دعوة أو مطور أو دورة', 400);
      return;
    }

    if (!subjectName || typeof subjectName !== 'string' || !subjectName.trim()) {
      sendError(res, 'اسم المادة مطلوب', 400);
      return;
    }

    if (mode !== 'in_person' && mode !== 'online') {
      sendError(res, 'الوضع يجب أن يكون حضوري أو أونلاين', 400);
      return;
    }

    const scheduleResult = readSchedule({ weekday, startTime, endTime });
    if (!scheduleResult.ok) {
      sendError(res, scheduleResult.message, 400);
      return;
    }
    const schedule = scheduleResult.schedule;

    const teacher = typeof teacherName === 'string' ? teacherName.trim() : '';
    if (teacher && teacher.length < 2) {
      sendError(res, 'اسم المعلمة قصير', 400);
      return;
    }

    const weights = parseClassGradeWeights(gradeWeights);
    if (!weights) {
      sendError(res, 'أوزان الدرجات غير صالحة — المجموع يجب أن يساوي 100', 400);
      return;
    }

    let levelObjectId: mongoose.Types.ObjectId | null = null;
    let levelLabel: string | null = null;

    if (classTrackRequiresLevel(track)) {
      const trackLabel = CLASS_TRACK_LABELS_AR[track];
      if (!levelId || typeof levelId !== 'string' || !mongoose.isValidObjectId(levelId)) {
        sendError(res, `فصل ${trackLabel} يتطلب اختيار مستوى ${trackLabel}`, 400);
        return;
      }
      const level = await Level.findOne({ _id: levelId, centerId: req.user.centerId });
      if (!level) {
        sendError(res, 'المستوى غير موجود في هذا المركز', 400);
        return;
      }
      if ((level.track ?? 'mutor') !== track) {
        sendError(res, `المستوى المختار ليس من مستويات ${trackLabel}`, 400);
        return;
      }
      levelObjectId = level._id;
      levelLabel = level.shortName || level.fullName;
    } else if (levelId) {
      sendError(res, 'فصل الدورة لا يُربط بمستوى', 400);
      return;
    }

    // فصول المستوى الواحد لا تتداخل في نفس اليوم (الدورات العامة مستثناة)
    const clash =
      schedule.weekday == null
        ? null
        : await findScheduleClash({
            centerId: req.user.centerId,
            levelId: levelObjectId,
            weekday: schedule.weekday,
            startTime: schedule.startTime,
            endTime: schedule.endTime,
          });
    if (clash) {
      sendError(
        res,
        `يتعارض مع فصل «${clash.subjectName}» في نفس اليوم (${clash.startTime}–${clash.endTime})`,
        409
      );
      return;
    }

    const standardIndex = standardSubjectIndex(subjectName, (req.body as { subjectIndex?: unknown }).subjectIndex);
    const subjectIndex =
      standardIndex ??
      (await allocateCustomSubjectIndex(req.user.centerId, levelObjectId, subjectName.trim()));

    const offer = await ClassOffer.create({
      centerId: req.user.centerId,
      track: track as ClassTrack,
      levelId: levelObjectId,
      subjectName: subjectName.trim(),
      subjectIndex,
      mode,
      weekday: schedule.weekday,
      startTime: schedule.startTime,
      endTime: schedule.endTime,
      teacherName: teacher,
      gradeWeights: weights,
      createdBy: req.user._id,
    });

    const nextSessionId = await replaceFutureSessions(offer);

    sendSuccess(
      res,
      formatClassOffer(offer, {
        levelLabel,
        nextSessionId,
      }),
      201
    );
  } catch (err) {
    console.error('[createClassOffer]', err);
    sendError(res, 'حدث خطأ في الخادم', 500);
  }
}

export async function updateClassOfferSchedule(req: Request, res: Response): Promise<void> {
  try {
    if (!req.user?.centerId) {
      sendError(res, 'غير مصرح', 403);
      return;
    }

    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      sendError(res, 'معرّف الفصل غير صالح', 400);
      return;
    }

    const offer = await ClassOffer.findOne({ _id: id, centerId: req.user.centerId });
    if (!offer) {
      sendError(res, 'الفصل غير موجود', 404);
      return;
    }

    const body = req.body as { weekday?: unknown; startTime?: unknown; endTime?: unknown; teacherName?: unknown };
    const scheduleResult = readSchedule(body);
    if (!scheduleResult.ok) {
      sendError(res, scheduleResult.message, 400);
      return;
    }
    const schedule = scheduleResult.schedule;
    const teacher = typeof body.teacherName === 'string' ? body.teacherName.trim() : '';
    if (teacher && teacher.length < 2) {
      sendError(res, 'اسم المعلمة قصير', 400);
      return;
    }

    if (schedule.weekday != null) {
      const clash = await findScheduleClash({
        centerId: req.user.centerId,
        levelId: offer.levelId ?? null,
        weekday: schedule.weekday,
        startTime: schedule.startTime,
        endTime: schedule.endTime,
        excludeIds: [offer._id],
      });
      if (clash) {
        sendError(
          res,
          `يتعارض مع فصل «${clash.subjectName}» في نفس اليوم (${clash.startTime}–${clash.endTime})`,
          409
        );
        return;
      }
    }

    const scheduleChanged =
      (offer.weekday ?? null) !== schedule.weekday ||
      (offer.startTime ?? '') !== schedule.startTime ||
      (offer.endTime ?? '') !== schedule.endTime;

    offer.weekday = schedule.weekday;
    offer.startTime = schedule.startTime;
    offer.endTime = schedule.endTime;
    offer.teacherName = teacher;
    await offer.save();

    let nextSessionId: string | null = null;
    if (scheduleChanged) {
      nextSessionId = await replaceFutureSessions(offer);
    } else {
      await Session.updateMany(
        { classOfferId: offer._id, centerId: req.user.centerId, startAt: { $gte: new Date() }, status: 'scheduled' },
        { $set: { teacherName: teacher } }
      );
      nextSessionId = await latestSessionIdForOffer(offer._id);
    }

    sendSuccess(
      res,
      formatClassOffer(offer, {
        levelLabel: await resolveLevelLabel(offer.levelId),
        nextSessionId,
      })
    );
  } catch (err) {
    console.error('[updateClassOfferSchedule]', err);
    sendError(res, 'حدث خطأ في الخادم', 500);
  }
}

export async function swapClassOfferSchedules(req: Request, res: Response): Promise<void> {
  try {
    if (!req.user?.centerId) {
      sendError(res, 'غير مصرح', 403);
      return;
    }

    const { firstId, secondId } = req.body as { firstId?: string; secondId?: string };
    if (!firstId || !secondId || !mongoose.isValidObjectId(firstId) || !mongoose.isValidObjectId(secondId)) {
      sendError(res, 'اختاري حصتين لهما موعد', 400);
      return;
    }
    if (firstId === secondId) {
      sendError(res, 'اختاري حصة أخرى للتبديل', 400);
      return;
    }

    const [first, second] = await Promise.all([
      ClassOffer.findOne({ _id: firstId, centerId: req.user.centerId }),
      ClassOffer.findOne({ _id: secondId, centerId: req.user.centerId }),
    ]);
    if (!first || !second) {
      sendError(res, 'الفصل غير موجود', 404);
      return;
    }
    if (!hasSchedule(first) || !hasSchedule(second) || first.weekday == null || second.weekday == null) {
      sendError(res, 'التبديل يكون بين حصتين لهما موعد', 400);
      return;
    }

    const firstNext = { weekday: second.weekday, startTime: second.startTime, endTime: second.endTime };
    const secondNext = { weekday: first.weekday, startTime: first.startTime, endTime: first.endTime };

    const firstClash = await findScheduleClash({
      centerId: req.user.centerId,
      levelId: first.levelId ?? null,
      weekday: firstNext.weekday,
      startTime: firstNext.startTime,
      endTime: firstNext.endTime,
      excludeIds: [first._id, second._id],
    });
    const secondClash = await findScheduleClash({
      centerId: req.user.centerId,
      levelId: second.levelId ?? null,
      weekday: secondNext.weekday,
      startTime: secondNext.startTime,
      endTime: secondNext.endTime,
      excludeIds: [first._id, second._id],
    });
    if (firstClash || secondClash) {
      const clash = firstClash ?? secondClash;
      sendError(
        res,
        `التبديل يتعارض مع فصل «${clash?.subjectName}» في نفس اليوم (${clash?.startTime}–${clash?.endTime})`,
        409
      );
      return;
    }

    first.weekday = firstNext.weekday;
    first.startTime = firstNext.startTime;
    first.endTime = firstNext.endTime;
    second.weekday = secondNext.weekday;
    second.startTime = secondNext.startTime;
    second.endTime = secondNext.endTime;
    await first.save();
    await second.save();

    const [firstSessionId, secondSessionId] = await Promise.all([
      replaceFutureSessions(first),
      replaceFutureSessions(second),
    ]);

    sendSuccess(res, {
      first: formatClassOffer(first, {
        levelLabel: await resolveLevelLabel(first.levelId),
        nextSessionId: firstSessionId,
      }),
      second: formatClassOffer(second, {
        levelLabel: await resolveLevelLabel(second.levelId),
        nextSessionId: secondSessionId,
      }),
    });
  } catch (err) {
    console.error('[swapClassOfferSchedules]', err);
    sendError(res, 'حدث خطأ في الخادم', 500);
  }
}

export async function deleteClassOffer(req: Request, res: Response): Promise<void> {
  try {
    if (!req.user?.centerId) {
      sendError(res, 'غير مصرح', 403);
      return;
    }

    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      sendError(res, 'معرّف الفصل غير صالح', 400);
      return;
    }

    const offer = await ClassOffer.findOneAndDelete({
      _id: id,
      centerId: req.user.centerId,
    });
    if (!offer) {
      sendError(res, 'الفصل غير موجود', 404);
      return;
    }

    await Session.deleteMany({ classOfferId: offer._id, centerId: req.user.centerId });

    sendSuccess(res, {
      id: offer._id.toString(),
      message: 'تم حذف الفصل وحصصه المرتبطة',
    });
  } catch (err) {
    console.error('[deleteClassOffer]', err);
    sendError(res, 'حدث خطأ في الخادم', 500);
  }
}
