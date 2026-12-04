"use client";
import { useRef, useState, useSyncExternalStore } from "react";
import { signOut } from "../src/auth/browser-client";
import { SESSION_ENDED_PATH } from "../src/auth/auth-state";
import { setSignoutPending } from "../src/auth/signout-state";
const subscribeHydration = () => () => {};
const clientHydrated = () => true;
const serverHydrated = () => false;
export function LogoutButton({ csrfToken }: { csrfToken: string }) {
  const hydrated = useSyncExternalStore(
    subscribeHydration,
    clientHydrated,
    serverHydrated,
  );
  const [token, setToken] = useState(csrfToken);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [reload, setReload] = useState(false);
  const locked = useRef(false);
  async function logout() {
    if (locked.current || reload) return;
    locked.current = true;
    setSignoutPending(true);
    setPending(true);
    setMessage("");
    const result = await signOut(token);
    if (result.kind === "signed-out" || result.kind === "session-ended") {
      // The earlier intent signal still clears credential-bearing views.
      // Editors release their drafts only at this confirmed boundary.
      window.dispatchEvent(new Event("admin:session-ended"));
      setToken("");
      window.location.replace(
        result.kind === "signed-out" ? "/login" : SESSION_ENDED_PATH,
      );
      return;
    }
    if (result.kind === "retry") {
      setToken(result.csrfToken);
      setMessage(
        "Sesi Anda sudah diperbarui. Pilih Keluar sekali lagi untuk melanjutkan.",
      );
    } else if (result.kind === "failure") {
      setReload(!!result.reload);
      setMessage(result.message);
    }
    if (
      result.kind === "retry" ||
      (result.kind === "failure" && !result.reload)
    )
      setSignoutPending(false);
    setPending(false);
    locked.current = false;
  }
  return (
    <div className="logout">
      <button
        type="button"
        onClick={logout}
        disabled={!hydrated || pending || reload}
      >
        {pending ? "Sedang keluar…" : "Keluar"}
      </button>
      <div role="status" aria-live="polite">
        {pending ? "Sedang keluar…" : message}
      </div>
      {reload && (
        <button type="button" onClick={() => window.location.reload()}>
          Muat ulang halaman
        </button>
      )}
    </div>
  );
}
