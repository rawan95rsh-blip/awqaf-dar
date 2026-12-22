import { useRef, useState } from "react";
import { StyleSheet, View, type TextInput } from "react-native";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useMutation } from "@tanstack/react-query";
import { space } from "@/src/theme";
import { Banner, Button, Header, Screen, Text, TextField, useToast } from "@/src/ui";
import BrandMark from "@/src/components/BrandMark";
import { resetPassword, type PasswordResetIdentity } from "@/src/api/auth";
import { PASSWORD_HINT, validatePassword } from "@/src/constants/domain";
import { toLatinDigits } from "@/src/constants/phone";

type Method = "phone" | "civil";

function readParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

/** كلمة المرور الجديدة بعد صحة رمز الاستعادة */
export default function ForgotPasswordResetScreen() {
  const router = useRouter();
  const toast = useToast();
  const confirmRef = useRef<TextInput>(null);
  const params = useLocalSearchParams<{
    method?: string;
    phone?: string;
    countryCode?: string;
    idNumber?: string;
    code?: string;
  }>();

  const method: Method = readParam(params.method) === "civil" ? "civil" : "phone";
  const phone = readParam(params.phone);
  const countryCode = readParam(params.countryCode) || "965";
  const idNumber = readParam(params.idNumber);
  const code = readParam(params.code);
  const identity: PasswordResetIdentity =
    method === "phone" ? { phone, countryCode } : { idNumber };

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({});

  const mutation = useMutation({
    mutationFn: () => resetPassword({ ...identity, code, newPassword: password }),
    onSuccess: (r) => {
      toast.success(r.message);
      router.replace(`/(auth)/login?method=${method}` as Href);
    },
  });

  const submit = () => {
    const next: typeof errors = {};
    const passwordError = validatePassword(password);
    if (passwordError) next.password = passwordError;
    if (confirm !== password) next.confirm = "كلمتا المرور غير متطابقتين";
    setErrors(next);
    if (Object.keys(next).length) return;
    mutation.mutate();
  };

  return (
    <Screen
      header={
        <Header
          back={
            (method === "phone"
              ? `/(auth)/forgot-password-code?method=phone&phone=${encodeURIComponent(phone)}&countryCode=${countryCode}`
              : `/(auth)/forgot-password-code?method=civil&idNumber=${encodeURIComponent(idNumber)}`) as Href
          }
        />
      }
      footer={
        <Button size="lg" fullWidth loading={mutation.isPending} onPress={submit}>
          حفظ كلمة المرور
        </Button>
      }
    >
      <View style={styles.hero}>
        <BrandMark size={56} />
        <Text variant="title" align="center">
          كلمة مرور جديدة
        </Text>
        <Text variant="body" color="textSecondary" align="center">
          أدخلي كلمة مرور جديدة من أرقام فقط، ثم عودي إلى الدخول.
        </Text>
      </View>

      <View style={styles.form}>
        {mutation.isError ? <Banner tone="danger">{(mutation.error as Error).message}</Banner> : null}

        <TextField
          label="كلمة المرور الجديدة"
          value={password}
          onChangeText={(v) => {
            setPassword(toLatinDigits(v));
            if (errors.password) setErrors((p) => ({ ...p, password: undefined }));
          }}
          secureTextEntry
          keyboardType="number-pad"
          textContentType="newPassword"
          icon="lock-outline"
          hint={PASSWORD_HINT}
          error={errors.password}
          returnKeyType="next"
          onSubmitEditing={() => confirmRef.current?.focus()}
        />
        <TextField
          ref={confirmRef}
          label="تأكيد كلمة المرور"
          value={confirm}
          onChangeText={(v) => {
            setConfirm(toLatinDigits(v));
            if (errors.confirm) setErrors((p) => ({ ...p, confirm: undefined }));
          }}
          secureTextEntry
          keyboardType="number-pad"
          icon="lock-check-outline"
          error={errors.confirm}
          returnKeyType="go"
          onSubmitEditing={submit}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: "center", gap: space[2], marginTop: space[4], marginBottom: space[8] },
  form: { gap: space[5] },
});
