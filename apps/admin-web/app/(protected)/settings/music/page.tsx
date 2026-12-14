import { redirect } from "next/navigation";
import { PageHeader } from "../../../../components/page-header";
import { getServerSession } from "../../../../src/auth/server-session";
import { accountHome } from "../../../../src/auth/navigation";
import { SESSION_ENDED_PATH } from "../../../../src/auth/auth-state";
import { SessionUnavailable } from "../../../../components/session-unavailable";
import { InvitationMusicSettings } from "../../../../components/invitation-music-settings";
import { getMusicInitial } from "../../../../src/music/server-music";
import { started } from "../../../../src/started";

export const metadata = { title: "Musik Undangan" };

export default async function InvitationMusicPage() {
  const initial = started(getMusicInitial());
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  if (session.auth.user.mustChangePassword) redirect("/account/password");
  if (session.auth.user.role !== "OWNER")
    redirect(accountHome(session.auth.user.role));
  if (session.auth.user.role !== "OWNER")
    return <SessionUnavailable forbidden />;
  return (
    <>
      <PageHeader
        title="Musik Undangan"
        description="Atur musik untuk semua undangan. Tamu dapat mematikannya setelah membuka amplop."
      />
      <InvitationMusicSettings
        csrfToken={session.auth.csrfToken}
        initial={await initial}
      />
    </>
  );
}
