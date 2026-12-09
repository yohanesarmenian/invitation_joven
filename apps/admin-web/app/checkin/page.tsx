import { redirect } from "next/navigation";
import { LogoutButton } from "../../components/logout-button";
import { SessionUnavailable } from "../../components/session-unavailable";
import { SESSION_ENDED_PATH } from "../../src/auth/auth-state";
import { getServerSession } from "../../src/auth/server-session";
import Link from "next/link";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "../../components/ui/empty";

export const metadata = { title: "Pencatatan kehadiran digital" };

export default async function CheckinPage() {
  const session = await getServerSession();

  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  if (session.auth.user.mustChangePassword) redirect("/account/password");
  if (session.auth.user.role === "OWNER") redirect("/");

  return (
    <main className="flex min-h-svh items-center justify-center bg-muted p-4">
      <Empty className="max-w-md flex-none border bg-background">
        <EmptyHeader>
          <EmptyTitle>
            <h1 className="text-lg font-semibold">
              Pencatatan kehadiran digital ditutup
            </h1>
          </EmptyTitle>
          <EmptyDescription>
            Tamu menunjukkan undangan dan menandatangani buku tamu fisik.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <nav
            className="flex w-full min-w-0 flex-col items-center gap-2"
            aria-label="Akun petugas"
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
    </main>
  );
}
