import type {
  AdminStaff,
  AdminStaffListResponse,
} from "@wedding-invitation/api-client/src/index";
import { isUuid } from "../invitations/contract";
import { isAdminRole } from "../auth/roles";
export const object = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null;
const date = (v: unknown) =>
  typeof v === "string" && Number.isFinite(Date.parse(v));
const integer = (v: unknown) =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const roleList = (v: unknown): v is unknown[] =>
  Array.isArray(v) && v.every(isAdminRole);
export const isStaff = (v: unknown): v is AdminStaff =>
  object(v) &&
  isUuid(v.id) &&
  typeof v.email === "string" &&
  roleList(v.roles) &&
  v.roles.length > 0 &&
  typeof v.isPrimaryOwner === "boolean" &&
  (v.status === "ACTIVE" || v.status === "DISABLED") &&
  typeof v.mustChangePassword === "boolean" &&
  integer(v.accessVersion);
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
  integer(v.page.totalPages) &&
  roleList(v.assignableRoles);
