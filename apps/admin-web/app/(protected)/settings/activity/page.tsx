import { formatWib } from "../../../../src/forms/wib-date-time";
import type { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { AdminActivityListResponse } from "@wedding-invitation/api-client/src/index";
import { PageHeader } from "../../../../components/page-header";
import { SessionUnavailable } from "../../../../components/session-unavailable";
import { ListFooter } from "../../../../components/list-footer";
import { ReadError } from "../../../../components/page-error";
import { ChevronDownIcon } from "lucide-react";
import { Badge } from "../../../../components/ui/badge";
import { Button } from "../../../../components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../../../../components/ui/collapsible";
import { InfoTip } from "../../../../components/info-tip";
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
import { isAdminRole, isOwner, roleLabels } from "../../../../src/auth/roles";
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
  MESSAGE_TEMPLATE_CREATED: "Membuat template pesan",
  MESSAGE_TEMPLATE_UPDATED: "Mengubah template pesan",
  MESSAGE_TEMPLATE_ARCHIVED: "Mengarsipkan template pesan",
  MESSAGE_TEMPLATE_RESTORED: "Memulihkan template pesan",
  MESSAGE_TEMPLATE_DELETED: "Menghapus template pesan",
  STAFF_CREATED: "Membuat akun staf",
  STAFF_ROLES_CHANGED: "Mengubah peran staf",
  STAFF_DISABLED: "Menonaktifkan akun",
  STAFF_ENABLED: "Mengaktifkan akun",
  STAFF_PASSWORD_RESET: "Mengatur ulang kata sandi",
  OWNER_GRANTED: "Menjadikan pemilik",
  OWNER_REVOKED: "Mencabut kepemilikan",
  OWNER_PASSWORD_RECOVERED: "Memulihkan kata sandi pemilik",
  DISTRIBUTION_ASSIGNED: "Menetapkan pengirim undangan",
  DISTRIBUTION_MARKED_SENT: "Menandai undangan terkirim",
  DISTRIBUTION_SKIPPED: "Melewati pengiriman undangan",
  DISTRIBUTION_RESET: "Mengembalikan undangan ke antrean",
};

const roleList = (value: unknown) =>
  Array.isArray(value) && value.every(isAdminRole);
const roleNames = (roles: Item["newRoles"]) =>
  roles.map((role) => roleLabels[role]).join(", ");

const fieldLabels: Record<string, string> = {
  displayName: "nama undangan",
  greetingName: "sapaan",
  side: "pihak",
  inviter: "pengundang",
  notes: "catatan internal",
  allowPlusOne: "pendamping",
  maxAdditionalChildren: "anak tambahan",
  rsvpDeadlineAt: "batas waktu RSVP",
  fullName: "nama tamu",
  category: "kategori tamu",
  label: "label tamu",
  messageTemplateId: "template pesan",
  sideDefault: "template default pihak",
  name: "nama template",
  body: "isi pesan",
};

const changedText = (fields: string[]) => {
  const text = fields.map((field) => fieldLabels[field] ?? field).join(", ");
  return text.charAt(0).toLocaleUpperCase("id-ID") + text.slice(1);
};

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
        Object.hasOwn(actionLabels, item.action) &&
        isAdminRole(item.actorRole) &&
        (item.targetAdminUser === null ||
          typeof item.targetAdminUser?.email === "string") &&
        roleList(item.previousRoles) &&
        roleList(item.newRoles) &&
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

const muted = (text: ReactNode) => (
  <span className="block text-xs text-muted-foreground">{text}</span>
);

const actionText = (item: Item) =>
  item.action === "GUEST_MESSAGES_DELETED"
    ? `Menghapus ${item.deletedCount} ucapan`
    : actionLabels[item.action];

/** Only safe IDs, counts and template names: the API never returns guest names, filenames, or links. IDs sit behind an info button for tracing, so rows stay one name tall. The name leads; the detail lines are secondary. */
function target(item: Item): { name: ReactNode; detail?: ReactNode } | null {
  const id = (label: string, value: string, name: ReactNode) => (
    <span className="inline-flex items-center gap-1 wrap-anywhere">
      {name}
      <InfoTip label={label} text={value} />
    </span>
  );
  if (item.targetAdminUser)
    return {
      name: <span className="wrap-anywhere">{item.targetAdminUser.email}</span>,
      detail:
        item.previousRoles.length > 0 || item.newRoles.length > 0
          ? muted(
              `${roleNames(item.previousRoles) || "Tanpa peran"} → ${
                roleNames(item.newRoles) || "Tanpa peran"
              }`,
            )
          : undefined,
    };
  if (item.importBatch) {
    const batch = item.importBatch;
    return {
      name: id(
        "ID batch impor",
        batch.id,
        <span>
          {batch.createdInvitationCount} undangan, {batch.createdInviteeCount}{" "}
          tamu
        </span>,
      ),
      detail: muted(
        `${batch.rowCount} baris · ${batch.warningCount} peringatan`,
      ),
    };
  }
  // The API records bulk message deletes without an invitation: they can span several.
  if (item.action === "GUEST_MESSAGES_DELETED")
    return { name: <span>Ucapan tamu</span> };
  if (item.messageTemplate?.deleted)
    return {
      name: id(
        "ID template",
        item.messageTemplate.id,
        <span>{item.messageTemplate.name}</span>,
      ),
      detail: muted("Template sudah dihapus"),
    };
  if (item.messageTemplate)
    return {
      name: id(
        "ID template",
        item.messageTemplate.id,
        <Link
          className="underline underline-offset-4"
          href={`/settings/message-template/${item.messageTemplate.id}`}
          prefetch={false}
        >
          {item.messageTemplate.name}
        </Link>,
      ),
    };
  if (!item.invitationId) return null;
  return {
    name: id(
      "ID undangan",
      item.invitationId,
      item.action === "INVITATION_DELETED" ? (
        <span>Undangan sudah dihapus</span>
      ) : (
        <Link
          className="underline underline-offset-4"
          href={`/invitations/${item.invitationId}`}
          prefetch={false}
        >
          Buka undangan
        </Link>
      ),
    ),
  };
}

function Actor({ item }: { item: Item }) {
  return (
    <>
      <span className="block wrap-anywhere">{item.actor.email}</span>
      <Badge variant="outline">{roleLabels[item.actorRole]}</Badge>
    </>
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
  if (!isOwner(session.auth.user.roles))
    redirect(accountHome(session.auth.user.roles));
  const result = await readActivity(page);
  if (result.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  return (
    <>
      <PageHeader
        title="Aktivitas"
        description="Perubahan undangan, impor, dan akses staf yang berhasil, terbaru dahulu. Waktu dalam WIB."
      />
      {result.kind !== "ready" ? (
        <ReadError
          subject="aktivitas"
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
              Perubahan undangan, impor, dan akses staf akan tercatat di sini.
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
              Waktu, pelaku, tindakan, dan item terkait setiap perubahan
            </TableCaption>
            <TableHeader role="rowgroup">
              <TableRow role="row" className="hover:bg-transparent">
                <TableHead
                  scope="col"
                  role="columnheader"
                  className="hidden md:table-cell"
                >
                  Waktu
                </TableHead>
                <TableHead
                  scope="col"
                  role="columnheader"
                  className="hidden md:table-cell"
                >
                  Dilakukan oleh
                </TableHead>
                <TableHead scope="col" role="columnheader">
                  Tindakan
                </TableHead>
                <TableHead
                  scope="col"
                  role="columnheader"
                  className="hidden md:table-cell"
                >
                  Item terkait
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody role="rowgroup">
              {result.data.items.map((item) => {
                const about = target(item);
                return (
                  <TableRow key={item.id} role="row">
                    <TableCell
                      role="cell"
                      className="hidden align-top whitespace-nowrap md:table-cell"
                    >
                      <time dateTime={item.occurredAt}>
                        {formatWib(item.occurredAt)}
                      </time>
                    </TableCell>
                    <TableCell
                      role="cell"
                      className="hidden align-top md:table-cell"
                    >
                      <Actor item={item} />
                    </TableCell>
                    <TableCell role="cell" className="align-top">
                      {/* Phones: action and item on one line, time and actor below, the rest behind Rincian. */}
                      <span className="flex flex-wrap items-center gap-x-1.5">
                        <span className="font-medium">{actionText(item)}</span>
                        {about && (
                          <span className="contents md:hidden">
                            <span aria-hidden="true">·</span>
                            {about.name}
                          </span>
                        )}
                      </span>
                      {item.changedFields.length > 0 && (
                        <span className="hidden text-xs text-muted-foreground md:block">
                          {changedText(item.changedFields)}
                        </span>
                      )}
                      <span className="mt-0.5 block text-xs text-muted-foreground wrap-anywhere md:hidden">
                        <time dateTime={item.occurredAt}>
                          {formatWib(item.occurredAt)}
                        </time>{" "}
                        · {item.actor.email}
                      </span>
                      <Collapsible className="md:hidden">
                        <CollapsibleTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="-ml-2 px-2 text-xs text-muted-foreground [&[data-state=open]>svg]:rotate-180"
                          >
                            Rincian
                            <span className="sr-only">
                              {" "}
                              {actionText(item)}, {formatWib(item.occurredAt)}
                            </span>
                            <ChevronDownIcon aria-hidden="true" />
                          </Button>
                        </CollapsibleTrigger>
                        {/* Mounted while closed so the row text stays searchable. */}
                        <CollapsibleContent
                          forceMount
                          className="flex flex-col items-start gap-1 pb-1 data-[state=closed]:hidden"
                        >
                          <Badge variant="outline">
                            {roleLabels[item.actorRole]}
                          </Badge>
                          {item.changedFields.length > 0 &&
                            muted(changedText(item.changedFields))}
                          {about?.detail}
                        </CollapsibleContent>
                      </Collapsible>
                    </TableCell>
                    <TableCell
                      role="cell"
                      className="hidden align-top md:table-cell"
                    >
                      {about && (
                        <>
                          <span className="block">{about.name}</span>
                          {about.detail}
                        </>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <ListFooter
            label="Navigasi halaman aktivitas"
            noun="aktivitas"
            page={result.data.page}
            shown={result.data.items.length}
            href={(n) => `/settings/activity?page=${n}`}
          />
        </section>
      )}
    </>
  );
}
