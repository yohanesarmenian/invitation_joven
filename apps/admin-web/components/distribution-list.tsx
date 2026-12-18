import Link from "next/link";
import { formatWibShort } from "../src/forms/wib-date-time";
import { displayPhone } from "../src/invitations/phone";
import {
  GENERAL_TEMPLATE,
  type DistributionList as List,
  type DistributionQueue,
  type DistributionRow,
  type DistributionSummary,
} from "../src/distribution/contract";
import {
  distributionHref,
  type DistributionQuery,
} from "../src/distribution/query";
import { BulkActions, SelectAllRows, SelectRow } from "./bulk-actions";
import { ActionFeedback } from "./action-feedback";
import { DistributionAssign, type SenderOption } from "./distribution-assign";
import { ListFooter } from "./list-footer";
import { StatCard, StatGrid } from "./stat-card";
import { DistributionStatusBadge } from "./status-badge";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "./ui/empty";
import { Progress } from "./ui/progress";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./ui/table";

const HINTS = {
  pending: "Menunggu dibuka di WhatsApp",
  needsCheck: "WhatsApp dibuka, hasilnya belum ditandai",
};

const percent = (part: number, whole: number) =>
  whole ? Math.round((part / whole) * 100) : 0;

function SentProgress({ sent, total }: { sent: number; total: number }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm tabular-nums">
        <strong>{sent}</strong> dari {total} undangan ditandai terkirim
      </p>
      <Progress
        value={percent(sent, total)}
        aria-label="Undangan yang ditandai terkirim"
        className="h-2"
      />
    </div>
  );
}

/** OWNER: the whole picture, then who is working on what. */
export function DistributionOverview({
  summary,
  selfId,
}: {
  summary: DistributionSummary;
  selfId: string;
}) {
  const { totals } = summary;
  const href = (query: Partial<DistributionQuery>) =>
    distributionHref({ page: 1, ...query });
  // Work held by an account that lost the sender role is never sent unless it is reassigned.
  const stuck = summary.byAssignee.filter(
    (row) => row.assignee && !row.assignee.eligible && row.pending > 0,
  );
  const stuckCount = stuck.reduce((sum, row) => sum + row.pending, 0);
  return (
    // Phones put the search and first rows on the first screen; the totals follow the list.
    <section
      aria-label="Ringkasan pengiriman"
      className="flex flex-col gap-4 max-sm:order-last"
    >
      <SentProgress sent={totals.sent} total={totals.total} />
      {stuckCount > 0 && (
        <ActionFeedback
          tone="warning"
          action={
            stuck.length === 1 ? (
              <Button asChild variant="secondary" size="sm">
                <Link
                  href={href({ assignee: stuck[0]!.assignee!.id })}
                  prefetch={false}
                >
                  Tampilkan undangannya
                </Link>
              </Button>
            ) : undefined
          }
        >
          {stuckCount} undangan belum dikirim masih ditugaskan ke pengirim yang
          tidak aktif. Tetapkan pengirim lain agar undangan ini tetap terkirim.
        </ActionFeedback>
      )}
      <StatGrid label="Status pengiriman">
        <StatCard
          label="Belum dikirim"
          value={totals.pending}
          hint={HINTS.pending}
          href={href({ status: "PENDING" })}
        />
        <StatCard
          label="Perlu dicek"
          value={totals.needsCheck}
          hint={HINTS.needsCheck}
          href={href({ status: "NEEDS_CHECK" })}
        />
        <StatCard
          label="Tanpa nomor"
          value={totals.missingPhone}
          hint="Pengirim memilih kontak sendiri"
          href={href({ phone: "missing" })}
        />
        <StatCard
          label="Belum ada pengirim"
          value={totals.unassigned}
          hint="Pilih undangan, lalu tetapkan pengirim"
          href={href({ assignee: "UNASSIGNED" })}
        />
      </StatGrid>
      {summary.byAssignee.length > 0 && (
        <Table
          containerClassName="rounded-lg border"
          containerProps={{
            role: "region",
            "aria-label": "Progres per pengirim",
            tabIndex: 0,
          }}
          role="table"
        >
          <TableCaption className="sr-only">Progres per pengirim</TableCaption>
          <TableHeader role="rowgroup">
            <TableRow role="row" className="hover:bg-transparent">
              <TableHead scope="col" role="columnheader">
                Pengirim
              </TableHead>
              <TableHead
                scope="col"
                role="columnheader"
                className="w-px text-right whitespace-normal sm:whitespace-nowrap"
              >
                Belum dikirim
              </TableHead>
              <TableHead
                scope="col"
                role="columnheader"
                className="w-px text-right whitespace-normal sm:whitespace-nowrap"
              >
                Ditandai terkirim
              </TableHead>
              <TableHead
                scope="col"
                role="columnheader"
                className="w-px text-right"
              >
                Dilewati
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody role="rowgroup">
            {summary.byAssignee.map((row) => (
              <TableRow key={row.assignee?.id ?? "none"} role="row">
                <TableHead
                  scope="row"
                  role="rowheader"
                  className="py-2 font-normal whitespace-normal"
                >
                  <Link
                    className="block wrap-anywhere"
                    href={href({ assignee: row.assignee?.id ?? "UNASSIGNED" })}
                    prefetch={false}
                  >
                    <AssigneeName assignee={row.assignee} selfId={selfId} />
                  </Link>
                </TableHead>
                <TableCell role="cell" className="text-right tabular-nums">
                  {row.pending}
                </TableCell>
                <TableCell role="cell" className="text-right tabular-nums">
                  {row.sent}
                </TableCell>
                <TableCell role="cell" className="text-right tabular-nums">
                  {row.skipped}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}

/** A sender's own share; the queue is where the work happens. */
export function SenderOverview({ queue }: { queue: DistributionQueue }) {
  const { pending, sent, skipped } = queue.counts;
  const needsCheck = queue.items.filter((item) => item.needsCheck).length;
  const toQueue = "/pengiriman/antrean";
  return (
    <section aria-label="Undangan saya" className="flex flex-col gap-4">
      <SentProgress sent={sent} total={pending + sent + skipped} />
      <StatGrid label="Undangan saya">
        <StatCard
          label="Belum dikirim"
          value={pending}
          hint={HINTS.pending}
          href={pending ? toQueue : undefined}
        />
        <StatCard
          label="Perlu dicek"
          value={needsCheck}
          hint={HINTS.needsCheck}
          href={needsCheck ? toQueue : undefined}
        />
        <StatCard
          label="Ditandai terkirim"
          value={sent}
          hint="Tanda dari pengirim, bukan bukti diterima"
        />
        <StatCard
          label="Dilewati"
          value={skipped}
          hint="Bisa dikembalikan ke antrean"
          href={skipped ? `${toQueue}#queue-skipped` : undefined}
        />
      </StatGrid>
      {pending === 0 && (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>
              <h2>
                {sent + skipped
                  ? "Semua undangan Anda sudah ditangani"
                  : "Belum ada undangan untuk Anda"}
              </h2>
            </EmptyTitle>
            <EmptyDescription>
              {sent + skipped
                ? "Undangan baru yang ditugaskan kepada Anda akan muncul di antrean."
                : "Pemilik akan menugaskan undangan kepada Anda. Muat ulang halaman ini nanti."}
            </EmptyDescription>
          </EmptyHeader>
          {skipped > 0 && (
            <EmptyContent>
              <Button asChild variant="secondary">
                <Link href="/pengiriman/antrean" prefetch={false}>
                  Lihat yang dilewati
                </Link>
              </Button>
            </EmptyContent>
          )}
        </Empty>
      )}
    </section>
  );
}

function AssigneeName({
  assignee,
  selfId,
}: {
  assignee: DistributionRow["assignee"];
  selfId: string;
}) {
  if (!assignee)
    return <span className="text-muted-foreground">Belum ada pengirim</span>;
  return (
    <>
      {assignee.id === selfId ? "Saya" : assignee.email}
      {!assignee.eligible && (
        <Badge variant="warning" className="ms-2">
          Tidak bisa mengirim
        </Badge>
      )}
    </>
  );
}

export function DistributionTable({
  data,
  query,
  senders,
  selfId,
  csrfToken,
}: {
  data: List;
  query: DistributionQuery;
  senders: SenderOption[];
  selfId: string;
  csrfToken: string;
}) {
  const { items, page } = data;
  const filtered = Object.entries(query).some(
    ([key, value]) => key !== "page" && value !== undefined,
  );
  const ids = items.map((item) => item.id);
  return (
    <section aria-label="Daftar pengiriman" className="flex flex-col gap-3">
      {!items.length ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>
              <h2>
                {page.totalItems > 0
                  ? "Tidak ada undangan di halaman ini"
                  : filtered
                    ? "Tidak ada undangan yang cocok"
                    : "Belum ada undangan aktif"}
              </h2>
            </EmptyTitle>
            <EmptyDescription>
              {page.totalItems > 0
                ? "Halaman ini di luar hasil pencarian."
                : filtered
                  ? "Coba pencarian lain atau hapus filter."
                  : "Buat atau impor undangan, lalu tetapkan pengirimnya di sini."}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild variant="secondary">
              <Link
                href={
                  page.totalItems > 0
                    ? distributionHref(query, 1)
                    : filtered
                      ? "/pengiriman"
                      : "/invitations"
                }
                prefetch={false}
              >
                {page.totalItems > 0
                  ? "Halaman pertama"
                  : filtered
                    ? "Hapus filter"
                    : "Buka Undangan"}
              </Link>
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <BulkActions
          key={JSON.stringify([distributionHref(query, page.number), ids])}
          kind="invitation"
          archiveIds={ids}
          deleteIds={[]}
          archive={false}
          rowCount={items.length}
          page={page.number}
          previousHref={distributionHref(query, page.number - 1)}
          csrfToken={csrfToken}
          actions={
            <DistributionAssign
              rows={items}
              senders={senders}
              selfId={selfId}
              csrfToken={csrfToken}
            />
          }
        >
          <Table
            containerClassName="rounded-lg border"
            containerProps={{
              role: "region",
              "aria-label": "Tabel pengiriman",
              tabIndex: 0,
            }}
            role="table"
          >
            <TableCaption className="sr-only">
              Status pengiriman per undangan. Ditandai terkirim berarti pengirim
              sudah menandainya, bukan bukti pesan diterima.
            </TableCaption>
            <TableHeader role="rowgroup">
              <TableRow role="row" className="hover:bg-transparent">
                <TableHead
                  scope="col"
                  role="columnheader"
                  className="w-px pr-0 sm:pr-0"
                >
                  <SelectAllRows />
                </TableHead>
                <TableHead
                  scope="col"
                  role="columnheader"
                  className="md:min-w-48"
                >
                  Undangan
                </TableHead>
                <TableHead scope="col" role="columnheader" className="w-px">
                  Status
                </TableHead>
                <TableHead
                  scope="col"
                  role="columnheader"
                  className="hidden md:table-cell"
                >
                  Pengirim
                </TableHead>
                <TableHead
                  scope="col"
                  role="columnheader"
                  className="hidden w-40 lg:table-cell"
                >
                  Nomor WhatsApp
                </TableHead>
                <TableHead
                  scope="col"
                  role="columnheader"
                  className="hidden xl:table-cell"
                >
                  Template
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody role="rowgroup">
              {items.map((item) => (
                <TableRow key={item.id} role="row">
                  <TableCell role="cell" className="pr-0 sm:pr-0">
                    <SelectRow id={item.id} name={item.name} />
                  </TableCell>
                  <TableHead
                    scope="row"
                    role="rowheader"
                    className="py-2 font-normal whitespace-normal md:min-w-48"
                  >
                    <Link
                      className="block font-medium wrap-anywhere"
                      href={`/invitations/${item.id}`}
                      prefetch={false}
                    >
                      {item.name}
                    </Link>
                    {/* Phones and tablets: what the hidden columns would say. */}
                    <span className="block text-xs text-muted-foreground wrap-anywhere md:hidden">
                      <AssigneeName assignee={item.assignee} selfId={selfId} />
                    </span>
                    {!item.recipientPhone && (
                      <span className="block text-xs text-muted-foreground lg:hidden">
                        Tanpa nomor
                      </span>
                    )}
                  </TableHead>
                  <TableCell role="cell" className="whitespace-normal">
                    <DistributionStatusBadge
                      status={item.needsCheck ? "NEEDS_CHECK" : item.status}
                    />
                    {item.status === "SENT" && item.sentAt && (
                      <span className="mt-1 block text-xs text-muted-foreground tabular-nums">
                        <time dateTime={item.sentAt}>
                          {formatWibShort(item.sentAt)}
                        </time>
                        {item.sentByEmail &&
                          item.sentByEmail !== item.assignee?.email && (
                            <span className="hidden wrap-anywhere xl:inline">
                              {" "}
                              · {item.sentByEmail}
                            </span>
                          )}
                      </span>
                    )}
                    {item.linkChangedAfterSend && (
                      <span className="mt-1 block text-xs text-warning-foreground">
                        Tautan diganti setelah dikirim
                      </span>
                    )}
                  </TableCell>
                  <TableCell
                    role="cell"
                    className="hidden whitespace-normal wrap-anywhere md:table-cell"
                  >
                    <AssigneeName assignee={item.assignee} selfId={selfId} />
                  </TableCell>
                  <TableCell
                    role="cell"
                    className="hidden tabular-nums lg:table-cell"
                  >
                    {item.recipientPhone ? (
                      displayPhone(item.recipientPhone)
                    ) : (
                      <span className="text-muted-foreground">Tanpa nomor</span>
                    )}
                  </TableCell>
                  <TableCell
                    role="cell"
                    className="hidden max-w-56 truncate xl:table-cell"
                    title={item.messageTemplate?.name}
                  >
                    {item.messageTemplate?.name ?? (
                      <span className="text-muted-foreground">
                        {GENERAL_TEMPLATE}
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </BulkActions>
      )}
      {items.length > 0 && (
        <ListFooter
          label="Navigasi halaman pengiriman"
          noun="undangan"
          page={page}
          shown={items.length}
          href={(n) => distributionHref(query, n)}
        />
      )}
    </section>
  );
}
