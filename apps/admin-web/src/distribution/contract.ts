import type { ApiComponents } from "@wedding-invitation/api-client/src/index";
import { isAdminRole } from "../auth/roles";
import { isUuid } from "../invitations/contract";
import { isNullableSide } from "../invitations/side";

type Schemas = ApiComponents["schemas"];
export type DistributionList = Schemas["DistributionListResponseDto"];
export type DistributionRow = DistributionList["items"][number];
export type DistributionSummary = Schemas["DistributionSummaryResponseDto"];
export type DistributionSenders = Schemas["DistributionSendersResponseDto"];
export type DistributionQueue = Schemas["DistributionQueueResponseDto"];
export type DistributionState = Schemas["DistributionStateDto"];
export type DistributionPrepared = Schemas["DistributionPreparedDto"];
export type DistributionStatus = DistributionState["status"];

export const statusLabels: Record<DistributionStatus | "NEEDS_CHECK", string> =
  {
    PENDING: "Belum dikirim",
    SENT: "Ditandai terkirim",
    SKIPPED: "Dilewati",
    NEEDS_CHECK: "Perlu dicek",
  };
export const GENERAL_TEMPLATE = "Pesan umum";
/** Said wherever a send is recorded: the dashboard only knows what the sender confirmed. */
export const MANUAL_CONFIRMATION =
  "Tandai terkirim setelah pesan benar-benar dikirim lewat WhatsApp, Instagram, atau aplikasi lain.";

const object = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const count = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const text = (v: unknown): v is string => typeof v === "string";
const date = (v: unknown) => text(v) && Number.isFinite(Date.parse(v));
const status = (v: unknown) =>
  v === "PENDING" || v === "SENT" || v === "SKIPPED";
/** E.164 digits without "+", as the API stores them. */
const phone = (v: unknown) => text(v) && /^[1-9]\d{7,14}$/.test(v);
const nullable = (v: unknown, valid: (v: unknown) => boolean) =>
  v === null || valid(v);
const ref = (v: unknown) => object(v) && isUuid(v.id) && text(v.name);
const assignee = (v: unknown) =>
  object(v) && isUuid(v.id) && text(v.email) && typeof v.eligible === "boolean";
const page = (v: unknown) =>
  object(v) &&
  count(v.number) &&
  v.number >= 1 &&
  count(v.pageSize) &&
  count(v.totalItems) &&
  count(v.totalPages);

export const isDistributionList = (v: unknown): v is DistributionList =>
  object(v) &&
  page(v.page) &&
  Array.isArray(v.items) &&
  v.items.every(
    (row) =>
      object(row) &&
      isUuid(row.id) &&
      text(row.name) &&
      isNullableSide(row.side) &&
      nullable(row.messageTemplate, ref) &&
      nullable(row.recipientPhone, phone) &&
      status(row.status) &&
      count(row.version) &&
      typeof row.needsCheck === "boolean" &&
      nullable(row.assignee, assignee) &&
      nullable(row.sentAt, date) &&
      nullable(row.sentByEmail, text) &&
      typeof row.linkChangedAfterSend === "boolean",
  );

const counts = (v: unknown, keys: string[]) =>
  object(v) && keys.every((key) => count(v[key]));

export const isDistributionSummary = (v: unknown): v is DistributionSummary =>
  object(v) &&
  counts(v.totals, [
    "total",
    "pending",
    "sent",
    "skipped",
    "needsCheck",
    "missingPhone",
    "unassigned",
  ]) &&
  Array.isArray(v.byAssignee) &&
  v.byAssignee.every(
    (row) =>
      counts(row, ["pending", "sent", "skipped"]) &&
      object(row) &&
      nullable(row.assignee, assignee),
  );

export const isDistributionSenders = (v: unknown): v is DistributionSenders =>
  object(v) &&
  Array.isArray(v.items) &&
  v.items.every(
    (s) =>
      object(s) &&
      isUuid(s.id) &&
      text(s.email) &&
      Array.isArray(s.roles) &&
      s.roles.every(isAdminRole),
  );

export const isDistributionQueue = (v: unknown): v is DistributionQueue =>
  object(v) &&
  counts(v.counts, ["pending", "sent", "skipped"]) &&
  Array.isArray(v.items) &&
  v.items.every(
    (i) =>
      object(i) &&
      isUuid(i.invitationId) &&
      text(i.name) &&
      typeof i.hasPhone === "boolean" &&
      typeof i.needsCheck === "boolean" &&
      count(i.version),
  ) &&
  Array.isArray(v.skipped) &&
  v.skipped.every(
    (i) =>
      object(i) && isUuid(i.invitationId) && text(i.name) && count(i.version),
  );

export const isDistributionState = (v: unknown): v is DistributionState =>
  object(v) &&
  isUuid(v.invitationId) &&
  count(v.version) &&
  status(v.status) &&
  typeof v.needsCheck === "boolean" &&
  nullable(v.opened, (o) => object(o) && date(o.at) && text(o.byEmail)) &&
  nullable(
    v.sent,
    (s) => object(s) && date(s.at) && text(s.byEmail) && count(s.linkVersion),
  ) &&
  text(v.recipientName) &&
  nullable(v.messageTemplate, ref) &&
  count(v.linkVersion) &&
  v.linkVersion >= 1;

export const isDistributionPrepared = (v: unknown): v is DistributionPrepared =>
  isDistributionState(v) &&
  nullable((v as DistributionPrepared).recipientPhone, phone) &&
  text((v as DistributionPrepared).message) &&
  text((v as DistributionPrepared).messageLabel) &&
  text((v as DistributionPrepared).publicUrl);

const sendQuery = (phone: string | null, message: string) =>
  `${phone ? `phone=${phone}&` : ""}text=${encodeURIComponent(message)}`;

/**
 * Straight to the WhatsApp app. wa.me's redirect turned emoji into U+FFFD (reproduced 2026-12-16),
 * so no WhatsApp web hop sits between this text and the app. Without a number WhatsApp asks for a contact.
 */
export function whatsappUrl(recipientPhone: string | null, message: string) {
  return `whatsapp://send?${sendQuery(recipientPhone, message)}`;
}

/** The visible fallback when no app takes whatsapp:// (a computer without WhatsApp Desktop). */
export function whatsappWebUrl(recipientPhone: string | null, message: string) {
  return `https://web.whatsapp.com/send?${sendQuery(recipientPhone, message)}`;
}
