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
  rsvp?: { summary: Summary; list: ReportList };
};

export async function getReportsInitial(): Promise<ReportsInitial> {
  try {
    const client = await clientForRead();
    // Same defaults the components start with: active invitations, all events, RSVP Hadir page 1.
    const archived = "exclude" as const;
    const [live, snapshots, summary, list] = await Promise.all([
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
          params: {
            query: {
              archived,
              kind: "RSVP",
              page: 1,
              pageSize: 25,
              rsvpStatus: "ACCEPTED",
            },
          },
        }),
        isReportList,
      ),
    ]);
    return {
      catering: live && snapshots ? { live, snapshots } : undefined,
      rsvp: summary && list ? { summary, list } : undefined,
    };
  } catch (error) {
    logReadFailure("getReportsInitial", error);
    return {};
  }
}

/** First paint for Aturan RSVP; undefined makes the form read the policy in the browser. */
export async function getRsvpPolicyInitial(): Promise<RsvpPolicy | undefined> {
  try {
    const client = await clientForRead();
    return await read(
      "rsvpPolicy",
      client.GET("/api/admin/rsvp-policy"),
      policyResponse,
    );
  } catch (error) {
    logReadFailure("getRsvpPolicyInitial", error);
    return undefined;
  }
}
