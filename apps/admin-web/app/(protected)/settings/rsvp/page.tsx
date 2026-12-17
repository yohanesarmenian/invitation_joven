import { redirect } from "next/navigation";
import { PageHeader } from "../../../../components/page-header";
import { getServerSession } from "../../../../src/auth/server-session";
import { isOwner } from "../../../../src/auth/roles";
import { accountHome } from "../../../../src/auth/navigation";
import { SESSION_ENDED_PATH } from "../../../../src/auth/auth-state";
import { SessionUnavailable } from "../../../../components/session-unavailable";
import { RsvpPolicySettings } from "../../../../components/rsvp-policy-settings";
import { getRsvpPolicyInitial } from "../../../../src/reports/server-reports";
import { started } from "../../../../src/started";

export const metadata = { title: "Aturan RSVP" };

export default async function RsvpPolicyPage() {
  const initial = started(getRsvpPolicyInitial());
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  if (session.auth.user.mustChangePassword) redirect("/account/password");
  if (!isOwner(session.auth.user.roles))
    redirect(accountHome(session.auth.user.roles));
  return (
    <>
      <PageHeader
        title="Aturan RSVP"
        description="Batas waktu umum, izin ubah jawaban, dan kontak untuk semua undangan."
      />
      <RsvpPolicySettings
        csrfToken={session.auth.csrfToken}
        initial={await initial}
      />
    </>
  );
}
