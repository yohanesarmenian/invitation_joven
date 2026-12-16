import { redirect } from "next/navigation";
import { PageHeader } from "../../../../../components/page-header";
import { getServerSession } from "../../../../../src/auth/server-session";
import { isOwner } from "../../../../../src/auth/roles";
import { accountHome } from "../../../../../src/auth/navigation";
import { SESSION_ENDED_PATH } from "../../../../../src/auth/auth-state";
import { SessionUnavailable } from "../../../../../components/session-unavailable";
import { MessageTemplateEditor } from "../../../../../components/message-template-editor";

export const metadata = { title: "Buat Template Pesan" };

export default async function NewMessageTemplatePage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string | string[] }>;
}) {
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  if (session.auth.user.mustChangePassword) redirect("/account/password");
  if (!isOwner(session.auth.user.roles))
    redirect(accountHome(session.auth.user.roles));
  const { from } = await searchParams;
  return (
    <>
      <PageHeader
        title={from ? "Duplikat Template Pesan" : "Buat Template Pesan"}
        description="Nama dan tautan terisi otomatis untuk tiap undangan yang memakai template ini."
      />
      <MessageTemplateEditor
        csrfToken={session.auth.csrfToken}
        from={typeof from === "string" ? from : undefined}
      />
    </>
  );
}
