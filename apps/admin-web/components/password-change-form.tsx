"use client";
import { useSyncExternalStore, useRef, useState, type FormEvent } from "react";
import type { AdminAuthResponse } from "@wedding-invitation/api-client/src/index";
import { changeOwnPassword } from "../src/auth/browser-client";
import { accountHome } from "../src/auth/navigation";
import { accessArea } from "../src/auth/roles";
import { ActionFeedback } from "./action-feedback";
import { Alert } from "./ui/alert";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Checkbox } from "./ui/checkbox";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "./ui/field";

function validPassword(value: string): boolean {
  const length = [...value].length;

  return length >= 15 && length <= 128;
}

type PasswordField = "current" | "new" | "confirm";

/** One message per field, so each error sits under the field it is about. */
export function passwordFieldErrors(
  current: string,
  next: string,
  confirm: string,
): Partial<Record<PasswordField, string>> {
  const errors: Partial<Record<PasswordField, string>> = {};
  if (!current) errors.current = "Masukkan kata sandi saat ini.";
  else if (!validPassword(current))
    errors.current = "Periksa lagi kata sandi saat ini.";
  if (!validPassword(next)) errors.new = "Gunakan 15–128 karakter.";
  else if (next === current)
    errors.new = "Pilih kata sandi yang berbeda dari kata sandi saat ini.";
  if (!errors.new && confirm !== next)
    errors.confirm = "Kata sandi tidak sama dengan kata sandi baru.";
  return errors;
}

/** Read once by the next shell page, which shows the confirmation toast. */
export const PASSWORD_UPDATED_KEY = "admin:password-updated";

const subscribeToClientReadiness = () => () => {};
const clientReady = () => true;
const serverNotReady = () => false;

export function PasswordChangeForm({ auth }: { auth: AdminAuthResponse }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [message, setMessage] = useState("");
  const [fields, setFields] = useState<Partial<Record<PasswordField, string>>>(
    {},
  );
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
    const errors = passwordFieldErrors(
      currentPassword,
      newPassword,
      confirmPassword,
    );
    setFields(errors);
    const first = (["current", "new", "confirm"] as const).find(
      (field) => errors[field],
    );
    if (first) {
      document.getElementById(`${first}-password`)?.focus();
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
      // The account home is a shell page with a Toaster; the check-in holding page has none.
      if (accessArea(auth.user.roles) !== "none")
        sessionStorage.setItem(PASSWORD_UPDATED_KEY, "1");
      window.location.replace(accountHome(auth.user.roles));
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
        {auth.user.mustChangePassword && (
          <Alert role="status" className="my-0">
            Buat kata sandi baru sebelum melanjutkan. Kata sandi sementara hanya
            untuk masuk pertama kali.
          </Alert>
        )}
        <Field data-invalid={!!fields.current || undefined}>
          <FieldLabel htmlFor="current-password">
            Kata sandi saat ini
          </FieldLabel>
          <Input
            aria-invalid={!!fields.current}
            aria-describedby={
              fields.current ? "current-password-error" : undefined
            }
            id="current-password"
            name="currentPassword"
            type={revealed ? "text" : "password"}
            autoComplete="current-password"
            required
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            disabled={pending || !hydrated}
          />
          {fields.current && (
            <FieldError id="current-password-error">
              {fields.current}
            </FieldError>
          )}
        </Field>
        <Field data-invalid={!!fields.new || undefined}>
          <FieldLabel htmlFor="new-password">Kata sandi baru</FieldLabel>
          <Input
            aria-invalid={!!fields.new}
            aria-describedby={
              fields.new
                ? "password-requirements new-password-error"
                : "password-requirements"
            }
            id="new-password"
            name="newPassword"
            type={revealed ? "text" : "password"}
            autoComplete="new-password"
            required
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            disabled={pending || !hydrated}
          />
          <FieldDescription id="password-requirements">
            Gunakan 15–128 karakter, termasuk spasi.
          </FieldDescription>
          {fields.new && (
            <FieldError id="new-password-error">{fields.new}</FieldError>
          )}
        </Field>
        <Field data-invalid={!!fields.confirm || undefined}>
          <FieldLabel htmlFor="confirm-password">
            Ulangi kata sandi baru
          </FieldLabel>
          <Input
            aria-invalid={!!fields.confirm}
            aria-describedby={
              fields.confirm ? "confirm-password-error" : undefined
            }
            id="confirm-password"
            type={revealed ? "text" : "password"}
            autoComplete="new-password"
            required
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            disabled={pending || !hydrated}
          />
          {fields.confirm && (
            <FieldError id="confirm-password-error">
              {fields.confirm}
            </FieldError>
          )}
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
        <div aria-live="polite" aria-atomic="true">
          {message && <ActionFeedback tone="error">{message}</ActionFeedback>}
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
