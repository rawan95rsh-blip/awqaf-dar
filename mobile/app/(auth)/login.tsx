import { useRef, useState } from "react";
import { StyleSheet, View, type TextInput } from "react-native";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useMutation } from "@tanstack/react-query";
import { space } from "@/src/theme";
import { Banner, Button, Header, PhoneField, Screen, Text, TextField } from "@/src/ui";
import BrandMark from "@/src/components/BrandMark";
import { login } from "@/src/api/auth";
import { useAuth } from "@/src/context/AuthContext";
import { CIVIL_ID_LENGTH, validateCivilId } from "@/src/constants/domain";
import { DEFAULT_COUNTRY, toLatinDigits, validatePhone } from "@/src/constants/phone";

type Method = "phone" | "civil";

function readMethod(value: string | string[] | undefined): Method | null {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw === "phone" || raw === "civil" ? raw : null;
}

/**
 * دخول المشرفة برقم الهاتف، ودخول الطالبة بالرقم المدني.
 * كل باب مستقل، ويُفتح من شاشة الترحيب.
 */
export default function LoginScreen() {
  const router = useRouter();
  const { login: saveSession } = useAuth();
  const passwordRef = useRef<TextInput>(null);
  const params = useLocalSearchParams<{ method?: string }>();
  const method = readMethod(params.method);

  const [country, setCountry] = useState(DEFAULT_COUNTRY);
  const [phone, setPhone] = useState("");
  const [civilId, setCivilId] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<{ phone?: string; civil?: string; password?: string }>({});

  const mutation = useMutation({
    mutationFn: () =>
      login(
        method === "phone"
          ? { phone: toLatinDigits(phone), countryCode: country.dialCode, password }
          : { idNumber: civilId, password }
      ),
    onSuccess: ({ token, user }) => {
      saveSession(token, user, () => {
        router.replace((user.role === "student" ? "/student" : "/main") as Href);
      });
    },
  });

  const submit = () => {
    if (!method) return;
    const next: typeof errors = {};
    if (method === "phone") {
      const e = validatePhone(phone, country);
      if (e) next.phone = e;
    } else {
      const e = validateCivilId(civilId);
      if (e) next.civil = e;
    }
    if (!password) next.password = "أدخلي كلمة المرور";
    setErrors(next);
    if (Object.keys(next).length) return;
    mutation.mutate();
  };

  if (!method) {
    return (
      <Screen header={<Header back={"/(auth)/welcome" as Href} />}>
        <View style={styles.hero}>
          <BrandMark size={56} />
          <Text variant="title" align="center">
            اختاري باب الدخول
          </Text>
          <Text variant="body" color="textSecondary" align="center">
            المشرفة تدخل برقم الهاتف، والطالبة تدخل بالرقم المدني.
          </Text>
        </View>
        <View style={styles.form}>
          <Button size="lg" fullWidth onPress={() => router.replace("/(auth)/login?method=phone" as Href)}>
            دخول المشرفة
          </Button>
          <Button
            size="lg"
            variant="secondary"
            fullWidth
            onPress={() => router.replace("/(auth)/login?method=civil" as Href)}
          >
            دخول الطالبة
          </Button>
        </View>
      </Screen>
    );
  }

  const supervisor = method === "phone";

  return (
    <Screen
      header={<Header back={"/(auth)/welcome" as Href} />}
      footer={
        <View style={styles.footer}>
          <Button size="lg" fullWidth loading={mutation.isPending} onPress={submit}>
            {supervisor ? "دخول المشرفة" : "دخول الطالبة"}
          </Button>
          {supervisor ? (
            <Button variant="ghost" fullWidth onPress={() => router.push("/(auth)/register-center" as Href)}>
              ليس لديكِ حساب مركز؟ أنشئي حساب المركز
            </Button>
          ) : (
            <Button variant="ghost" fullWidth onPress={() => router.push("/(auth)/register-student" as Href)}>
              ليس لديكِ حساب؟ سجّلي الآن
            </Button>
          )}
        </View>
      }
    >
      <View style={styles.hero}>
        <BrandMark size={56} />
        <Text variant="title" align="center">
          {supervisor ? "دخول المشرفة" : "دخول الطالبة"}
        </Text>
        <Text variant="body" color="textSecondary" align="center">
          {supervisor ? "أدخلي رقم هاتف المركز وكلمة المرور" : "أدخلي الرقم المدني وكلمة المرور"}
        </Text>
      </View>

      <View style={styles.form}>
        {mutation.isError ? (
          <Banner tone="danger">{(mutation.error as Error).message}</Banner>
        ) : null}

        {supervisor ? (
          <PhoneField
            country={country}
            onCountryChange={setCountry}
            value={phone}
            onChangeText={(v) => {
              setPhone(v);
              if (errors.phone) setErrors((p) => ({ ...p, phone: undefined }));
            }}
            error={errors.phone}
            onSubmitEditing={() => passwordRef.current?.focus()}
          />
        ) : (
          <TextField
            label="الرقم المدني"
            value={civilId}
            onChangeText={(v) => {
              setCivilId(toLatinDigits(v).slice(0, CIVIL_ID_LENGTH));
              if (errors.civil) setErrors((p) => ({ ...p, civil: undefined }));
            }}
            keyboardType="number-pad"
            placeholder="12 رقماً"
            maxLength={CIVIL_ID_LENGTH}
            icon="card-account-details-outline"
            ltr
            error={errors.civil}
            returnKeyType="next"
            onSubmitEditing={() => passwordRef.current?.focus()}
          />
        )}

        <TextField
          ref={passwordRef}
          label="كلمة المرور"
          value={password}
          onChangeText={(v) => {
            setPassword(toLatinDigits(v));
            if (errors.password) setErrors((p) => ({ ...p, password: undefined }));
          }}
          secureTextEntry
          keyboardType="number-pad"
          textContentType="password"
          autoComplete="password"
          icon="lock-outline"
          error={errors.password}
          returnKeyType="go"
          onSubmitEditing={submit}
        />
        <Button
          variant="ghost"
          fullWidth
          onPress={() => router.push(`/(auth)/forgot-password?method=${method}` as Href)}
        >
          نسيتِ كلمة المرور؟
        </Button>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: "center", gap: space[2], marginTop: space[4], marginBottom: space[8] },
  form: { gap: space[5] },
  footer: { gap: space[1] },
});
