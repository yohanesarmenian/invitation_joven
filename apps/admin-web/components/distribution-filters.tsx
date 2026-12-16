"use client";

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
import { Button } from "./ui/button";
import { FieldError } from "./ui/field";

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
  const select = (
    key: "side" | "messageTemplate" | "assignee" | "status" | "phone",
    label: string,
    emptyLabel: string,
    options: SelectOption[],
  ) => (
    <FormSelect
      id={`distribution-${key}`}
      aria-label={label}
      className="w-auto sm:min-w-36"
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
        {select("status", "Status", "Semua status", statusOptions)}
        {select("assignee", "Pengirim", "Semua pengirim", [
          ["ME", "Saya"],
          ...senders,
          ["UNASSIGNED", "Belum ditetapkan"],
        ])}
        {select("phone", "Nomor", "Semua nomor", phoneOptions)}
        {select("side", "Pihak", "Semua pihak", sideOptions)}
        {templates &&
          select("messageTemplate", "Template", "Semua template", [
            ...templates,
            ["UNASSIGNED", "Pesan umum"],
          ])}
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
