"use client";
import { useSyncExternalStore, useRef, useState, type FormEvent } from "react";
import type { AdminAuthResponse } from "@wedding-invitation/api-client/src/index";
import { changeOwnPassword } from "../src/auth/browser-client";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Checkbox } from "./ui/checkbox";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "./ui/field";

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
  const [confirmPassword, setConfirmPassword] = useState("");
  const [revealed, setRevealed] = useState(false);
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
    if (newPassword === currentPassword) {
      setMessage("Kata sandi baru harus berbeda dari kata sandi saat ini.");
      return;
    }
    if (confirmPassword !== newPassword) {
      setMessage("Ulangi kata sandi baru dengan isi yang sama.");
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
      setConfirmPassword("");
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
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="current-password">
            Kata sandi saat ini
          </FieldLabel>
          <Input
            id="current-password"
            name="currentPassword"
            type={revealed ? "text" : "password"}
            autoComplete="current-password"
            required
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            disabled={pending || !hydrated}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="new-password">Kata sandi baru</FieldLabel>
          <Input
            aria-describedby="password-requirements"
            id="new-password"
            name="newPassword"
            type={revealed ? "text" : "password"}
            autoComplete="new-password"
            required
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            disabled={pending || !hydrated}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="confirm-password">
            Ulangi kata sandi baru
          </FieldLabel>
          <Input
            id="confirm-password"
            type={revealed ? "text" : "password"}
            autoComplete="new-password"
            required
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            disabled={pending || !hydrated}
          />
        </Field>
        <Field orientation="horizontal">
          <Checkbox
            id="show-password"
            checked={revealed}
            onCheckedChange={(checked) => setRevealed(checked === true)}
            disabled={pending || !hydrated}
          />
          <FieldLabel htmlFor="show-password">Tampilkan kata sandi</FieldLabel>
        </Field>
        <FieldDescription id="password-requirements">
          Gunakan 15–128 karakter, termasuk spasi.
        </FieldDescription>
        <div aria-live="polite" aria-atomic="true">
          {message && (
            <p className="my-2 text-destructive" role="alert">
              {message}
            </p>
          )}
          {pending && <p role="status">Mengubah kata sandi…</p>}
        </div>
        <noscript>
          Aktifkan JavaScript untuk mengubah kata sandi dengan aman.
        </noscript>
        <Button type="submit" disabled={pending || !hydrated}>
          {pending ? "Mengubah kata sandi…" : "Ubah kata sandi"}
        </Button>
      </FieldGroup>
    </form>
  );
}
