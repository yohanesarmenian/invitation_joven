"use client";

import { useState } from "react";
import type { GuestImportValidateResponse } from "@wedding-invitation/api-client/src/index";
import type { ImportOptions } from "../src/imports/client";
import {
  GENERAL_TEMPLATE_LABEL,
  templateSideLabel,
  type MessageTemplate,
  type TemplateOption,
} from "../src/invitations/message-templates";
import { sideLabel, sideLabels } from "../src/invitations/side";
import { FormSelect } from "./form-select";
import { MessageTemplateForm } from "./message-template-form";
import { TemplateOptionsUnavailable } from "./template-options-unavailable";
import { Button } from "./ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "./ui/card";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import {
  Field,
  FieldDescription,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "./ui/field";

type Preview = GuestImportValidateResponse;
type Parsed = NonNullable<Preview["rows"][number]["parsed"]>;
export type UnresolvedGroup = Preview["unresolvedMessageTemplates"][number];

const sources = {
  ROW: "dari file",
  MAPPING: "dari pemetaan",
  IMPORT_DEFAULT: "template default impor",
  SIDE_DEFAULT: "template default pihak",
} as const;
// Radix items cannot hold "", and "" already means "not mapped yet".
const GENERAL = "general";

/** Resolved Pihak and (OWNER only) Templat for one preview row, with where the template came from. */
export function ImportResolved({ parsed }: { parsed: Parsed }) {
  // Managers get no template fields; their rows keep the old "Pihak only when set" line.
  if (!parsed.side && parsed.messageTemplate === undefined) return null;
  return (
    <>
      <p data-testid="import-row-side">
        <strong>Pihak</strong> · {sideLabel(parsed.side ?? null)}
      </p>
      {parsed.messageTemplate !== undefined && (
        <p data-testid="import-row-template">
          <strong>Template</strong> ·{" "}
          {parsed.messageTemplate?.name ?? GENERAL_TEMPLATE_LABEL}
          {parsed.messageTemplateSource && (
            <span className="text-muted-foreground">
              {" "}
              ({sources[parsed.messageTemplateSource]})
            </span>
          )}
        </p>
      )}
    </>
  );
}

/** Import-wide fallbacks: they fill only empty cells, and a template only where it fits the side. */
export function ImportDefaults({
  owner,
  templates,
  options,
  disabled,
  onChange,
  onRetry,
}: {
  owner: boolean;
  /** Null while the list is unavailable: no template choice is offered then. */
  templates: TemplateOption[] | null;
  options: ImportOptions;
  disabled: boolean;
  onChange: (options: ImportOptions) => void;
  onRetry: () => Promise<void>;
}) {
  return (
    <FieldSet className="gap-3 rounded-lg border p-4">
      <FieldLegend variant="label" className="mb-0">
        Pilihan bawaan (opsional)
      </FieldLegend>
      <FieldDescription id="import-defaults-help">
        Hanya dipakai untuk baris yang kolomnya kosong.
        {owner &&
          " Template default hanya dipakai bila cocok dengan pihak undangan."}
      </FieldDescription>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="import-default-side">Pihak bawaan</FieldLabel>
          <FormSelect
            id="import-default-side"
            value={options.defaultSide}
            emptyLabel="Tidak ada"
            options={Object.entries(sideLabels)}
            disabled={disabled}
            aria-describedby="import-defaults-help"
            onValueChange={(side) =>
              onChange({
                ...options,
                defaultSide: side as ImportOptions["defaultSide"],
              })
            }
          />
        </Field>
        {owner && templates && (
          <Field>
            <FieldLabel htmlFor="import-default-template">
              Template default
            </FieldLabel>
            <FormSelect
              id="import-default-template"
              value={options.defaultMessageTemplateId}
              emptyLabel={`Tidak ada (pesan umum)`}
              options={templates
                .filter((t) => !t.archived)
                .map((t) => [t.id, `${t.name} · ${templateSideLabel(t.side)}`])}
              disabled={disabled}
              aria-describedby="import-defaults-help"
              onValueChange={(id) =>
                onChange({ ...options, defaultMessageTemplateId: id })
              }
            />
          </Field>
        )}
      </div>
      {owner && !templates && (
        <TemplateOptionsUnavailable onRetry={onRetry}>
          Template bawaan dan pilihan untuk nama template di file tersedia
          setelah daftar dimuat. File yang dipilih tetap ada.
        </TemplateOptionsUnavailable>
      )}
    </FieldSet>
  );
}

const reasonText = (group: UnresolvedGroup) =>
  ({
    NOT_FOUND: "tidak ditemukan di daftar template.",
    RENAMED: `telah diganti namanya menjadi “${group.suggestion?.name ?? ""}”.`,
    AMBIGUOUS: "kini merujuk ke template yang berbeda dari saat file diunduh.",
    ARCHIVED: "sudah diarsipkan.",
    INCOMPATIBLE: "tidak cocok dengan pihak undangannya.",
  })[group.reason];

/** Groups the file's unknown template names so each is fixed once for every row that uses it. */
export function UnresolvedTemplates({
  groups,
  open,
  mappings,
  templates,
  csrfToken,
  disabled,
  onMap,
  onCreated,
}: {
  groups: UnresolvedGroup[];
  /** Names the API still cannot resolve; the rest are already mapped. */
  open: string[];
  mappings: ImportOptions["mappings"];
  templates: TemplateOption[];
  csrfToken: string;
  disabled: boolean;
  onMap: (rawName: string, id: string | null) => void;
  onCreated: (rawName: string, template: MessageTemplate) => void;
}) {
  const [creating, setCreating] = useState<string | null>(null);
  const choices = [
    [GENERAL, `Kosongkan (pesan umum)`] as const,
    ...templates
      .filter((t) => !t.archived)
      .map((t) => [t.id, `${t.name} · ${templateSideLabel(t.side)}`] as const),
  ];
  return (
    <Card
      className="flex flex-col gap-4"
      aria-labelledby="unresolved-templates-title"
      data-testid="unresolved-templates"
    >
      <CardHeader>
        <CardTitle asChild>
          <h2 id="unresolved-templates-title" className="text-base">
            Template pesan yang perlu dipilih
          </h2>
        </CardTitle>
        <CardDescription>
          {open.length
            ? `${open.length} nama template di file belum dikenali. Pilih template untuk setiap nama; pilihan berlaku untuk semua baris yang memakainya.`
            : "Semua nama template sudah dipetakan."}
        </CardDescription>
      </CardHeader>
      <ul className="flex flex-col gap-3">
        {groups.map((group, index) => {
          const mapped = group.rawName in mappings;
          const pending = open.includes(group.rawName);
          const id = `unresolved-template-${index}`;
          return (
            <li
              key={group.rawName}
              data-testid="unresolved-template"
              className="flex flex-col gap-2 rounded-lg border p-3"
            >
              <p className="wrap-anywhere">
                {/* Only the latest check's open groups carry a current reason. */}
                <strong>“{group.rawName}”</strong>{" "}
                {pending && <>{reasonText(group)} </>}
                <span className="text-muted-foreground">
                  Baris {group.rowNumbers.join(", ")}.
                </span>
              </p>
              {mapped && !pending && (
                <p className="text-sm text-muted-foreground">
                  Sudah dipetakan. Pratinjau di bawah memakai pilihan ini.
                </p>
              )}
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-end">
                <Field className="min-w-0 sm:w-72">
                  <FieldLabel htmlFor={id}>Pakai template</FieldLabel>
                  <FormSelect
                    id={id}
                    value={mapped ? (mappings[group.rawName] ?? GENERAL) : ""}
                    placeholder="Pilih template"
                    options={choices}
                    disabled={disabled}
                    onValueChange={(value) =>
                      onMap(group.rawName, value === GENERAL ? null : value)
                    }
                  />
                </Field>
                {group.reason === "RENAMED" && group.suggestion && !mapped && (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={disabled}
                    onClick={() => onMap(group.rawName, group.suggestion!.id)}
                  >
                    Pakai “{group.suggestion.name}”
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  disabled={disabled}
                  onClick={() => setCreating(group.rawName)}
                >
                  Buat template
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      <Dialog
        open={creating !== null}
        onOpenChange={(next) => !next && setCreating(null)}
      >
        <DialogContent
          aria-describedby="import-create-template-description"
          className="w-[min(100%,56rem)]"
        >
          <DialogTitle>Buat template</DialogTitle>
          <p
            id="import-create-template-description"
            className="mb-4 text-sm text-muted-foreground"
          >
            Template baru langsung dipakai untuk baris dengan nama “{creating}”,
            lalu pratinjau diperiksa ulang.
          </p>
          {creating !== null && (
            <MessageTemplateForm
              csrfToken={csrfToken}
              initial={{ name: creating }}
              onCancel={() => setCreating(null)}
              onSaved={(template) => {
                const rawName = creating;
                setCreating(null);
                onCreated(rawName, template);
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
}
