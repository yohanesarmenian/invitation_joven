"use client";
import { useSyncExternalStore, useRef, useState, type FormEvent } from "react";
import type { AdminAuthResponse } from "@wedding-invitation/api-client/src/index";
import { changeOwnPassword } from "../src/auth/browser-client";

function validPassword(value: string): boolean {
  const length = [...value].length;

  return length >= 15 && length <= 128;
}

const subscribeToClientReadiness = () => () => {};
const clientReady = () => true;
const serverNotReady = () => false;

export function PasswordChangeForm({ auth }: { auth: AdminAuthResponse }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  // React retains the server snapshot until hydration attaches event handlers.
  const hydrated = useSyncExternalStore(
    subscribeToClientReadiness,
    clientReady,
    serverNotReady,
  );
  const locked = useRef(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked.current) return;
    setMessage("");

    if (!validPassword(currentPassword) || !validPassword(newPassword)) {
      setMessage("Gunakan 15–128 karakter untuk kedua kata sandi.");
      return;
    }

    locked.current = true;
    setPending(true);
    const result = await changeOwnPassword(auth.csrfToken, {
      currentPassword,
      newPassword,
    });

    if (result.ok) {
      setCurrentPassword("");
      setNewPassword("");
      window.location.replace(
        auth.user.role === "GUEST_MANAGER"
          ? "/reception"
          : auth.user.role === "OWNER"
            ? "/"
            : "/checkin",
      );
      return;
    }

    setMessage(result.message);
    setPending(false);
    locked.current = false;
  }

  return (
    <form
      onSubmit={submit}
      method="post"
      action="/api/admin/auth/change-password"
      noValidate
      aria-busy={pending}
    >
      <div className="field">
        <label htmlFor="current-password">Kata sandi saat ini</label>
        <input
          id="current-password"
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          required
          value={currentPassword}
          onChange={(event) => setCurrentPassword(event.target.value)}
          disabled={pending || !hydrated}
        />
      </div>
      <div className="field">
        <label htmlFor="new-password">Kata sandi baru</label>
        <input
          aria-describedby="password-requirements"
          id="new-password"
          name="newPassword"
          type="password"
          autoComplete="new-password"
          required
          value={newPassword}
          onChange={(event) => setNewPassword(event.target.value)}
          disabled={pending || !hydrated}
        />
      </div>
      <p className="hint" id="password-requirements">
        Gunakan 15–128 karakter, termasuk spasi.
      </p>
      <div aria-live="polite" aria-atomic="true">
        {message && (
          <p className="form-error" role="alert">
            {message}
          </p>
        )}
        {pending && <p role="status">Mengubah kata sandi…</p>}
      </div>
      <noscript>Aktifkan JavaScript untuk mengubah kata sandi dengan aman.</noscript>
      <button type="submit" disabled={pending || !hydrated}>
        {pending ? "Mengubah kata sandi…" : "Ubah kata sandi"}
      </button>
    </form>
  );
}
