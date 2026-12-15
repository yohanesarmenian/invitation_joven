import { redirect } from "next/navigation";
import { PageHeader } from "../../../../../components/page-header";
import { getServerSession } from "../../../../../src/auth/server-session";
import { isOwner } from "../../../../../src/auth/roles";
import { accountHome } from "../../../../../src/auth/navigation";
import { SESSION_ENDED_PATH } from "../../../../../src/auth/auth-state";
import { SessionUnavailable } from "../../../../../components/session-unavailable";
import { MessageTemplateEditor } from "../../../../../components/message-template-editor";

export const metadata = { title: "Ubah Templat Pesan" };

export default async function EditMessageTemplatePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  if (session.auth.user.mustChangePassword) redirect("/account/password");
  if (!isOwner(session.auth.user.roles))
    redirect(accountHome(session.auth.user.roles));
  const { id } = await params;
  return (
    <>
      <PageHeader
        title="Ubah Templat Pesan"
        description="Perubahan berlaku untuk semua undangan yang memakai templat ini."
      />
      <MessageTemplateEditor csrfToken={session.auth.csrfToken} id={id} />
    </>
  );
}
