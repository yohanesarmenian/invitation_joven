"use client";
import { useSearchParams } from "next/navigation";
import {
  keepListReturn,
  readListReturn,
  withListReturn,
} from "../lib/list-return";
import { focusOrigin } from "./confirmation-dialog";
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
  UpdateAdminInviteeRequest,
} from "@wedding-invitation/api-client/src/index";
import { sessionEnded } from "../src/auth/session-expiry";
import {
  replaceInvitationEvents,
  updateInvitee,
  type InviteeMutationResult,
  type ReplaceInvitationEventsResult,
} from "../src/invitations/lifecycle";
import { Button } from "./ui/button";
import { DropdownMenuItem } from "./ui/dropdown-menu";
import { RowActions } from "./row-actions";
import { Input } from "./ui/input";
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
import { Dialog, DialogContent, DialogFooter, DialogTitle } from "./ui/dialog";
import { FormActions } from "./ui/form-actions";

type Invitation = AdminInvitationDetailResponse["invitation"];
type Invitee = Invitation["invitees"][number];
type EventOption = AdminEventsResponse["events"][number];
type InviteeFields = { fullName: string; label: string };
type InviteeErrors = Partial<Record<keyof InviteeFields, string>>;
type InviteeDialog = { invitee: Invitee; fields: InviteeFields };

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
  expectedUpdatedAt: string,
): { body: UpdateAdminInviteeRequest; errors: InviteeErrors } {
  const errors: InviteeErrors = {};
  if (!fields.fullName.trim()) errors.fullName = "Masukkan nama lengkap.";
  return {
    errors,
    body: {
      expectedUpdatedAt,
      fullName: fields.fullName.trim(),
      label: nullable(fields.label),
    },
  };
}

function nextDetail(invitationId: string, query: string) {
  window.location.replace(
    keepListReturn(`${reloadDetail(invitationId)}&${query}=1`),
  );
}

function mutationMessage(
  result: InviteeMutationResult | ReplaceInvitationEventsResult,
) {
  if (result.kind === "not-found") return "Data undangan tidak ditemukan.";
  if (result.kind === "validation")
    return "Tidak dapat menyimpan karena isian tidak valid. Periksa lagi isiannya.";
  if (result.kind === "rejected") return result.message;
  return "Perubahan acara mungkin sudah tersimpan. Muat ulang detail untuk memeriksanya sebelum mencoba lagi.";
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
  const reloadHref = withListReturn(
    reloadDetail(invitation.id),
    readListReturn(
      `/invitations/${invitation.id}`,
      useSearchParams().getAll("back"),
    )?.href,
  );
  const token = useRef(csrfToken);
  const notice = useRef<HTMLDivElement>(null);
  const form = useRef<HTMLFormElement>(null);
  // The dialog has no Radix Trigger; remember the opener to restore focus on close.
  const opener = useRef<HTMLElement | null>(null);
  const busy = useRef(false);
  const [message, setMessage] = useState("");
  const [reload, setReload] = useState(false);
  const [pending, setPending] = useState<"invitee" | "events" | null>(null);
  const [dialog, setDialog] = useState<InviteeDialog | null>(null);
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
    result: InviteeMutationResult | ReplaceInvitationEventsResult,
  ) {
    if (result.kind === "session-ended") {
      sessionEnded();
      return true;
    }
    if (result.kind === "csrf") {
      token.current = result.csrfToken;
      feedback(result.message);
      return true;
    }
    return false;
  }
  function openEdit(invitee: Invitee) {
    opener.current = focusOrigin();
    setErrors({});
    setDialog({
      invitee,
      fields: { fullName: invitee.fullName, label: invitee.label ?? "" },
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
    const prepared = prepareInvitee(dialog.fields, dialog.invitee.updatedAt);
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
    const result = await updateInvitee(
      dialog.invitee.id,
      prepared.body,
      token.current,
    );
    // Success keeps the lock until the replacement document loads.
    if (result.kind === "updated") {
      nextDetail(invitation.id, "inviteeUpdated");
      return;
    }
    setPending(null);
    busy.current = false;
    if (handleCommon(result)) return;
    if (result.kind === "conflict") {
      feedback(
        "Data tamu ini telah berubah. Isian Anda masih tersedia. Muat ulang detail terbaru jika siap mengganti isian.",
      );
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
          <a href={reloadHref}>Muat ulang detail terbaru</a>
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
              Satu nama untuk undangan ini, misalnya &ldquo;Budi &amp;
              Sisca&rdquo;.
            </CardDescription>
          </CardHeader>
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
              {/* Below sm the label joins the name cell so the row menu stays on screen. */}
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
                  {invitee.label && (
                    <span className="block text-sm font-normal text-muted-foreground sm:hidden">
                      {invitee.label}
                    </span>
                  )}
                </TableHead>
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
              Acara dalam undangan ini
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
        <FormActions>
          <Button asChild variant="secondary">
            <a href={reloadHref}>Muat ulang detail terbaru</a>
          </Button>
          <Button
            disabled={locked || pending !== null || overLimit}
            onClick={saveEvents}
            type="button"
          >
            {pending === "events" ? "Menyimpan…" : "Simpan pilihan acara"}
          </Button>
        </FormActions>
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
              aria-label="Ubah tamu"
              className="flex flex-col gap-4"
              noValidate
              onSubmit={submitInvitee}
              ref={form}
            >
              <DialogTitle>Ubah tamu</DialogTitle>
              {noticeBlock}
              <FieldSet disabled={pending === "invitee" || locked}>
                <Field data-invalid={Boolean(errors.fullName) || undefined}>
                  <FieldLabel htmlFor="invitee-fullName">
                    Nama lengkap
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
                  <FieldLabel htmlFor="invitee-label">
                    Label (opsional)
                  </FieldLabel>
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
              <DialogFooter>
                <Button
                  variant="secondary"
                  disabled={pending !== null}
                  onClick={() => setDialog(null)}
                  type="button"
                >
                  Batal
                </Button>
                <Button disabled={locked || pending !== null} type="submit">
                  {pending === "invitee" ? "Menyimpan…" : "Simpan perubahan"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
