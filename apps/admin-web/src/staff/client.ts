"use client";
import { latestCsrf } from "../auth/csrf";
import {
  createInvitationApiClient,
  type AdminStaffProvisionResponse,
  type ApiComponents,
} from "@wedding-invitation/api-client/src/index";
import type { AdminRole } from "../auth/roles";
import { currentSession } from "../auth/browser-client";
import { errorCode } from "../auth/auth-state";
import { isStaff, isStaffList, object } from "./contract";
const isProvision = (v: unknown): v is AdminStaffProvisionResponse =>
  object(v) &&
  isStaff(v.staff) &&
  typeof v.temporaryPassword === "string" &&
  v.temporaryPassword.length >= 15 &&
  v.temporaryPassword.length <= 128;
export type StaffResult<T> =
  | { kind: "ok"; data: T }
  | { kind: "error"; code: string; csrfToken?: string }
  | { kind: "uncertain" };
const client = () =>
  createInvitationApiClient({
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
  });
async function run<T>(
  request: () => Promise<{
    data?: unknown;
    error?: unknown;
    response: Response;
  }>,
  guard: (v: unknown) => v is T,
  mutation = false,
): Promise<StaffResult<T>> {
  try {
    const { data, error, response } = await request();
    if (response.ok && guard(data)) return { kind: "ok", data };
    if (response.status === 401)
      return { kind: "error", code: "UNAUTHENTICATED" };
    const code = errorCode(error);
    if (response.status === 403 && code === "CSRF_INVALID") {
      const session = await currentSession();
      if (session.kind === "unauthenticated")
        return { kind: "error", code: "UNAUTHENTICATED" };
      return {
        kind: "error",
        code: "CSRF_INVALID",
        ...(session.kind === "authenticated"
          ? { csrfToken: session.auth.csrfToken }
          : {}),
      };
    }
    // 422: the confirmation password was wrong; 429: too many wrong passwords.
    if ([400, 403, 404, 409, 422, 429].includes(response.status))
      return { kind: "error", code: code ?? "REJECTED" };
    return mutation
      ? { kind: "uncertain" }
      : { kind: "error", code: "NETWORK_ERROR" };
  } catch {
    return mutation
      ? { kind: "uncertain" }
      : { kind: "error", code: "NETWORK_ERROR" };
  }
}
const unsafe = (csrf: string) => ({
  headers: { "X-CSRF-Token": latestCsrf(csrf) },
  signal: AbortSignal.timeout(20_000),
});
type Schemas = ApiComponents["schemas"];
export type StaffFilters = {
  status?: "ACTIVE" | "DISABLED";
  role?: AdminRole;
};
export const listStaff = (page: number, filters: StaffFilters) =>
  run(
    () =>
      client().GET("/api/admin/staff", {
        params: { query: { page, pageSize: 25, ...filters } },
        signal: AbortSignal.timeout(20_000),
      }),
    isStaffList,
  );
export const createStaff = (email: string, roles: AdminRole[], csrf: string) =>
  run(
    () =>
      client().POST("/api/admin/staff", {
        ...unsafe(csrf),
        body: { email, roles },
      }),
    isProvision,
    true,
  );
export const changeStaffStatus = (
  staffId: string,
  body: Schemas["UpdateAdminStaffRequestDto"],
  csrf: string,
) =>
  run(
    () =>
      client().PATCH("/api/admin/staff/{staffId}", {
        ...unsafe(csrf),
        params: { path: { staffId } },
        body,
      }),
    isStaff,
    true,
  );
export const updateStaffRoles = (
  staffId: string,
  body: Schemas["UpdateAdminStaffRolesRequestDto"],
  csrf: string,
) =>
  run(
    () =>
      client().PUT("/api/admin/staff/{staffId}/roles", {
        ...unsafe(csrf),
        params: { path: { staffId } },
        body,
      }),
    isStaff,
    true,
  );
export const resetStaff = (
  staffId: string,
  body: Schemas["ResetAdminStaffPasswordRequestDto"],
  csrf: string,
) =>
  run(
    () =>
      client().POST("/api/admin/staff/{staffId}/reset-password", {
        ...unsafe(csrf),
        params: { path: { staffId } },
        body,
      }),
    isProvision,
    true,
  );
