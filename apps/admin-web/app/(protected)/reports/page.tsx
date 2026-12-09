import { redirect } from "next/navigation";
import { PageHeader } from "../../../components/page-header";
import { getServerSession } from "../../../src/auth/server-session";
import { SESSION_ENDED_PATH } from "../../../src/auth/auth-state";
import { SessionUnavailable } from "../../../components/session-unavailable";
import { ReportsWorkspace } from "../../../components/reports-workspace";
import { CateringReports } from "../../../components/catering-reports";
export const metadata = { title: "Laporan" };

export default async function ReportsPage() {
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  if (session.auth.user.mustChangePassword) redirect("/account/password");
  if (session.auth.user.role !== "OWNER") redirect("/checkin");
  return (
    <>
      <PageHeader title="Laporan" />
      <div className="flex flex-col gap-6">
        <CateringReports csrfToken={session.auth.csrfToken} />
        <ReportsWorkspace />
      </div>
    </>
  );
}
