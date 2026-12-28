"use client";
import { ConfirmationDialog } from "./confirmation-dialog";
import { ActionFeedback } from "./action-feedback";
import { useId, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type {
  AdminInvitationDetailResponse,
  AdminRsvpDetailResponse,
  OverrideAdminRsvpRequest,
} from "@wedding-invitation/api-client/src/index";
import { sessionEnded } from "../src/auth/session-expiry";
import { useDraftProtection } from "../src/auth/draft-protection";
import { childLimit } from "../src/invitations/child-limit";
import {
  overrideRsvp,
  UNCERTAIN_RSVP_OVERRIDE,
  type OverrideRsvpResult,
} from "../src/rsvps/override";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { Checkbox } from "./ui/checkbox";
import { RadioGroup, RadioGroupItem } from "./ui/radio-group";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "./ui/field";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "./ui/sheet";

type Rsvp = AdminRsvpDetailResponse["rsvp"];
type SavedAnswer = Pick<
  Rsvp,
  "status" | "attendees" | "eventSelections" | "dietaryNotes"
>;
const NO_ANSWER: SavedAnswer = {
  status: "PENDING",
  attendees: [],
  eventSelections: [],
  dietaryNotes: null,
};
type Invitation = AdminInvitationDetailResponse["invitation"];
type OverrideStatus = OverrideAdminRsvpRequest["status"];
type AttendeeType = OverrideAdminRsvpRequest["attendees"][number]["type"];

type EventField = {
  attending: boolean;
  expectedAttendeeCount: string;
};
type FormErrors = Partial<{
  reason: string;
  attendee: string;
  eventSelections: string;
  dietaryNotes: string;
}>;

const REASON_LIMIT = 500;
// Floated so the legend sits inside the fieldset border instead of straddling it.
const legendClass = "float-left w-full font-semibold text-primary";
const cpLength = (value: string) => Array.from(value).length;
const nullableText = (value: string) => {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
};

export function codePointCount(value: string) {
  return cpLength(value);
}

function statusLabel(status: SavedAnswer["status"]) {
  return status === "ACCEPTED"
    ? "Hadir"
    : status === "DECLINED"
      ? "Tidak hadir"
      : "Belum menjawab";
}

function currentQuantity(rsvp: SavedAnswer, type: AttendeeType) {
  return rsvp.attendees
    .filter((attendee) => attendee.type === type)
    .reduce((total, attendee) => total + attendee.quantity, 0);
}

function currentTotal(rsvp: SavedAnswer) {
  return rsvp.attendees.reduce((sum, attendee) => sum + attendee.quantity, 0);
}

function attendeeTotal(
  selectedNamedIds: string[],
  plusOneQuantity: string,
  childQuantity: string,
) {
  return (
    selectedNamedIds.length +
    Number(plusOneQuantity || 0) +
    Number(childQuantity || 0)
  );
}

function selectedNamed(rsvp: SavedAnswer) {
  return rsvp.attendees
    .filter(
      (attendee) => attendee.type === "NAMED_INVITEE" && attendee.inviteeId,
    )
    .map((attendee) => attendee.inviteeId!)
    .filter((id, index, all) => all.indexOf(id) === index);
}

function namedInviteeOptions(invitation: Invitation, rsvp: SavedAnswer) {
  const rows = new Map<
    string,
    { id: string; label: string; inactive: boolean }
  >();
  for (const invitee of invitation.invitees)
    rows.set(invitee.id, {
      id: invitee.id,
      label: invitee.fullName,
      inactive: false,
    });
  for (const attendee of rsvp.attendees) {
    if (attendee.type !== "NAMED_INVITEE" || !attendee.inviteeId) continue;
    if (!rows.has(attendee.inviteeId))
      rows.set(attendee.inviteeId, {
        id: attendee.inviteeId,
        label: attendee.displayName ?? "Tamu dari catatan lama",
        inactive: true,
      });
  }
  return [...rows.values()].sort((a, b) => a.label.localeCompare(b.label));
}

/** Sessions that take an RSVP answer; the server refuses selections for any other. */
function answerableEvents(invitation: Invitation) {
  return invitation.eligibility.filter((entry) => entry.rsvpRequired);
}

function initialEvents(
  invitation: Invitation,
  rsvp: SavedAnswer,
): Record<string, EventField> {
  const current = new Map(
    rsvp.eventSelections.map((selection) => [selection.event.id, selection]),
  );
  const total = currentTotal(rsvp);
  return Object.fromEntries(
    answerableEvents(invitation).map(({ event }) => {
      const persisted = current.get(event.id);
      return [
        event.id,
        {
          attending: persisted?.attending ?? false,
          expectedAttendeeCount: String(
            persisted?.expectedAttendeeCount ?? (total || ""),
          ),
        },
      ];
    }),
  );
}

export function prepareOverridePayload(input: {
  /** Null writes the first answer and fails if one was saved meanwhile. */
  expectedVersion: number | null;
  status: OverrideStatus;
  selectedNamedIds: string[];
  plusOneQuantity: string;
  childQuantity: string;
  childLimit: number;
  eventFields: Record<string, EventField>;
  dietaryNotes: string;
  overrideReason: string;
  guestSelfServiceDisabled: boolean;
}): { body?: OverrideAdminRsvpRequest; errors: FormErrors } {
  const reason = input.overrideReason.trim();
  const errors: FormErrors = {};
  if (!reason) errors.reason = "Tulis alasan perubahan.";
  else if (cpLength(reason) > REASON_LIMIT)
    errors.reason = `Alasan maksimal ${REASON_LIMIT} karakter.`;

  const dietaryNotes = nullableText(input.dietaryNotes);
  if (dietaryNotes && cpLength(dietaryNotes) > REASON_LIMIT)
    errors.dietaryNotes = `Catatan makanan maksimal ${REASON_LIMIT} karakter.`;

  if (input.status === "DECLINED") {
    return Object.keys(errors).length
      ? { errors }
      : {
          errors,
          body: {
            attendees: [],
            dietaryNotes: null,
            eventSelections: [],
            expectedVersion: input.expectedVersion,
            guestSelfServiceDisabled: false,
            overrideReason: reason,
            status: "DECLINED",
          },
        };
  }

  const plusOne = Number(input.plusOneQuantity || 0);
  const children = Number(input.childQuantity || 0);
  if (
    !Number.isSafeInteger(plusOne) ||
    plusOne < 0 ||
    !Number.isSafeInteger(children) ||
    children < 0
  )
    errors.attendee = "Jumlah tamu harus bilangan bulat nol atau lebih.";
  else if (children > input.childLimit)
    errors.attendee = `Anak tambahan maksimal ${input.childLimit}.`;

  const attendees: OverrideAdminRsvpRequest["attendees"] = [
    ...input.selectedNamedIds.map((inviteeId) => ({
      type: "NAMED_INVITEE" as const,
      inviteeId,
      quantity: 1,
    })),
  ];
  if (plusOne > 0)
    attendees.push({ type: "PLUS_ONE", inviteeId: null, quantity: plusOne });
  if (children > 0)
    attendees.push({
      type: "ADDITIONAL_CHILD",
      inviteeId: null,
      quantity: children,
    });
  if (!attendees.length)
    errors.attendee = "Pilih setidaknya satu tamu yang akan hadir.";

  const eventSelections = Object.entries(input.eventFields)
    .filter(([, field]) => field.attending)
    .map(([eventId, field]) => ({
      eventId,
      attending: true,
      expectedAttendeeCount: Number(field.expectedAttendeeCount || 0),
    }));
  if (!eventSelections.length)
    errors.eventSelections = "Pilih setidaknya satu acara yang diizinkan.";
  if (
    eventSelections.some(
      (selection) =>
        !Number.isSafeInteger(selection.expectedAttendeeCount) ||
        selection.expectedAttendeeCount < 1,
    )
  )
    errors.eventSelections =
      "Perkiraan jumlah tamu harus bilangan bulat minimal satu.";

  return Object.keys(errors).length
    ? { errors }
    : {
        errors,
        body: {
          attendees,
          dietaryNotes,
          eventSelections,
          expectedVersion: input.expectedVersion,
          guestSelfServiceDisabled: input.guestSelfServiceDisabled,
          overrideReason: reason,
          status: "ACCEPTED",
        },
      };
}

function resultMessage(result: OverrideRsvpResult) {
  if (result.kind === "not-found") return "RSVP atau undangan tidak ditemukan.";
  if (result.kind === "validation")
    return "Perubahan ditolak. Periksa tamu, acara, kuota, dan alasan sebelum mengirim kembali.";
  if (result.kind === "rejected") return result.message;
  return UNCERTAIN_RSVP_OVERRIDE;
}

type OverrideProps = {
  csrfToken: string;
  invitation: Invitation;
  /** Null when nobody has answered yet: the sheet records the first answer. */
  rsvp: Rsvp | null;
  expectedVersion: number | null;
};

export function RsvpOverrideForm(props: OverrideProps) {
  const router = useRouter();
  return (
    <OverrideEditor
      key={`${props.invitation.id}:${props.expectedVersion}`}
      {...props}
      onSaved={() => {
        toast.success("RSVP disimpan.");
        router.refresh();
      }}
    />
  );
}

function OverrideEditor({
  csrfToken,
  invitation,
  rsvp: detail,
  expectedVersion,
  onSaved,
}: OverrideProps & { onSaved: () => void }) {
  const rsvp: SavedAnswer = detail ?? NO_ANSWER;
  const answered = rsvp.status !== "PENDING";
  const guestAnswer = answered && detail?.submittedByAdmin === false;
  const verb = answered ? "Ubah" : "Isi";
  const token = useRef(csrfToken);
  const notice = useRef<HTMLDivElement>(null);
  const firstInvalid = useRef<HTMLFormElement>(null);
  const busy = useRef(false);
  const idBase = useId();
  const [expanded, setExpanded] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [reload, setReload] = useState(false);
  const [message, setMessage] = useState("");
  const [errors, setErrors] = useState<FormErrors>({});
  const [status, setStatus] = useState<OverrideStatus>(
    rsvp.status === "DECLINED" ? "DECLINED" : "ACCEPTED",
  );
  const [selectedNamedIds, setSelectedNamedIds] = useState(() =>
    selectedNamed(rsvp),
  );
  const [plusOneQuantity, setPlusOneQuantity] = useState(() =>
    String(currentQuantity(rsvp, "PLUS_ONE")),
  );
  const [childQuantity, setChildQuantity] = useState(() =>
    String(currentQuantity(rsvp, "ADDITIONAL_CHILD")),
  );
  const [dietaryNotes, setDietaryNotes] = useState(rsvp.dietaryNotes ?? "");
  const [overrideReason, setOverrideReason] = useState("");
  const [eventFields, setEventFields] = useState(() =>
    initialEvents(invitation, rsvp),
  );
  const savedGuestFormOff = detail?.guestSelfServiceDisabled ?? false;
  const [guestFormOff, setGuestFormOff] = useState(savedGuestFormOff);
  const nextGuestFormOff = status === "ACCEPTED" && guestFormOff;
  const values = JSON.stringify([
    status,
    selectedNamedIds,
    plusOneQuantity,
    childQuantity,
    dietaryNotes,
    overrideReason,
    eventFields,
    guestFormOff,
  ]);
  const [initialValues] = useState(values);
  useDraftProtection(expanded && values !== initialValues);
  const namedOptions = useMemo(
    () => namedInviteeOptions(invitation, detail ?? NO_ANSWER),
    [invitation, detail],
  );
  const reasonCount = cpLength(overrideReason.trim());
  const dietaryCount = cpLength(dietaryNotes.trim());
  const attendeeCount = attendeeTotal(
    selectedNamedIds,
    plusOneQuantity,
    childQuantity,
  );
  const savedCount = currentTotal(rsvp);
  const nextCount = status === "ACCEPTED" ? attendeeCount : 0;
  const locked = reload || invitation.status !== "ACTIVE";
  const maxChildren = childLimit(invitation.maxAdditionalChildren);

  function feedback(text: string, requiresReload = false) {
    setMessage(text);
    setReload(requiresReload);
    requestAnimationFrame(() => notice.current?.focus());
  }

  function toggleNamed(inviteeId: string, checked: boolean) {
    setSelectedNamedIds((current) =>
      checked
        ? [...current, inviteeId].filter(
            (id, index, all) => all.indexOf(id) === index,
          )
        : current.filter((id) => id !== inviteeId),
    );
  }

  function updateEvent(eventId: string, field: Partial<EventField>) {
    setEventFields((current) => ({
      ...current,
      [eventId]: { ...current[eventId]!, ...field },
    }));
  }

  function validate() {
    const prepared = prepareOverridePayload({
      expectedVersion,
      status,
      selectedNamedIds,
      plusOneQuantity,
      childQuantity,
      childLimit: maxChildren,
      eventFields,
      dietaryNotes,
      overrideReason,
      guestSelfServiceDisabled: guestFormOff,
    });
    setErrors(prepared.errors);
    // Fixed fields clear the banner; only conflicts and unknown outcomes keep theirs.
    if (prepared.body && !reload) setMessage("");
    if (!prepared.body) {
      feedback("Periksa kolom yang ditandai.");
      requestAnimationFrame(() =>
        firstInvalid.current
          ?.querySelector<HTMLElement>('[aria-invalid="true"]:not(:disabled)')
          ?.focus(),
      );
    }
    return prepared.body;
  }

  function requestConfirmation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current || locked) return;
    if (!validate()) return;
    setConfirming(true);
  }

  async function submitOverride() {
    if (busy.current || locked) return;
    const body = validate();
    if (!body) {
      setConfirming(false);
      return;
    }
    busy.current = true;
    setPending(true);
    const result = await overrideRsvp(invitation.id, body, token.current);
    setPending(false);
    busy.current = false;
    if (result.kind === "overridden") {
      setConfirming(false);
      setExpanded(false);
      setReload(true);
      onSaved();
      return;
    }
    setConfirming(false);
    if (result.kind === "session-ended") {
      sessionEnded();
      return;
    }
    if (result.kind === "csrf") {
      token.current = result.csrfToken;
      feedback(result.message);
      return;
    }
    if (result.kind === "conflict") {
      feedback(
        answered
          ? "RSVP ini sudah berubah sejak Anda membukanya. Muat ulang detail RSVP untuk melihat versi terbaru."
          : "Undangan ini baru saja dijawab. Muat ulang untuk melihat jawaban terbaru sebelum mengubahnya.",
        true,
      );
      return;
    }
    feedback(resultMessage(result), result.kind === "uncertain");
  }

  return (
    <>
      <Button
        disabled={invitation.status !== "ACTIVE" || pending}
        onClick={() => setExpanded(true)}
        type="button"
        variant="secondary"
      >
        {verb} RSVP
      </Button>
      <Sheet open={expanded} onOpenChange={setExpanded}>
        <SheetContent className="w-full gap-0 p-0 sm:max-w-xl">
          <SheetHeader className="border-b">
            <SheetTitle className="text-lg font-semibold">
              {verb} RSVP sebagai pemilik
            </SheetTitle>
            <SheetDescription>
              {answered
                ? "Ganti RSVP yang tersimpan."
                : "Catat jawaban yang Anda terima dari tamu."}{" "}
              Pemilik dapat melewati batas waktu RSVP; aturan RSVP lainnya tetap
              berlaku.
            </SheetDescription>
          </SheetHeader>
          <div className="flex flex-col gap-4 p-4">
            <div ref={notice} tabIndex={-1}>
              {message && (
                <ActionFeedback
                  tone={reload ? "warning" : "error"}
                  action={
                    reload && (
                      <Button asChild size="sm" variant="secondary">
                        <a
                          href={
                            detail
                              ? `/rsvps/${detail.id}`
                              : `/invitations/${invitation.id}?tab=aktivitas`
                          }
                        >
                          {detail ? "Muat ulang detail RSVP" : "Muat ulang"}
                        </a>
                      </Button>
                    )
                  }
                >
                  {message}
                </ActionFeedback>
              )}
            </div>
            <form
              id={`${idBase}-form`}
              aria-label={`${verb} RSVP sebagai pemilik`}
              className="grid grid-cols-1 gap-4"
              noValidate
              onSubmit={requestConfirmation}
              ref={firstInvalid}
            >
              {guestAnswer && (
                <ActionFeedback
                  tone="warning"
                  data-testid="guest-answer-notice"
                >
                  Tamu sudah menjawab sendiri: {statusLabel(rsvp.status)}
                  {rsvp.status === "ACCEPTED" &&
                    `, ${currentTotal(rsvp)} orang`}
                  . Menyimpan perubahan ini mengganti jawaban tamu, dan
                  perubahan dicatat atas nama Anda.
                </ActionFeedback>
              )}
              {detail && (
                <FieldDescription>
                  Catatan tamu (hanya baca):{" "}
                  {detail.guestNote ?? "Tidak ada catatan tamu"}.
                </FieldDescription>
              )}
              <FieldSet
                className="min-w-0 border-t pt-4"
                disabled={locked || pending}
              >
                <FieldLegend className={legendClass}>Status baru</FieldLegend>
                <RadioGroup
                  disabled={locked || pending}
                  name="rsvp-status"
                  onValueChange={(value) => setStatus(value as OverrideStatus)}
                  value={status}
                >
                  <Field orientation="horizontal">
                    <RadioGroupItem
                      id={`${idBase}-accepted`}
                      value="ACCEPTED"
                    />
                    <FieldLabel htmlFor={`${idBase}-accepted`}>
                      Hadir
                    </FieldLabel>
                  </Field>
                  <Field orientation="horizontal">
                    <RadioGroupItem
                      id={`${idBase}-declined`}
                      value="DECLINED"
                    />
                    <FieldLabel htmlFor={`${idBase}-declined`}>
                      Tidak hadir
                    </FieldLabel>
                  </Field>
                </RadioGroup>
              </FieldSet>
              {status === "ACCEPTED" && (
                <>
                  <Field orientation="horizontal">
                    <Checkbox
                      checked={guestFormOff}
                      disabled={locked || pending}
                      id={`${idBase}-guest-form-off`}
                      onCheckedChange={(checked) =>
                        setGuestFormOff(checked === true)
                      }
                    />
                    <FieldLabel htmlFor={`${idBase}-guest-form-off`}>
                      <span>
                        Tanpa RSVP dari tamu
                        <span className="block text-sm font-normal text-muted-foreground">
                          Tamu melihat undangan tanpa formulir RSVP.
                        </span>
                      </span>
                    </FieldLabel>
                  </Field>
                  <FieldSet
                    className="min-w-0 border-t pt-4"
                    aria-describedby={
                      errors.attendee ? "attendee-error" : undefined
                    }
                    disabled={locked || pending}
                  >
                    <FieldLegend className={legendClass}>
                      Rincian tamu
                    </FieldLegend>
                    {namedOptions.map((invitee) => (
                      <Field orientation="horizontal" key={invitee.id}>
                        <Checkbox
                          checked={selectedNamedIds.includes(invitee.id)}
                          id={`${idBase}-named-${invitee.id}`}
                          onCheckedChange={(checked) =>
                            toggleNamed(invitee.id, checked === true)
                          }
                        />
                        <FieldLabel htmlFor={`${idBase}-named-${invitee.id}`}>
                          <span>
                            {invitee.label}
                            <span className="block text-sm font-normal text-muted-foreground">
                              {invitee.inactive
                                ? "Tamu tercatat dalam RSVP lama dan sudah tidak tercantum dalam daftar tamu."
                                : "Tamu diundang"}
                            </span>
                          </span>
                        </FieldLabel>
                      </Field>
                    ))}
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <Field>
                        <FieldLabel htmlFor={`${idBase}-plus-one`}>
                          Jumlah pendamping
                        </FieldLabel>
                        <Input
                          id={`${idBase}-plus-one`}
                          inputMode="numeric"
                          min="0"
                          step="1"
                          type="number"
                          value={plusOneQuantity}
                          onChange={(event) =>
                            setPlusOneQuantity(event.target.value)
                          }
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor={`${idBase}-children`}>
                          Anak tambahan
                        </FieldLabel>
                        <Input
                          id={`${idBase}-children`}
                          inputMode="numeric"
                          max={maxChildren}
                          min="0"
                          step="1"
                          type="number"
                          value={childQuantity}
                          onChange={(event) =>
                            setChildQuantity(event.target.value)
                          }
                        />
                      </Field>
                    </div>
                    <FieldDescription>
                      Jumlah tamu yang akan hadir: {attendeeCount}
                    </FieldDescription>
                    {errors.attendee && (
                      <FieldError id="attendee-error">
                        {errors.attendee}
                      </FieldError>
                    )}
                  </FieldSet>
                  <FieldSet
                    className="min-w-0 border-t pt-4"
                    aria-describedby={
                      errors.eventSelections
                        ? "eventSelections-error"
                        : undefined
                    }
                    disabled={locked || pending}
                  >
                    <FieldLegend className={legendClass}>
                      Pilihan acara yang dapat dihadiri
                    </FieldLegend>
                    {answerableEvents(invitation).map(({ event }) => (
                      <div
                        className="grid grid-cols-1 items-end gap-4 border-t py-3 first-of-type:border-t-0 sm:grid-cols-2"
                        key={event.id}
                      >
                        <Field orientation="horizontal">
                          <Checkbox
                            checked={eventFields[event.id]?.attending ?? false}
                            disabled={!event.isActive}
                            id={`${idBase}-event-${event.id}`}
                            onCheckedChange={(checked) =>
                              updateEvent(event.id, {
                                attending: checked === true,
                              })
                            }
                          />
                          <FieldLabel htmlFor={`${idBase}-event-${event.id}`}>
                            <span>
                              {event.name}
                              <span className="block text-sm font-normal text-muted-foreground">
                                {event.isActive
                                  ? "Acara yang diizinkan"
                                  : "Acara nonaktif"}
                              </span>
                            </span>
                          </FieldLabel>
                        </Field>
                        <Field>
                          <FieldLabel htmlFor={`${idBase}-count-${event.id}`}>
                            Perkiraan jumlah tamu
                          </FieldLabel>
                          <Input
                            id={`${idBase}-count-${event.id}`}
                            disabled={
                              !(eventFields[event.id]?.attending ?? false) ||
                              !event.isActive
                            }
                            inputMode="numeric"
                            min="1"
                            step="1"
                            type="number"
                            value={
                              eventFields[event.id]?.expectedAttendeeCount ?? ""
                            }
                            onChange={(change) =>
                              updateEvent(event.id, {
                                expectedAttendeeCount: change.target.value,
                              })
                            }
                          />
                        </Field>
                      </div>
                    ))}
                    {errors.eventSelections && (
                      <FieldError id="eventSelections-error">
                        {errors.eventSelections}
                      </FieldError>
                    )}
                  </FieldSet>
                  <Field
                    data-invalid={Boolean(errors.dietaryNotes) || undefined}
                  >
                    <FieldLabel htmlFor={`${idBase}-dietary`}>
                      Catatan makanan (opsional)
                    </FieldLabel>
                    <Textarea
                      aria-describedby={
                        errors.dietaryNotes
                          ? "dietaryNotes-error"
                          : "dietary-count"
                      }
                      aria-invalid={Boolean(errors.dietaryNotes)}
                      id={`${idBase}-dietary`}
                      value={dietaryNotes}
                      className="min-h-24"
                      onChange={(event) => setDietaryNotes(event.target.value)}
                      rows={3}
                    />
                    <FieldDescription id="dietary-count">
                      {dietaryCount}/{REASON_LIMIT} karakter.
                    </FieldDescription>
                    {errors.dietaryNotes && (
                      <FieldError id="dietaryNotes-error">
                        {errors.dietaryNotes}
                      </FieldError>
                    )}
                  </Field>
                </>
              )}
              <Field data-invalid={Boolean(errors.reason) || undefined}>
                <FieldLabel htmlFor={`${idBase}-reason`}>
                  {answered ? "Alasan perubahan" : "Sumber jawaban"}
                </FieldLabel>
                <Textarea
                  aria-describedby={
                    errors.reason ? "reason-error" : "reason-count"
                  }
                  aria-invalid={Boolean(errors.reason)}
                  className="min-h-24"
                  id={`${idBase}-reason`}
                  required
                  rows={4}
                  value={overrideReason}
                  onChange={(event) => setOverrideReason(event.target.value)}
                />
                <FieldDescription id="reason-count">
                  {reasonCount}/{REASON_LIMIT} karakter.{" "}
                  {answered
                    ? "Disimpan sebagai alasan perubahan terbaru oleh pemilik."
                    : "Misalnya: dikabari lewat telepon. Disimpan bersama jawaban ini."}
                </FieldDescription>
                {errors.reason && (
                  <FieldError id="reason-error">{errors.reason}</FieldError>
                )}
              </Field>
            </form>
          </div>
          <SheetFooter>
            <Button
              variant="secondary"
              disabled={pending}
              onClick={() => setExpanded(false)}
              type="button"
            >
              Batal
            </Button>
            <Button
              disabled={locked || pending}
              form={`${idBase}-form`}
              type="submit"
            >
              Periksa perubahan
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
      {confirming && (
        <ConfirmationDialog
          heading={answered ? "Ubah RSVP?" : "Simpan RSVP?"}
          id="rsvp-override-confirm-title"
          describedBy="rsvp-override-confirm-desc"
          confirmLabel={answered ? "Ubah RSVP" : "Simpan RSVP"}
          pending={pending}
          pendingLabel={answered ? "Mengubah…" : "Menyimpan…"}
          onCancel={() => setConfirming(false)}
          onConfirm={submitOverride}
        >
          <p>
            {guestAnswer
              ? "Jawaban yang dikirim tamu akan diganti"
              : answered
                ? "RSVP yang tersimpan akan diganti"
                : "Jawaban ini dicatat sebagai RSVP undangan"}
            , dan nama serta alasan Anda dicatat. Batas jumlah tamu dan acara
            tetap berlaku.
          </p>
          <p>
            Status: {statusLabel(rsvp.status)} → {statusLabel(status)}.
          </p>
          {savedCount !== nextCount && (
            <p>
              Jumlah tamu: {savedCount} → {nextCount} orang.
            </p>
          )}
          {savedGuestFormOff !== nextGuestFormOff && (
            <p>
              {nextGuestFormOff
                ? "Tamu tidak akan melihat formulir RSVP."
                : "Formulir RSVP tamu dibuka kembali."}
            </p>
          )}
        </ConfirmationDialog>
      )}
    </>
  );
}
