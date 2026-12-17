import { SESSION_ENDED_PATH } from "../../../src/auth/auth-state";
import { isOwner, managesInvitations } from "../../../src/auth/roles";
import { accountHome } from "../../../src/auth/navigation";
import { PageHeader } from "../../../components/page-header";
import { SessionUnavailable } from "../../../components/session-unavailable";
import { Upload } from "lucide-react";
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
import { DropdownMenuItem } from "../../../components/ui/dropdown-menu";
import { PageError } from "../../../components/page-error";
import { SuccessToast } from "../../../components/success-toast";
import { InvitationListSkeleton } from "../../../components/skeletons";
import { getInvitations } from "../../../src/invitations/server-invitations";
import { started } from "../../../src/started";
export const metadata = { title: "Undangan" };

export default async function InvitationsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const query = parseInvitationQuery(params);
  const read = query && started(getInvitations(query));
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  if (!managesInvitations(session.auth.user.roles))
    redirect(accountHome(session.auth.user.roles));
  const owner = isOwner(session.auth.user.roles);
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
        // Phones skip the description so the first rows reach the first screen.
        description={
          <span className="max-sm:hidden">
            Kelola undangan dan bagikan tautannya ke tamu.
          </span>
        }
        actions={
          <>
            <Button asChild>
              <Link href="/invitations/new" prefetch={false}>
                Buat undangan
              </Link>
            </Button>
            {owner ? (
              <InvitationMessagesDownload
                side={query?.side}
                inviter={query?.inviter}
                messageTemplate={query?.messageTemplate}
              >
                <DropdownMenuItem asChild>
                  <Link href="/invitations/import" prefetch={false}>
                    <Upload aria-hidden="true" />
                    Impor undangan
                  </Link>
                </DropdownMenuItem>
              </InvitationMessagesDownload>
            ) : (
              <Button asChild variant="secondary">
                <Link href="/invitations/import" prefetch={false}>
                  Impor undangan
                </Link>
              </Button>
            )}
          </>
        }
      />
      {!query ? (
        <PageError
          title="Pencarian atau filter tidak valid"
          link={{
            href: "/invitations",
            label: "Atur ulang pencarian dan filter",
          }}
        >
          Alamat ini memuat parameter yang tidak didukung.
        </PageError>
      ) : (
        <>
          {params.created === "1" && (
            <SuccessToast message="Undangan dibuat." />
          )}
          {params.deleted === "1" && (
            <SuccessToast message="Undangan dihapus." />
          )}
          {/* Unkeyed: a filter change keeps the toolbar mounted (focus, typed search) and the old list,
              dimmed, until the new one lands. */}
          <Suspense fallback={<InvitationListSkeleton />}>
            <InvitationResults
              query={query}
              owner={owner}
              csrfToken={session.auth.csrfToken}
              read={read!}
            />
          </Suspense>
        </>
      )}
    </>
  );
}
