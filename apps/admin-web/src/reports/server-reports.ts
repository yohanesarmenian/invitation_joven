import "server-only";
import { clientForRead } from "../invitations/server-invitations";
import { logReadFailure, optionalRead as read } from "../server-read-log";
import {
  isCateringLive,
  isReportList,
  isSnapshotList,
  isSummary,
  policyResponse,
  type CateringLive,
  type CateringSnapshot,
  type ReportList,
  type RsvpPolicy,
  type Summary,
} from "./contract";

/** First paint for Laporan; a missing part makes its component fetch in the browser as before. */
export type ReportsInitial = {
  catering?: { live: CateringLive; snapshots: CateringSnapshot[] };
  policy?: RsvpPolicy;
  rsvp?: { summary: Summary; list: ReportList };
};

export async function getReportsInitial(): Promise<ReportsInitial> {
  try {
    const client = await clientForRead();
    // Same defaults the components start with: active invitations, all events, RSVP page 1.
    const archived = "exclude" as const;
    const [live, snapshots, policy, summary, list] = await Promise.all([
      read(
        "cateringLive",
        client.GET("/api/admin/reports/catering/live", {
          params: { query: { archived } },
        }),
        isCateringLive,
      ),
      read(
        "cateringSnapshots",
        client.GET("/api/admin/reports/catering/snapshots"),
        isSnapshotList,
      ),
      read("rsvpPolicy", client.GET("/api/admin/rsvp-policy"), policyResponse),
      read(
        "reportSummary",
        client.GET("/api/admin/reports/summary", {
          params: { query: { archived } },
        }),
        isSummary,
      ),
      read(
        "reportList",
        client.GET("/api/admin/reports/households", {
          params: { query: { archived, kind: "RSVP", page: 1, pageSize: 25 } },
        }),
        isReportList,
      ),
    ]);
    return {
      catering: live && snapshots ? { live, snapshots } : undefined,
      policy,
      rsvp: summary && list ? { summary, list } : undefined,
    };
  } catch (error) {
    logReadFailure("getReportsInitial", error);
    return {};
  }
}
