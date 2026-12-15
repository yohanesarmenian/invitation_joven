import { redirect } from "next/navigation";
import { getServerSession } from "../../src/auth/server-session";
import { SESSION_ENDED_PATH } from "../../src/auth/auth-state";
import { AdminShell } from "../../components/admin-shell";
import { SessionUnavailable } from "../../components/session-unavailable";
import { accountHome } from "../../src/auth/navigation";
import { accessArea } from "../../src/auth/roles";
import { Toaster } from "../../components/ui/sonner";
import { SessionGuard } from "../../components/session-guard";
export default async function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  if (session.auth.user.mustChangePassword) redirect("/account/password");
  const area = accessArea(session.auth.user.roles);
  if (area === "none") redirect(accountHome(session.auth.user.roles));
  return (
    <>
      <AdminShell
        email={session.auth.user.email}
        area={area}
        csrfToken={session.auth.csrfToken}
      >
        {children}
        <SessionGuard auth={session.auth} />
      </AdminShell>
      <Toaster position="top-center" richColors={false} />
    </>
  );
}
