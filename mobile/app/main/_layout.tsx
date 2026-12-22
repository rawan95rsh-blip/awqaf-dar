import { Platform } from "react-native";
import { Stack } from "expo-router";
import * as Device from "expo-device";
import { useRoleGuard } from "@/src/hooks/useRoleGuard";
import { colors } from "@/src/theme";

/**
 * نافذة الماك، وتطبيق الآيباد المشغَّل على الماك.
 * الآيفون والآيباد يبقيان نافذة من الأسفل.
 * القيمة ثابتة عند التشغيل، حتى لا تتبدل طريقة العرض بعد فتح الشاشة.
 */
const desktopWindow =
  Device.deviceType === Device.DeviceType.DESKTOP ||
  (Platform.OS === "ios" && Platform.isMacCatalyst === true);

const createOptions = desktopWindow
  ? {
      presentation: "card" as const,
      animation: "fade" as const,
      contentStyle: { flex: 1, width: "100%" as const, backgroundColor: colors.background },
    }
  : { presentation: "modal" as const, animation: "slide_from_bottom" as const };

/** واجهة المركز (المشرفة) */
export default function MainLayout() {
  const allowed = useRoleGuard("center_admin");
  if (!allowed) return null;

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.background },
        animation: Platform.OS === "android" ? "slide_from_left" : "default",
      }}
    >
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="add-class" options={createOptions} />
      <Stack.Screen name="add-course" options={createOptions} />
      <Stack.Screen name="add-level" options={createOptions} />
      <Stack.Screen name="add-student" options={createOptions} />
    </Stack>
  );
}
