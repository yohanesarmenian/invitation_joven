import { redirect } from "next/navigation";
import { LogoutButton } from "../../components/logout-button";
import { SessionUnavailable } from "../../components/session-unavailable";
import { SESSION_ENDED_PATH } from "../../src/auth/auth-state";
import { getServerSession } from "../../src/auth/server-session";
import { accountHome } from "../../src/auth/navigation";
import { accessArea } from "../../src/auth/roles";
import Link from "next/link";
import { Button } from "../../components/ui/button";
import { SessionGuard } from "../../components/session-guard";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../../components/ui/card";

export const metadata = { title: "Akses Belum Aktif" };

export default async function CheckinPage() {
  const session = await getServerSession();

  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  if (session.auth.user.mustChangePassword) redirect("/account/password");
  // Accounts with no admin area yet (sender-only, retired roles) wait here.
  const { roles } = session.auth.user;
  if (accessArea(roles) !== "none") redirect(accountHome(roles));

  return (
    <main className="flex min-h-svh items-center justify-center bg-muted p-4">
      {/* The same solid card shell as the password page: this is a page, not an empty state. */}
      <Card className="flex w-full max-w-md flex-col gap-6">
        <CardHeader>
          <CardTitle asChild>
            <h1 className="text-2xl">Akses Belum Aktif</h1>
          </CardTitle>
          <CardDescription>
            Akun ini belum memiliki akses ke dashboard. Hubungi pemilik undangan
            bila Anda memerlukan akses.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <nav className="flex min-w-0 flex-col gap-3" aria-label="Akun staf">
            <p className="max-w-full text-sm wrap-anywhere">
              {session.auth.user.email}
            </p>
            <div className="flex flex-wrap items-start gap-2">
              <Button asChild variant="secondary">
                <Link href="/account/password" prefetch={false}>
                  Ubah Kata Sandi
                </Link>
              </Button>
              <LogoutButton csrfToken={session.auth.csrfToken} />
            </div>
          </nav>
        </CardContent>
      </Card>
      <SessionGuard auth={session.auth} />
    </main>
  );
}
