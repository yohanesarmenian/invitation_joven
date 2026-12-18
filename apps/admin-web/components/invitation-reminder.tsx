"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { FORBIDDEN } from "../src/auth/auth-state";
import { recoverCsrf, sessionEnded } from "../src/auth/session-expiry";
import { isSignoutPending, useSignoutPending } from "../src/auth/signout-state";
import { launchWhatsApp } from "../src/distribution/handoff";
import { formatWib } from "../src/forms/wib-date-time";
import { displayPhone } from "../src/invitations/phone";
import {
  confirmReminder,
  forgetAttempt,
  loadReminder,
  rememberAttempt,
  reminderAttempt,
  type ReminderDraft,
  type ReminderFailure,
  type ReminderResult,
} from "../src/invitations/reminders";
import { useHydrated } from "../src/invitations/use-hydrated";
import { ActionFeedback, type FeedbackTone } from "./action-feedback";
import { NOT_PROOF_OF_DELIVERY } from "./share-template-picker";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogFooter, DialogTitle } from "./ui/dialog";
import { DropdownMenuItem } from "./ui/dropdown-menu";
import { retryHint } from "./retry-hint";
import { Field, FieldLabel } from "./ui/field";
import { Textarea } from "./ui/textarea";
import { WhatsAppFallback } from "./whatsapp-fallback";

const INELIGIBLE =
  "Undangan ini tidak bisa diberi pengingat lagi. Tamu mungkin sudah menjawab, undangan diarsipkan, atau batas RSVP sudah lewat.";

// The menu unmounts when it closes, so the dialog lives beside it and the item only opens it.
const OpenReminder = createContext<(() => void) | null>(null);

/** Wraps a row menu that holds a `ReminderMenuItem`; renders the reminder dialog outside the menu. */
export function ReminderScope({
  invitationId,
  displayName,
  csrfToken,
  publicInvitationOrigin,
  children,
}: {
  invitationId: string;
  displayName: string;
  csrfToken: string;
  publicInvitationOrigin?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <OpenReminder.Provider value={() => setOpen(true)}>
      {children}
      {open && (
        <ReminderDialog
          invitationId={invitationId}
          displayName={displayName}
          csrfToken={csrfToken}
          publicInvitationOrigin={publicInvitationOrigin}
          onClose={() => setOpen(false)}
        />
      )}
    </OpenReminder.Provider>
  );
}

/** OWNER row menu item for an active invitation still waiting for an RSVP. */
export function ReminderMenuItem() {
  const open = useContext(OpenReminder);
  const hydrated = useHydrated();
  const signingOut = useSignoutPending();
  if (!open) return null;
  return (
    <DropdownMenuItem disabled={!hydrated || signingOut} onSelect={open}>
      Kirim pengingat RSVP…
    </DropdownMenuItem>
  );
}

function ReminderDialog({
  invitationId,
  displayName,
  csrfToken,
  publicInvitationOrigin,
  onClose,
}: {
  invitationId: string;
  displayName: string;
  csrfToken: string;
  publicInvitationOrigin?: string;
  onClose: () => void;
}) {
  const id = useId();
  const router = useRouter();
  const signingOut = useSignoutPending();
  const [draft, setDraft] = useState<ReminderDraft>();
  const [busy, setBusy] = useState<"load" | "check" | "save" | null>("load");
  const [notice, setNotice] = useState<{
    tone: FeedbackTone;
    message: string;
  }>();
  const [ineligible, setIneligible] = useState(false);
  // Marked sent in this dialog: closing becomes the main action, not a second send.
  const [sent, setSent] = useState(false);
  // Set once WhatsApp was opened and until the owner confirms or says not yet; survives a reload.
  const [attempt, setAttempt] = useState(() => reminderAttempt(invitationId));
  // State lags a same-tick double press; the ref does not.
  const inFlight = useRef(false);
  // A closed dialog must not launch WhatsApp or update from a late answer.
  const live = useRef(true);

  function fail(result: ReminderFailure, writing: boolean) {
    const warn = (message: string) => setNotice({ tone: "warning", message });
    switch (result.kind) {
      case "session-ended":
        sessionEnded();
        return;
      case "csrf":
        recoverCsrf();
        return warn("Halaman diperbarui. Tekan sekali lagi.");
      case "forbidden":
        recoverCsrf();
        return setNotice({ tone: "error", message: FORBIDDEN });
      case "not-found":
        return setNotice({
          tone: "error",
          message: "Undangan ini tidak ditemukan.",
        });
      case "ineligible":
        forgetAttempt(invitationId);
        setAttempt(null);
        setIneligible(true);
        // The list drops the menu item once the row no longer qualifies.
        router.refresh();
        return warn(INELIGIBLE);
      default:
        return warn(
          !writing
            ? `Pengingat belum dapat dimuat. ${retryHint()}`
            : result.kind === "uncertain"
              ? "Pengingat mungkin sudah tersimpan. Tekan sekali lagi untuk memastikannya; pengingat tidak akan tercatat dua kali."
              : "Belum tersimpan. Muat ulang halaman lalu coba lagi.",
        );
    }
  }

  function receive(
    result: ReminderResult<ReminderDraft>,
  ): ReminderDraft | undefined {
    if (!live.current) return;
    if (result.kind !== "ok") {
      fail(result, false);
      return;
    }
    if (new URL(result.data.publicUrl).origin !== publicInvitationOrigin) {
      setNotice({
        tone: "error",
        message: "Tautan undangan terbaru belum dapat diverifikasi.",
      });
      return;
    }
    // A previous confirmation may have committed even though its response was lost.
    if (
      attempt &&
      result.data.history.some((record) => record.id === attempt)
    ) {
      forgetAttempt(invitationId);
      setAttempt(null);
    }
    return result.data;
  }

  async function run(
    step: "load" | "check" | "save",
    work: () => Promise<void>,
  ) {
    if (inFlight.current || isSignoutPending()) return;
    inFlight.current = true;
    setBusy(step);
    setNotice(undefined);
    await work();
    inFlight.current = false;
    if (live.current) setBusy(null);
  }

  const load = () =>
    run("load", async () => {
      const fresh = receive(await loadReminder(invitationId));
      if (fresh) setDraft(fresh);
    });

  // Checked again right before the hand-off: never send a stale message, number or link.
  const launch = () =>
    run("check", async () => {
      if (!draft) return;
      const fresh = receive(await loadReminder(invitationId));
      if (!fresh) return;
      setDraft(fresh);
      if (
        fresh.history[0]?.id !== draft.history[0]?.id ||
        (attempt && fresh.history.some((record) => record.id === attempt))
      ) {
        setNotice({
          tone: "warning",
          message:
            "Pengingat baru saja ditandai terkirim. Periksa riwayat sebelum mengirim lagi.",
        });
        return;
      }
      if (
        fresh.message !== draft.message ||
        fresh.recipientPhone !== draft.recipientPhone
      ) {
        setNotice({
          tone: "warning",
          message:
            "Pesan atau nomor WhatsApp baru saja berubah. Periksa lagi lalu tekan Buka WhatsApp sekali lagi.",
        });
        return;
      }
      // One id per attempt: reopening WhatsApp for it, or retrying the mark, records once.
      const operationId = attempt ?? crypto.randomUUID();
      rememberAttempt(invitationId, operationId);
      setAttempt(operationId);
      setSent(false);
      launchWhatsApp(
        "reminder:" + invitationId,
        fresh.recipientPhone,
        fresh.message,
      );
    });

  const confirm = () =>
    run("save", async () => {
      if (!attempt) return;
      const result = await confirmReminder(invitationId, attempt, csrfToken);
      if (result.kind === "ok") {
        forgetAttempt(invitationId);
        toast.success(`Pengingat untuk ${displayName} ditandai terkirim.`, {
          description: "Tanda dari Anda, bukan bukti pesan diterima.",
        });
        if (!live.current) return;
        setAttempt(null);
        setSent(true);
        setDraft(
          (current) =>
            current && {
              ...current,
              history: [
                result.data,
                ...current.history.filter((item) => item.id !== result.data.id),
              ],
            },
        );
      } else if (live.current) fail(result, true);
    });

  useEffect(() => {
    live.current = true;
    // The first read starts in the "load" state; state only changes once it answers.
    inFlight.current = true;
    let cancelled = false;
    void loadReminder(invitationId).then((result) => {
      if (cancelled || !live.current) return;
      inFlight.current = false;
      const fresh = receive(result);
      if (fresh) setDraft(fresh);
      setBusy(null);
    });
    window.addEventListener("admin:signout", onClose);
    return () => {
      cancelled = true;
      live.current = false;
      window.removeEventListener("admin:signout", onClose);
    };
    // Loads once per open; `onClose` only unmounts this dialog.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const last = draft?.history[0];
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={`${id}-about`}>
        <DialogTitle>Kirim pengingat RSVP</DialogTitle>
        <p
          id={`${id}-about`}
          className="mb-3 text-sm text-muted-foreground wrap-anywhere"
        >
          Untuk {displayName}. Anda mengirim sendiri lewat WhatsApp, lalu
          menandainya di sini. Status pengiriman undangan tidak berubah.
        </p>
        <div className="flex flex-col gap-3">
          <div aria-live="polite">
            {notice && (
              <ActionFeedback tone={notice.tone}>
                {notice.message}
              </ActionFeedback>
            )}
          </div>
          {busy === "load" && (
            <p role="status" className="text-sm">
              Memuat pengingat…
            </p>
          )}
          {draft && (
            <>
              <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">
                <dt className="text-muted-foreground">Nomor WhatsApp</dt>
                <dd>
                  <span
                    className="font-medium tabular-nums"
                    data-testid="reminder-phone"
                  >
                    {draft.recipientPhone
                      ? displayPhone(draft.recipientPhone)
                      : "Tanpa nomor"}
                  </span>
                  {!draft.recipientPhone && (
                    <span className="block text-muted-foreground">
                      WhatsApp akan meminta Anda memilih kontak.
                    </span>
                  )}
                </dd>
              </dl>
              <Field className="min-w-0">
                <FieldLabel htmlFor={`${id}-message`}>
                  Pesan pengingat
                </FieldLabel>
                <Textarea
                  id={`${id}-message`}
                  readOnly
                  lang="id"
                  rows={7}
                  className="max-h-60"
                  value={draft.message}
                  data-testid="reminder-message"
                />
              </Field>
              <section aria-labelledby={`${id}-history`} className="text-sm">
                <h3 id={`${id}-history`} className="font-medium">
                  Pengingat sebelumnya
                </h3>
                {last ? (
                  <>
                    <p className="text-muted-foreground">
                      Periksa agar tamu tidak menerima pengingat dua kali.
                    </p>
                    <ol
                      className="mt-1 max-h-32 list-inside list-decimal overflow-auto tabular-nums"
                      data-testid="reminder-history"
                    >
                      {draft.history.map((item) => (
                        <li key={item.id}>
                          <time dateTime={item.sentAt}>
                            {formatWib(item.sentAt)}
                          </time>
                        </li>
                      ))}
                    </ol>
                  </>
                ) : (
                  <p className="text-muted-foreground">
                    Belum ada pengingat yang ditandai terkirim.
                  </p>
                )}
              </section>
              {attempt && !ineligible && (
                <div
                  role="group"
                  aria-label="Konfirmasi pengingat"
                  className="grid gap-2 rounded-lg border p-3 text-sm"
                >
                  <p className="font-medium">
                    Sudah menekan Kirim di WhatsApp?
                  </p>
                  <p className="text-muted-foreground">
                    Tandai hanya bila pengingat sudah Anda kirim.
                  </p>
                  <WhatsAppFallback invitationId={"reminder:" + invitationId} />
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      disabled={busy !== null || signingOut}
                      onClick={() => void confirm()}
                    >
                      {busy === "save"
                        ? "Menyimpan…"
                        : "Tandai pengingat terkirim"}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={busy !== null}
                      onClick={() => {
                        forgetAttempt(invitationId);
                        setAttempt(null);
                      }}
                    >
                      Belum terkirim
                    </Button>
                  </div>
                </div>
              )}
              <p className="text-sm text-muted-foreground">
                {NOT_PROOF_OF_DELIVERY}
              </p>
            </>
          )}
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant={sent ? "default" : "secondary"}
            onClick={onClose}
          >
            Tutup
          </Button>
          {!draft && busy === null && !ineligible && (
            <Button type="button" onClick={() => void load()}>
              Muat ulang
            </Button>
          )}
          {draft && !ineligible && (
            <Button
              type="button"
              variant={sent ? "secondary" : "default"}
              disabled={signingOut}
              aria-disabled={busy !== null}
              onClick={() => void launch()}
            >
              {busy === "check"
                ? "Memeriksa…"
                : attempt
                  ? "Buka WhatsApp lagi"
                  : "Buka WhatsApp"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
