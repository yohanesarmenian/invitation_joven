"use client";
import { ConfirmationDialog, focusOrigin } from "./confirmation-dialog";
import { ActionFeedback } from "./action-feedback";
import { WeddingSessionOption } from "./wedding-session-option";
import { MAX_ELIGIBLE_SESSIONS } from "../src/invitations/session-selection";
import {
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import type {
  AdminEventsResponse,
  AdminInvitationDetailResponse,
  CreateAdminInviteeRequest,
  UpdateAdminInviteeRequest,
} from "@wedding-invitation/api-client/src/index";
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";
import {
  createInvitee,
  deleteInvitee,
  replaceInvitationEvents,
  updateInvitee,
  type DeleteInviteeResult,
  type InviteeMutationResult,
  type ReplaceInvitationEventsResult,
} from "../src/invitations/lifecycle";
import { Button } from "./ui/button";
import { DropdownMenuItem } from "./ui/dropdown-menu";
import { RowActions } from "./row-actions";
import { Input } from "./ui/input";
import { FormSelect } from "./form-select";
import { categoryOptions } from "../src/invitations/form-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./ui/table";
import { Alert } from "./ui/alert";
import { Card, CardDescription, CardHeader, CardTitle } from "./ui/card";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldSet,
} from "./ui/field";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";

type Invitation = AdminInvitationDetailResponse["invitation"];
type Invitee = Invitation["invitees"][number];
type EventOption = AdminEventsResponse["events"][number];
type Category = Invitee["category"];
type InviteeFields = { fullName: string; category: Category; label: string };
type InviteeErrors = Partial<Record<keyof InviteeFields, string>>;
type InviteeDialog =
  | { mode: "create"; fields: InviteeFields }
  | { mode: "edit"; invitee: Invitee; fields: InviteeFields };

const emptyFields: InviteeFields = {
  fullName: "",
  category: "ADULT",
  label: "",
};
const subscribeToReadiness = () => () => {};
const clientReady = () => true;
const serverNotReady = () => false;
// A query, not a #fragment: a same-page fragment link only scrolls, it never reloads.
const reloadDetail = (invitationId: string) =>
  `/invitations/${invitationId}?tab=tamu`;
const nullable = (value: string) => {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
};

function prepareInvitee(
  fields: InviteeFields,
  expectedUpdatedAt?: string,
): {
  body: CreateAdminInviteeRequest | UpdateAdminInviteeRequest;
  errors: InviteeErrors;
} {
  const errors: InviteeErrors = {};
  if (!fields.fullName.trim()) errors.fullName = "Masukkan nama lengkap.";
  return {
    errors,
    body:
      expectedUpdatedAt === undefined
        ? {
            fullName: fields.fullName.trim(),
            category: fields.category,
            label: nullable(fields.label),
          }
        : {
            expectedUpdatedAt,
            fullName: fields.fullName.trim(),
            category: fields.category,
            label: nullable(fields.label),
          },
  };
}

function nextDetail(invitationId: string, query: string) {
  window.location.replace(`${reloadDetail(invitationId)}&${query}=1`);
}

function mutationMessage(
  result:
    InviteeMutationResult | DeleteInviteeResult | ReplaceInvitationEventsResult,
) {
  if (result.kind === "not-found") return "Data undangan tidak ditemukan.";
  if (result.kind === "validation")
    return "Tidak dapat menyimpan karena isian tidak valid. Periksa lagi isiannya.";
  if (result.kind === "rejected") return result.message;
  return "Penyimpanan belum dapat dipastikan. Muat ulang detail untuk melihat data terbaru.";
}

function eventOptions(
  events: EventOption[],
  invitation: Invitation,
): EventOption[] {
  const merged = new Map<string, EventOption>();
  for (const event of [
    ...invitation.eligibility.map((e) => e.event),
    ...events,
  ])
    merged.set(event.id, event);
  return [...merged.values()].sort(
    (a, b) => a.displayOrder - b.displayOrder || a.name.localeCompare(b.name),
  );
}

export function InviteeEventManagement({
  csrfToken,
  events,
  invitation,
}: {
  csrfToken: string;
  events: EventOption[];
  invitation: Invitation;
}) {
  const token = useRef(csrfToken);
  const notice = useRef<HTMLDivElement>(null);
  const form = useRef<HTMLFormElement>(null);
  // The dialog has no Radix Trigger; remember the opener to restore focus on close.
  const opener = useRef<HTMLElement | null>(null);
  const busy = useRef(false);
  const [message, setMessage] = useState("");
  const [reload, setReload] = useState(false);
  const [pending, setPending] = useState<
    "invitee" | "delete" | "events" | null
  >(null);
  const [dialog, setDialog] = useState<InviteeDialog | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Invitee | null>(null);
  const [errors, setErrors] = useState<InviteeErrors>({});
  const options = useMemo(
    () => eventOptions(events, invitation),
    [events, invitation],
  );
  const initialEventIds = useMemo(
    () => new Set(invitation.eligibility.map(({ event }) => event.id)),
    [invitation],
  );
  const [selectedEvents, setSelectedEvents] = useState(
    () => new Set(initialEventIds),
  );
  const overLimit = selectedEvents.size > MAX_ELIGIBLE_SESSIONS;
  // Server HTML must not offer actions before their event handlers attach.
  const hydrated = useSyncExternalStore(
    subscribeToReadiness,
    clientReady,
    serverNotReady,
  );
  const locked = !hydrated || reload || invitation.status !== "ACTIVE";

  function feedback(text: string, requiresReload = false) {
    setMessage(text);
    setReload(requiresReload);
    requestAnimationFrame(() => notice.current?.focus());
  }
  function handleCommon(
    result:
      | InviteeMutationResult
      | DeleteInviteeResult
      | ReplaceInvitationEventsResult,
  ) {
    if (result.kind === "session-ended") {
      window.location.replace(SESSION_ENDED_PATH);
      return true;
    }
    if (result.kind === "csrf") {
      token.current = result.csrfToken;
      feedback(result.message);
      return true;
    }
    return false;
  }
  function openCreate() {
    opener.current = document.activeElement as HTMLElement | null;
    setErrors({});
    setDialog({ mode: "create", fields: emptyFields });
  }
  function openEdit(invitee: Invitee) {
    opener.current = focusOrigin();
    setErrors({});
    setDialog({
      mode: "edit",
      invitee,
      fields: {
        fullName: invitee.fullName,
        category: invitee.category,
        label: invitee.label ?? "",
      },
    });
  }
  function setField<K extends keyof InviteeFields>(
    key: K,
    value: InviteeFields[K],
  ) {
    setDialog((current) =>
      current
        ? { ...current, fields: { ...current.fields, [key]: value } }
        : current,
    );
  }
  async function submitInvitee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dialog || busy.current || locked) return;
    const prepared = prepareInvitee(
      dialog.fields,
      dialog.mode === "edit" ? dialog.invitee.updatedAt : undefined,
    );
    setErrors(prepared.errors);
    if (Object.keys(prepared.errors).length) {
      feedback("Periksa kolom yang ditandai.");
      requestAnimationFrame(() =>
        form.current
          ?.querySelector<HTMLElement>('[aria-invalid="true"]:not(:disabled)')
          ?.focus(),
      );
      return;
    }
    busy.current = true;
    setPending("invitee");
    const result =
      dialog.mode === "create"
        ? await createInvitee(
            invitation.id,
            prepared.body as CreateAdminInviteeRequest,
            token.current,
          )
        : await updateInvitee(
            dialog.invitee.id,
            prepared.body as UpdateAdminInviteeRequest,
            token.current,
          );
    // Success keeps the lock until the replacement document loads.
    if (result.kind === "created") {
      nextDetail(invitation.id, "inviteeCreated");
      return;
    }
    if (result.kind === "updated") {
      nextDetail(invitation.id, "inviteeUpdated");
      return;
    }
    setPending(null);
    busy.current = false;
    if (handleCommon(result)) return;
    if (result.kind === "conflict") {
      feedback(
        dialog.mode === "edit"
          ? "Data tamu ini telah berubah. Isian Anda masih tersedia. Muat ulang detail terbaru jika siap mengganti isian."
          : "Tamu belum dapat ditambahkan karena data undangan berubah. Muat ulang detail sebelum mencoba lagi.",
      );
      return;
    }
    feedback(mutationMessage(result), result.kind === "uncertain");
  }
  async function confirmDelete() {
    if (!deleteTarget || busy.current || locked) return;
    busy.current = true;
    setPending("delete");
    const result = await deleteInvitee(deleteTarget.id, token.current);
    if (result.kind === "deleted") {
      nextDetail(invitation.id, "inviteeDeleted");
      return;
    }
    setPending(null);
    busy.current = false;
    // Close the modal first: feedback behind a modal dialog is inert.
    setDeleteTarget(null);
    if (handleCommon(result)) return;
    if (result.kind === "conflict") {
      feedback("Tamu ini tercantum dalam RSVP dan tidak dapat dihapus.");
      return;
    }
    feedback(mutationMessage(result), result.kind === "uncertain");
  }
  function toggleEvent(eventId: string, checked: boolean) {
    setSelectedEvents((current) => {
      if (checked && current.size >= MAX_ELIGIBLE_SESSIONS) return current;
      const next = new Set(current);
      if (checked) next.add(eventId);
      else next.delete(eventId);
      return next;
    });
  }
  async function saveEvents() {
    if (busy.current || locked || overLimit) return;
    const selected = options
      .filter((event) => selectedEvents.has(event.id))
      .map((event) => event.id);
    busy.current = true;
    setPending("events");
    const result = await replaceInvitationEvents(
      invitation.id,
      { eventIds: selected },
      token.current,
    );
    if (result.kind === "updated") {
      nextDetail(invitation.id, "eventsUpdated");
      return;
    }
    setPending(null);
    busy.current = false;
    if (handleCommon(result)) return;
    if (result.kind === "conflict") {
      feedback(
        "Pilihan acara bertentangan dengan RSVP yang tersimpan. Muat ulang detail, lalu ulangi perubahan Anda.",
      );
      return;
    }
    feedback(mutationMessage(result), result.kind === "uncertain");
  }
  const errorProps = (id: keyof InviteeFields) => ({
    "aria-invalid": Boolean(errors[id]),
    "aria-describedby": errors[id] ? `${id}-error` : undefined,
  });
  const sortedInvitees = [...invitation.invitees].sort(
    (a, b) =>
      a.displayOrder - b.displayOrder || a.fullName.localeCompare(b.fullName),
  );

  // Rendered inside the open invitee form so its feedback is not hidden behind the backdrop.
  const noticeBlock = (
    <div ref={notice} tabIndex={-1}>
      {message && <ActionFeedback tone="error">{message}</ActionFeedback>}
      {reload && (
        <Button asChild variant="secondary">
          <a href={reloadDetail(invitation.id)}>Muat ulang detail terbaru</a>
        </Button>
      )}
    </div>
  );

  return (
    <>
      {!dialog && noticeBlock}
      {invitation.status !== "ACTIVE" && (
        <FieldDescription>
          Undangan yang diarsipkan tidak dapat diubah.
        </FieldDescription>
      )}
      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <CardHeader>
            <CardTitle asChild className="text-base">
              <h2>Daftar tamu</h2>
            </CardTitle>
            <CardDescription>
              Tambah, ubah, atau hapus tamu dalam undangan ini.
            </CardDescription>
          </CardHeader>
          <Button
            variant="secondary"
            className="max-sm:w-full"
            disabled={locked || pending !== null}
            onClick={openCreate}
            type="button"
          >
            Tambah tamu
          </Button>
        </div>
        <Table
          className="table-fixed sm:min-w-[480px]"
          containerProps={{
            role: "region",
            "aria-label": "Tabel tamu",
            tabIndex: 0,
          }}
        >
          <TableHeader>
            <TableRow>
              <TableHead scope="col" className="text-muted-foreground">
                Nama
              </TableHead>
              {/* Below sm these join the name cell so the row menu stays on screen. */}
              <TableHead
                scope="col"
                className="text-muted-foreground max-sm:hidden"
              >
                Kategori
              </TableHead>
              <TableHead
                scope="col"
                className="text-muted-foreground max-sm:hidden"
              >
                Label
              </TableHead>
              <TableHead scope="col" className="w-14">
                <span className="sr-only">Tindakan</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sortedInvitees.map((invitee) => (
              <TableRow key={invitee.id}>
                <TableHead
                  scope="row"
                  className="h-auto py-2 whitespace-normal wrap-anywhere"
                >
                  <span className="block">{invitee.fullName}</span>
                  <span className="block text-sm font-normal text-muted-foreground sm:hidden">
                    {invitee.category === "ADULT" ? "Dewasa" : "Anak"}
                    {invitee.label && ` · ${invitee.label}`}
                  </span>
                </TableHead>
                <TableCell className="wrap-anywhere max-sm:hidden">
                  {invitee.category === "ADULT" ? "Dewasa" : "Anak"}
                </TableCell>
                <TableCell className="wrap-anywhere max-sm:hidden">
                  {invitee.label ?? "Tidak ada"}
                </TableCell>
                <TableCell className="text-end">
                  <RowActions label={`Aksi untuk ${invitee.fullName}`}>
                    <DropdownMenuItem
                      disabled={locked || pending !== null}
                      onSelect={() => openEdit(invitee)}
                    >
                      Ubah
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      variant="destructive"
                      disabled={locked || pending !== null}
                      onSelect={() => setDeleteTarget(invitee)}
                    >
                      Hapus
                    </DropdownMenuItem>
                  </RowActions>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      <Card
        className="flex flex-col gap-4"
        aria-labelledby="eligible-events-title"
      >
        <CardHeader>
          <CardTitle asChild className="text-base">
            <h2 id="eligible-events-title" tabIndex={-1}>
              Acara yang dapat dihadiri
            </h2>
          </CardTitle>
          <CardDescription id="edit-session-limit">
            Pilih maksimal dua acara. Pilihan ini menggantikan pilihan
            sebelumnya. Acara yang sudah ada di RSVP tidak dapat dihapus.
          </CardDescription>
        </CardHeader>
        {initialEventIds.size > MAX_ELIGIBLE_SESSIONS && (
          <Alert variant="warning" role={undefined} className="my-0 text-sm">
            Undangan ini memiliki lebih dari dua acara, jadi tamu belum dapat
            menjawab RSVP. Kurangi pilihan menjadi dua, lalu simpan.
          </Alert>
        )}
        <p className="text-sm font-semibold" role="status">
          {initialEventIds.size} acara saat ini · {selectedEvents.size} dipilih
          untuk pembaruan ini
        </p>
        <div
          className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] gap-2.5"
          role="group"
          aria-label="Pilihan acara baru"
        >
          {options.map((event) => {
            const checked = selectedEvents.has(event.id);
            return (
              <WeddingSessionOption
                key={event.id}
                session={event}
                checked={checked}
                current={initialEventIds.has(event.id)}
                describedBy="edit-session-limit"
                disabled={
                  locked ||
                  pending !== null ||
                  (!event.isActive && !initialEventIds.has(event.id)) ||
                  (!checked && selectedEvents.size >= MAX_ELIGIBLE_SESSIONS)
                }
                onChange={(select) => toggleEvent(event.id, select)}
              />
            );
          })}
        </div>
        {selectedEvents.size === 0 && (
          <Alert variant="warning" role={undefined} className="my-0 text-sm">
            Jika disimpan tanpa acara, semua acara yang boleh dihapus akan
            dihapus dari undangan ini.
          </Alert>
        )}
        <p role="status" aria-live="polite">
          {pending === "events" ? "Menyimpan pilihan acara…" : ""}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={locked || pending !== null || overLimit}
            onClick={saveEvents}
            type="button"
          >
            {pending === "events" ? "Menyimpan…" : "Simpan pilihan acara"}
          </Button>
          <a
            className="self-center text-sm underline underline-offset-4"
            href={reloadDetail(invitation.id)}
          >
            Muat ulang detail terbaru
          </a>
        </div>
      </Card>
      {dialog && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && pending === null) setDialog(null);
          }}
        >
          <DialogContent
            aria-describedby={undefined}
            onEscapeKeyDown={(event) => {
              if (pending !== null) event.preventDefault();
            }}
            // A stray click outside must not discard typed guest data.
            onInteractOutside={(event) => event.preventDefault()}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              if (document.activeElement === document.body)
                opener.current?.focus();
            }}
          >
            <form
              aria-label={
                dialog.mode === "create" ? "Tambah tamu" : "Ubah tamu"
              }
              className="flex flex-col gap-4"
              noValidate
              onSubmit={submitInvitee}
              ref={form}
            >
              <DialogTitle>
                {dialog.mode === "create" ? "Tambah tamu" : "Ubah tamu"}
              </DialogTitle>
              {noticeBlock}
              <FieldSet disabled={pending === "invitee" || locked}>
                <Field data-invalid={Boolean(errors.fullName) || undefined}>
                  <FieldLabel htmlFor="invitee-fullName">
                    Nama lengkap (wajib)
                  </FieldLabel>
                  <Input
                    id="invitee-fullName"
                    required
                    value={dialog.fields.fullName}
                    onChange={(event) =>
                      setField("fullName", event.target.value)
                    }
                    {...errorProps("fullName")}
                  />
                  {errors.fullName && (
                    <FieldError id="fullName-error" role={undefined}>
                      {errors.fullName}
                    </FieldError>
                  )}
                </Field>
                <Field>
                  <FieldLabel htmlFor="invitee-category">Kategori</FieldLabel>
                  <FormSelect
                    id="invitee-category"
                    options={categoryOptions}
                    value={dialog.fields.category}
                    onValueChange={(category) =>
                      setField("category", category as Category)
                    }
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="invitee-label">Label</FieldLabel>
                  <Input
                    id="invitee-label"
                    value={dialog.fields.label}
                    onChange={(event) => setField("label", event.target.value)}
                  />
                </Field>
              </FieldSet>
              <p role="status" aria-live="polite">
                {pending === "invitee" ? "Menyimpan data tamu…" : ""}
              </p>
              <div className="flex flex-wrap items-center gap-4 max-sm:flex-col max-sm:items-stretch">
                <Button disabled={locked || pending !== null} type="submit">
                  {pending === "invitee"
                    ? "Menyimpan…"
                    : dialog.mode === "create"
                      ? "Tambah tamu"
                      : "Simpan tamu"}
                </Button>
                <Button
                  variant="secondary"
                  disabled={pending !== null}
                  onClick={() => setDialog(null)}
                  type="button"
                >
                  Batal
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}
      {deleteTarget && (
        <ConfirmationDialog
          heading="Hapus tamu"
          id="delete-invitee-title"
          describedBy="delete-invitee-desc"
          confirmLabel="Hapus tamu"
          destructive
          pending={pending !== null}
          pendingLabel="Menghapus…"
          confirmDisabled={locked}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={confirmDelete}
        >
          <p>
            Hapus {deleteTarget.fullName}? Tamu yang tercantum dalam RSVP tidak
            dapat dihapus.
          </p>
        </ConfirmationDialog>
      )}
    </>
  );
}
