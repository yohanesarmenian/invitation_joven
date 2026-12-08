import { redirect } from "next/navigation";
import { SESSION_ENDED_PATH } from "../../src/auth/auth-state";
import { SessionUnavailable } from "../../components/session-unavailable";
import { getServerSession } from "../../src/auth/server-session";
import { Suspense } from "react";
import { DashboardContent } from "../../components/dashboard-content";
import { DashboardLoading } from "../../components/dashboard";
import Link from "next/link";
import { Button } from "../../components/ui/button";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  // Next may evaluate pages alongside layouts. Gate this payload too, before
  // producing any protected content for the server-component stream.
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  return (
    <>
      <header className="dashboard-heading">
        <div className="dashboard-heading-copy">
          <p className="eyebrow">Ringkasan pernikahan</p>
          <h1>Dashboard</h1>
          <p>Pantau undangan, tanggapan tamu, dan persiapan acara.</p>
        </div>
        <Button asChild className="dashboard-primary">
          <Link href="/invitations/new" prefetch={false}>
            Buat undangan
          </Link>
        </Button>
      </header>
      <Suspense fallback={<DashboardLoading />}>
        <DashboardContent />
      </Suspense>
    </>
  );
}
