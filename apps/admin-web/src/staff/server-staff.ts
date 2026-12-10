import "server-only";
import { clientForRead } from "../invitations/server-invitations";
import { optionalRead } from "../server-read-log";
import { isStaffList } from "./contract";

/** Page 1, every status: what the staff list starts on. */
export async function getStaffInitial() {
  return optionalRead(
    "staffList",
    clientForRead().then((client) =>
      client.GET("/api/admin/staff", {
        params: { query: { page: 1, pageSize: 25 } },
      }),
    ),
    isStaffList,
  );
}
