import { redirect } from "next/navigation";
import { LogoutButton } from "../../components/logout-button";
import { SessionUnavailable } from "../../components/session-unavailable";
import { SESSION_ENDED_PATH } from "../../src/auth/auth-state";
import { getServerSession } from "../../src/auth/server-session";
import { accountHome } from "../../src/auth/navigation";
import { accessArea } from "../../src/auth/roles";
import Link from "next/link";
import { Button } from "../../components/ui/button";
import { StandalonePage } from "../../components/standalone-page";
import { SessionGuard } from "../../components/session-guard";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../../components/ui/card";

export const metadata = { title: "Belum Punya Akses" };

export default async function CheckinPage() {
  const session = await getServerSession();

  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  if (session.auth.user.mustChangePassword) redirect("/account/password");
  // Accounts with no admin area (retired roles only) wait here.
  const { roles } = session.auth.user;
  if (accessArea(roles) !== "none") redirect(accountHome(roles));

  return (
    <StandalonePage>
      {/* The same solid card as the password page: this is a page, not an empty state. */}
      <Card className="flex flex-col gap-6">
        <CardHeader>
          <CardTitle asChild>
            <h1 className="text-xl">Belum Punya Akses</h1>
          </CardTitle>
          <CardDescription>
            Akun ini belum punya akses ke halaman admin. Minta akses kepada
            pemilik undangan.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <nav className="flex min-w-0 flex-col gap-3" aria-label="Akun staf">
            <p className="max-w-full text-sm text-muted-foreground wrap-anywhere">
              Masuk sebagai{" "}
              <span className="font-medium text-foreground">
                {session.auth.user.email}
              </span>
            </p>
            <div className="flex flex-wrap items-start gap-2">
              <Button asChild variant="secondary">
                <Link href="/account/password" prefetch={false}>
                  Ubah kata sandi
                </Link>
              </Button>
              <LogoutButton csrfToken={session.auth.csrfToken} />
            </div>
          </nav>
        </CardContent>
      </Card>
      <SessionGuard auth={session.auth} />
    </StandalonePage>
  );
}
