import { redirect } from "next/navigation";
import { PageHeader } from "../../../../components/page-header";
import { getServerSession } from "../../../../src/auth/server-session";
import { SESSION_ENDED_PATH } from "../../../../src/auth/auth-state";
import { SessionUnavailable } from "../../../../components/session-unavailable";
import { StaffManagement } from "../../../../components/staff-management";
import { getStaffInitial } from "../../../../src/staff/server-staff";
import { started } from "../../../../src/started";
export const metadata = { title: "Staf" };

export default async function StaffPage() {
  const initial = started(getStaffInitial());
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  if (session.auth.user.mustChangePassword) redirect("/account/password");
  if (session.auth.user.role !== "OWNER") redirect("/checkin");
  return (
    <>
      <PageHeader
        title="Staf"
        description="Kedua peran staf dapat masuk dan mengubah kata sandi sendiri. Check-in digital ditutup, jadi tamu menandatangani buku tamu fisik."
      />
      <StaffManagement
        csrfToken={session.auth.csrfToken}
        initial={await initial}
      />
    </>
  );
}
