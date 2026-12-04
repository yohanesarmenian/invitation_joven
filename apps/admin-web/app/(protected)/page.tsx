import { getServerSession } from "../../src/auth/server-session";
import { Suspense } from "react";
import { DashboardContent } from "../../components/dashboard-content";
import { DashboardLoading } from "../../components/dashboard";
import Link from "next/link";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  // Next may evaluate pages alongside layouts. Gate this payload too, before
  // producing any protected content for the server-component stream.
  if ((await getServerSession()).kind !== "authenticated") return null;
  return (
    <>
      <header className="dashboard-heading">
        <div className="dashboard-heading-copy">
          <p className="eyebrow">Ringkasan pernikahan</p>
          <h1>Dashboard</h1>
          <p>Pantau undangan, tanggapan tamu, dan persiapan acara.</p>
        </div>
        <Link
          className="invitation-primary dashboard-primary"
          href="/invitations/new"
          prefetch={false}
        >
          Buat undangan
        </Link>
      </header>
      <Suspense fallback={<DashboardLoading />}>
        <DashboardContent />
      </Suspense>
    </>
  );
}
