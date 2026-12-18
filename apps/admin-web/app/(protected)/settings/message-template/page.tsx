import { redirect } from "next/navigation";
import { PageHeader } from "../../../../components/page-header";
import { getServerSession } from "../../../../src/auth/server-session";
import { isOwner } from "../../../../src/auth/roles";
import { accountHome } from "../../../../src/auth/navigation";
import { SESSION_ENDED_PATH } from "../../../../src/auth/auth-state";
import { SessionUnavailable } from "../../../../components/session-unavailable";
import Link from "next/link";
import { MessageTemplateSettings } from "../../../../components/message-template-settings";
import { MessageTemplateLibrary } from "../../../../components/message-template-library";
import { Button } from "../../../../components/ui/button";

export const metadata = { title: "Template Pesan" };

export default async function MessageTemplatePage({
  searchParams,
}: {
  searchParams: Promise<{
    status?: string | string[];
    saved?: string | string[];
  }>;
}) {
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  if (session.auth.user.mustChangePassword) redirect("/account/password");
  if (!isOwner(session.auth.user.roles))
    redirect(accountHome(session.auth.user.roles));
  const { status, saved } = await searchParams;
  return (
    <>
      <PageHeader
        title="Template Pesan"
        description={
          <>
            Buat template pesan untuk tiap kelompok tamu. Undangan tanpa
            template memakai{" "}
            <a href="#templat-umum" className="underline underline-offset-4">
              pesan umum
            </a>
            . Nama tamu dan tautan undangan terisi otomatis.
          </>
        }
        actions={
          <Button asChild>
            <Link href="/settings/message-template/new">Buat template</Link>
          </Button>
        }
      />
      <MessageTemplateLibrary
        csrfToken={session.auth.csrfToken}
        initialStatus={status === "archived" ? "archived" : "active"}
        saved={typeof saved === "string" ? saved : undefined}
      />
      <section id="templat-umum" className="mt-6 scroll-mt-20">
        <MessageTemplateSettings csrfToken={session.auth.csrfToken} />
      </section>
    </>
  );
}
