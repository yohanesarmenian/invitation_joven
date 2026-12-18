import Link from "next/link";
import { SessionGuard } from "../../../components/session-guard";
import { LogoutButton } from "../../../components/logout-button";
import { accountHome } from "../../../src/auth/navigation";
import { redirect } from "next/navigation";
import { PasswordChangeForm } from "../../../components/password-change-form";
import { SessionUnavailable } from "../../../components/session-unavailable";
import { SESSION_ENDED_PATH } from "../../../src/auth/auth-state";
import { getServerSession } from "../../../src/auth/server-session";
import { StandalonePage } from "../../../components/standalone-page";
import { Button } from "../../../components/ui/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "../../../components/ui/card";

export const metadata = { title: "Ubah Kata Sandi" };

export default async function PasswordPage() {
  const session = await getServerSession();

  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;

  return (
    <StandalonePage>
      <Card aria-labelledby="password-title" className="flex flex-col gap-6">
        <CardHeader>
          <CardTitle asChild>
            <h1 id="password-title" className="text-xl">
              Ubah Kata Sandi
            </h1>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <PasswordChangeForm auth={session.auth} />
        </CardContent>
        <CardFooter>
          {session.auth.user.mustChangePassword ? (
            <LogoutButton csrfToken={session.auth.csrfToken} />
          ) : (
            <Button asChild variant="ghost">
              <Link href={accountHome(session.auth.user.roles)}>Batal</Link>
            </Button>
          )}
        </CardFooter>
      </Card>
      <SessionGuard auth={session.auth} />
    </StandalonePage>
  );
}
