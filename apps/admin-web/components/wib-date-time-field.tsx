"use client";

import { useId, useRef } from "react";
import {
  readWibMinuteEdit,
  toWibMinute,
  wibMinuteError,
  type WibMinuteEdit,
} from "../src/forms/wib-date-time";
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
      <Input
        id={id}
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
      {help && <FieldDescription id={`${id}-help`}>{help}</FieldDescription>}
      {message && (
        <FieldError id={`${id}-error`} role={undefined}>
          {message}
        </FieldError>
      )}
      <Button
        variant="ghost"
        type="button"
        disabled={disabled || clearDisabled}
        onClick={() => {
          // Reset incomplete segments even when the exposed value is already empty.
          if (input.current) input.current.value = "";
          onEdit({ kind: "clear", input: "" });
        }}
      >
        {clearLabel}
      </Button>
    </Field>
  );
}
