import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useMutation } from "@tanstack/react-query";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { colors, space } from "@/src/theme";
import { Button, Header, Screen, Text, useToast } from "@/src/ui";
import { requestPasswordReset, verifyPasswordResetCode, type PasswordResetIdentity } from "@/src/api/auth";
import OtpInput, { type OtpInputHandle } from "@/src/components/center/OtpInput";

const CODE_LENGTH = 6;
const RESEND_SECONDS = 120;

type Method = "phone" | "civil";

function readParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

function useCountdown(seconds: number) {
  const [remaining, setRemaining] = useState(seconds);
  useEffect(() => {
    if (remaining <= 0) return;
    const timer = setTimeout(() => setRemaining((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [remaining]);
  return { remaining, restart: () => setRemaining(seconds) };
}

function formatSeconds(total: number): string {
  const m = Math.floor(total / 60);
  const s = String(total % 60).padStart(2, "0");
  return `${m}:${s}`;
}

/** إدخال رمز نسيان كلمة السر. الرمز لا يظهر داخل التطبيق. */
export default function ForgotPasswordCodeScreen() {
  const router = useRouter();
  const toast = useToast();
  const otpRef = useRef<OtpInputHandle>(null);
  const params = useLocalSearchParams<{
    method?: string;
    phone?: string;
    countryCode?: string;
    idNumber?: string;
  }>();

  const method: Method = readParam(params.method) === "civil" ? "civil" : "phone";
  const phone = readParam(params.phone);
  const countryCode = readParam(params.countryCode) || "965";
  const idNumber = readParam(params.idNumber);
  const identity: PasswordResetIdentity =
    method === "phone" ? { phone, countryCode } : { idNumber };

  const [code, setCode] = useState("");
  const countdown = useCountdown(RESEND_SECONDS);

  const verifyMutation = useMutation({
    mutationFn: (otp: string) => verifyPasswordResetCode({ ...identity, code: otp }),
    onSuccess: (_data, otp) => {
      const next =
        method === "phone"
          ? `/(auth)/forgot-password-reset?method=phone&phone=${encodeURIComponent(phone)}&countryCode=${countryCode}&code=${otp}`
          : `/(auth)/forgot-password-reset?method=civil&idNumber=${encodeURIComponent(idNumber)}&code=${otp}`;
      router.push(next as Href);
    },
    onError: () => {
      setCode("");
      otpRef.current?.focus();
    },
  });

  const resendMutation = useMutation({
    mutationFn: () => requestPasswordReset(identity),
    onSuccess: (r) => {
      countdown.restart();
      verifyMutation.reset();
      setCode("");
      toast.success(r.message);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const submit = (otp = code) => {
    if (verifyMutation.isPending) return;
    if (otp.length !== CODE_LENGTH) {
      otpRef.current?.focus();
      return;
    }
    verifyMutation.mutate(otp);
  };

  const canResend = countdown.remaining <= 0 && !resendMutation.isPending;
  const backHref = `/(auth)/forgot-password?method=${method}` as Href;

  return (
    <Screen
      header={<Header back={backHref} />}
      footer={
        <Button
          size="lg"
          fullWidth
          loading={verifyMutation.isPending}
          disabled={code.length !== CODE_LENGTH}
          onPress={() => submit()}
        >
          متابعة
        </Button>
      }
    >
      <View style={styles.hero}>
        <View style={styles.heroIcon}>
          <MaterialCommunityIcons name="message-lock-outline" size={36} color={colors.primary} />
        </View>
        <Text variant="title" align="center">
          أدخلي الرمز
        </Text>
        <Text variant="body" color="textSecondary" align="center">
          الرمز من 6 أرقام يصل إلى هاتف الحساب، وصلاحيته 15 دقيقة.
        </Text>
      </View>

      <View style={styles.form}>
        <OtpInput
          ref={otpRef}
          value={code}
          onChange={(v) => {
            setCode(v);
            if (verifyMutation.isError) verifyMutation.reset();
          }}
          onComplete={(v) => submit(v)}
          length={CODE_LENGTH}
          error={verifyMutation.isError}
          disabled={verifyMutation.isPending}
        />

        {verifyMutation.isError ? (
          <Text variant="caption" color="danger" align="center">
            {verifyMutation.error.message}
          </Text>
        ) : null}

        <View style={styles.resend}>
          <Button
            variant="ghost"
            size="sm"
            icon="refresh"
            onPress={() => resendMutation.mutate()}
            loading={resendMutation.isPending}
            disabled={!canResend}
            accessibilityLabel={
              canResend ? "إعادة إرسال الرمز" : `إعادة الإرسال متاحة بعد ${countdown.remaining} ثانية`
            }
          >
            {canResend || resendMutation.isPending
              ? "إعادة إرسال الرمز"
              : `إعادة الإرسال بعد ${formatSeconds(countdown.remaining)}`}
          </Button>
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: "center", gap: space[1], marginTop: space[4], marginBottom: space[8] },
  heroIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: space[3],
  },
  form: { gap: space[5] },
  resend: { alignItems: "center", gap: space[1] },
});
