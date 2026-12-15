import { SessionUnavailable } from "../../../../components/session-unavailable";
import { PageHeader } from "../../../../components/page-header";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getServerSession } from "../../../../src/auth/server-session";
import { isOwner, managesInvitations } from "../../../../src/auth/roles";
import { accountHome } from "../../../../src/auth/navigation";
import {
  getEvents,
  getMessageTemplateOptions,
} from "../../../../src/invitations/server-invitations";
import { SESSION_ENDED_PATH } from "../../../../src/auth/auth-state";
import { InvitationReadError } from "../../../../components/invitation-list";
import { CreateInvitationForm } from "../../../../components/create-invitation-form";
import { CardsSkeleton } from "../../../../components/skeletons";
import { started } from "../../../../src/started";
async function CreateContent({
  csrfToken,
  read,
  templates,
}: {
  csrfToken: string;
  read: ReturnType<typeof getEvents>;
  templates?: ReturnType<typeof getMessageTemplateOptions>;
}) {
  const result = await read;
  if (result.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (result.kind !== "ready")
    return (
      <InvitationReadError
        forbidden={result.kind === "forbidden"}
        href="/invitations/new"
      />
    );
  return (
    <CreateInvitationForm
      events={result.data.events}
      csrfToken={csrfToken}
      templates={await templates}
    />
  );
}
export const metadata = { title: "Buat Undangan" };

export default async function NewInvitationPage() {
  const read = started(getEvents());
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  if (!managesInvitations(session.auth.user.roles))
    redirect(accountHome(session.auth.user.roles));
  return (
    <>
      <PageHeader
        title="Buat Undangan"
        description="Tambahkan tamu, periksa detailnya, lalu bagikan tautan undangan."
      />
      <Suspense
        fallback={
          <CardsSkeleton label="Memuat acara pernikahan…" cards={[96]} />
        }
      >
        <CreateContent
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
