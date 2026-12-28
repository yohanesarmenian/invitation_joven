"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { renewCsrf } from "../src/auth/csrf";
import { sessionEnded } from "../src/auth/session-expiry";
import {
  applyRsvpWithoutGuest,
  previewRsvpWithoutGuest,
} from "../src/invitations/lifecycle";
import {
  applyItem,
  chosenSessions,
  draftProblem,
  failureLabel,
  initialDraft,
  partySize,
  sessionTotals,
  skipReasonLabel,
  withParty,
  type Draft,
  type Failed,
  type Skipped,
} from "../src/invitations/rsvp-without-guest";
import { useSelection } from "./bulk-actions";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogTitle } from "./ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "./ui/field";
import { Input } from "./ui/input";

type Step = "loading" | "edit" | "confirm" | "result";
type Outcome = {
  saved: number;
  failed: { name: string; failure: Failed }[];
  uncertain: boolean;
};

function Totals({ drafts }: { drafts: Draft[] }) {
  const totals = sessionTotals(drafts);
  return (
    <div className="mt-4 rounded-md border p-3 text-sm" data-rsvp-totals>
      <p className="m-0 font-medium">Total per acara</p>
      {totals.length === 0 ? (
        <p className="m-0 text-muted-foreground">Belum ada acara dipilih.</p>
      ) : (
        <ul className="m-0 list-none p-0">
          {totals.map((total) => (
            <li key={total.eventId}>
              {total.name}: {total.people} orang dari {total.households}{" "}
              undangan
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SkippedList({ skipped }: { skipped: Skipped[] }) {
  if (skipped.length === 0) return null;
  return (
    <div className="mt-4 text-sm" data-rsvp-skipped>
      <p className="m-0 font-medium">
        {skipped.length} undangan dilewati dan tidak diubah
      </p>
      <ul className="m-0 list-disc ps-5">
        {skipped.map((item) => (
          <li key={item.invitationId} className="wrap-anywhere">
            {item.displayName ?? "Undangan tanpa nama"}:{" "}
            {skipReasonLabel(item.reason)}
          </li>
        ))}
      </ul>
    </div>
  );
}

function DraftFields({
  draft,
  onChange,
}: {
  draft: Draft;
  onChange: (next: Draft) => void;
}) {
  const { item } = draft;
  const id = `rsvp-off-${item.invitationId}`;
  const problem = draftProblem(draft);
  return (
    <FieldSet
      className="min-w-0 border-t pt-4"
      aria-describedby={problem ? `${id}-error` : undefined}
    >
      <FieldLegend className="wrap-anywhere text-base font-semibold">
        {item.displayName}
      </FieldLegend>
      <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
        {item.partnerAllowed && (
          <Field orientation="horizontal">
            <Checkbox
              checked={draft.partner}
              id={`${id}-partner`}
              onCheckedChange={(checked) =>
                onChange(withParty(draft, { partner: checked === true }))
              }
            />
            <FieldLabel htmlFor={`${id}-partner`}>Pasangan hadir</FieldLabel>
          </Field>
        )}
        <Field>
          <FieldLabel htmlFor={`${id}-children`}>Anak hadir</FieldLabel>
          <Input
            id={`${id}-children`}
            inputMode="numeric"
            max={item.childLimit}
            min="0"
            step="1"
            type="number"
            value={draft.children}
            onChange={(event) =>
              onChange(withParty(draft, { children: event.target.value }))
            }
          />
        </Field>
      </div>
      <FieldDescription>
        Jumlah tamu yang hadir: {partySize(draft)}
      </FieldDescription>
      {item.sessions.map((session) => {
        const value = draft.sessions[session.eventId]!;
        const update = (change: Partial<typeof value>) =>
          onChange({
            ...draft,
            sessions: {
              ...draft.sessions,
              [session.eventId]: { ...value, ...change },
            },
          });
        return (
          <div
            className="grid grid-cols-[minmax(0,1fr)_6rem] items-center gap-3"
            key={session.eventId}
          >
            <Field orientation="horizontal">
              <Checkbox
                checked={value.chosen}
                id={`${id}-event-${session.eventId}`}
                onCheckedChange={(checked) =>
                  update({ chosen: checked === true })
                }
              />
              <FieldLabel htmlFor={`${id}-event-${session.eventId}`}>
                {session.name}
              </FieldLabel>
            </Field>
            <Input
              aria-label={`Jumlah tamu ${session.name}`}
              disabled={!value.chosen}
              inputMode="numeric"
              min="1"
              step="1"
              type="number"
              value={value.count}
              onChange={(event) => update({ count: event.target.value })}
            />
          </div>
        );
      })}
      {problem && <FieldError id={`${id}-error`}>{problem}</FieldError>}
    </FieldSet>
  );
}

export function RsvpWithoutGuestBulk({ csrfToken }: { csrfToken: string }) {
  const { selected, setSelected, disabled } = useSelection();
  const router = useRouter();
  const [isOpen, setOpen] = useState(false);
  const [step, setStep] = useState<Step>("loading");
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [skipped, setSkipped] = useState<Skipped[]>([]);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [requested, setRequested] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [refreshOnClose, setRefreshOnClose] = useState(false);
  const inFlight = useRef(false);
  const latestPreview = useRef(0);
  const invalid = drafts.some((draft) => draftProblem(draft) !== null);

  async function load(ids: string[]) {
    const run = ++latestPreview.current;
    setRequested(ids);
    setStep("loading");
    setError("");
    setOutcome(null);
    setDrafts([]);
    setSkipped([]);
    const result = await previewRsvpWithoutGuest(ids, csrfToken);
    if (run !== latestPreview.current) return;
    if (result.kind === "session-ended") return sessionEnded();
    if (result.kind === "loaded") {
      setDrafts(
        result.items.flatMap((item) =>
          item.outcome === "ELIGIBLE" ? [initialDraft(item)] : [],
        ),
      );
      setSkipped(
        result.items.filter(
          (item): item is Skipped => item.outcome === "SKIPPED",
        ),
      );
      setStep("edit");
      return;
    }
    if (result.kind === "csrf") renewCsrf(csrfToken, result.csrfToken);
    setError(
      result.kind === "uncertain"
        ? "Data RSVP belum dapat dimuat. Coba lagi."
        : result.message,
    );
  }

  async function save() {
    if (inFlight.current || invalid || drafts.length === 0) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await applyRsvpWithoutGuest(
        drafts.map(applyItem),
        csrfToken,
      );
      if (result.kind === "session-ended") return sessionEnded();
      if (result.kind === "csrf") renewCsrf(csrfToken, result.csrfToken);
      if (result.kind === "csrf" || result.kind === "rejected") {
        setError(result.message);
        return;
      }
      const names = new Map(
        drafts.map(({ item }) => [item.invitationId, item.displayName]),
      );
      const next: Outcome =
        result.kind === "done"
          ? {
              saved: result.results.filter((entry) => entry.outcome === "SAVED")
                .length,
              failed: result.results.flatMap((entry) =>
                entry.outcome === "SAVED"
                  ? []
                  : [
                      {
                        name: names.get(entry.invitationId) ?? "Undangan",
                        failure: entry,
                      },
                    ],
              ),
              uncertain: false,
            }
          : { saved: 0, failed: [], uncertain: true };
      setOutcome(next);
      setDrafts([]);
      setStep("result");
      if (next.saved > 0 || next.uncertain) setRefreshOnClose(true);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function close() {
    if (busy) return;
    latestPreview.current++;
    setOpen(false);
    // Refreshing earlier can drop saved rows from a filtered list and unmount these results.
    if (refreshOnClose) {
      setSelected([]);
      router.refresh();
    }
  }

  const retryIds =
    outcome?.failed
      .filter(({ failure }) => failure.outcome !== "SKIPPED")
      .map(({ failure }) => failure.invitationId) ?? [];

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="secondary" disabled={disabled}>
            Atur RSVP
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem
            onSelect={() => {
              setRefreshOnClose(false);
              setOpen(true);
              void load(selected);
            }}
          >
            Tanpa RSVP dari tamu…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog
        open={isOpen}
        onOpenChange={(next) => {
          if (!next) close();
        }}
      >
        <DialogContent
          aria-describedby="rsvp-off-summary"
          className="w-[min(100%,36rem)]"
        >
          <DialogTitle>
            {step === "confirm"
              ? "Periksa sebelum menyimpan"
              : step === "result"
                ? "Hasil Tanpa RSVP"
                : "Tanpa RSVP dari tamu"}
          </DialogTitle>
          <p id="rsvp-off-summary" className="text-sm text-muted-foreground">
            {step === "result"
              ? "Undangan yang tersimpan tampil tanpa formulir RSVP."
              : "Undangan dicatat Hadir dan tampil tanpa formulir RSVP. Tamu tidak dapat mengubah jawabannya sendiri."}
          </p>

          {step === "loading" && !error && (
            <p role="status" className="mt-4 text-sm">
              Memuat data RSVP…
            </p>
          )}

          {step === "edit" && (
            <>
              <SkippedList skipped={skipped} />
              {drafts.length === 0 ? (
                <p role="status" className="mt-4 text-sm">
                  Tidak ada undangan yang dapat diatur.
                </p>
              ) : (
                <div className="mt-2 grid gap-4">
                  {drafts.map((draft, index) => (
                    <DraftFields
                      key={draft.item.invitationId}
                      draft={draft}
                      onChange={(next) =>
                        setDrafts((current) =>
                          current.map((entry, at) =>
                            at === index ? next : entry,
                          ),
                        )
                      }
                    />
                  ))}
                </div>
              )}
              {drafts.length > 0 && <Totals drafts={drafts} />}
            </>
          )}

          {step === "confirm" && (
            <>
              <ul
                className="mt-4 grid list-none gap-2 p-0 text-sm"
                data-rsvp-confirm
              >
                {drafts.map((draft) => (
                  <li key={draft.item.invitationId} className="wrap-anywhere">
                    <span className="font-medium">
                      {draft.item.displayName}
                    </span>
                    :{" "}
                    {chosenSessions(draft)
                      .map(({ name, count }) => `${name} ${count} orang`)
                      .join(", ")}
                  </li>
                ))}
              </ul>
              <Totals drafts={drafts} />
              <SkippedList skipped={skipped} />
            </>
          )}

          {step === "result" && outcome && (
            <div className="mt-4 grid gap-3 text-sm" role="status">
              {outcome.uncertain ? (
                <p className="m-0">
                  Hasil penyimpanan belum terkonfirmasi. Muat ulang untuk
                  melihat undangan yang sudah tersimpan.
                </p>
              ) : (
                <p className="m-0">
                  {outcome.saved} undangan disimpan tanpa RSVP dari tamu.
                </p>
              )}
              {outcome.failed.length > 0 && (
                <div data-rsvp-failed>
                  <p className="m-0 font-medium">
                    {outcome.failed.length} undangan belum disimpan
                  </p>
                  <ul className="m-0 list-disc ps-5">
                    {outcome.failed.map(({ name, failure }) => (
                      <li key={failure.invitationId} className="wrap-anywhere">
                        {name}: {failureLabel(failure)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {error && (
            <p role="alert" className="mt-4 text-sm text-destructive">
              {error}
            </p>
          )}

          <DialogFooter>
            {step === "confirm" ? (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => {
                    setError("");
                    setStep("edit");
                  }}
                >
                  Kembali
                </Button>
                <Button
                  type="button"
                  disabled={busy || invalid}
                  onClick={() => void save()}
                >
                  {busy ? "Menyimpan…" : `Simpan ${drafts.length} undangan`}
                </Button>
              </>
            ) : (
              <>
                <Button type="button" variant="secondary" onClick={close}>
                  {step === "result" ? "Tutup" : "Batal"}
                </Button>
                {step === "loading" && error && (
                  <Button type="button" onClick={() => void load(requested)}>
                    Coba lagi
                  </Button>
                )}
                {step === "edit" && drafts.length > 0 && (
                  <Button
                    type="button"
                    disabled={invalid}
                    onClick={() => setStep("confirm")}
                  >
                    Periksa
                  </Button>
                )}
                {step === "result" &&
                  (outcome?.uncertain ? (
                    <Button type="button" onClick={() => void load(requested)}>
                      Muat ulang
                    </Button>
                  ) : (
                    retryIds.length > 0 && (
                      <Button type="button" onClick={() => void load(retryIds)}>
                        Muat ulang yang belum disimpan
                      </Button>
                    )
                  ))}
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
