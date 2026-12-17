"use client";

import { SearchIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { InputGroup, InputGroupAddon, InputGroupInput } from "./ui/input-group";

const DEBOUNCE_MS = 300;

/** A list search that applies itself: on Enter, or once typing pauses. */
export function ToolbarSearch({
  label,
  value,
  at,
  onSearch,
  errorId,
  disabled,
  placeholder = "Nama undangan, sapaan, atau tamu",
}: {
  label: string;
  /** The list's search (as shown, so it moves at once on reset). */
  value: string;
  /** Identifies the whole list query; any change not caused by this search drops the typing. */
  at: string;
  onSearch: (search: string) => void;
  /** Set while the typed search is rejected. */
  errorId?: string;
  disabled?: boolean;
  placeholder?: string;
}) {
  const [text, setText] = useState(value);
  // The list wins when it moves elsewhere (back, reset, tabs, filters), and a search still waiting
  // for its pause is dropped with it; it does not win when it only catches up with a search sent
  // from here while the admin kept typing.
  const [seen, setSeen] = useState(at);
  const [sent, setSent] = useState<string | null>(null);
  const [epoch, setEpoch] = useState(0);
  if (at !== seen) {
    setSeen(at);
    if (value === sent) setSent(null);
    else {
      setText(value);
      setEpoch(epoch + 1);
    }
  }
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // The timer fires after later renders; it must send through the newest query, not the one it saw.
  const latest = useRef({ value, onSearch, epoch });
  useEffect(() => {
    latest.current = { value, onSearch, epoch };
  });
  useEffect(() => {
    // Back/forward changes the URL before the list re-renders with its query; a pause ending in
    // between would push the typing onto the old filters.
    const drop = () => clearTimeout(timer.current);
    window.addEventListener("popstate", drop);
    return () => {
      window.removeEventListener("popstate", drop);
      drop();
    };
  }, []);
  function send(typed: string) {
    clearTimeout(timer.current);
    const search = typed.trim();
    if (search === latest.current.value) return;
    setSent(search);
    latest.current.onSearch(search);
  }
  return (
    <InputGroup className="w-full sm:w-72">
      <InputGroupAddon>
        <SearchIcon aria-hidden="true" />
      </InputGroupAddon>
      <InputGroupInput
        id="search"
        name="search"
        type="search"
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="search"
        aria-label={label}
        placeholder={placeholder}
        // A narrow phone ends the hint with "…" instead of cutting a word.
        className="text-ellipsis"
        value={text}
        disabled={disabled}
        aria-invalid={errorId ? true : undefined}
        aria-describedby={errorId}
        onChange={(event) => {
          const typed = event.currentTarget.value;
          setText(typed);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => {
            if (latest.current.epoch === epoch) send(typed);
          }, DEBOUNCE_MS);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          send(event.currentTarget.value);
        }}
      />
    </InputGroup>
  );
}
