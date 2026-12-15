import { redirect } from "next/navigation";
import { getServerSession } from "../../../../src/auth/server-session";
import { isAdminRole, isOwner } from "../../../../src/auth/roles";
import { accountHome } from "../../../../src/auth/navigation";
import { SESSION_ENDED_PATH } from "../../../../src/auth/auth-state";
import { SessionUnavailable } from "../../../../components/session-unavailable";
import { StaffManagement } from "../../../../components/staff-management";
import { getStaffInitial } from "../../../../src/staff/server-staff";
import type { StaffFilters } from "../../../../src/staff/client";
import { started } from "../../../../src/started";
export const metadata = { title: "Staf" };

export default async function StaffPage({
  searchParams,
}: {
  searchParams: Promise<{
    status?: string | string[];
    role?: string | string[];
  }>;
}) {
  const { status, role } = await searchParams;
  // Unknown values fall back to "all", like a cleared filter.
  const filters: StaffFilters = {
    ...(status === "ACTIVE" || status === "DISABLED" ? { status } : {}),
    ...(isAdminRole(role) ? { role } : {}),
  };
  const initial = started(getStaffInitial(filters));
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  if (session.auth.user.mustChangePassword) redirect("/account/password");
  if (!isOwner(session.auth.user.roles))
    redirect(accountHome(session.auth.user.roles));
  return (
    <StaffManagement
      csrfToken={session.auth.csrfToken}
      initial={await initial}
      initialFilters={filters}
      viewer={{
        id: session.auth.user.id,
        isPrimaryOwner: session.auth.user.isPrimaryOwner,
      }}
    />
  );
}
