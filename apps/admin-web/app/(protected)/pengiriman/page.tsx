import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { SessionUnavailable } from "../../../components/session-unavailable";
import { SessionEndedRedirect } from "../../../components/session-ended-redirect";
import { PageHeader } from "../../../components/page-header";
import { PageError, ReadError } from "../../../components/page-error";
import { ListSkeleton } from "../../../components/skeletons";
import { Button } from "../../../components/ui/button";
import { DistributionFilters } from "../../../components/distribution-filters";
import { TemplateOptionsUnavailable } from "../../../components/template-options-unavailable";
import {
  DistributionOverview,
  DistributionTable,
  SenderOverview,
} from "../../../components/distribution-list";
import { getServerSession } from "../../../src/auth/server-session";
import { isOwner, sendsInvitations } from "../../../src/auth/roles";
import { accountHome } from "../../../src/auth/navigation";
import { SESSION_ENDED_PATH } from "../../../src/auth/auth-state";
import { getMessageTemplateOptions } from "../../../src/invitations/server-invitations";
import {
  distributionHref,
  parseDistributionQuery,
  type DistributionQuery,
  type SearchParams,
} from "../../../src/distribution/query";
import {
  getDistributionList,
  getDistributionQueue,
  getDistributionSenders,
  getDistributionSummary,
} from "../../../src/distribution/server";
import { MANUAL_CONFIRMATION } from "../../../src/distribution/contract";
import { started } from "../../../src/started";

export const metadata = { title: "Pengiriman" };

export default async function DistributionPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  const { roles, id: selfId } = session.auth.user;
  if (!sendsInvitations(roles)) redirect(accountHome(roles));
  if (!isOwner(roles)) return <SenderPage />;

  const query = parseDistributionQuery(params);
  if (
    query &&
    typeof params.search === "string" &&
    params.search !== (query.search ?? "")
  )
    redirect(distributionHref(query, query.page));
  return (
    <>
      <PageHeader
        title="Pengiriman"
        description="Pilih pengirim untuk setiap undangan dan lihat status pengirimannya."
        actions={
          <Button asChild>
            <Link href="/pengiriman/antrean" prefetch={false}>
              Mulai kirim
            </Link>
          </Button>
        }
      />
      {!query ? (
        <PageError
          title="Pencarian atau filter tidak valid"
          link={{
            href: "/pengiriman",
            label: "Atur ulang pencarian dan filter",
          }}
        >
          Alamat ini memuat parameter yang tidak didukung.
        </PageError>
      ) : (
        <OwnerContent
          query={query}
          selfId={selfId}
          csrfToken={session.auth.csrfToken}
        />
      )}
    </>
  );
}

async function OwnerContent({
  query,
  selfId,
  csrfToken,
}: {
  query: DistributionQuery;
  selfId: string;
  csrfToken: string;
}) {
  const list = started(getDistributionList(query));
  const [summary, senders, templates] = await Promise.all([
    getDistributionSummary(),
    getDistributionSenders(),
    getMessageTemplateOptions(),
  ]);
  if (summary.kind === "unauthenticated" || senders.kind === "unauthenticated")
    redirect(SESSION_ENDED_PATH);
  const failed = [summary, senders].find((read) => read.kind !== "ready");
  if (failed || summary.kind !== "ready" || senders.kind !== "ready")
    return (
      <ReadError
        subject="pengiriman"
        forbidden={failed?.kind === "forbidden"}
        href={distributionHref(query, query.page)}
      />
    );
  const senderOptions = senders.data.items.map(({ id, email }) => ({
    id,
    email,
  }));
  return (
    <div className="flex flex-col gap-6">
      <DistributionOverview summary={summary.data} selfId={selfId} />
      <p className="text-sm text-muted-foreground">{MANUAL_CONFIRMATION}</p>
      <div className="flex flex-col gap-3">
        {templates.kind === "unavailable" && (
          <TemplateOptionsUnavailable>
            Filter template muncul setelah daftar dimuat.
          </TemplateOptionsUnavailable>
        )}
        <DistributionFilters
          query={query}
          senders={senderOptions
            .filter((s) => s.id !== selfId)
            .map((s) => [s.id, s.email])}
          templates={
            templates.kind === "loaded"
              ? templates.templates
                  .filter((t) => !t.archived)
                  .map((t) => [t.id, t.name])
              : null
          }
        />
        <Suspense
          fallback={<ListSkeleton label="Memuat pengiriman…" filters={false} />}
        >
          <Results
            read={list}
            query={query}
            senders={senderOptions}
            selfId={selfId}
            csrfToken={csrfToken}
          />
        </Suspense>
      </div>
    </div>
  );
}

async function Results({
  read,
  query,
  ...props
}: {
  read: ReturnType<typeof getDistributionList>;
  query: DistributionQuery;
  senders: { id: string; email: string }[];
  selfId: string;
  csrfToken: string;
}) {
  const list = await read;
  if (list.kind === "unauthenticated") return <SessionEndedRedirect />;
  if (list.kind !== "ready")
    return (
      <ReadError
        subject="pengiriman"
        forbidden={list.kind === "forbidden"}
        href={distributionHref(query, query.page)}
      />
    );
  return <DistributionTable data={list.data} query={query} {...props} />;
}

async function SenderPage() {
  const queue = await getDistributionQueue();
  if (queue.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  const ready = queue.kind === "ready" ? queue.data : null;
  const resume = ready?.items.some((item) => item.needsCheck);
  return (
    <>
      <PageHeader
        title="Pengiriman"
        description="Kirim undangan yang ditugaskan kepada Anda lewat WhatsApp Anda sendiri, satu per satu."
        actions={
          ready && ready.counts.pending > 0 ? (
            <Button asChild>
              <Link href="/pengiriman/antrean" prefetch={false}>
                {resume ? "Lanjutkan" : "Mulai kirim"}
              </Link>
            </Button>
          ) : undefined
        }
      />
      {ready ? (
        <div className="flex flex-col gap-4">
          <SenderOverview queue={ready} />
          <p className="text-sm text-muted-foreground">{MANUAL_CONFIRMATION}</p>
        </div>
      ) : (
        <ReadError
          subject="pengiriman"
          forbidden={queue.kind === "forbidden"}
          href="/pengiriman"
        />
      )}
    </>
  );
}
