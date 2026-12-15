import { redirect } from "next/navigation";
import { getServerSession } from "../../../src/auth/server-session";
import { isOwner } from "../../../src/auth/roles";
import { accountHome } from "../../../src/auth/navigation";
import { SESSION_ENDED_PATH } from "../../../src/auth/auth-state";
import { SessionUnavailable } from "../../../components/session-unavailable";
import { EventManagement } from "../../../components/event-management";
import { eventSelection } from "../../../src/events/selection";
import { getEventCatalog } from "../../../src/events/server-events";
export const metadata = { title: "Acara" };

export default async function EventsPage({
  searchParams,
}: {
  searchParams: Promise<{ eventId?: string | string[] }>;
}) {
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  if (session.auth.user.mustChangePassword) redirect("/account/password");
  if (!isOwner(session.auth.user.roles))
    redirect(accountHome(session.auth.user.roles));
  const [catalog, params] = await Promise.all([
    getEventCatalog(),
    searchParams,
  ]);
  if (catalog.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (catalog.kind === "forbidden") return <SessionUnavailable forbidden />;
  return (
    <EventManagement
      csrfToken={session.auth.csrfToken}
      initialSelection={eventSelection(params.eventId)}
      initialItems={catalog.kind === "ready" ? catalog.items : null}
    />
  );
}
