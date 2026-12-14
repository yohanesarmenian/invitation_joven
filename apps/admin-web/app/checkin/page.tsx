import { redirect } from "next/navigation";
import { LogoutButton } from "../../components/logout-button";
import { SessionUnavailable } from "../../components/session-unavailable";
import { SESSION_ENDED_PATH } from "../../src/auth/auth-state";
import { getServerSession } from "../../src/auth/server-session";
import { accountHome } from "../../src/auth/navigation";
import Link from "next/link";
import { SessionGuard } from "../../components/session-guard";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "../../components/ui/empty";

export const metadata = { title: "Buku tamu" };

export default async function CheckinPage() {
  const session = await getServerSession();

  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  if (session.auth.user.mustChangePassword) redirect("/account/password");
  const { role } = session.auth.user;
  if (role === "OWNER" || role === "INVITATION_MANAGER")
    redirect(accountHome(role));

  return (
    <main className="flex min-h-svh items-center justify-center bg-muted p-4">
      <Empty className="max-w-md flex-none border bg-background">
        <EmptyHeader>
          <EmptyTitle>
            <h1 className="text-lg font-semibold">Gunakan buku tamu fisik</h1>
          </EmptyTitle>
          <EmptyDescription>
            Tamu menunjukkan undangan, lalu menandatangani buku tamu di lokasi.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <nav
            className="flex w-full min-w-0 flex-col items-center gap-2"
            aria-label="Akun staf"
          >
            <p className="max-w-full wrap-anywhere">
              {session.auth.user.email}
            </p>
            <Link
              className="underline-offset-4 hover:underline"
              href="/account/password"
              prefetch={false}
            >
              Ubah kata sandi
            </Link>
            <LogoutButton csrfToken={session.auth.csrfToken} />
          </nav>
        </EmptyContent>
      </Empty>
      <SessionGuard auth={session.auth} />
    </main>
  );
}
