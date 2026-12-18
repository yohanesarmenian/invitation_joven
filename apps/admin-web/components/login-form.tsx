"use client";
import { ActionFeedback } from "./action-feedback";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { SESSION_ENDED, validateLogin } from "../src/auth/auth-state";
import { signIn } from "../src/auth/browser-client";
import { accountHome } from "../src/auth/navigation";
import { useHydrated } from "../src/invitations/use-hydrated";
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
import { Alert } from "./ui/alert";
export function LoginForm({
  sessionEnded = false,
  initialNotice,
  next,
}: {
  sessionEnded?: boolean;
  initialNotice?: string;
  /** A validated same-origin path the visitor asked for before signing in. */
  next?: string;
}) {
  const [fields, setFields] = useState<
    Partial<Record<"email" | "password", string>>
  >({});
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const hydrated = useHydrated();
  const locked = useRef(false);
  const emailInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  // The inputs stay disabled until hydration, so autoFocus alone would land on nothing.
  useEffect(() => {
    if (hydrated) emailInput.current?.focus();
  }, [hydrated]);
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
          : (next ?? accountHome(result.auth.user.roles)),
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
        {sessionEnded && <Alert role="status">{SESSION_ENDED}</Alert>}
        {initialNotice && <Alert role="status">{initialNotice}</Alert>}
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
            type={revealed ? "text" : "password"}
            autoComplete="current-password"
            required
            disabled={pending || !hydrated}
            aria-invalid={!!fields.password}
            aria-describedby={fields.password ? "password-error" : undefined}
          />
          {fields.password && (
            <FieldError id="password-error">{fields.password}</FieldError>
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
          {/* The button already shows this; the status is for screen readers only. */}
          {pending && (
            <p role="status" className="sr-only">
              Sedang masuk…
            </p>
          )}
        </div>
        <Button type="submit" disabled={pending || !hydrated}>
          {pending ? "Sedang masuk…" : "Masuk"}
        </Button>
        {/* No email reset exists: the owner sets a temporary password in Staf. */}
        <FieldDescription className="text-center">
          Lupa kata sandi? Minta pemilik undangan mengatur ulang akun Anda.
        </FieldDescription>
      </FieldGroup>
    </form>
  );
}
