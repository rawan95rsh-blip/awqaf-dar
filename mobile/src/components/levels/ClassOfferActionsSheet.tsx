import { useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useRouter, type Href } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { space } from "@/src/theme";
import { Button, Card, ChoiceChips, InfoRow, ListItem, LoadingState, Sheet, Text, TextField, useToast } from "@/src/ui";
import {
  classOffersQueryKeys,
  deleteClassOffer,
  listClassOffers,
  swapClassOfferSchedules,
  updateClassOfferSchedule,
} from "@/src/api/classOffers";
import { sessionsQueryKeys } from "@/src/api/sessions";
import { WEEKDAYS } from "@/src/constants/domain";
import { MODE_LABELS, TRACK_LABELS, type ClassOfferItem } from "@/src/types/classOffer";
import { confirmAsync } from "./confirm";
import { isValidTime, normalizeTime, timeRangeLabel } from "./helpers";
import TimeField from "./TimeField";

function scheduleText(offer: ClassOfferItem): string {
  if (offer.weekday == null || !offer.startTime || !offer.endTime) return "بدون موعد";
  return `${WEEKDAYS[offer.weekday]} · ${timeRangeLabel(offer.startTime, offer.endTime)}`;
}

/**
 * خيارات فصل متكرر: فتح الحصة القادمة، صفحة المادة، تعديل الموعد والمعلمة، التبديل، الحذف.
 */
export default function ClassOfferActionsSheet({
  offer: currentOffer,
  onClose,
  showSubjectLink = true,
}: {
  offer: ClassOfferItem | null;
  onClose: () => void;
  showSubjectLink?: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const queryClient = useQueryClient();
  const lastOffer = useRef<ClassOfferItem | null>(null);
  if (currentOffer) lastOffer.current = currentOffer;
  const offer = currentOffer ?? lastOffer.current;

  const [mode, setMode] = useState<"menu" | "edit" | "swap">("menu");
  const [weekday, setWeekday] = useState<number | null>(null);
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [teacherName, setTeacherName] = useState("");
  const [editError, setEditError] = useState<string | null>(null);

  const offersQuery = useQuery({
    queryKey: classOffersQueryKeys.list(),
    queryFn: () => listClassOffers(),
    enabled: mode === "swap" && !!offer,
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: classOffersQueryKeys.all });
    void queryClient.invalidateQueries({ queryKey: sessionsQueryKeys.all });
  };

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteClassOffer(id),
    onSuccess: (result) => {
      refresh();
      toast.success(result?.message ?? "تم حذف الفصل وحصصه");
      onClose();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const editMutation = useMutation({
    mutationFn: () =>
      updateClassOfferSchedule(offer!.id, {
        weekday,
        startTime: startTime.trim() ? normalizeTime(startTime) : "",
        endTime: endTime.trim() ? normalizeTime(endTime) : "",
        teacherName: teacherName.trim(),
      }),
    onSuccess: () => {
      refresh();
      toast.success("تم تحديث الموعد والمعلمة");
      setMode("menu");
      onClose();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const swapMutation = useMutation({
    mutationFn: (secondId: string) => swapClassOfferSchedules(offer!.id, secondId),
    onSuccess: () => {
      refresh();
      toast.success("تم تبديل الموعدين");
      setMode("menu");
      onClose();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const go = (href: string) => {
    onClose();
    router.push(href as Href);
  };

  const openEdit = () => {
    if (!offer) return;
    setWeekday(offer.weekday);
    setStartTime(offer.startTime ?? "");
    setEndTime(offer.endTime ?? "");
    setTeacherName(offer.teacherName ?? "");
    setEditError(null);
    setMode("edit");
  };

  const saveEdit = () => {
    const started = weekday != null || !!startTime.trim() || !!endTime.trim();
    if (started) {
      if (weekday == null || !isValidTime(startTime) || !isValidTime(endTime)) {
        setEditError("أكملي اليوم ووقت البداية ووقت النهاية معاً، أو اتركي الموعد فارغاً");
        return;
      }
    }
    if (teacherName.trim() && teacherName.trim().length < 2) {
      setEditError("اسم المعلمة قصير");
      return;
    }
    setEditError(null);
    editMutation.mutate();
  };

  const askDelete = async () => {
    if (!offer) return;
    const ok = await confirmAsync({
      title: `حذف فصل «${offer.subjectName}»؟`,
      message: `سيُحذف ${scheduleText(offer)} وكل حصصه المجدولة من الجدول. لا يمكن التراجع.`,
      confirmLabel: "حذف الفصل",
      destructive: true,
    });
    if (ok) deleteMutation.mutate(offer.id);
  };

  const swapChoices = (offersQuery.data ?? []).filter(
    (item) => item.id !== offer?.id && item.weekday != null && item.startTime && item.endTime
  );
  const busy = deleteMutation.isPending || editMutation.isPending || swapMutation.isPending;
  const scheduled = !!offer && offer.weekday != null && !!offer.startTime && !!offer.endTime;

  return (
    <Sheet
      visible={!!currentOffer}
      onClose={busy ? () => undefined : () => { setMode("menu"); onClose(); }}
      title={offer?.subjectName}
      subtitle={offer ? `${TRACK_LABELS[offer.track]}${offer.levelLabel ? ` · ${offer.levelLabel}` : ""}` : undefined}
    >
      {offer ? (
        <>
          <Card padding={3}>
            <InfoRow label="الموعد" icon="calendar-clock-outline" value={scheduleText(offer)} />
            <InfoRow label="المعلمة" icon="account-tie-outline" value={offer.teacherName.trim() || "بدون معلمة"} />
            <InfoRow label="طريقة الحضور" icon="map-marker-outline" value={MODE_LABELS[offer.mode]} last />
          </Card>
          {busy ? (
            <LoadingState label="جاري الحفظ…" />
          ) : mode === "edit" ? (
            <View style={styles.form}>
              <ChoiceChips
                label="يوم الفصل الأسبوعي"
                options={WEEKDAYS.map((day, i) => ({ id: String(i), label: day }))}
                value={weekday == null ? null : String(weekday)}
                onChange={(id: string) => setWeekday(Number(id))}
              />
              <View style={styles.row}>
                <View style={styles.flex}>
                  <TimeField label="من" required={false} value={startTime} onChange={setStartTime} />
                </View>
                <View style={styles.flex}>
                  <TimeField label="إلى" required={false} value={endTime} onChange={setEndTime} />
                </View>
              </View>
              <TextField label="اسم المعلمة" value={teacherName} onChangeText={setTeacherName} maxLength={60} />
              {editError ? (
                <Text variant="caption" color="danger">
                  {editError}
                </Text>
              ) : null}
              <Button variant="secondary" onPress={() => { setWeekday(null); setStartTime(""); setEndTime(""); }}>
                ترك الموعد فارغاً
              </Button>
              <Button onPress={saveEdit}>حفظ التعديل</Button>
              <Button variant="ghost" onPress={() => setMode("menu")}>
                رجوع
              </Button>
            </View>
          ) : mode === "swap" ? (
            <View style={styles.form}>
              <Text variant="caption" color="textSecondary">
                اختاري حصة لها موعد. يتبادل اليوم والوقت، ويبقى اسم المعلمة مع مادته.
              </Text>
              {offersQuery.isLoading ? (
                <LoadingState label="جاري تحميل الحصص…" />
              ) : swapChoices.length === 0 ? (
                <Text variant="caption" color="textMuted">
                  لا توجد حصة أخرى لها موعد
                </Text>
              ) : (
                swapChoices.map((item) => (
                  <ListItem
                    key={item.id}
                    title={item.subjectName}
                    subtitle={`${item.levelLabel ? `${item.levelLabel} · ` : ""}${scheduleText(item)}`}
                    leadingIcon="swap-horizontal"
                    onPress={() => swapMutation.mutate(item.id)}
                  />
                ))
              )}
              <Button variant="ghost" onPress={() => setMode("menu")}>
                رجوع
              </Button>
            </View>
          ) : (
            <View style={styles.actions}>
              {offer.nextSessionId ? (
                <ListItem
                  title="فتح الحصة القادمة"
                  subtitle="التحضير واعتذار المعلمة ورابط Zoom"
                  leadingIcon="calendar-arrow-right"
                  onPress={() => go(`/main/session/${offer.nextSessionId}`)}
                />
              ) : null}
              {showSubjectLink && offer.levelId ? (
                <ListItem
                  title="صفحة المادة"
                  subtitle="كشف التحضير وسجل الدرجات"
                  leadingIcon="book-open-variant"
                  onPress={() => go(`/main/subject/${offer.levelId}/${offer.subjectIndex}`)}
                />
              ) : null}
              <ListItem
                title="تعديل الوقت والمعلمة"
                subtitle="يمكن ترك الموعد أو المعلمة فارغين"
                leadingIcon="calendar-edit"
                onPress={openEdit}
              />
              {scheduled ? (
                <ListItem
                  title="تبديل مع حصة"
                  subtitle="يتبادل اليوم والوقت بين حصتين"
                  leadingIcon="swap-horizontal"
                  onPress={() => setMode("swap")}
                />
              ) : null}
              <ListItem
                title="حذف الفصل"
                subtitle="يحذف الفصل وحصصه من الجدول"
                leadingIcon="trash-can-outline"
                destructive
                chevron={false}
                onPress={() => void askDelete()}
              />
            </View>
          )}
        </>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  actions: { gap: space[1], marginHorizontal: -space[4] },
  form: { gap: space[3] },
  row: { flexDirection: "row", gap: space[3] },
  flex: { flex: 1 },
});
