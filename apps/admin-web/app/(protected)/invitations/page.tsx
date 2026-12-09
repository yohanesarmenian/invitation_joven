import { SESSION_ENDED_PATH } from "../../../src/auth/auth-state";
import { PageHeader } from "../../../components/page-header";
import { SessionUnavailable } from "../../../components/session-unavailable";
import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getServerSession } from "../../../src/auth/server-session";
import {
  parseInvitationQuery,
  queryString,
  type SearchParams,
} from "../../../src/invitations/query";
import { InvitationResults } from "../../../components/invitation-list";
import { InvitationMessagesDownload } from "../../../components/invitation-messages-download";
import { Button } from "../../../components/ui/button";
import { Alert } from "../../../components/ui/alert";
import { SuccessToast } from "../../../components/success-toast";
export const metadata = { title: "Undangan" };

export default async function InvitationsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  const params = await searchParams;
  const query = parseInvitationQuery(params);
  if (
    query &&
    typeof params.search === "string" &&
    params.search !== (query.search ?? "")
  )
    redirect(`/invitations?${queryString(query)}`);
  return (
    <>
      <PageHeader
        title="Undangan"
        actions={
          <>
            <InvitationMessagesDownload />
            <Button asChild variant="secondary">
              <Link href="/invitations/import" prefetch={false}>
                Impor undangan
              </Link>
            </Button>
            <Button asChild>
              <Link href="/invitations/new" prefetch={false}>
                Buat undangan
              </Link>
            </Button>
          </>
        }
      />
      {!query ? (
        <Alert variant="error" className="flex flex-col items-start gap-2">
          <h2 className="text-lg font-semibold">
            Pencarian atau filter tidak valid
          </h2>
          <p>Alamat ini memuat parameter yang tidak didukung.</p>
          <Link href="/invitations" prefetch={false}>
            Atur ulang pencarian dan filter
          </Link>
        </Alert>
      ) : (
        <>
          {params.created === "1" && (
            <SuccessToast message="Undangan dibuat." />
          )}
          {params.deleted === "1" && (
            <SuccessToast message="Undangan dihapus." />
          )}
          <Suspense
            key={"results-" + queryString(query)}
            fallback={<p role="status">Memuat undangan…</p>}
          >
            <InvitationResults query={query} />
          </Suspense>
        </>
      )}
    </>
  );
}
