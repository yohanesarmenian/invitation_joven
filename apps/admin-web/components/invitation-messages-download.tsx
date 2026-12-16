"use client";

import { inviterFilterOptions } from "../src/invitations/inviter";
import { ChevronDown, Download } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { sessionEnded } from "../src/auth/session-expiry";
import {
  loadMessageTemplates,
  templateFilterOptions,
  templateOption,
  type TemplateOption,
} from "../src/invitations/message-templates";
import { sideLabels, unassignedSideLabel } from "../src/invitations/side";
import { useHydrated } from "../src/invitations/use-hydrated";
import { FormSelect, type SelectOption } from "./form-select";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogFooter, DialogTitle } from "./ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { Field, FieldLabel } from "./ui/field";
import { TemplateOptionsUnavailable } from "./template-options-unavailable";

const sideOptions: SelectOption[] = [
  ...Object.entries(sideLabels),
  ["UNASSIGNED", unassignedSideLabel],
];
type Count = number | "loading" | "failed";

/** The template choices, or null when the library could not be read. */
async function readTemplates(signal?: AbortSignal) {
  const read = await loadMessageTemplates(signal);
  if (read.kind === "session-ended") sessionEnded();
  return read.kind === "loaded"
    ? read.data.templates.map(templateOption)
    : null;
}

/** The export and its summary take the same query, so the count shown is what the file holds. */
export const exportQuery = (
  side: string,
  messageTemplate: string,
  inviter = "",
) => {
  const query = new URLSearchParams();
  if (side) query.set("side", side);
  if (inviter) query.set("inviter", inviter);
  if (messageTemplate) query.set("messageTemplate", messageTemplate);
  const text = query.toString();
  return text ? `?${text}` : "";
};

/** The list's File menu: `children` items, then the download, which opens with the list's side, inviter and template filters. */
export function InvitationMessagesDownload({
  inviter: listInviter = "",
  side: listSide = "",
  messageTemplate: listTemplate = "",
  children,
}: {
  inviter?: string;
  side?: string;
  messageTemplate?: string;
  children?: ReactNode;
}) {
  // A click before hydration would be lost, so the trigger waits like the row menus.
  const hydrated = useHydrated();
  const [open, setOpen] = useState(false);
  const [inviter, setInviter] = useState("");
  const [side, setSide] = useState("");
  const [template, setTemplate] = useState("");
  // Undefined while loading, null when the read did not succeed.
  const [templates, setTemplates] = useState<TemplateOption[] | null>();
  const [summary, setSummary] = useState<{ query: string; count: Count }>();
  const [busy, setBusy] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const query = exportQuery(side, template, inviter);
  const count: Count = summary?.query === query ? summary.count : "loading";

  useEffect(() => {
    if (!open || templates !== undefined) return;
    const request = new AbortController();
    void readTemplates(request.signal).then((next) => {
      if (!request.signal.aborted) setTemplates(next);
    });
    return () => request.abort();
  }, [open, templates]);

  useEffect(() => {
    if (!open) return;
    const request = new AbortController();
    const setCount = (value: Count) => setSummary({ query, count: value });
    fetch(`/api/admin/message-template/export/summary${query}`, {
      cache: "no-store",
      redirect: "error",
      signal: request.signal,
    })
      .then(async (response) => {
        if (response.status === 401) return sessionEnded();
        const body: unknown = response.ok ? await response.json() : null;
        const value = (body as { count?: unknown } | null)?.count;
        if (request.signal.aborted) return;
        setCount(
          Number.isSafeInteger(value) && (value as number) >= 0
            ? (value as number)
            : "failed",
        );
      })
      .catch(() => {
        if (!request.signal.aborted) setCount("failed");
      });
    return () => request.abort();
  }, [open, query]);

  async function download() {
    setBusy(true);
    try {
      const response = await fetch(
        `/api/admin/message-template/export.xlsx${query}`,
        { cache: "no-store", redirect: "error" },
      );
      if (response.status === 401) {
        sessionEnded();
        return;
      }
      if (
        !response.ok ||
        !response.headers
          .get("content-type")
          ?.startsWith(
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          )
      )
        throw new Error("Export unavailable");
      // The file holds bearer links; it only ever lives in a short-lived object URL.
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "daftar-undangan.xlsx";
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setOpen(false);
    } catch {
      toast.error("Daftar undangan belum dapat diunduh. Coba lagi.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button ref={opener} variant="secondary" disabled={!hydrated}>
            File
            <ChevronDown aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="w-max max-w-[calc(100vw-2rem)] min-w-(--radix-dropdown-menu-trigger-width)"
        >
          {children}
          <DropdownMenuItem
            onSelect={() => {
              setSummary(undefined);
              setSide(listSide);
              setInviter(listInviter);
              setTemplate(listTemplate);
              if (templates === null) setTemplates(undefined);
              setOpen(true);
            }}
          >
            <Download aria-hidden="true" />
            Unduh daftar (Excel)
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
        <DialogContent
          className="max-h-[90dvh] overflow-y-auto"
          aria-describedby="messages-download-description"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            opener.current?.focus();
          }}
        >
          <DialogTitle>Unduh daftar pesan</DialogTitle>
          <p
            id="messages-download-description"
            className="mb-4 text-sm text-muted-foreground"
          >
            Excel berisi tautan pribadi dan pesan WhatsApp untuk semua undangan
            aktif yang sesuai dengan pilihan di bawah. Pencarian dan filter lain
            tidak berlaku.
          </p>
          <div className="flex flex-col gap-4">
            <Field>
              <FieldLabel htmlFor="messages-download-side">Pihak</FieldLabel>
              <FormSelect
                id="messages-download-side"
                disabled={busy}
                value={side}
                emptyLabel="Semua pihak"
                options={sideOptions}
                onValueChange={setSide}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="messages-download-inviter">
                Pengundang
              </FieldLabel>
              <FormSelect
                id="messages-download-inviter"
                value={inviter}
                emptyLabel="Semua pengundang"
                options={inviterFilterOptions}
                onValueChange={setInviter}
                disabled={busy}
              />
            </Field>
            {templates === null ? (
              <TemplateOptionsUnavailable
                onRetry={async () => {
                  const next = await readTemplates();
                  setTemplates(next);
                  if (next)
                    requestAnimationFrame(() =>
                      document
                        .getElementById("messages-download-template")
                        ?.focus(),
                    );
                }}
              >
                Unduhan tetap memakai pilihan template dari daftar.
              </TemplateOptionsUnavailable>
            ) : (
              <Field>
                <FieldLabel htmlFor="messages-download-template">
                  Template
                </FieldLabel>
                <FormSelect
                  id="messages-download-template"
                  value={template}
                  disabled={busy || !templates}
                  emptyLabel="Semua template"
                  options={templateFilterOptions(templates ?? [], template)}
                  onValueChange={setTemplate}
                />
              </Field>
            )}
            <p
              role="status"
              data-testid="messages-download-count"
              className="text-sm"
            >
              {count === "loading"
                ? "Menghitung undangan…"
                : count === "failed"
                  ? "Jumlah undangan belum dapat dihitung. Unduhan tetap bisa dicoba."
                  : count === 0
                    ? "Tidak ada undangan yang cocok dengan pilihan ini."
                    : `${count.toLocaleString("id-ID")} undangan aktif akan diunduh.`}
            </p>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              Batal
            </Button>
            <Button
              type="button"
              disabled={busy || count === 0 || count === "loading"}
              onClick={() => void download()}
            >
              <Download aria-hidden="true" />
              {busy ? "Menyiapkan…" : "Unduh"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
