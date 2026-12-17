import type { ReactNode } from "react";
import { ChevronDownIcon } from "lucide-react";
import { Button } from "./ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "./ui/collapsible";

/** A closed settings group that still shows its current value under the trigger. */
export function InvitationFormSection({
  id,
  label,
  value,
  defaultOpen,
  children,
}: {
  id: string;
  label: string;
  value?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <Collapsible defaultOpen={defaultOpen} className="group/section">
      <CollapsibleTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          aria-describedby={value ? id + "-value" : undefined}
          className="h-auto min-h-11 w-full justify-between px-0 text-left whitespace-normal hover:not-disabled:bg-transparent [&[data-state=open]>svg]:rotate-180"
        >
          {label}
          <ChevronDownIcon data-icon="inline-end" />
        </Button>
      </CollapsibleTrigger>
      {value && (
        <p
          id={id + "-value"}
          className="-mt-1.5 pb-3 text-sm text-muted-foreground wrap-anywhere group-data-[state=open]/section:hidden"
        >
          {value}
        </p>
      )}
      {/* Mounted while closed so validation can find, open and focus its fields. */}
      <CollapsibleContent
        forceMount
        className="flex flex-col gap-4 pb-4 data-[state=closed]:hidden"
      >
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}

/** Opens the closed group holding the first invalid field, then focuses it. */
export function focusFirstInvalid(form: HTMLFormElement | null) {
  requestAnimationFrame(() => {
    const invalid = form?.querySelector<HTMLElement>(
      '[aria-invalid="true"]:not(:disabled)',
    );
    invalid
      ?.closest('[data-slot="collapsible"]')
      ?.querySelector<HTMLElement>(
        ':scope > [data-slot="collapsible-trigger"][data-state="closed"]',
      )
      ?.click();
    requestAnimationFrame(() => invalid?.focus());
  });
}
