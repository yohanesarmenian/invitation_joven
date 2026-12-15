import { redirect } from "next/navigation";
import { SessionUnavailable } from "../../../../components/session-unavailable";
import { PageHeader } from "../../../../components/page-header";
import { ReadError } from "../../../../components/page-error";
import { DistributionQueue } from "../../../../components/distribution-queue";
import { getServerSession } from "../../../../src/auth/server-session";
import { sendsInvitations } from "../../../../src/auth/roles";
import { accountHome } from "../../../../src/auth/navigation";
import { SESSION_ENDED_PATH } from "../../../../src/auth/auth-state";
import { getDistributionQueue } from "../../../../src/distribution/server";

export const metadata = { title: "Antrean Pengiriman" };

export default async function DistributionQueuePage() {
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  const { roles, id } = session.auth.user;
  if (!sendsInvitations(roles)) redirect(accountHome(roles));
  const queue = await getDistributionQueue();
  if (queue.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  return (
    <>
      <PageHeader
        title="Antrean Pengiriman"
        description="Buka pesan di WhatsApp Anda, tekan Kirim di sana, lalu tandai hasilnya di sini."
      />
      {queue.kind === "ready" ? (
        <DistributionQueue
          initial={queue.data}
          csrfToken={session.auth.csrfToken}
          userId={id}
        />
      ) : (
        <ReadError
          subject="antrean"
          forbidden={queue.kind === "forbidden"}
          href="/pengiriman/antrean"
        />
      )}
    </>
  );
}
