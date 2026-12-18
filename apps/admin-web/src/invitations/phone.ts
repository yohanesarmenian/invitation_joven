/** The API names this field when it refuses a number; it never echoes the number back. */
export const RECIPIENT_PHONE = "recipientPhone";
export const RECIPIENT_PHONE_ERROR =
  "Nomor WhatsApp tidak valid. Gunakan format 08… atau +kode negara.";

/** Stored numbers are E.164 digits without "+". */
export function displayPhone(digits: string | null | undefined) {
  return digits ? `+${digits}` : "";
}

/** Mirrors the API's accepted shapes (08…, 8…, 62…, +…, 00…) so a typo is flagged before saving; the API still decides. */
export function plausiblePhone(input: string) {
  const raw = input.replace(/[\s\-.()]/g, "");
  const digits = raw.startsWith("+")
    ? raw.slice(1)
    : raw.startsWith("00")
      ? raw.slice(2)
      : raw.startsWith("0")
        ? `62${raw.slice(1)}`
        : raw.startsWith("62")
          ? raw
          : raw.startsWith("8")
            ? `62${raw}`
            : "";
  return /^[1-9][0-9]{7,14}$/.test(digits);
}
