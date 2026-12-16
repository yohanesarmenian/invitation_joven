import type {
  AdminEventsResponse,
  CreateAdminInvitationRequest,
} from "@wedding-invitation/api-client/src/index";
import { MAX_ELIGIBLE_SESSIONS } from "./session-selection";
import { wibMinuteError } from "../forms/wib-date-time";

export type CreateFields = Omit<
  CreateAdminInvitationRequest,
  "rsvpDeadlineAt" | "maxAdditionalChildren"
> & { deadline: string; children: string };
export type FormErrors = Record<string, string>;
export const categoryOptions = [
  ["ADULT", "Dewasa"],
  ["CHILD", "Anak"],
] as const;
// Explicit Jakarta wall time, independent of the browser/server timezone.
export function deadlineToIso(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?$/.test(value))
    return null;
  const date = new Date(`${value}+07:00`);
  if (!Number.isFinite(date.getTime())) return null;
  const roundTrip = new Date(date.getTime() + 7 * 60 * 60 * 1000).toISOString();
  const normalized =
    value.length === 16
      ? `${value}:00.000`
      : value.includes(".")
        ? value.padEnd(23, "0")
        : `${value}.000`;
  return roundTrip.slice(0, -1) === normalized ? date.toISOString() : null;
}
export function prepareInvitation(
  fields: CreateFields,
  events: AdminEventsResponse["events"],
): { body: CreateAdminInvitationRequest; errors: FormErrors } {
  const errors: FormErrors = {};
  const nullable = (v: string | null | undefined) => v?.trim() || null;
  if (!fields.displayName.trim()) errors.displayName = "Isi nama undangan.";
  const maxAdditionalChildren = Number(fields.children);
  if (
    !/^\d+$/.test(fields.children) ||
    !Number.isSafeInteger(maxAdditionalChildren)
  )
    errors.children = "Masukkan bilangan bulat nol atau lebih.";
  const rsvpDeadlineAt = fields.deadline
    ? deadlineToIso(fields.deadline)
    : null;
  if (fields.deadline && !rsvpDeadlineAt) errors.deadline = wibMinuteError;
  if (
    !fields.eventIds.length ||
    new Set(fields.eventIds).size !== fields.eventIds.length ||
    fields.eventIds.some(
      (id) => !events.some((event) => event.id === id && event.isActive),
    )
  )
    errors.eventIds = "Pilih setidaknya satu acara aktif.";
  else if (fields.eventIds.length > MAX_ELIGIBLE_SESSIONS)
    errors.eventIds = `Pilih maksimal ${MAX_ELIGIBLE_SESSIONS} acara.`;
  if (!fields.invitees.length)
    errors.invitees = "Tambahkan setidaknya satu tamu.";
  fields.invitees.forEach((invitee, index) => {
    if (!invitee.fullName.trim())
      errors[`invitee-${index}`] = "Masukkan nama lengkap tamu.";
    if (invitee.category !== "ADULT" && invitee.category !== "CHILD")
      errors[`category-${index}`] = "Pilih Dewasa atau Anak.";
  });
  return {
    errors,
    body: {
      displayName: fields.displayName.trim(),
      greetingName: nullable(fields.greetingName),
      // Blank stays absent so the create payload is unchanged for invitations without a number.
      ...(nullable(fields.recipientPhone) && {
        recipientPhone: nullable(fields.recipientPhone),
      }),
      allowPlusOne: fields.allowPlusOne,
      maxAdditionalChildren,
      rsvpDeadlineAt,
      notes: nullable(fields.notes),
      ...(fields.inviter && { inviter: fields.inviter }),
      side: fields.side ?? null,
      eventIds: fields.eventIds,
      invitees: fields.invitees.map((row) => ({
        fullName: row.fullName.trim(),
        category: row.category,
        label: nullable(row.label),
      })),
    },
  };
}
