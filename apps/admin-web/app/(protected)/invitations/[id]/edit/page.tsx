import { SessionUnavailable } from "../../../../../components/session-unavailable";
import { PageHeader } from "../../../../../components/page-header";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getServerSession } from "../../../../../src/auth/server-session";
import { isOwner, managesInvitations } from "../../../../../src/auth/roles";
import { accountHome } from "../../../../../src/auth/navigation";
import { SESSION_ENDED_PATH } from "../../../../../src/auth/auth-state";
import {
  getInvitationDetail,
  getMessageTemplateOptions,
} from "../../../../../src/invitations/server-invitations";
import { InvitationReadError } from "../../../../../components/invitation-list";
import { EditInvitationForm } from "../../../../../components/edit-invitation-form";
import { PageError } from "../../../../../components/page-error";
import { CardsSkeleton } from "../../../../../components/skeletons";
import { started } from "../../../../../src/started";
import { getGeneralDeadline } from "../../../../../src/invitations/general-deadline";
import { listReturnHref, withListReturn } from "../../../../../lib/list-return";

async function EditContent({
  csrfToken,
  id,
  back,
  read,
  templates,
  generalDeadline,
}: {
  csrfToken: string;
  id: string;
  back?: string;
  read: ReturnType<typeof getInvitationDetail>;
  templates?: ReturnType<typeof getMessageTemplateOptions>;
  generalDeadline?: ReturnType<typeof getGeneralDeadline>;
}) {
  const result = await read;
  if (result.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (result.kind === "not-found")
    return (
      <PageError
        title="Undangan tidak ditemukan"
        link={{ href: "/invitations", label: "Kembali ke daftar undangan" }}
      >
        Undangan ini mungkin sudah dihapus atau tautannya salah.
      </PageError>
    );
  if (result.kind !== "ready")
    return (
      <InvitationReadError
        forbidden={result.kind === "forbidden"}
        href={withListReturn(`/invitations/${id}/edit`, back)}
      />
    );
  if (result.data.invitation.status === "ARCHIVED")
    return (
      <PageError
        title="Undangan diarsipkan"
        link={{
          href: withListReturn(`/invitations/${id}`, back),
          label: "Kembali ke detail",
        }}
      >
        Undangan yang diarsipkan tidak dapat diubah.
      </PageError>
    );
  return (
    <EditInvitationForm
      key={result.data.invitation.id}
      csrfToken={csrfToken}
      invitation={result.data.invitation}
      back={back}
      templates={await templates}
      generalDeadline={await generalDeadline}
    />
  );
}

export const metadata = { title: "Ubah Undangan" };

export default async function EditInvitationPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, search] = await Promise.all([params, searchParams]);
  const read = started(getInvitationDetail(id));
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  if (!managesInvitations(session.auth.user.roles))
    redirect(accountHome(session.auth.user.roles));
  const owner = isOwner(session.auth.user.roles);
  return (
    <>
      <PageHeader title="Ubah Undangan" />
      <Suspense
        fallback={
          <CardsSkeleton label="Memuat formulir undangan…" cards={[96]} />
        }
      >
        <EditContent
          csrfToken={session.auth.csrfToken}
          id={id}
          back={listReturnHref(`/invitations/${id}/edit`, search)}
          read={read}
          templates={owner ? started(getMessageTemplateOptions()) : undefined}
          generalDeadline={owner ? started(getGeneralDeadline()) : undefined}
        />
      </Suspense>
    </>
  );
}
