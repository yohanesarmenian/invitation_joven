"use client";

import { useState } from "react";
import { cn } from "../lib/utils";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";

export type SelectOption = readonly [value: string, label: string];

// Radix items cannot hold "": the empty choice uses this value while the control keeps "",
// so the hidden native select and FormData submit "" exactly like the native select did.
const EMPTY = "__empty__";

type FormSelectProps = {
  id: string;
  name?: string;
  options: readonly SelectOption[];
  /** Label of the "" choice (e.g. "Semua pihak"); also shown while nothing is chosen. */
  emptyLabel?: string;
  /** Shown while nothing is chosen, without a "" choice in the list. */
  placeholder?: string;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
};

export function FormSelect(props: FormSelectProps) {
  // An uncontrolled select restarts from a new server defaultValue, so form.reset() matches the URL.
  return (
    <ManagedSelect
      key={props.value === undefined ? props.defaultValue : undefined}
      {...props}
    />
  );
}

function ManagedSelect({
  id,
  name,
  options,
  emptyLabel,
  placeholder,
  value,
  defaultValue,
  onValueChange,
  disabled,
  required,
  className,
  ...aria
}: FormSelectProps) {
  const [own, setOwn] = useState(defaultValue ?? "");
  return (
    <Select
      name={name}
      value={value ?? own}
      disabled={disabled}
      required={required}
      onValueChange={(next) => {
        const chosen = next === EMPTY ? "" : next;
        setOwn(chosen);
        onValueChange?.(chosen);
      }}
    >
      <SelectTrigger id={id} className={cn("w-full", className)} {...aria}>
        <SelectValue placeholder={emptyLabel ?? placeholder} />
      </SelectTrigger>
      <SelectContent position="popper">
        <SelectGroup>
          {emptyLabel !== undefined && (
            <SelectItem value={EMPTY}>{emptyLabel}</SelectItem>
          )}
          {options.map(([option, label]) => (
            <SelectItem key={option} value={option}>
              {label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
