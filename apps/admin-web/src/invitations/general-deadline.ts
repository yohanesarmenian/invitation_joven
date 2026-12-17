import "server-only";
import { clientForRead } from "./server-invitations";
import { logReadFailure } from "../server-read-log";
import type { GeneralDeadline } from "./deadline-help";

/** OWNER-only policy read. Only the first-reply deadline leaves the server; failures stay a hint. */
export async function getGeneralDeadline(): Promise<GeneralDeadline> {
  try {
    const { data, response } = await (
      await clientForRead()
    ).GET("/api/admin/rsvp-policy");
    const at: unknown = response.ok ? data?.initialDeadlineAt : undefined;
    if (at === null) return { kind: "unset" };
    if (typeof at === "string" && Number.isFinite(Date.parse(at)))
      return { kind: "set", at };
  } catch (error) {
    logReadFailure("getGeneralDeadline", error);
  }
  return { kind: "unavailable" };
}
