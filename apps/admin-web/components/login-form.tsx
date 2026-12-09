"use client";
import { ActionFeedback } from "./action-feedback";
import { useRef, useState, type FormEvent } from "react";
import { SESSION_ENDED, validateLogin } from "../src/auth/auth-state";
import { signIn } from "../src/auth/browser-client";
import { useHydrated } from "../src/invitations/use-hydrated";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "./ui/field";
export function LoginForm({
  sessionEnded = false,
  initialNotice,
}: {
  sessionEnded?: boolean;
  initialNotice?: string;
}) {
  const [fields, setFields] = useState<
    Partial<Record<"email" | "password", string>>
  >({});
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const hydrated = useHydrated();
  const locked = useRef(false);
  const emailInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked.current) return;
    const validation = validateLogin(
      emailInput.current?.value ?? "",
      passwordInput.current?.value ?? "",
    );
    setFields(validation.fields);
    setMessage("");
    if (validation.fields.email || validation.fields.password) {
      (validation.fields.email ? emailInput : passwordInput).current?.focus();
      return;
    }
    locked.current = true;
    setPending(true);
    const result = await signIn(validation.body);
    if (result.ok) {
      if (passwordInput.current) passwordInput.current.value = "";
      // Full navigation discards prior route/session state; the server checks /me again.
      window.location.replace(
        result.auth.user.mustChangePassword
          ? "/account/password"
          : result.auth.user.role === "GUEST_MANAGER"
            ? "/reception"
            : result.auth.user.role !== "OWNER"
              ? "/checkin"
              : "/",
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
      action="/api/admin/auth/login"
      noValidate
      aria-busy={pending}
    >
      <FieldGroup>
        {sessionEnded && (
          <p className="notice" role="status">
            {SESSION_ENDED}
          </p>
        )}
        {initialNotice && (
          <p className="notice" role="status">
            {initialNotice}
          </p>
        )}
        <Field data-invalid={!!fields.email || undefined}>
          <FieldLabel htmlFor="email">Email</FieldLabel>
          <Input
            ref={emailInput}
            id="email"
            name="email"
            type="email"
            autoComplete="username"
            required
            disabled={pending || !hydrated}
            aria-invalid={!!fields.email}
            aria-describedby={fields.email ? "email-error" : undefined}
          />
          {fields.email && (
            <FieldError id="email-error">{fields.email}</FieldError>
          )}
        </Field>
        <Field data-invalid={!!fields.password || undefined}>
          <FieldLabel htmlFor="password">Kata sandi</FieldLabel>
          <Input
            ref={passwordInput}
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            disabled={pending || !hydrated}
            aria-invalid={!!fields.password}
            aria-describedby={
              fields.password ? "password-hint password-error" : "password-hint"
            }
          />
          <FieldDescription id="password-hint">
            Gunakan 15–128 karakter, termasuk spasi.
          </FieldDescription>
          {fields.password && (
            <FieldError id="password-error">{fields.password}</FieldError>
          )}
        </Field>
        <div aria-live="polite" aria-atomic="true">
          {message && <ActionFeedback tone="error">{message}</ActionFeedback>}
          {pending && <p role="status">Sedang masuk…</p>}
        </div>
        <Button type="submit" disabled={pending || !hydrated}>
          {pending ? "Sedang masuk…" : "Masuk"}
        </Button>
      </FieldGroup>
    </form>
  );
}
