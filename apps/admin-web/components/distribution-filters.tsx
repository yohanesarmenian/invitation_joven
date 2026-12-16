"use client";

import { ListFilterIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import {
  distributionHref,
  parseDistributionQuery,
  type DistributionQuery,
} from "../src/distribution/query";
import { statusLabels } from "../src/distribution/contract";
import { sideLabels, unassignedSideLabel } from "../src/invitations/side";
import { useHydrated } from "../src/invitations/use-hydrated";
import { FormSelect, type SelectOption } from "./form-select";
import { ListToolbar } from "./list-toolbar";
import { ToolbarSearch } from "./toolbar-search";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Field, FieldError, FieldLabel } from "./ui/field";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

const sideOptions: SelectOption[] = [
  ...Object.entries(sideLabels),
  ["UNASSIGNED", unassignedSideLabel],
];
const statusOptions: SelectOption[] = (
  ["PENDING", "NEEDS_CHECK", "SENT", "SKIPPED"] as const
).map((status) => [status, statusLabels[status]]);
const phoneOptions: SelectOption[] = [
  ["present", "Ada nomor"],
  ["missing", "Tanpa nomor"],
];

/** Every change applies at once (search after a pause), like the other lists. */
export function DistributionFilters({
  query,
  senders,
  templates,
}: {
  query: DistributionQuery;
  senders: SelectOption[];
  /** Null while the template list is unavailable: the filter is left out. */
  templates: SelectOption[] | null;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [pending, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic(query);
  const [error, setError] = useState("");

  function apply(patch: Partial<Record<keyof DistributionQuery, string>>) {
    const next = parseDistributionQuery(
      Object.fromEntries(
        Object.entries({ ...shown, ...patch, page: undefined })
          .filter(([, value]) => value !== undefined && value !== "")
          .map(([key, value]) => [key, String(value)]),
      ),
    );
    if (!next) {
      setError("Gunakan maksimal 100 karakter untuk pencarian.");
      return;
    }
    setError("");
    startTransition(() => {
      setShown(next);
      router.push(distributionHref(next), { scroll: false });
    });
  }
  const filtered = Object.entries(shown).some(
    ([key, value]) => key !== "page" && value !== undefined,
  );
  const more = [
    shown.assignee,
    shown.phone,
    shown.side,
    shown.messageTemplate,
  ].filter(Boolean).length;
  const select = (
    key: "side" | "messageTemplate" | "assignee" | "status" | "phone",
    emptyLabel: string,
    options: SelectOption[],
    props: { "aria-label"?: string; className?: string } = {},
  ) => (
    <FormSelect
      id={`distribution-${key}`}
      {...props}
      disabled={!hydrated}
      value={shown[key] ?? ""}
      onValueChange={(value) => apply({ [key]: value })}
      emptyLabel={emptyLabel}
      options={
        shown[key] && !options.some(([value]) => value === shown[key])
          ? [[shown[key], "Tidak tersedia"], ...options]
          : options
      }
    />
  );
  const field = (
    key: "side" | "messageTemplate" | "assignee" | "phone",
    label: string,
    emptyLabel: string,
    options: SelectOption[],
  ) => (
    <Field>
      <FieldLabel htmlFor={`distribution-${key}`}>{label}</FieldLabel>
      {select(key, emptyLabel, options)}
    </Field>
  );

  return (
    <form
      className="flex flex-col gap-3"
      aria-label="Cari dan filter pengiriman"
      data-list-pending={pending || undefined}
      onSubmit={(event) => event.preventDefault()}
    >
      <ListToolbar>
        <ToolbarSearch
          label="Cari nama undangan"
          value={shown.search ?? ""}
          at={distributionHref(shown)}
          disabled={!hydrated}
          errorId={error ? "distribution-search-error" : undefined}
          onSearch={(search) => apply({ search })}
        />
        {select("status", "Semua status", statusOptions, {
          "aria-label": "Status",
          className: "w-auto sm:min-w-36",
        })}
        <Popover>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="secondary"
              disabled={!hydrated}
              aria-label={
                more ? `Filter lainnya, ${more} aktif` : "Filter lainnya"
              }
            >
              <ListFilterIcon aria-hidden="true" />
              Filter
              {more > 0 && (
                <Badge variant="secondary" className="tabular-nums">
                  {more}
                </Badge>
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            collisionPadding={16}
            className="max-h-(--radix-popover-content-available-height) w-80 max-w-(--radix-popover-content-available-width) gap-4 overflow-y-auto p-4"
          >
            {field("assignee", "Pengirim", "Semua pengirim", [
              ["ME", "Saya"],
              ...senders,
              ["UNASSIGNED", "Belum ditetapkan"],
            ])}
            {field("phone", "Nomor", "Semua nomor", phoneOptions)}
            {field("side", "Pihak", "Semua pihak", sideOptions)}
            {templates &&
              field("messageTemplate", "Template", "Semua template", [
                ...templates,
                ["UNASSIGNED", "Pesan umum"],
              ])}
          </PopoverContent>
        </Popover>
        {filtered && (
          <Button asChild variant="ghost">
            <Link
              href="/pengiriman"
              prefetch={false}
              onNavigate={(event) => {
                event.preventDefault();
                setError("");
                startTransition(() => {
                  setShown({ page: 1 });
                  router.push("/pengiriman", { scroll: false });
                });
              }}
            >
              Hapus filter
            </Link>
          </Button>
        )}
      </ListToolbar>
      <FieldError id="distribution-search-error">{error}</FieldError>
      <p className="sr-only" role="status">
        {pending ? "Memuat daftar…" : ""}
      </p>
    </form>
  );
}
