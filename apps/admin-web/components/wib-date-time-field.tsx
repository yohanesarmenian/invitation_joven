"use client";

import { useId, useRef } from "react";
import {
  readWibMinuteEdit,
  toWibMinute,
  wibMinuteError,
  type WibMinuteEdit,
} from "../src/forms/wib-date-time";
import { XIcon } from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Field, FieldDescription, FieldError, FieldLabel } from "./ui/field";

export function WibDateTimeField({
  id: inputId,
  label,
  clearLabel,
  original,
  edit,
  onEdit,
  disabled,
  clearDisabled,
  error,
  help,
}: {
  id?: string;
  label: string;
  clearLabel: string;
  original: string | null;
  edit?: WibMinuteEdit;
  onEdit: (edit: WibMinuteEdit) => void;
  disabled?: boolean;
  clearDisabled?: boolean;
  error?: string;
  help?: string;
}) {
  const generatedId = useId();
  const id = inputId ?? generatedId;
  const input = useRef<HTMLInputElement>(null);
  const message = edit?.kind === "invalid" ? wibMinuteError : error;

  return (
    <Field data-invalid={Boolean(message) || undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div className="flex items-center gap-1">
        <Input
          id={id}
          className="min-w-0 flex-1"
          ref={input}
          aria-invalid={Boolean(message)}
          aria-describedby={
            [help && `${id}-help`, message && `${id}-error`]
              .filter(Boolean)
              .join(" ") || undefined
          }
          disabled={disabled}
          step="60"
          type="datetime-local"
          // The browser owns the draft, including edits made before hydration.
          // Editors remount this field when explicitly loading saved data.
          defaultValue={toWibMinute(original)}
          onInput={(event) => onEdit(readWibMinuteEdit(event.currentTarget))}
        />
        <Button
          variant="ghost"
          size="icon"
          type="button"
          aria-label={clearLabel}
          title={clearLabel}
          disabled={disabled || clearDisabled}
          onClick={() => {
            // Reset incomplete segments even when the exposed value is already empty.
            if (input.current) input.current.value = "";
            onEdit({ kind: "clear", input: "" });
          }}
        >
          <XIcon aria-hidden="true" />
        </Button>
      </div>
      {help && <FieldDescription id={`${id}-help`}>{help}</FieldDescription>}
      {message && (
        <FieldError id={`${id}-error`} role={undefined}>
          {message}
        </FieldError>
      )}
    </Field>
  );
}
