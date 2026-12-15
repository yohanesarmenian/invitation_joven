export type WhatsappNumberResult =
  | { digits: string; ok: true; warning?: string }
  | { message: string; ok: false };

const E164_DIGITS = /^[1-9][0-9]{7,14}$/;
const FORMAT_ERROR = "Gunakan format 08… atau +kode negara";

/** One normalizer for forms, Excel import, and export: E.164 digits without "+". Never echoes the input. */
export function normalizeWhatsappNumber(
  input: string | number,
): WhatsappNumberResult {
  let raw: string;
  let numeric = false;
  if (typeof input === "number") {
    if (!Number.isInteger(input) || input < 0 || input >= 1e15)
      return { message: FORMAT_ERROR, ok: false };
    raw = String(input);
    numeric = true;
  } else {
    raw = input.replace(/[\s\-.()]/g, "");
  }

  let digits: string;
  let warning: string | undefined;
  if (raw.startsWith("+")) digits = raw.slice(1);
  else if (raw.startsWith("00")) digits = raw.slice(2);
  else if (raw.startsWith("0")) digits = `62${raw.slice(1)}`;
  else if (raw.startsWith("62")) digits = raw;
  else if (raw.startsWith("8")) {
    digits = `62${raw}`;
    warning = numeric
      ? "Excel menghapus angka 0 di depan; dibaca sebagai +62…"
      : "Nomor tanpa 0 di depan; dibaca sebagai +62…";
  } else return { message: FORMAT_ERROR, ok: false };

  if (!E164_DIGITS.test(digits)) return { message: FORMAT_ERROR, ok: false };
  return warning ? { digits, ok: true, warning } : { digits, ok: true };
}
