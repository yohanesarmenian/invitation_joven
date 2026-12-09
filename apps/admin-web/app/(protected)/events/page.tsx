import { redirect } from "next/navigation";
import { PageHeader } from "../../../components/page-header";
import { getServerSession } from "../../../src/auth/server-session";
import { SESSION_ENDED_PATH } from "../../../src/auth/auth-state";
import { SessionUnavailable } from "../../../components/session-unavailable";
import { EventManagement } from "../../../components/event-management";
import { eventSelection } from "../../../src/events/selection";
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
  if (session.auth.user.role !== "OWNER") redirect("/checkin");
  return (
    <>
      <PageHeader title="Acara" description="Jadwal acara menggunakan WIB." />
      <EventManagement
        csrfToken={session.auth.csrfToken}
        initialSelection={eventSelection((await searchParams).eventId)}
      />
    </>
  );
}
