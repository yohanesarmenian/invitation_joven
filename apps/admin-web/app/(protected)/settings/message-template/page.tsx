import { redirect } from "next/navigation";
import { PageHeader } from "../../../../components/page-header";
import { getServerSession } from "../../../../src/auth/server-session";
import { accountHome } from "../../../../src/auth/navigation";
import { SESSION_ENDED_PATH } from "../../../../src/auth/auth-state";
import { SessionUnavailable } from "../../../../components/session-unavailable";
import Link from "next/link";
import { MessageTemplateSettings } from "../../../../components/message-template-settings";
import { MessageTemplateLibrary } from "../../../../components/message-template-library";
import { Button } from "../../../../components/ui/button";

export const metadata = { title: "Templat Pesan" };

export default async function MessageTemplatePage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string | string[] }>;
}) {
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  if (session.auth.user.mustChangePassword) redirect("/account/password");
  if (session.auth.user.role !== "OWNER")
    redirect(accountHome(session.auth.user.role));
  if (session.auth.user.role !== "OWNER")
    return <SessionUnavailable forbidden />;
  const { status } = await searchParams;
  return (
    <>
      <PageHeader
        title="Templat Pesan"
        description={
          <>
            Templat bernama untuk tiap kelompok tamu. Undangan tanpa templat
            memakai{" "}
            <a href="#templat-umum" className="underline underline-offset-4">
              Templat umum
            </a>
            . Nama dan tautan terisi otomatis.
          </>
        }
        actions={
          <Button asChild>
            <Link href="/settings/message-template/new">Buat templat</Link>
          </Button>
        }
      />
      <MessageTemplateLibrary
        csrfToken={session.auth.csrfToken}
        initialStatus={status === "archived" ? "archived" : "active"}
      />
      <section id="templat-umum" className="mt-6 scroll-mt-20">
        <MessageTemplateSettings csrfToken={session.auth.csrfToken} />
      </section>
    </>
  );
}
