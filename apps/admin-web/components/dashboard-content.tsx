import { redirect } from "next/navigation";
import { getDashboard } from "../src/dashboard/server-dashboard";
import { getInvitations } from "../src/invitations/server-invitations";
import { parseInvitationQuery } from "../src/invitations/query";
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";
import { Dashboard, DashboardError } from "./dashboard";

/** The invitation list's overview carries active invitations per event; one row is enough. */
export const readEventInvitations = () =>
  getInvitations(parseInvitationQuery({ pageSize: "1" })!);

export async function DashboardContent({
  read = getDashboard(),
  invitations = readEventInvitations(),
}: {
  read?: ReturnType<typeof getDashboard>;
  invitations?: ReturnType<typeof readEventInvitations>;
} = {}) {
  const [result, list] = await Promise.all([read, invitations]);
  if (result.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (result.kind !== "ready")
    return <DashboardError forbidden={result.kind === "forbidden"} />;
  // A failed overview only blanks the Undangan column.
  const eligible =
    list.kind === "ready"
      ? Object.fromEntries(
          list.data.overview.events.map((event) => [
            event.id,
            event.eligibleHouseholds,
          ]),
        )
      : undefined;
  return <Dashboard data={result.data} eligible={eligible} />;
}
