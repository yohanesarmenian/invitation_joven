"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { toast, type ExternalToast } from "sonner";
import { SAVE_AGAIN } from "../src/auth/auth-state";
import { sessionEnded } from "../src/auth/session-expiry";
import {
  deleteMessageTemplate,
  loadMessageTemplates,
  MAX_MESSAGE_TEMPLATES,
  setSideDefault,
  sideDefaultOptions,
  templateSideLabels,
  updateMessageTemplate,
  type MessageTemplate,
  type MessageTemplateLibrary,
  type LibraryRead,
  type TemplateConflict,
  type TemplateMutation,
} from "../src/invitations/message-templates";
import type { InvitationSide } from "../src/invitations/side";
import { ActionFeedback } from "./action-feedback";
import { ConfirmationDialog } from "./confirmation-dialog";
import { FormSelect } from "./form-select";
import { homeLink, LoadError, PageError } from "./page-error";
import { RowActions } from "./row-actions";
import { LoadingState, TableSkeleton } from "./skeletons";
import { StatusTabs } from "./status-tabs";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "./ui/card";
import { DropdownMenuItem, DropdownMenuSeparator } from "./ui/dropdown-menu";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "./ui/empty";
import { Field, FieldDescription, FieldLabel } from "./ui/field";
import { Input } from "./ui/input";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./ui/table";

export type LibraryStatus = "active" | "archived";
const sides = Object.keys(templateSideLabels) as InvitationSide[];
const ANY_SIDE = "ANY";
// Distinct from the unfiltered "Semua template": this choice keeps only templates without a side.
const ANY_SIDE_LABEL = "Berlaku untuk semua pihak";
const sideFilterOptions = [
  ...Object.entries(templateSideLabels),
  [ANY_SIDE, ANY_SIDE_LABEL],
] as const;
const sideText = (side: InvitationSide | null) =>
  side ? templateSideLabels[side] : ANY_SIDE_LABEL;
const PAGE = "/settings/message-template";
const invitationsHref = (id: string) => `/invitations?messageTemplate=${id}`;
const count = (n: number) => `${n.toLocaleString("id-ID")} undangan`;
const sideList = (defaults: InvitationSide[]) =>
  defaults.map((defaultSide) => templateSideLabels[defaultSide]).join(" dan ");

const conflictText: Partial<Record<TemplateConflict, string>> = {
  MESSAGE_TEMPLATE_LOCK_BUSY:
    "Template sedang diperbarui oleh proses lain. Tunggu sebentar, lalu coba lagi.",
  MESSAGE_TEMPLATE_NOT_ARCHIVED:
    "Template ini sudah dipulihkan di tempat lain, jadi tidak dihapus. Daftar sudah dimuat ulang.",
  MESSAGE_TEMPLATE_IN_USE:
    "Template ini masih dipakai undangan atau menjadi template default, jadi tidak dihapus. Daftar sudah dimuat ulang.",
  MESSAGE_TEMPLATE_INCOMPATIBLE:
    "Template ini tidak dapat dipilih untuk pihak tersebut. Daftar sudah dimuat ulang.",
  MESSAGE_TEMPLATE_ARCHIVED:
    "Template ini tidak dapat dipilih untuk pihak tersebut. Daftar sudah dimuat ulang.",
  MESSAGE_TEMPLATE_SIDE_IN_USE:
    "Template ini tidak dapat dipilih untuk pihak tersebut. Daftar sudah dimuat ulang.",
};

function failureText(
  result: Exclude<TemplateMutation<unknown>, { kind: "saved" }>,
) {
  if (result.kind === "csrf") return SAVE_AGAIN;
  if (result.kind === "conflict")
    return (
      conflictText[result.code] ??
      "Template ini sudah berubah. Daftar sudah dimuat ulang; periksa versi terbaru, lalu coba lagi."
    );
  if (result.kind === "not-found")
    return "Template ini tidak ditemukan lagi. Daftar sudah dimuat ulang.";
  if (result.kind === "forbidden")
    return "Masuk lagi sebagai pemilik untuk melanjutkan.";
  return "Perubahan mungkin sudah tersimpan. Daftar sudah dimuat ulang; periksa hasilnya sebelum mencoba lagi.";
}

export function MessageTemplateLibrary({
  csrfToken,
  initialStatus = "active",
  saved,
}: {
  csrfToken: string;
  initialStatus?: LibraryStatus;
  /** The template just created or edited: briefly highlighted and scrolled into view. */
  saved?: string;
}) {
  const [library, setLibrary] = useState<MessageTemplateLibrary>();
  const [readFailed, setReadFailed] = useState<"unavailable" | "forbidden">();
  const [status, setStatus] = useState<LibraryStatus>(initialStatus);
  const [side, setSide] = useState("");
  const [search, setSearch] = useState("");
  const [archiving, setArchiving] = useState<MessageTemplate>();
  const [deleting, setDeleting] = useState<MessageTemplate>();
  const [pending, setPending] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [fresh, setFresh] = useState(saved);
  const loaded = library !== undefined;

  function apply(read: LibraryRead) {
    if (read.kind === "session-ended") return sessionEnded();
    if (read.kind === "loaded") {
      setLibrary(read.data);
      setReadFailed(undefined);
    } else setReadFailed(read.kind);
  }

  const reload = async () => apply(await loadMessageTemplates());

  useEffect(() => {
    const request = new AbortController();
    void loadMessageTemplates(request.signal).then((read) => {
      if (!request.signal.aborted) apply(read);
    });
    return () => request.abort();
  }, []);

  useEffect(() => {
    if (!fresh || !loaded) return;
    window.history.replaceState(null, "", PAGE);
    document
      .getElementById(`template-row-${fresh}`)
      ?.scrollIntoView({ block: "nearest" });
    const timer = setTimeout(() => setFresh(undefined), 2500);
    return () => clearTimeout(timer);
  }, [fresh, loaded]);

  async function run<T>(
    key: string,
    send: (token: string) => Promise<TemplateMutation<T>>,
    success: string,
    toastOptions?: (data: T) => ExternalToast,
  ) {
    setPending(key);
    setProblem(undefined);
    const result = await send(csrfToken);
    if (result.kind === "session-ended") return sessionEnded();
    await reload();
    setPending(undefined);
    if (result.kind === "saved") {
      toast.success(success, toastOptions?.(result.data));
      return true;
    }
    setProblem(failureText(result));
    return false;
  }

  function archive(template: MessageTemplate) {
    void run(
      template.id,
      (token) =>
        updateMessageTemplate(
          template.id,
          { expectedVersion: template.version, archived: true },
          token,
        ),
      `${template.name} diarsipkan.`,
      // Pulihkan does not bring back a cleared default, so only a plain archive offers an undo.
      (archived) =>
        template.isDefaultFor.length > 0
          ? {}
          : {
              duration: 10_000,
              action: { label: "Urungkan", onClick: () => restore(archived) },
            },
    ).then(() => setArchiving(undefined));
  }

  function restore(template: MessageTemplate) {
    void run(
      template.id,
      (token) =>
        updateMessageTemplate(
          template.id,
          { expectedVersion: template.version, archived: false },
          token,
        ),
      `${template.name} dipulihkan.`,
    );
  }

  function remove(template: MessageTemplate) {
    void run(
      template.id,
      (token) => deleteMessageTemplate(template.id, template.version, token),
      `${template.name} dihapus permanen.`,
    ).then(() => setDeleting(undefined));
  }

  if (!library)
    return readFailed === "forbidden" ? (
      <PageError title="Akses tidak tersedia" link={homeLink}>
        Hanya pemilik yang dapat mengelola template pesan.
      </PageError>
    ) : readFailed ? (
      <LoadError
        subject="template pesan"
        retry={() => {
          setReadFailed(undefined);
          void reload();
        }}
      />
    ) : (
      <LoadingState label="Memuat template pesan…">
        <TableSkeleton rows={4} />
      </LoadingState>
    );

  const { templates, sideDefaults } = library;
  const archived = templates.filter(({ archivedAt }) => archivedAt).length;
  const anyActive = archived < templates.length;
  const query = search.trim().toLocaleLowerCase("id-ID");
  const inStatus = templates.filter(
    ({ archivedAt }) => Boolean(archivedAt) === (status === "archived"),
  );
  const shown = inStatus.filter(
    (template) =>
      (!side || (template.side ?? ANY_SIDE) === side) &&
      (!query || template.name.toLocaleLowerCase("id-ID").includes(query)),
  );
  // Filters only appear over data; the tabs stay while any template exists, so archives stay reachable.
  const filtered = inStatus.length > 0 && Boolean(side || query);
  const [emptyTitle, emptyText] = filtered
    ? ["Tidak ada template yang cocok", "Ubah pihak atau kata pencarian."]
    : templates.length === 0
      ? ["Belum ada template", "Semua undangan memakai pesan umum."]
      : status === "archived"
        ? [
            "Belum ada template yang diarsipkan",
            "Template yang diarsipkan muncul di sini dan dapat dipulihkan.",
          ]
        : [
            "Belum ada template aktif",
            "Template yang diarsipkan dapat dipulihkan dari tab Diarsipkan.",
          ];

  return (
    <div lang="id" className="flex min-w-0 flex-col gap-6">
      <Card
        aria-labelledby="template-library-heading"
        className="flex min-w-0 flex-col gap-4"
      >
        <CardHeader>
          <CardTitle asChild>
            <h2 id="template-library-heading" className="text-base">
              Daftar template
            </h2>
          </CardTitle>
          <CardDescription className="tabular-nums">
            {templates.length.toLocaleString("id-ID")} template (maksimal{" "}
            {MAX_MESSAGE_TEMPLATES}, termasuk yang diarsipkan)
          </CardDescription>
        </CardHeader>
        {problem && <ActionFeedback tone="warning">{problem}</ActionFeedback>}
        {templates.length > 0 && (
          <div className="flex flex-wrap items-end gap-3">
            <StatusTabs
              label="Status template"
              value={status}
              options={[
                ["active", "Aktif", templates.length - archived],
                ["archived", "Diarsipkan", archived],
              ]}
              href={(next) =>
                next === "archived" ? `${PAGE}?status=archived` : PAGE
              }
              onChange={setStatus}
            />
            {/* A 16rem basis makes the filters wrap below the tabs instead of squeezing beside them. */}
            {inStatus.length > 0 && (
              <div className="flex min-w-0 flex-[1_1_16rem] flex-wrap gap-3 max-[600px]:flex-col">
                <div className="min-w-40 flex-1 sm:max-w-64">
                  <FormSelect
                    id="template-side-filter"
                    aria-label="Pihak template"
                    value={side}
                    emptyLabel="Semua template"
                    options={sideFilterOptions}
                    onValueChange={setSide}
                  />
                </div>
                <Input
                  type="search"
                  aria-label="Cari nama template"
                  placeholder="Cari nama template"
                  value={search}
                  className="min-w-40 flex-1 sm:max-w-72"
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
            )}
          </div>
        )}
        {shown.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyTitle>{emptyTitle}</EmptyTitle>
              <EmptyDescription>{emptyText}</EmptyDescription>
            </EmptyHeader>
            {!filtered && (templates.length === 0 || status === "active") && (
              <EmptyContent>
                <Button asChild>
                  <Link href={`${PAGE}/new`}>Buat template</Link>
                </Button>
              </EmptyContent>
            )}
            {filtered && (
              <EmptyContent>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setSide("");
                    setSearch("");
                  }}
                >
                  Hapus filter
                </Button>
              </EmptyContent>
            )}
          </Empty>
        ) : (
          <Table
            containerClassName="rounded-lg border"
            containerProps={{
              role: "region",
              "aria-label": "Tabel template pesan",
              tabIndex: 0,
            }}
            role="table"
          >
            <TableCaption className="sr-only">
              Template pesan, pihak, dan jumlah undangan yang memakainya
            </TableCaption>
            <TableHeader role="rowgroup">
              <TableRow role="row" className="hover:bg-transparent">
                <TableHead scope="col" role="columnheader">
                  Nama
                </TableHead>
                <TableHead
                  scope="col"
                  role="columnheader"
                  className="hidden w-32 sm:table-cell"
                >
                  Pihak
                </TableHead>
                <TableHead
                  scope="col"
                  role="columnheader"
                  className="hidden w-36 md:table-cell"
                >
                  Dipakai
                </TableHead>
                <TableHead scope="col" role="columnheader" className="w-10">
                  <span className="sr-only">Aksi</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody role="rowgroup">
              {shown.map((template) => (
                <TableRow
                  key={template.id}
                  id={`template-row-${template.id}`}
                  role="row"
                  data-testid="message-template-row"
                  data-fresh={template.id === fresh || undefined}
                  className="scroll-mt-16 transition-colors duration-700 data-fresh:bg-accent"
                >
                  <TableHead
                    scope="row"
                    role="rowheader"
                    className="py-2 font-normal whitespace-normal"
                  >
                    <Link
                      href={`${PAGE}/${template.id}`}
                      prefetch={false}
                      className="block font-medium wrap-anywhere text-foreground underline-offset-4 hover:underline"
                    >
                      {template.name}
                    </Link>
                    <span className="block text-xs text-muted-foreground md:hidden">
                      <span className="sm:hidden">
                        {sideText(template.side)} ·{" "}
                      </span>
                      Dipakai {count(template.assignedCount)}
                    </span>
                    {(template.isDefaultFor.length > 0 ||
                      template.archivedAt) && (
                      <span className="mt-1 flex flex-wrap gap-1">
                        {template.isDefaultFor.map((defaultSide) => (
                          <Badge key={defaultSide} variant="secondary">
                            Default {templateSideLabels[defaultSide]}
                          </Badge>
                        ))}
                        {template.archivedAt && (
                          <Badge variant="muted">Diarsipkan</Badge>
                        )}
                      </span>
                    )}
                  </TableHead>
                  <TableCell role="cell" className="hidden sm:table-cell">
                    {sideText(template.side)}
                  </TableCell>
                  <TableCell
                    role="cell"
                    className="hidden tabular-nums md:table-cell"
                  >
                    {template.assignedCount > 0 ? (
                      <Link
                        href={invitationsHref(template.id)}
                        prefetch={false}
                        className="underline-offset-4 hover:underline"
                      >
                        {count(template.assignedCount)}
                      </Link>
                    ) : (
                      <span className="text-muted-foreground">
                        Belum dipakai
                      </span>
                    )}
                  </TableCell>
                  <TableCell role="cell">
                    <RowActions label={`Aksi untuk ${template.name}`}>
                      {template.archivedAt ? (
                        <>
                          <DropdownMenuItem asChild>
                            <Link
                              href={invitationsHref(template.id)}
                              prefetch={false}
                            >
                              Lihat undangan
                            </Link>
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            disabled={pending !== undefined}
                            onSelect={() => restore(template)}
                          >
                            Pulihkan
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            variant="destructive"
                            disabled={pending !== undefined}
                            onSelect={() => setDeleting(template)}
                          >
                            Hapus permanen
                          </DropdownMenuItem>
                        </>
                      ) : (
                        <>
                          <DropdownMenuItem asChild>
                            <Link
                              href={`${PAGE}/${template.id}`}
                              prefetch={false}
                            >
                              Ubah
                            </Link>
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            asChild
                            disabled={templates.length >= MAX_MESSAGE_TEMPLATES}
                          >
                            <Link
                              href={`${PAGE}/new?from=${template.id}`}
                              prefetch={false}
                            >
                              Duplikat
                            </Link>
                          </DropdownMenuItem>
                          <DropdownMenuItem asChild>
                            <Link
                              href={invitationsHref(template.id)}
                              prefetch={false}
                            >
                              Lihat undangan
                            </Link>
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            disabled={pending !== undefined}
                            onSelect={() => setArchiving(template)}
                          >
                            Arsipkan
                          </DropdownMenuItem>
                        </>
                      )}
                    </RowActions>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      <Card
        aria-labelledby="side-defaults-heading"
        className="flex min-w-0 flex-col gap-4"
      >
        <CardHeader>
          <CardTitle asChild>
            <h2 id="side-defaults-heading" className="text-base">
              Template default untuk impor
            </h2>
          </CardTitle>
          <CardDescription>
            {anyActive
              ? "Dipakai saat impor bila kolom Templat Pesan kosong, sesuai pihak undangan. Tanpa template default, undangan memakai pesan umum. Undangan yang sudah ada tidak berubah."
              : "Template default bisa dipilih setelah ada template aktif."}
          </CardDescription>
        </CardHeader>
        {anyActive && (
          <div className="grid gap-4 sm:grid-cols-3">
            {sides.map((defaultSide) => {
              const options = sideDefaultOptions(templates, defaultSide);
              return (
                <Field key={defaultSide}>
                  <FieldLabel htmlFor={`side-default-${defaultSide}`}>
                    {templateSideLabels[defaultSide]}
                  </FieldLabel>
                  <FormSelect
                    id={`side-default-${defaultSide}`}
                    value={sideDefaults[defaultSide] ?? ""}
                    disabled={pending !== undefined}
                    emptyLabel="Tanpa template default"
                    options={options.map(({ id, name }) => [id, name] as const)}
                    onValueChange={(id) =>
                      void run(
                        `default-${defaultSide}`,
                        (token) =>
                          setSideDefault(defaultSide, id || null, token),
                        `Template default ${templateSideLabels[defaultSide]} disimpan.`,
                      )
                    }
                  />
                  {options.length === 0 && (
                    <FieldDescription>
                      Belum ada template aktif untuk pihak ini.
                    </FieldDescription>
                  )}
                </Field>
              );
            })}
          </div>
        )}
      </Card>

      {archiving && (
        <ArchiveTemplateDialog
          template={archiving}
          pending={pending === archiving.id}
          onCancel={() => setArchiving(undefined)}
          onConfirm={() => archive(archiving)}
        />
      )}

      {deleting && (
        <DeleteTemplateDialog
          template={deleting}
          pending={pending === deleting.id}
          onCancel={() => setDeleting(undefined)}
          onConfirm={() => remove(deleting)}
        />
      )}
    </div>
  );
}

/** Shared by the list and the edit page; `children` adds page-specific notes. */
export function ArchiveTemplateDialog({
  template,
  pending,
  onCancel,
  onConfirm,
  children,
}: {
  template: MessageTemplate;
  pending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  children?: ReactNode;
}) {
  return (
    <ConfirmationDialog
      id="archive-template-title"
      describedBy="archive-template-description"
      heading="Arsipkan template?"
      confirmLabel="Arsipkan template"
      pending={pending}
      onCancel={onCancel}
      onConfirm={onConfirm}
    >
      <p>
        <strong className="wrap-anywhere">{template.name}</strong>
      </p>
      {template.assignedCount > 0 ? (
        <p>
          Dipakai {count(template.assignedCount)}. Undangan tersebut tetap
          memakai template ini dan tidak dipindahkan ke template lain.{" "}
          <Link
            href={invitationsHref(template.id)}
            prefetch={false}
            className="font-medium text-foreground underline underline-offset-4"
          >
            Lihat undangan
          </Link>
        </p>
      ) : (
        <p>Belum ada undangan yang memakai template ini.</p>
      )}
      {template.isDefaultFor.length > 0 && (
        <p>
          Template ini tidak lagi menjadi template default pihak{" "}
          {sideList(template.isDefaultFor)}.
        </p>
      )}
      <p>
        Template yang diarsipkan tidak dapat dipilih untuk undangan lain dan
        dapat dipulihkan kapan saja.
      </p>
      {children}
    </ConfirmationDialog>
  );
}

function DeleteTemplateDialog({
  template,
  pending,
  onCancel,
  onConfirm,
}: {
  template: MessageTemplate;
  pending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { assignedCount, isDefaultFor } = template;
  const blocked = assignedCount > 0 || isDefaultFor.length > 0;
  return (
    <ConfirmationDialog
      id="delete-template-title"
      describedBy="delete-template-description"
      heading={blocked ? "Template masih dipakai" : "Hapus template permanen?"}
      confirmLabel="Hapus permanen"
      pendingLabel="Menghapus…"
      permanentDelete
      destructive
      confirmDisabled={blocked}
      pending={pending}
      onCancel={onCancel}
      onConfirm={onConfirm}
    >
      {blocked ? (
        <>
          <p>
            <strong className="wrap-anywhere">{template.name}</strong> belum
            dapat dihapus.
          </p>
          {assignedCount > 0 && (
            <p>
              Masih dipakai {count(assignedCount)}, termasuk undangan yang
              diarsipkan. Pilih template lain untuk undangan tersebut terlebih
              dahulu.{" "}
              <Link
                href={invitationsHref(template.id)}
                prefetch={false}
                className="font-medium text-foreground underline underline-offset-4"
              >
                Lihat undangan
              </Link>
            </p>
          )}
          {isDefaultFor.length > 0 && (
            <p>
              Masih menjadi template default pihak {sideList(isDefaultFor)}.
              Ganti template default tersebut terlebih dahulu.
            </p>
          )}
        </>
      ) : (
        <>
          <p>
            <strong className="wrap-anywhere">{template.name}</strong> akan
            dihapus permanen. Tindakan ini tidak dapat dibatalkan.
          </p>
          <p>
            Riwayat aktivitas tetap mencatat nama template ini. Nama dan kuota
            template dapat dipakai lagi.
          </p>
        </>
      )}
    </ConfirmationDialog>
  );
}
