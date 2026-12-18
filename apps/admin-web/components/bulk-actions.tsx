"use client";

import { latestCsrf } from "../src/auth/csrf";
import { useRouter } from "next/navigation";
import {
  createContext,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { createInvitationApiClient } from "@wedding-invitation/api-client/src/index";
import { errorCode } from "../src/auth/auth-state";
import { sessionEnded } from "../src/auth/session-expiry";
import { currentSession } from "../src/auth/browser-client";
import { isSignoutPending, useSignoutPending } from "../src/auth/signout-state";
import { useHydrated } from "../src/invitations/use-hydrated";
import { ConfirmationDialog } from "./confirmation-dialog";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";

type Kind = "invitation" | "message";
const MIXED_SELECTION =
  "Undangan aktif dan yang diarsipkan tidak bisa dipilih bersamaan.";
const noun = { invitation: "undangan", message: "ucapan" };

// Lifts the bottom-corner toasts above the sticky bar so a lasting notice never covers its buttons.
function clearToasts(bar: HTMLDivElement) {
  const root = document.documentElement.style;
  // bottom-4 plus an 8px gap.
  const observer = new ResizeObserver(() =>
    root.setProperty("--toast-bottom", `${bar.offsetHeight + 24}px`),
  );
  observer.observe(bar);
  return () => {
    observer.disconnect();
    root.removeProperty("--toast-bottom");
  };
}

const Selection = createContext<{
  eligible: string[];
  allLabel: string;
  selected: string[];
  setSelected: (ids: string[]) => void;
  disabled: boolean;
} | null>(null);

export function useSelection() {
  const context = useContext(Selection);
  if (!context) throw new Error("Bulk selection controls need <BulkActions>.");
  return context;
}

/**
 * Selection and bulk actions for one list page. Key it by the page URL:
 * a new page, filter, or sort starts with nothing selected.
 */
export function BulkActions({
  kind,
  deleteIds,
  archiveIds = [],
  activeOnly = false,
  rowCount,
  page,
  previousHref,
  csrfToken,
  actions,
  archive = true,
  children,
}: {
  kind: Kind;
  deleteIds: string[];
  archiveIds?: string[];
  activeOnly?: boolean;
  rowCount: number;
  page: number;
  /** Preserve filters when the action empties this page. */
  previousHref: string;
  csrfToken: string;
  /** More actions for a selection of active invitations; they read it with useSelection(). */
  actions?: ReactNode;
  /** False: the bar offers only `actions` (no archive/delete), for pages that select active rows to act on. */
  archive?: boolean;
  children: ReactNode;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const signingOut = useSignoutPending();
  const [picked, setSelected] = useState<string[]>([]);
  // The first pick locks the action. A mixed page defaults to selecting active rows.
  const archiving =
    kind === "invitation" &&
    archiveIds.length > 0 &&
    (!picked.length || archiveIds.includes(picked[0]!));
  const eligible = archiving ? archiveIds : deleteIds;
  const selected = picked.filter((id) => eligible.includes(id));
  const allLabel =
    archiveIds.length && deleteIds.length
      ? archiving
        ? "Pilih semua undangan aktif di halaman ini"
        : "Pilih semua undangan yang diarsipkan di halaman ini"
      : "Pilih semua di halaman ini";
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [csrf, setCsrf] = useState(csrfToken);
  const request = useRef(false);
  const count = selected.length;
  const what = `${count} ${noun[kind]}`;
  // A page with both kinds locks the other kind once one is picked; say why.
  const mixed =
    kind === "invitation" && archiveIds.length > 0 && deleteIds.length > 0;

  function warn(text: string, reload = true) {
    toast.warning(
      text,
      reload
        ? {
            duration: Infinity,
            action: {
              label: "Muat ulang halaman",
              onClick: () => window.location.reload(),
            },
          }
        : undefined,
    );
  }

  async function submit() {
    if (request.current || !count || isSignoutPending()) return;
    request.current = true;
    setPending(true);
    try {
      const client = createInvitationApiClient({
        cache: "no-store",
        credentials: "same-origin",
        redirect: "error",
      });
      const options = {
        body: { ids: selected },
        headers: { "X-CSRF-Token": latestCsrf(csrf) },
        signal: AbortSignal.timeout(20_000),
      };
      const { data, response, error } = archiving
        ? await client.POST("/api/admin/invitations/bulk-archive", options)
        : kind === "invitation"
          ? await client.POST("/api/admin/invitations/bulk-delete", options)
          : await client.POST("/api/admin/messages/bulk-delete", options);
      if (
        data &&
        (archiving
          ? "archivedCount" in data && data.archivedCount === count
          : "deletedCount" in data && data.deletedCount === count)
      ) {
        if ("archivedCount" in data)
          toast.success(`${data.archivedCount} undangan diarsipkan.`);
        else toast.success(`${data.deletedCount} ${noun[kind]} dihapus.`);
        setSelected([]);
        if ((!archiving || activeOnly) && count === rowCount && page > 1)
          router.replace(previousHref);
        else router.refresh();
        return;
      }
      const code = errorCode(error);
      if (response.status === 401) {
        sessionEnded();
        return;
      }
      if (code === "CSRF_INVALID") {
        const session = await currentSession();
        if (session.kind === "unauthenticated") {
          sessionEnded();
          return;
        }
        if (session.kind === "authenticated") {
          setCsrf(session.auth.csrfToken);
          warn(
            archiving
              ? "Halaman diperbarui. Periksa pilihan, lalu konfirmasi pengarsipan sekali lagi."
              : "Halaman diperbarui. Periksa pilihan, lalu konfirmasi penghapusan sekali lagi.",
            false,
          );
          return;
        }
      }
      if (response.status === 403) {
        warn(
          archiving
            ? "Hanya pemilik yang dapat mengarsipkan undangan."
            : "Hanya pemilik yang dapat menghapus data ini.",
          false,
        );
        return;
      }
      if (response.status === 404 || response.status === 409) {
        warn(
          archiving
            ? "Tidak ada undangan yang diarsipkan. Sebagian pilihan sudah berubah atau sedang diperbarui. Muat ulang halaman, lalu pilih lagi."
            : kind === "invitation"
              ? "Tidak ada undangan yang dihapus. Sebagian pilihan sudah berubah, sedang diperbarui, atau belum diarsipkan. Muat ulang halaman, lalu pilih lagi."
              : "Tidak ada ucapan yang dihapus. Sebagian pilihan sudah tidak tersedia. Muat ulang halaman, lalu pilih lagi.",
        );
        return;
      }
    } catch {
      // A transport failure does not establish whether the action committed.
    } finally {
      request.current = false;
      setPending(false);
      setConfirming(false);
    }
    warn(
      archiving
        ? "Hasil pengarsipan belum terkonfirmasi. Muat ulang halaman sebelum mencoba lagi."
        : "Hasil penghapusan belum terkonfirmasi. Muat ulang halaman sebelum mencoba lagi.",
    );
  }

  return (
    <Selection.Provider
      value={{
        eligible,
        allLabel,
        selected,
        setSelected,
        disabled: !hydrated || signingOut || pending,
      }}
    >
      {children}
      {count > 0 && (
        <div
          ref={clearToasts}
          role="region"
          aria-label={`Pilihan ${noun[kind]}`}
          className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-background px-4 py-3 shadow-md"
        >
          <div className="flex flex-wrap items-center gap-2">
            <p aria-hidden="true" className="text-sm font-medium tabular-nums">
              {count} dipilih{archiving && !actions ? " untuk diarsipkan" : ""}
            </p>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={() => {
                setSelected([]);
                // The bar unmounts with its button; keep focus on the list instead of the page body.
                document
                  .querySelector<HTMLElement>("[data-select-all]")
                  ?.focus({ preventScroll: true });
              }}
            >
              Batalkan pilihan
            </Button>
            {mixed ? (
              <p className="text-sm text-muted-foreground">{MIXED_SELECTION}</p>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            {archiving && actions}
            {archive && (
              <Button
                type="button"
                variant={archiving ? "default" : "destructive"}
                disabled={!hydrated || signingOut || pending}
                onClick={() => setConfirming(true)}
              >
                {archiving ? "Arsipkan…" : "Hapus permanen…"}
              </Button>
            )}
          </div>
        </div>
      )}
      {/* Stays mounted so screen readers hear each count change. Not server-rendered: Radix
          keeps [aria-live] nodes visible, so a filter opened before the list hydrates would
          stamp aria-hidden inside it and break hydration. Selection needs hydration anyway. */}
      {hydrated && (
        <p className="sr-only" aria-live="polite">
          {count > 0 ? `${count} dipilih` : ""}
        </p>
      )}
      {confirming && count > 0 && archiving && (
        <ConfirmationDialog
          id="bulk-archive-title"
          describedBy="bulk-archive-description"
          heading={`Arsipkan ${what}?`}
          confirmLabel={`Arsipkan ${what}`}
          pending={pending}
          pendingLabel="Mengarsipkan…"
          onCancel={() => setConfirming(false)}
          onConfirm={() => void submit()}
        >
          <p>
            Tamu tidak bisa membuka undangan, menjawab RSVP, atau mengirim
            ucapan. Riwayatnya tetap tersedia dan undangan bisa dipulihkan kapan
            saja.
          </p>
        </ConfirmationDialog>
      )}
      {confirming && count > 0 && !archiving && (
        <ConfirmationDialog
          id={`bulk-delete-${kind}-title`}
          describedBy={`bulk-delete-${kind}-description`}
          heading={`Hapus ${what} permanen?`}
          confirmLabel={`Hapus ${what} permanen`}
          destructive
          permanentDelete
          pending={pending}
          pendingLabel="Menghapus…"
          onCancel={() => setConfirming(false)}
          onConfirm={() => void submit()}
        >
          <p>
            <strong>{what}</strong> yang dipilih akan dihapus permanen. Tindakan
            ini tidak dapat dibatalkan.
          </p>
          <p>
            {kind === "invitation"
              ? "Tautannya berhenti berfungsi. Daftar tamu, RSVP, ucapan, dan riwayat undangan tersebut ikut terhapus."
              : "Ucapan yang tersembunyi juga ikut terhapus. Tamu tetap dapat menulis ucapan baru."}
          </p>
        </ConfirmationDialog>
      )}
    </Selection.Provider>
  );
}

/** Tri-state header checkbox for every selectable row on this page. */
export function SelectAllRows() {
  const { eligible, allLabel, selected, setSelected, disabled } =
    useSelection();
  if (!eligible.length) return null;
  const all = selected.length === eligible.length;
  return (
    <Checkbox
      formless
      data-select-all
      aria-label={allLabel}
      title={allLabel}
      checked={all ? true : selected.length ? "indeterminate" : false}
      disabled={disabled}
      onCheckedChange={() => setSelected(all ? [] : eligible)}
    />
  );
}

export function SelectRow({ id, name }: { id: string; name: string }) {
  const { eligible, selected, setSelected, disabled } = useSelection();
  const checked = selected.includes(id);
  const locked = selected.length > 0 && !eligible.includes(id);
  return (
    <Checkbox
      formless
      aria-label={`Pilih ${name}`}
      title={locked ? MIXED_SELECTION : undefined}
      checked={checked}
      disabled={disabled || locked}
      onCheckedChange={() =>
        setSelected(
          checked ? selected.filter((item) => item !== id) : [...selected, id],
        )
      }
    />
  );
}
