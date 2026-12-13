"use client";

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
import { errorCode, SESSION_ENDED_PATH } from "../src/auth/auth-state";
import { currentSession } from "../src/auth/browser-client";
import { isSignoutPending, useSignoutPending } from "../src/auth/signout-state";
import { useHydrated } from "../src/invitations/use-hydrated";
import { ConfirmationDialog } from "./confirmation-dialog";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";

type Kind = "invitation" | "message";
const noun = { invitation: "undangan", message: "ucapan" };

const Selection = createContext<{
  eligible: string[];
  selected: string[];
  setSelected: (ids: string[]) => void;
  disabled: boolean;
} | null>(null);

function useSelection() {
  const context = useContext(Selection);
  if (!context) throw new Error("Bulk selection controls need <BulkDelete>.");
  return context;
}

/**
 * Selection and permanent delete for one list page. Key it by the page URL:
 * a new page, filter, or sort starts with nothing selected.
 */
export function BulkDelete({
  kind,
  eligibleIds,
  rowCount,
  page,
  previousHref,
  csrfToken,
  children,
}: {
  kind: Kind;
  /** Rows that may be selected: archived invitations, or every Ucapan. */
  eligibleIds: string[];
  rowCount: number;
  page: number;
  /** The previous page with the same filters, for when a delete empties this page. */
  previousHref: string;
  csrfToken: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const signingOut = useSignoutPending();
  const [picked, setSelected] = useState<string[]>([]);
  // A refresh can drop rows; only ids still on the page count.
  const selected = picked.filter((id) => eligibleIds.includes(id));
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [csrf, setCsrf] = useState(csrfToken);
  const request = useRef(false);
  const count = selected.length;
  const what = `${count} ${noun[kind]}`;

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

  async function remove() {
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
        headers: { "X-CSRF-Token": csrf },
        signal: AbortSignal.timeout(20_000),
      };
      const { data, response, error } =
        kind === "invitation"
          ? await client.POST("/api/admin/invitations/bulk-delete", options)
          : await client.POST("/api/admin/messages/bulk-delete", options);
      if (data) {
        toast.success(`${data.deletedCount} ${noun[kind]} dihapus.`);
        setSelected([]);
        if (data.deletedCount >= rowCount && page > 1)
          router.replace(previousHref);
        else router.refresh();
        return;
      }
      const code = errorCode(error);
      if (response.status === 401) {
        window.location.replace(SESSION_ENDED_PATH);
        return;
      }
      if (code === "CSRF_INVALID") {
        const session = await currentSession();
        if (session.kind === "unauthenticated") {
          window.location.replace(SESSION_ENDED_PATH);
          return;
        }
        if (session.kind === "authenticated") {
          setCsrf(session.auth.csrfToken);
          warn(
            "Halaman diperbarui. Periksa pilihan, lalu konfirmasi penghapusan sekali lagi.",
            false,
          );
          return;
        }
      }
      if (response.status === 403) {
        warn("Hanya pemilik yang dapat menghapus data ini.", false);
        return;
      }
      if (response.status === 404 || response.status === 409) {
        warn(
          kind === "invitation"
            ? "Tidak ada undangan yang dihapus. Sebagian pilihan sudah berubah, sedang diperbarui, atau belum diarsipkan. Muat ulang halaman, lalu pilih lagi."
            : "Tidak ada ucapan yang dihapus. Sebagian pilihan sudah tidak tersedia. Muat ulang halaman, lalu pilih lagi.",
        );
        return;
      }
    } catch {
      // A transport failure does not establish whether the delete committed.
    } finally {
      request.current = false;
      setPending(false);
      setConfirming(false);
    }
    warn(
      "Hasil penghapusan belum terkonfirmasi. Muat ulang halaman sebelum mencoba lagi.",
    );
  }

  return (
    <Selection.Provider
      value={{
        eligible: eligibleIds,
        selected,
        setSelected,
        disabled: !hydrated || signingOut || pending,
      }}
    >
      {children}
      {count > 0 && (
        <div
          role="region"
          aria-label={`Pilihan ${noun[kind]}`}
          className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-background px-4 py-3 shadow-md"
        >
          <p aria-hidden="true" className="text-sm font-medium tabular-nums">
            {count} dipilih
          </p>
          <Button
            type="button"
            variant="destructive"
            disabled={!hydrated || signingOut || pending}
            onClick={() => setConfirming(true)}
          >
            Hapus permanen…
          </Button>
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
      {confirming && count > 0 && (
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
          onConfirm={() => void remove()}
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
  const { eligible, selected, setSelected, disabled } = useSelection();
  if (!eligible.length) return null;
  const all = selected.length === eligible.length;
  return (
    <Checkbox
      aria-label="Pilih semua di halaman ini"
      checked={all ? true : selected.length ? "indeterminate" : false}
      disabled={disabled}
      onCheckedChange={() => setSelected(all ? [] : eligible)}
    />
  );
}

export function SelectRow({ id, name }: { id: string; name: string }) {
  const { selected, setSelected, disabled } = useSelection();
  const checked = selected.includes(id);
  return (
    <Checkbox
      aria-label={`Pilih ${name}`}
      checked={checked}
      disabled={disabled}
      onCheckedChange={() =>
        setSelected(
          checked ? selected.filter((item) => item !== id) : [...selected, id],
        )
      }
    />
  );
}
