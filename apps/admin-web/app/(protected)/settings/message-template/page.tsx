import { redirect } from "next/navigation";
import { PageHeader } from "../../../../components/page-header";
import { getServerSession } from "../../../../src/auth/server-session";
import { accountHome } from "../../../../src/auth/navigation";
import { SESSION_ENDED_PATH } from "../../../../src/auth/auth-state";
import { SessionUnavailable } from "../../../../components/session-unavailable";
import { MessageTemplateSettings } from "../../../../components/message-template-settings";

export const metadata = { title: "Templat pesan" };

export default async function MessageTemplatePage() {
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
        title="Templat pesan"
        description="Satu pesan untuk semua undangan. Nama dan tautan terisi otomatis untuk tiap undangan."
      />
      <MessageTemplateSettings csrfToken={session.auth.csrfToken} />
    </>
  );
}
