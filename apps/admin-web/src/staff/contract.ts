import type {
  AdminStaff,
  AdminStaffListResponse,
} from "@wedding-invitation/api-client/src/index";
import { isUuid } from "../invitations/contract";
export const object = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null;
const date = (v: unknown) =>
  typeof v === "string" && Number.isFinite(Date.parse(v));
const integer = (v: unknown) =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
export const isStaff = (v: unknown): v is AdminStaff =>
  object(v) &&
  isUuid(v.id) &&
  typeof v.email === "string" &&
  (v.role === "CHECKIN_STAFF" ||
    v.role === "GUEST_MANAGER" ||
    v.role === "INVITATION_MANAGER") &&
  (v.status === "ACTIVE" || v.status === "DISABLED") &&
  typeof v.mustChangePassword === "boolean";
export const isStaffList = (v: unknown): v is AdminStaffListResponse =>
  object(v) &&
  Array.isArray(v.items) &&
  v.items.every(
    (item) =>
      object(item) &&
      date(item.createdAt) &&
      (item.lastLoginAt === null || date(item.lastLoginAt)) &&
      isStaff(item),
  ) &&
  object(v.page) &&
  integer(v.page.number) &&
  Number(v.page.number) > 0 &&
  integer(v.page.pageSize) &&
  Number(v.page.pageSize) > 0 &&
  integer(v.page.totalItems) &&
  integer(v.page.totalPages);
