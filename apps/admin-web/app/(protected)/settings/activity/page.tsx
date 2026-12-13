import Link from "next/link";
import { redirect } from "next/navigation";
import type { AdminActivityListResponse } from "@wedding-invitation/api-client/src/index";
import { PageHeader } from "../../../../components/page-header";
import { SessionUnavailable } from "../../../../components/session-unavailable";
import { InvitationReadError } from "../../../../components/invitation-list";
import { Badge } from "../../../../components/ui/badge";
import { Button } from "../../../../components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "../../../../components/ui/empty";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../../../components/ui/table";
import { SESSION_ENDED_PATH } from "../../../../src/auth/auth-state";
import { accountHome } from "../../../../src/auth/navigation";
import { getServerSession } from "../../../../src/auth/server-session";
import { clientForRead } from "../../../../src/invitations/server-invitations";
import { logReadFailure } from "../../../../src/server-read-log";

export const metadata = { title: "Aktivitas" };

type Item = AdminActivityListResponse["items"][number];

const PAGE_SIZE = 50;

const actionLabels: Record<Item["action"], string> = {
  INVITATION_CREATED: "Membuat undangan",
  INVITATION_UPDATED: "Mengubah undangan",
  INVITATION_DELETED: "Menghapus undangan",
  INVITATION_ARCHIVED: "Mengarsipkan undangan",
  INVITATION_LINK_ROTATED: "Mengganti tautan undangan",
  INVITATION_EVENTS_REPLACED: "Mengubah acara undangan",
  INVITEE_CREATED: "Menambah tamu",
  INVITEE_UPDATED: "Mengubah tamu",
  INVITEE_DELETED: "Menghapus tamu",
  IMPORT_COMMITTED: "Mengimpor undangan",
  GUEST_MESSAGES_DELETED: "Menghapus ucapan",
};

const roleLabels: Record<Item["actorRole"], string> = {
  OWNER: "Pemilik",
  INVITATION_MANAGER: "Admin undangan",
  GUEST_MANAGER: "Pengelola tamu",
  CHECKIN_STAFF: "Penerima tamu",
};

const fieldLabels: Record<string, string> = {
  displayName: "nama undangan",
  greetingName: "sapaan",
  side: "pihak",
  notes: "catatan internal",
  allowPlusOne: "pendamping",
  maxAdditionalChildren: "anak tambahan",
  rsvpDeadlineAt: "batas waktu RSVP",
  fullName: "nama tamu",
  category: "kategori tamu",
  label: "label tamu",
};

const time = new Intl.DateTimeFormat("id-ID", {
  timeZone: "Asia/Jakarta",
  dateStyle: "medium",
  timeStyle: "short",
});

function isActivityList(value: unknown): value is AdminActivityListResponse {
  if (typeof value !== "object" || value === null) return false;
  const { items, page } = value as Record<string, unknown>;
  return (
    Array.isArray(items) &&
    items.every(
      (item) =>
        typeof item === "object" &&
        item !== null &&
        typeof item.id === "string" &&
        typeof item.occurredAt === "string" &&
        item.action in actionLabels &&
        item.actorRole in roleLabels &&
        typeof item.actor?.email === "string" &&
        Array.isArray(item.changedFields),
    ) &&
    typeof page === "object" &&
    page !== null &&
    typeof (page as Record<string, unknown>).totalPages === "number"
  );
}

async function readActivity(page: number) {
  try {
    const { data, response } = await (
      await clientForRead()
    ).GET("/api/admin/activity", {
      params: { query: { page, pageSize: PAGE_SIZE } },
    });
    if (response.status === 401) return { kind: "unauthenticated" } as const;
    if (response.status === 403) return { kind: "forbidden" } as const;
    if (response.ok && isActivityList(data))
      return { kind: "ready", data } as const;
  } catch (error) {
    logReadFailure("activity", error);
  }
  return { kind: "unavailable" } as const;
}

/** Only safe IDs and counts: the API never returns names, filenames, or links. */
function Target({ item }: { item: Item }) {
  if (item.importBatch) {
    const batch = item.importBatch;
    return (
      <>
        <span className="block font-mono text-xs">{batch.id}</span>
        <span className="block text-xs text-muted-foreground">
          {batch.rowCount} baris · {batch.createdInvitationCount} undangan ·{" "}
          {batch.createdInviteeCount} tamu · {batch.warningCount} peringatan
        </span>
      </>
    );
  }
  if (!item.invitationId) return null;
  return item.action === "INVITATION_DELETED" ? (
    <span className="font-mono text-xs">{item.invitationId}</span>
  ) : (
    <Link
      className="font-mono text-xs underline underline-offset-4"
      href={`/invitations/${item.invitationId}`}
      prefetch={false}
    >
      {item.invitationId}
    </Link>
  );
}

export default async function ActivityPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  const { page: rawPage } = await searchParams;
  const page =
    typeof rawPage === "string" && /^[1-9]\d{0,5}$/.test(rawPage)
      ? Number(rawPage)
      : 1;
  const session = await getServerSession();
  if (session.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (session.kind !== "authenticated")
    return <SessionUnavailable forbidden={session.kind === "forbidden"} />;
  if (session.auth.user.mustChangePassword) redirect("/account/password");
  if (session.auth.user.role !== "OWNER")
    redirect(accountHome(session.auth.user.role));
  const result = await readActivity(page);
  if (result.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  return (
    <>
      <PageHeader
        title="Aktivitas"
        description="Perubahan undangan dan impor yang berhasil, terbaru dahulu. Waktu dalam WIB."
      />
      {result.kind !== "ready" ? (
        <InvitationReadError
          forbidden={result.kind === "forbidden"}
          href={`/settings/activity?page=${page}`}
        />
      ) : !result.data.items.length ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>
              <h2>Belum ada aktivitas</h2>
            </EmptyTitle>
            <EmptyDescription>
              Perubahan undangan dan impor akan tercatat di sini.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <section aria-label="Riwayat aktivitas" className="flex flex-col gap-3">
          <Table
            containerClassName="rounded-lg border"
            containerProps={{
              role: "region",
              "aria-label": "Tabel aktivitas",
              tabIndex: 0,
            }}
            role="table"
          >
            <TableCaption className="sr-only">
              Waktu, pelaku, tindakan, dan target setiap perubahan
            </TableCaption>
            <TableHeader role="rowgroup">
              <TableRow role="row" className="hover:bg-transparent">
                <TableHead scope="col" role="columnheader">
                  Waktu
                </TableHead>
                <TableHead scope="col" role="columnheader">
                  Pelaku
                </TableHead>
                <TableHead scope="col" role="columnheader">
                  Tindakan
                </TableHead>
                <TableHead scope="col" role="columnheader">
                  Target
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody role="rowgroup">
              {result.data.items.map((item) => (
                <TableRow key={item.id} role="row">
                  <TableCell role="cell" className="whitespace-nowrap">
                    <time dateTime={item.occurredAt}>
                      {time.format(new Date(item.occurredAt))}
                    </time>
                  </TableCell>
                  <TableCell role="cell">
                    <span className="block wrap-anywhere">
                      {item.actor.email}
                    </span>
                    <Badge variant="outline">
                      {roleLabels[item.actorRole]}
                    </Badge>
                  </TableCell>
                  <TableCell role="cell">
                    {item.action === "GUEST_MESSAGES_DELETED"
                      ? `Menghapus ${item.deletedCount} ucapan`
                      : actionLabels[item.action]}
                    {item.changedFields.length > 0 && (
                      <span className="block text-xs text-muted-foreground">
                        {item.changedFields
                          .map((field) => fieldLabels[field] ?? field)
                          .join(", ")}
                      </span>
                    )}
                  </TableCell>
                  <TableCell role="cell">
                    <Target item={item} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <nav
            aria-label="Navigasi halaman aktivitas"
            className="flex items-center justify-between gap-3"
          >
            <p className="text-sm text-muted-foreground tabular-nums">
              Halaman {result.data.page.number} dari{" "}
              {result.data.page.totalPages}
            </p>
            <div className="flex gap-2">
              {page > 1 && (
                <Button asChild variant="secondary">
                  <Link
                    href={`/settings/activity?page=${page - 1}`}
                    prefetch={false}
                  >
                    Sebelumnya
                  </Link>
                </Button>
              )}
              {page < result.data.page.totalPages && (
                <Button asChild variant="secondary">
                  <Link
                    href={`/settings/activity?page=${page + 1}`}
                    prefetch={false}
                  >
                    Berikutnya
                  </Link>
                </Button>
              )}
            </div>
          </nav>
        </section>
      )}
    </>
  );
}
