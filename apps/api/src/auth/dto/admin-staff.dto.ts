import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import type {
  AdminRole,
  AdminUserStatus,
} from "../../generated/prisma/client.js";
import {
  AdminRole as AdminRoleEnum,
  AdminUserStatus as AdminUserStatusEnum,
} from "../../generated/prisma/client.js";
import { AdminPageMetadataDto } from "../../admin/dto/admin-read.dto.js";
import {
  normalizeAdminEmail,
  validateAdminPassword,
} from "../admin-credentials.js";
import { validationError } from "../auth-errors.js";

/**
 * Staff roles an owner may newly grant. INVITATION_SENDER joins when the distribution
 * screens ship, so nobody is issued an account with nothing to open. GUEST_MANAGER and
 * CHECKIN_STAFF are retired: kept where held, never newly granted.
 */
export const ASSIGNABLE_STAFF_ROLES = [
  AdminRoleEnum.INVITATION_MANAGER,
] as const satisfies readonly AdminRole[];
export const DEFAULT_STAFF_ROLES: AdminRole[] = [
  AdminRoleEnum.INVITATION_MANAGER,
];

const ROLE_VALUES = new Set<string>(Object.values(AdminRoleEnum));
const STATUS_VALUES = [
  AdminUserStatusEnum.ACTIVE,
  AdminUserStatusEnum.DISABLED,
];
const CREATE_STAFF_FIELDS = new Set(["email", "roles"]);
const UPDATE_STATUS_FIELDS = new Set([
  "status",
  "expectedAccessVersion",
  "confirmationPassword",
]);
const UPDATE_ROLES_FIELDS = new Set([
  "roles",
  "expectedAccessVersion",
  "confirmationPassword",
]);
const RESET_FIELDS = new Set(["expectedAccessVersion", "confirmationPassword"]);

export type CreateAdminStaffCommand = { email: string; roles: AdminRole[] };

/** Every access change names the version it was decided against. */
type GuardedCommand = {
  expectedAccessVersion: number;
  confirmationPassword: string | null;
};
export type UpdateAdminStaffStatusCommand = GuardedCommand & {
  status: AdminUserStatus;
};
export type UpdateAdminStaffRolesCommand = GuardedCommand & {
  roles: AdminRole[];
};
export type ResetAdminStaffPasswordCommand = GuardedCommand;

export class CreateAdminStaffRequestDto {
  @ApiProperty({ maxLength: 254, type: String })
  email: string;

  @ApiPropertyOptional({
    description:
      "Defaults to [INVITATION_MANAGER]. Only assignableRoles from the list response.",
    enum: AdminRoleEnum,
    isArray: true,
    type: String,
  })
  roles?: AdminRole[];
}

class GuardedRequestDto {
  @ApiProperty({
    description: "accessVersion the decision was based on.",
    minimum: 1,
    type: Number,
  })
  expectedAccessVersion: number;

  @ApiPropertyOptional({
    description:
      "The actor's own password. Required when the target is or becomes an OWNER.",
    maxLength: 128,
    minLength: 15,
    type: String,
  })
  confirmationPassword?: string;
}

export class UpdateAdminStaffRequestDto extends GuardedRequestDto {
  @ApiProperty({ enum: ["ACTIVE", "DISABLED"], type: String })
  status: AdminUserStatus;
}

export class UpdateAdminStaffRolesRequestDto extends GuardedRequestDto {
  @ApiProperty({
    description:
      "[OWNER] alone, or one or more staff roles. Retired roles only if already held.",
    enum: AdminRoleEnum,
    isArray: true,
    type: String,
  })
  roles: AdminRole[];
}

export class ResetAdminStaffPasswordRequestDto extends GuardedRequestDto {}

export class AdminStaffDto {
  @ApiProperty({ format: "uuid", type: String })
  id: string;

  @ApiProperty({ type: String })
  email: string;

  @ApiProperty({ enum: AdminRoleEnum, isArray: true, type: String })
  roles: AdminRole[];

  @ApiProperty({ type: Boolean })
  isPrimaryOwner: boolean;

  @ApiProperty({ enum: ["ACTIVE", "DISABLED"], type: String })
  status: AdminUserStatus;

  @ApiProperty({ type: Boolean })
  mustChangePassword: boolean;

  @ApiProperty({
    description: "Send back as expectedAccessVersion.",
    minimum: 1,
    type: Number,
  })
  accessVersion: number;
}

export class AdminStaffListItemDto extends AdminStaffDto {
  @ApiProperty({ format: "date-time", type: String })
  createdAt: string;

  @ApiPropertyOptional({ format: "date-time", nullable: true, type: String })
  lastLoginAt: string | null;
}

export class AdminStaffListResponseDto {
  @ApiProperty({ isArray: true, type: () => AdminStaffListItemDto })
  items: AdminStaffListItemDto[];

  @ApiProperty({ type: () => AdminPageMetadataDto })
  page: AdminPageMetadataDto;

  @ApiProperty({
    description:
      "Staff roles that may be newly granted. A target's retired roles may also be kept.",
    enum: AdminRoleEnum,
    isArray: true,
    type: String,
  })
  assignableRoles: AdminRole[];
}

export class AdminStaffProvisionResponseDto {
  @ApiProperty({ type: () => AdminStaffDto })
  staff: AdminStaffDto;

  @ApiProperty({ type: String })
  temporaryPassword: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseBody(
  body: unknown,
  allowed: Set<string>,
): Record<string, unknown> {
  if (!isRecord(body) || Object.keys(body).some((key) => !allowed.has(key))) {
    validationError();
  }
  return body;
}

/** OWNER alone, or a non-empty duplicate-free set of staff roles (mirrors CHECK admin_users_roles_valid). */
export function parseRoleSet(value: unknown): AdminRole[] {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.some((role) => typeof role !== "string" || !ROLE_VALUES.has(role)) ||
    new Set(value).size !== value.length ||
    (value.includes(AdminRoleEnum.OWNER) && value.length !== 1)
  ) {
    validationError();
  }
  return value as AdminRole[];
}

function parseGuard(body: Record<string, unknown>): GuardedCommand {
  const version = body.expectedAccessVersion;
  if (
    typeof version !== "number" ||
    !Number.isSafeInteger(version) ||
    version < 1
  ) {
    validationError();
  }
  return {
    confirmationPassword:
      body.confirmationPassword === undefined
        ? null
        : validateAdminPassword(body.confirmationPassword),
    expectedAccessVersion: version,
  };
}

export function mapCreateAdminStaffRequest(
  body: unknown,
): CreateAdminStaffCommand {
  const record = parseBody(body, CREATE_STAFF_FIELDS);
  if (!Object.hasOwn(record, "email")) {
    validationError();
  }
  return {
    email: normalizeAdminEmail(record.email),
    roles:
      record.roles === undefined
        ? DEFAULT_STAFF_ROLES
        : parseRoleSet(record.roles),
  };
}

export function mapUpdateAdminStaffRequest(
  body: unknown,
): UpdateAdminStaffStatusCommand {
  const record = parseBody(body, UPDATE_STATUS_FIELDS);
  if (!STATUS_VALUES.includes(record.status as AdminUserStatus)) {
    validationError();
  }
  return { ...parseGuard(record), status: record.status as AdminUserStatus };
}

export function mapUpdateAdminStaffRolesRequest(
  body: unknown,
): UpdateAdminStaffRolesCommand {
  const record = parseBody(body, UPDATE_ROLES_FIELDS);
  return { ...parseGuard(record), roles: parseRoleSet(record.roles) };
}

export function mapResetAdminStaffPasswordRequest(
  body: unknown,
): ResetAdminStaffPasswordCommand {
  return parseGuard(parseBody(body ?? {}, RESET_FIELDS));
}
