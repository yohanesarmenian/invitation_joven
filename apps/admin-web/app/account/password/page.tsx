import Link from "next/link";
import { LogoutButton } from "../../../components/logout-button";
import { accountHome } from "../../../src/auth/navigation";
import { redirect } from "next/navigation";
import { PasswordChangeForm } from "../../../components/password-change-form";
import { SessionUnavailable } from "../../../components/session-unavailable";
import { SESSION_ENDED_PATH } from "../../../src/auth/auth-state";
import { getServerSession } from "../../../src/auth/server-session";

export const metadata = { title: "Change password" };

export default async function PasswordPage() {
  const session = await getServerSession();

  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;

  return (
    <main className="login-page">
      <section className="panel login-card" aria-labelledby="password-title">
        <p className="eyebrow">Account security</p>
        <h1 id="password-title">Change password</h1>
        <PasswordChangeForm auth={session.auth} />
        {session.auth.user.mustChangePassword ? (
          <LogoutButton csrfToken={session.auth.csrfToken} />
        ) : (
          <Link
            className="account-return"
            href={accountHome(session.auth.user.role)}
          >
            Back to workspace
          </Link>
        )}
      </section>
    </main>
  );
}
