import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useMutation } from "@tanstack/react-query";
import { space } from "@/src/theme";
import { Banner, Button, Header, PhoneField, Screen, Text, TextField } from "@/src/ui";
import BrandMark from "@/src/components/BrandMark";
import { requestPasswordReset } from "@/src/api/auth";
import { CIVIL_ID_LENGTH, validateCivilId } from "@/src/constants/domain";
import { DEFAULT_COUNTRY, toLatinDigits, validatePhone } from "@/src/constants/phone";

type Method = "phone" | "civil";

function readMethod(value: string | string[] | undefined): Method {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw === "civil" ? "civil" : "phone";
}

/** طلب رمز نسيان كلمة السر من باب المشرفة أو باب الطالبة */
export default function ForgotPasswordScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ method?: string }>();
  const method = readMethod(params.method);
  const supervisor = method === "phone";

  const [country, setCountry] = useState(DEFAULT_COUNTRY);
  const [phone, setPhone] = useState("");
  const [civilId, setCivilId] = useState("");
  const [errors, setErrors] = useState<{ phone?: string; civil?: string }>({});

  const mutation = useMutation({
    mutationFn: () =>
      requestPasswordReset(
        supervisor
          ? { phone: toLatinDigits(phone), countryCode: country.dialCode }
          : { idNumber: civilId }
      ),
    onSuccess: () => {
      const next = supervisor
        ? `/(auth)/forgot-password-code?method=phone&phone=${encodeURIComponent(toLatinDigits(phone))}&countryCode=${country.dialCode}`
        : `/(auth)/forgot-password-code?method=civil&idNumber=${encodeURIComponent(civilId)}`;
      router.push(next as Href);
    },
  });

  const submit = () => {
    const next: typeof errors = {};
    if (supervisor) {
      const e = validatePhone(phone, country);
      if (e) next.phone = e;
    } else {
      const e = validateCivilId(civilId);
      if (e) next.civil = e;
    }
    setErrors(next);
    if (Object.keys(next).length) return;
    mutation.mutate();
  };

  return (
    <Screen
      header={<Header back={`/(auth)/login?method=${method}` as Href} />}
      footer={
        <Button size="lg" fullWidth loading={mutation.isPending} onPress={submit}>
          إرسال الرمز
        </Button>
      }
    >
      <View style={styles.hero}>
        <BrandMark size={56} />
        <Text variant="title" align="center">
          نسيتِ كلمة المرور؟
        </Text>
        <Text variant="body" color="textSecondary" align="center">
          {supervisor
            ? "أدخلي رقم هاتف الحساب. الرمز يصل إلى ذلك الهاتف."
            : "أدخلي الرقم المدني. الرمز يصل إلى هاتف حساب الطالبة."}
        </Text>
      </View>

      <View style={styles.form}>
        {mutation.isError ? <Banner tone="danger">{(mutation.error as Error).message}</Banner> : null}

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
          />
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: "center", gap: space[2], marginTop: space[4], marginBottom: space[8] },
  form: { gap: space[5] },
});
