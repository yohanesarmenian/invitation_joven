import { redirect } from "next/navigation";
import { PageHeader } from "../../components/page-header";
import { SESSION_ENDED_PATH } from "../../src/auth/auth-state";
import { isOwner } from "../../src/auth/roles";
import { SessionUnavailable } from "../../components/session-unavailable";
import { getServerSession } from "../../src/auth/server-session";
import { accountHome } from "../../src/auth/navigation";
import { Suspense } from "react";
import {
  DashboardContent,
  readEventInvitations,
} from "../../components/dashboard-content";
import { DashboardLoading } from "../../components/dashboard";
import Link from "next/link";
import { Button } from "../../components/ui/button";
import { getDashboard } from "../../src/dashboard/server-dashboard";
import { started } from "../../src/started";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  // Next may evaluate pages alongside layouts. Gate this payload too, before
  // producing any protected content for the server-component stream.
  const read = started(getDashboard());
  const invitations = started(readEventInvitations());
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  if (!isOwner(session.auth.user.roles))
    redirect(accountHome(session.auth.user.roles));
  return (
    // An empty or access-denied dashboard carries its own next step, so the header action hides (one primary per screen).
    <div className="contents has-data-hide-page-actions:[&_[data-slot=page-header-actions]]:hidden">
      <PageHeader
        title="Dashboard"
        description="Pantau undangan, RSVP, dan persiapan acara."
        actions={
          <Button asChild>
            <Link href="/invitations/new" prefetch={false}>
              Buat undangan
            </Link>
          </Button>
        }
      />
      <Suspense fallback={<DashboardLoading />}>
        <DashboardContent read={read} invitations={invitations} />
      </Suspense>
    </div>
  );
}
