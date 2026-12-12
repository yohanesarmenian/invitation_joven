import { redirect } from "next/navigation";
import { PageHeader } from "../../../components/page-header";
import { getServerSession } from "../../../src/auth/server-session";
import { accountHome } from "../../../src/auth/navigation";
import { SESSION_ENDED_PATH } from "../../../src/auth/auth-state";
import { SessionUnavailable } from "../../../components/session-unavailable";
import { EventContentWorkspace } from "../../../components/event-content-workspace";
import { eventSelection } from "../../../src/events/selection";
export const metadata = { title: "Materi acara" };

export default async function EventContentPage({
  searchParams,
}: {
  searchParams: Promise<{ eventId?: string | string[] }>;
}) {
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  if (session.auth.user.mustChangePassword) redirect("/account/password");
  if (session.auth.user.role !== "OWNER")
    redirect(accountHome(session.auth.user.role));
  return (
    <>
      <PageHeader
        title="Materi acara"
        description="Simpan draf terlebih dahulu, lalu terbitkan saat siap dilihat tamu. Semua waktu menggunakan WIB."
      />
      <EventContentWorkspace
        csrfToken={session.auth.csrfToken}
        initialSelection={eventSelection((await searchParams).eventId)}
      />
    </>
  );
}
