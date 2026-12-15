import { redirect } from "next/navigation";
import { PageHeader } from "../../../components/page-header";
import { SESSION_ENDED_PATH } from "../../../src/auth/auth-state";
import { isOwner } from "../../../src/auth/roles";
import { SessionUnavailable } from "../../../components/session-unavailable";
import { Suspense } from "react";
import { getServerSession } from "../../../src/auth/server-session";
import { accountHome } from "../../../src/auth/navigation";
import {
  parseMessageQuery,
  type SearchParams,
} from "../../../src/messages/query";
import { MessageFilters } from "../../../components/message-filters";
import { MessageResults } from "../../../components/message-list";
import { PageError } from "../../../components/page-error";
import { SuccessToast } from "../../../components/success-toast";
import { ListSkeleton } from "../../../components/skeletons";
import { getGuestMessages } from "../../../src/messages/server-messages";
import { started } from "../../../src/started";

export const metadata = { title: "Ucapan" };

export default async function MessagesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const query = parseMessageQuery(params);
  const read = query && started(getGuestMessages(query));
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  if (!isOwner(session.auth.user.roles))
    redirect(accountHome(session.auth.user.roles));
  return (
    <>
      <PageHeader
        title="Ucapan"
        description="Tinjau ucapan dari tamu dan atur visibilitasnya."
      />
      {params.deleted === "1" && <SuccessToast message="Ucapan dihapus." />}
      {!query ? (
        <PageError
          title="Filter ucapan tidak valid"
          link={{ href: "/messages", label: "Atur ulang filter ucapan" }}
        >
          Alamat ini memuat parameter yang tidak didukung.
        </PageError>
      ) : (
        <>
          <MessageFilters query={query} />
          {/* Unkeyed: filter changes keep the old list (dimmed) instead of a skeleton. */}
          <Suspense
            fallback={<ListSkeleton label="Memuat ucapan…" filters={false} />}
          >
            <MessageResults
              csrfToken={session.auth.csrfToken}
              query={query}
              read={read!}
            />
          </Suspense>
        </>
      )}
    </>
  );
}
