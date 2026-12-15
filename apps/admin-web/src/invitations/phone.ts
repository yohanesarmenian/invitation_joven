/** The API names this field when it refuses a number; it never echoes the number back. */
export const RECIPIENT_PHONE = "recipientPhone";
export const RECIPIENT_PHONE_ERROR =
  "Nomor WhatsApp tidak valid. Gunakan format 08… atau +kode negara.";

/** Stored numbers are E.164 digits without "+". */
export function displayPhone(digits: string | null | undefined) {
  return digits ? `+${digits}` : "";
}
