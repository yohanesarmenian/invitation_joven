import "server-only";
import { clientForRead } from "../invitations/server-invitations";
import { optionalRead } from "../server-read-log";
import { isStaffList } from "./contract";
import type { StaffFilters } from "./client";

/** Page 1 of the filtered list: what the staff page starts on. */
export async function getStaffInitial(filters: StaffFilters) {
  return optionalRead(
    "staffList",
    clientForRead().then((client) =>
      client.GET("/api/admin/staff", {
        params: { query: { page: 1, pageSize: 25, ...filters } },
      }),
    ),
    isStaffList,
  );
}
