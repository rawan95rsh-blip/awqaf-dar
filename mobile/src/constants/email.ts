const EMAIL_SHAPE =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

/** الحقل اختياري. الشكل الناقص يُرفض هنا، ونطاق البريد يتحقق منه الخادم. */
export function validateOptionalEmail(value: string): string | null {
  const email = value.trim().toLowerCase();
  if (!email) return null;
  if (!email.includes("@") || email.startsWith("@") || email.endsWith("@") || !email.split("@")[1]?.includes(".")) {
    return "أكملي البريد الإلكتروني";
  }
  if (email.length > 254 || !EMAIL_SHAPE.test(email) || email.includes("..")) {
    return "البريد الإلكتروني غير صالح";
  }
  return null;
}
