import { inviterLabel } from "../src/invitations/inviter";
import { ListFooter } from "./list-footer";
import { ReadError } from "./page-error";
import Link from "next/link";
import { withListReturn } from "../lib/list-return";
import { cn } from "../lib/utils";
import { redirect } from "next/navigation";
import type { AdminInvitationListResponse } from "@wedding-invitation/api-client/src/index";
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";
import {
  getInvitations,
  getMessageTemplateOptions,
} from "../src/invitations/server-invitations";
import { assignedTemplateLabel } from "../src/invitations/message-templates";
import { listHref, type InvitationQuery } from "../src/invitations/query";
import { MAX_ELIGIBLE_SESSIONS } from "../src/invitations/session-selection";
import { BulkActions, SelectAllRows, SelectRow } from "./bulk-actions";
import { InvitationRowMenu } from "./invitation-row-menu";
import { ReminderMenuItem, ReminderScope } from "./invitation-reminder";
import { InvitationFilters } from "./invitation-filters";
import { Button } from "./ui/button";
import { InfoTip } from "./info-tip";
import { StatCard, StatGrid } from "./stat-card";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "./ui/empty";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./ui/table";
import { Badge } from "./ui/badge";
import { InvitationStatusBadge, RsvpStatusBadge } from "./status-badge";
import { sideLabel } from "../src/invitations/side";
import { formatWib, formatWibShort } from "../src/forms/wib-date-time";
import { DropdownMenuItem } from "./ui/dropdown-menu";
import { InvitationFieldBulkAssign } from "./invitation-field-bulk-assign";
import { MessageTemplateBulkAssign } from "./message-template-bulk-assign";
import { RsvpWithoutGuestBulk } from "./rsvp-without-guest-bulk";
import { TemplateOptionsUnavailable } from "./template-options-unavailable";
import type { TemplateOption } from "../src/invitations/message-templates";

export function InvitationReadError(props: {
  forbidden?: boolean;
  href: string;
}) {
  return <ReadError subject="undangan" {...props} />;
}
function OpenedValue({ count, at }: { count: number; at: string | null }) {
  if (count === 0)
    return <span className="text-muted-foreground">Belum dibuka</span>;
  return (
    <>
      {count} kali
      {at && (
        <time
          dateTime={at}
          title={formatWib(at)}
          className="block text-xs text-muted-foreground"
        >
          {formatWibShort(at)}
        </time>
      )}
    </>
  );
}
function InvitationOverview({
  overview,
}: {
  overview: AdminInvitationListResponse["overview"];
}) {
  const { rsvp } = overview;
  return (
    // Phones put search and the first rows on the first screen; these totals (no links) follow the list.
    <div className="mb-6 max-sm:order-last">
      {/* Titled so the totals never read as counts of the filtered list below. */}
      <h2 className="mb-3 text-sm font-medium text-muted-foreground">
        Undangan aktif
      </h2>
      <StatGrid
        label="Ringkasan undangan aktif"
        columns={overview.opened === undefined && !rsvp ? 2 : 4}
      >
        <StatCard
          label="Undangan"
          value={overview.households}
          hint="Total undangan aktif"
        />
        <StatCard label="Tamu diundang" value={overview.namedGuests} />
        {/* Open and RSVP totals are absent for admin undangan. */}
        {overview.opened !== undefined && (
          <StatCard
            label="Sudah dibuka"
            value={overview.opened}
            hint={`${overview.unopened} belum dibuka`}
          />
        )}
        {/* No hadir/tidak hadir subline: the RSVP tabs below already carry those counts. */}
        {rsvp && <StatCard label="Belum menjawab" value={rsvp.pending} />}
      </StatGrid>
    </div>
  );
}

function isFiltered(query: InvitationQuery) {
  return Boolean(
    query.search ||
    query.status ||
    query.rsvpStatus ||
    query.eligibility ||
    query.side ||
    query.inviter ||
    query.messageTemplate ||
    query.opening,
  );
}

export function InvitationList({
  data,
  query,
  owner,
  csrfToken,
  templates = [],
}: {
  data: AdminInvitationListResponse;
  query: InvitationQuery;
  /** Admin undangan sees no RSVP, open tracking, or archive action. */
  owner: boolean;
  csrfToken: string;
  /** OWNER only: choices for bulk template assignment. */
  templates?: TemplateOption[];
}) {
  const { items, page } = data;
  const activeIds = owner
    ? items.filter((item) => item.status === "ACTIVE").map((item) => item.id)
    : [];
  const archivedIds = owner
    ? items.filter((item) => item.status === "ARCHIVED").map((item) => item.id)
    : [];
  const selectable = activeIds.length + archivedIds.length > 0;
  const filtered = isFiltered(query);
  // Details opened from here link back to this exact page of the list.
  const back = listHref(query, query.page);
  return (
    <section
      aria-label="Hasil pencarian undangan"
      className="mb-6 flex flex-col gap-3"
    >
      {!items.length ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>
              <h2>
                {page.totalItems > 0
                  ? "Tidak ada undangan di halaman ini"
                  : filtered
                    ? "Tidak ada undangan yang cocok"
                    : "Belum ada undangan"}
              </h2>
            </EmptyTitle>
            <EmptyDescription>
              {page.totalItems > 0
                ? `Hasil pencarian hanya berisi ${page.totalItems} undangan. Kembali ke halaman pertama untuk melihatnya.`
                : filtered
                  ? "Coba pencarian lain atau hapus filter."
                  : "Buat undangan satu per satu atau impor dari Excel."}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent className="flex-row flex-wrap justify-center">
            <Button
              asChild
              variant={
                page.totalItems > 0 || filtered ? "secondary" : "default"
              }
            >
              <Link
                href={
                  page.totalItems > 0
                    ? listHref(query, 1)
                    : filtered
                      ? "/invitations"
                      : "/invitations/new"
                }
                prefetch={false}
              >
                {page.totalItems > 0
                  ? "Halaman pertama"
                  : filtered
                    ? "Hapus filter"
                    : "Buat undangan"}
              </Link>
            </Button>
            {page.totalItems === 0 && !filtered && (
              <Button asChild variant="secondary">
                <Link href="/invitations/import" prefetch={false}>
                  Impor dari Excel
                </Link>
              </Button>
            )}
          </EmptyContent>
        </Empty>
      ) : (
        <BulkActions
          key={JSON.stringify([
            listHref(query, query.page),
            activeIds,
            archivedIds,
          ])}
          kind="invitation"
          deleteIds={archivedIds}
          archiveIds={activeIds}
          activeOnly={query.status === "ACTIVE"}
          rowCount={items.length}
          page={page.number}
          previousHref={listHref(query, page.number - 1)}
          csrfToken={csrfToken}
          actions={
            owner && (
              <>
                <InvitationFieldBulkAssign
                  rows={items.map(
                    ({ id, updatedAt, inviter, side, messageTemplate }) => ({
                      id,
                      updatedAt,
                      inviter,
                      side,
                      templateSide: messageTemplate?.side ?? null,
                    }),
                  )}
                  csrfToken={csrfToken}
                />
                <RsvpWithoutGuestBulk csrfToken={csrfToken} />
                {templates.length > 0 && (
                  <MessageTemplateBulkAssign
                    rows={items.map((item) => ({
                      id: item.id,
                      name: item.displayName,
                      side: item.side,
                      updatedAt: item.updatedAt,
                      messageTemplate: item.messageTemplate ?? null,
                    }))}
                    templates={templates}
                    csrfToken={csrfToken}
                  />
                )}
              </>
            )
          }
        >
          {/* The region scrolls a too-narrow table so the page itself never scrolls sideways. */}
          <Table
            containerClassName="rounded-lg border"
            containerProps={{
              role: "region",
              "aria-label": "Tabel undangan",
              tabIndex: 0,
            }}
            role="table"
          >
            <TableCaption className="sr-only">
              {owner
                ? "Status undangan, acara, RSVP, dan riwayat pembukaan"
                : "Status undangan dan acara"}
            </TableCaption>
            <TableHeader role="rowgroup">
              <TableRow role="row" className="hover:bg-transparent">
                {selectable && (
                  <TableHead
                    scope="col"
                    role="columnheader"
                    className="w-px pr-0 sm:pr-0"
                  >
                    <SelectAllRows />
                  </TableHead>
                )}
                <TableHead
                  scope="col"
                  role="columnheader"
                  className="md:min-w-48 xl:min-w-40"
                >
                  Undangan
                </TableHead>
                <TableHead
                  scope="col"
                  role="columnheader"
                  className="hidden w-28 xl:table-cell"
                >
                  Status
                </TableHead>
                <TableHead
                  scope="col"
                  role="columnheader"
                  className="hidden xl:table-cell"
                >
                  Acara
                </TableHead>
                {owner && (
                  <TableHead
                    scope="col"
                    role="columnheader"
                    className="w-px md:w-36"
                  >
                    RSVP
                  </TableHead>
                )}
                <TableHead
                  scope="col"
                  role="columnheader"
                  className="hidden w-16 text-right md:table-cell"
                >
                  Tamu
                </TableHead>
                {owner && (
                  <TableHead
                    scope="col"
                    role="columnheader"
                    className="hidden w-32 md:table-cell"
                  >
                    <span className="inline-flex items-center gap-1">
                      Dibuka
                      <InfoTip
                        label="Tentang kolom Dibuka"
                        text="Pembukaan dihitung saat tautan dikunjungi. Waktu dalam WIB."
                      />
                    </span>
                  </TableHead>
                )}
                <TableHead scope="col" role="columnheader" className="w-10">
                  <span className="sr-only">Aksi</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody role="rowgroup">
              {items.map((item) => {
                const extraEvents =
                  item.eligibleEvents.length - MAX_ELIGIBLE_SESSIONS;
                const needsEvents =
                  !item.eligibleEvents.length || extraEvents > 0;
                const details = [
                  sideLabel(item.side),
                  item.inviter && inviterLabel(item.inviter),
                  item.greetingName,
                ]
                  .filter(Boolean)
                  .join(" · ");
                // OWNER follow-up: only active invitations still waiting for an answer; the API checks the deadline.
                const remindable =
                  owner &&
                  !!data.publicInvitationOrigin &&
                  item.status === "ACTIVE" &&
                  item.rsvpStatus === "PENDING" &&
                  item.rsvpRequired !== false;
                const menu = (
                  <InvitationRowMenu
                    invitationId={item.id}
                    displayName={item.displayName}
                    active={item.status === "ACTIVE"}
                    owner={owner}
                    csrfToken={csrfToken}
                    emptiedHref={
                      items.length === 1 && page.number > 1
                        ? listHref(query, page.number - 1)
                        : undefined
                    }
                    publicInvitationOrigin={
                      item.status === "ACTIVE"
                        ? (data.publicInvitationOrigin ?? undefined)
                        : undefined
                    }
                  >
                    <RowLinks
                      id={item.id}
                      back={back}
                      active={item.status === "ACTIVE"}
                      checkEvents={needsEvents}
                    />
                    {remindable && <ReminderMenuItem />}
                  </InvitationRowMenu>
                );
                return (
                  <TableRow key={item.id} role="row">
                    {selectable && (
                      <TableCell role="cell" className="pr-0 sm:pr-0">
                        <SelectRow id={item.id} name={item.displayName} />
                      </TableCell>
                    )}
                    <TableHead
                      scope="row"
                      role="rowheader"
                      className="py-2 font-normal whitespace-normal md:min-w-48 xl:min-w-40"
                    >
                      {/* One link keeps the guest-name selector and a single tab stop. */}
                      <Link
                        className="block font-medium wrap-anywhere md:max-w-48 md:truncate xl:max-w-40 2xl:max-w-80"
                        href={withListReturn(`/invitations/${item.id}`, back)}
                        prefetch={false}
                        title={item.displayName}
                        data-testid="invitation-name"
                      >
                        {item.displayName}
                      </Link>
                      {/* Keep the side and inviter ahead of greetings that can be ellipsized. */}
                      <span className="block text-xs text-muted-foreground wrap-anywhere md:line-clamp-2 md:max-w-48 xl:max-w-40 2xl:max-w-80">
                        {item.status === "ARCHIVED" && (
                          <span className="xl:hidden">Diarsipkan · </span>
                        )}
                        {/* From xl the Status cell shows it instead, so the row stays one sub-line tall. */}
                        {item.sentAt && (
                          <span className="xl:hidden">
                            <SentMark sentAt={item.sentAt} />
                            {details && " · "}
                          </span>
                        )}
                        {details}
                      </span>
                    </TableHead>
                    <TableCell
                      role="cell"
                      className="hidden whitespace-nowrap xl:table-cell"
                    >
                      <InvitationStatusBadge status={item.status} />
                      {item.sentAt && (
                        <SentMark
                          sentAt={item.sentAt}
                          className="ml-2 text-xs"
                        />
                      )}
                    </TableCell>
                    <TableCell
                      role="cell"
                      className="hidden space-x-1 whitespace-nowrap xl:table-cell"
                      data-testid="invitation-eligibility"
                    >
                      {item.eligibleEvents.length ? (
                        <>
                          {item.eligibleEvents
                            .slice(0, MAX_ELIGIBLE_SESSIONS)
                            .map((event) => (
                              // inline-block so the label itself truncates without an inner span.
                              <Badge
                                key={event.id}
                                variant="outline"
                                className="inline-block max-w-36 truncate align-middle"
                                title={event.name}
                              >
                                {event.name}
                                {!event.isActive && " · Nonaktif"}
                              </Badge>
                            ))}
                          {extraEvents > 0 && (
                            <Badge variant="warning">
                              +{extraEvents}
                              <span className="sr-only">
                                {" "}
                                acara lagi. Undangan lama ini mencakup lebih
                                dari dua acara.
                              </span>
                            </Badge>
                          )}
                        </>
                      ) : (
                        <Badge variant="warning">Tidak ada acara</Badge>
                      )}
                    </TableCell>
                    {owner && (
                      // Below 375px a one-line "Belum menjawab" would leave the name too little room.
                      // The template line is a pseudo-element under the badge: no extra node per row
                      // (the table's DOM budget). Managers' rows omit the key, so they show none.
                      <TableCell
                        role="cell"
                        data-testid="invitation-template"
                        data-template={
                          item.messageTemplate === undefined
                            ? undefined
                            : `Template: ${assignedTemplateLabel(item.messageTemplate)}`
                        }
                        title={
                          item.messageTemplate === undefined
                            ? undefined
                            : assignedTemplateLabel(item.messageTemplate)
                        }
                        className="max-[375px]:*:whitespace-normal data-template:py-2 data-template:after:block data-template:after:max-w-36 data-template:after:truncate data-template:after:text-xs data-template:after:text-muted-foreground data-template:after:content-[attr(data-template)] max-[375px]:data-template:after:whitespace-normal"
                      >
                        <RsvpStatusBadge
                          status={item.rsvpStatus ?? "PENDING"}
                          rsvpRequired={item.rsvpRequired}
                        />
                      </TableCell>
                    )}
                    <TableCell
                      role="cell"
                      className="hidden text-right tabular-nums md:table-cell"
                    >
                      {item.inviteeCount}
                    </TableCell>
                    {owner && (
                      <TableCell
                        role="cell"
                        className="hidden py-2 whitespace-nowrap md:table-cell"
                      >
                        <OpenedValue
                          count={item.openCount ?? 0}
                          at={item.lastOpenedAt ?? null}
                        />
                      </TableCell>
                    )}
                    <TableCell
                      role="cell"
                      className="py-2 pr-2 pl-1 text-right sm:pl-1"
                    >
                      {remindable ? (
                        <ReminderScope
                          invitationId={item.id}
                          displayName={item.displayName}
                          csrfToken={csrfToken}
                          publicInvitationOrigin={
                            data.publicInvitationOrigin ?? undefined
                          }
                        >
                          {menu}
                        </ReminderScope>
                      ) : (
                        menu
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </BulkActions>
      )}
      {items.length > 0 && (
        <ListFooter
          label="Navigasi halaman undangan"
          noun="undangan"
          page={page}
          shown={items.length}
          href={(n) => listHref(query, n)}
          action="/invitations"
          query={query}
        />
      )}
    </section>
  );
}
// Archived invitations cannot be edited, so their menu links to the detail page only.
function RowLinks({
  id,
  back,
  active,
  checkEvents,
}: {
  id: string;
  back: string;
  active: boolean;
  checkEvents: boolean;
}) {
  return (
    <>
      <DropdownMenuItem asChild>
        <Link
          href={withListReturn(`/invitations/${id}`, back)}
          prefetch={false}
        >
          Lihat
        </Link>
      </DropdownMenuItem>
      {active && (
        <DropdownMenuItem asChild>
          <Link
            href={withListReturn(`/invitations/${id}/edit`, back)}
            prefetch={false}
          >
            Ubah
          </Link>
        </DropdownMenuItem>
      )}
      {checkEvents && (
        <DropdownMenuItem asChild>
          <Link
            href={withListReturn(
              `/invitations/${id}#eligible-events-title`,
              back,
            )}
            prefetch={false}
          >
            {active ? "Periksa acara" : "Lihat acara"}
          </Link>
        </DropdownMenuItem>
      )}
    </>
  );
}
export async function InvitationResults({
  query,
  owner,
  csrfToken,
  read = getInvitations(query),
}: {
  query: InvitationQuery;
  owner: boolean;
  csrfToken: string;
  read?: ReturnType<typeof getInvitations>;
}) {
  const [result, templateRead] = await Promise.all([
    read,
    owner ? getMessageTemplateOptions() : undefined,
  ]);
  if (result.kind === "unauthenticated") redirect(SESSION_ENDED_PATH);
  if (result.kind !== "ready")
    return (
      <InvitationReadError
        forbidden={result.kind === "forbidden"}
        href={listHref(query, query.page)}
      />
    );
  // A failed read hides the template filter and bulk assignment rather than offering an empty list.
  const templates =
    templateRead?.kind === "loaded" ? templateRead.templates : undefined;
  // No invitations at all: zero totals and filters have nothing to say, so only the empty card shows.
  if (result.data.page.totalItems === 0 && !isFiltered(query))
    return (
      <InvitationList
        data={result.data}
        query={query}
        owner={owner}
        csrfToken={csrfToken}
      />
    );
  return (
    <div className="flex flex-col">
      <InvitationOverview overview={result.data.overview} />
      {templateRead?.kind === "unavailable" && (
        <TemplateOptionsUnavailable>
          Filter template dan penetapan template muncul setelah daftar dimuat.
        </TemplateOptionsUnavailable>
      )}
      <InvitationFilters
        query={query}
        events={result.data.overview.events.map(({ id, name, isActive }) => ({
          id,
          name,
          isActive,
        }))}
        rsvp={result.data.overview.rsvp}
        templates={templates}
        noMatches={
          !result.data.items.length && result.data.page.totalItems === 0
        }
      />
      <InvitationList
        data={result.data}
        query={query}
        owner={owner}
        csrfToken={csrfToken}
        templates={templates}
      />
      {/* Managers see archived rows but cannot act on them. */}
      {!owner && (
        <p className="-mt-3 mb-6 text-sm text-muted-foreground">
          Arsip dan hapus dilakukan oleh pemilik.
        </p>
      )}
    </div>
  );
}

/** Marked sent through any channel; the dot is a pseudo-element to spare the list's DOM budget. */
function SentMark({
  sentAt,
  className,
}: {
  sentAt: string;
  className?: string;
}) {
  return (
    <span
      title={`Ditandai terkirim ${formatWib(sentAt)}`}
      data-testid="invitation-sent"
      className={cn(
        "font-medium text-success-foreground before:mr-1 before:inline-block before:size-1.5 before:rounded-full before:bg-success-foreground before:align-middle before:content-['']",
        className,
      )}
    >
      Terkirim
    </span>
  );
}
