import { SessionUnavailable } from "../../../../components/session-unavailable";
import { PageHeader } from "../../../../components/page-header";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getServerSession } from "../../../../src/auth/server-session";
import { isOwner, managesInvitations } from "../../../../src/auth/roles";
import { accountHome } from "../../../../src/auth/navigation";
import { SESSION_ENDED_PATH } from "../../../../src/auth/auth-state";
import {
  getEvents,
  getImportDeadlineHint,
  getMessageTemplateOptions,
} from "../../../../src/invitations/server-invitations";
import { GuestImport } from "../../../../components/guest-import";
import { InvitationReadError } from "../../../../components/invitation-list";
import { CardsSkeleton } from "../../../../components/skeletons";
import { started } from "../../../../src/started";
export const metadata = { title: "Impor Undangan" };

type ImportReads = Promise<
  [
    Awaited<ReturnType<typeof getEvents>>,
    Awaited<ReturnType<typeof getImportDeadlineHint>>,
  ]
>;

async function ImportContent({
  csrfToken,
  read,
  templates,
}: {
  csrfToken: string;
  read: ImportReads;
  templates?: ReturnType<typeof getMessageTemplateOptions>;
}) {
  const [events, deadlineHint] = await read;
  if (events.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (events.kind === "forbidden")
    return <InvitationReadError forbidden href="/invitations/import" />;
  return (
    <GuestImport
      csrfToken={csrfToken}
      deadlineHint={deadlineHint}
      owner={templates !== undefined}
      templates={await templates}
      sessionNames={
        events.kind === "ready"
          ? events.data.events
              .filter((e) => e.isActive)
              .map((e) => ({ name: e.name, slug: e.slug }))
          : []
      }
      eventSlugs={
        events.kind === "ready"
          ? events.data.events.filter((e) => e.isActive).map((e) => e.slug)
          : null
      }
    />
  );
}

export default async function ImportPage() {
  const read = started(Promise.all([getEvents(), getImportDeadlineHint()]));
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  if (!managesInvitations(session.auth.user.roles))
    redirect(accountHome(session.auth.user.roles));
  return (
    <>
      <PageHeader
        title="Impor Undangan"
        description="Siapkan daftar, periksa tamu dan acara setiap undangan, lalu buat undangannya."
      />
      <Suspense
        fallback={
          <CardsSkeleton label="Memuat impor undangan…" cards={[64, 34]} />
        }
      >
        <ImportContent
          csrfToken={session.auth.csrfToken}
          read={read}
          templates={
            isOwner(session.auth.user.roles)
              ? started(getMessageTemplateOptions())
              : undefined
          }
        />
      </Suspense>
    </>
  );
}
