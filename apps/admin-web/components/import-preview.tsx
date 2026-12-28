import { inviterLabel } from "../src/invitations/inviter";
import { formatWib } from "../src/forms/wib-date-time";
import type { ReactNode } from "react";
import type { GuestImportValidateResponse } from "@wedding-invitation/api-client/src/index";
import { ChevronDownIcon } from "lucide-react";
import type { ImportState, ImportAction } from "../src/imports/state";
import { ImportResolved } from "./import-message-templates";
import { displayPhone } from "../src/invitations/phone";
import { GuestRsvpOffBadge } from "./status-badge";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card, CardTitle } from "./ui/card";
import { Checkbox } from "./ui/checkbox";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "./ui/collapsible";
import { Field, FieldLabel } from "./ui/field";

export const settingsGrid =
  "grid grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))] gap-x-6 gap-y-3 [&_dd]:wrap-anywhere [&_dt]:text-sm [&_dt]:text-muted-foreground";

export const disclosure = (label: ReactNode) => (
  <CollapsibleTrigger asChild>
    <Button
      type="button"
      variant="ghost"
      className="justify-start [&[data-state=open]>svg]:rotate-180"
    >
      {label}
      <ChevronDownIcon data-icon="inline-end" />
    </Button>
  </CollapsibleTrigger>
);

/** What the confirm step records for a row with Kehadiran filled in. */
export function importRsvpSummary(
  rsvp: NonNullable<
    NonNullable<GuestImportValidateResponse["rows"][number]["parsed"]>["rsvp"]
  >,
) {
  if (rsvp.status === "DECLINED") return "Tidak hadir";
  const party = [
    rsvp.partnerAttending ? "dengan pasangan" : "tanpa pasangan",
    rsvp.childrenAttending ? `${rsvp.childrenAttending} anak` : null,
  ].filter(Boolean);
  return `Hadir, ${rsvp.totalGuests} orang (${party.join(", ")}) di ${(
    rsvp.eventNames ?? rsvp.eventSlugs
  ).join(" dan ")}`;
}

export function ImportPreview({
  state,
  dispatch,
}: {
  state: ImportState;
  dispatch: (action: ImportAction) => void;
}) {
  const preview = state.preview;
  if (!preview) return null;
  const simple = preview.templateVersion === 3;
  const workbook = simple || preview.templateVersion === 2;
  const namedGuests = preview.rows.reduce(
    (count, row) => count + (row.parsed?.invitees.length ?? 0),
    0,
  );
  const sessionCounts = new Map<string, { name: string; count: number }>();
  let bothSessions = 0;
  if (workbook) {
    for (const { parsed } of preview.rows) {
      if (!parsed) continue;
      if (parsed.eligibleEventSlugs.length === 2) bothSessions++;
      for (const [index, slug] of parsed.eligibleEventSlugs.entries()) {
        const session = sessionCounts.get(slug);
        if (session) session.count++;
        else
          sessionCounts.set(slug, {
            name: parsed.eligibleEventNames?.[index] ?? slug,
            count: 1,
          });
      }
    }
  }
  const blankDeadline = "Mengikuti batas waktu umum";
  const editable = state.stage === "PREVIEW_READY";
  return (
    <section aria-labelledby="preview-title" className="flex flex-col gap-4">
      <CardTitle asChild className="text-base">
        <h2 id="preview-title">Pratinjau undangan</h2>
      </CardTitle>
      <p>
        {simple
          ? "Periksa tamu dan acara setiap undangan. Semua undangan terpilih mengikuti batas waktu umum."
          : "Periksa data di bawah. Undangan dibuat setelah Anda mengonfirmasi impor."}
      </p>
      {simple ? (
        <p className="rounded-md bg-muted px-4 py-3">
          <strong>{preview.summary.totalRows} undangan</strong> · {namedGuests}{" "}
          tamu pada undangan valid
          {preview.summary.errorRows > 0 &&
            ` · ${preview.summary.errorRows} undangan perlu diperbaiki`}
        </p>
      ) : (
        <dl
          className={`${settingsGrid} rounded-lg bg-muted p-4 [&_dd]:text-2xl [&_dd]:font-bold`}
        >
          <div>
            <dt>{workbook ? "Jumlah undangan" : "Jumlah baris"}</dt>
            <dd>{preview.summary.totalRows}</dd>
          </div>
          <div>
            <dt>Valid (termasuk peringatan)</dt>
            <dd>{preview.summary.validRows}</dd>
          </div>
          <div>
            <dt>Baris dengan peringatan</dt>
            <dd>{preview.summary.warningRows}</dd>
          </div>
          <div>
            <dt>Baris bermasalah</dt>
            <dd>{preview.summary.errorRows}</dd>
          </div>
          {workbook && (
            <div>
              <dt>Tamu diundang pada baris valid</dt>
              <dd>{namedGuests}</dd>
            </div>
          )}
          <div>
            <dt>Undangan terpilih</dt>
            <dd>{state.selected.length}</dd>
          </div>
        </dl>
      )}
      {!simple && workbook && sessionCounts.size > 0 && (
        <>
          <h3 className="text-base font-semibold">Acara pada baris valid</h3>
          <ul className="list-disc pl-6">
            {[...sessionCounts].map(([slug, session]) => (
              <li key={slug}>
                {session.name}: {session.count}
              </li>
            ))}
          </ul>
          <p>
            {bothSessions} undangan mencakup dua acara. Setiap undangan dihitung
            di kedua acara.
          </p>
        </>
      )}
      <p>
        Pratinjau berlaku hingga:{" "}
        <time dateTime={preview.expiresAt}>{formatWib(preview.expiresAt)}</time>
        .
      </p>
      <ol
        className="flex flex-col gap-4"
        aria-label="Daftar undangan dalam pratinjau"
      >
        {preview.rows.map((row) => (
          <Card asChild key={row.rowNumber} className="flex flex-col gap-3">
            <li
              data-testid="import-row"
              aria-labelledby={`row-title-${row.rowNumber}`}
            >
              <header className="flex flex-wrap items-center justify-between gap-2">
                <h3
                  id={`row-title-${row.rowNumber}`}
                  className="text-base font-semibold"
                >
                  {simple && row.parsed
                    ? row.parsed.displayName
                    : `${workbook && !simple ? "Baris di lembar Invitations" : "Baris"} ${row.rowNumber}${row.parsed ? " — " + row.parsed.displayName : ""}`}
                </h3>
                <Badge
                  variant={row.status === "VALID" ? "default" : "muted"}
                  className={
                    row.status === "ERROR"
                      ? "border-destructive text-destructive"
                      : undefined
                  }
                >
                  {simple
                    ? (
                        {
                          VALID: "Siap",
                          VALID_WITH_WARNINGS: row.warnings.some(
                            (i) => i.code === "POSSIBLE_DUPLICATE",
                          )
                            ? "Periksa duplikat"
                            : "Periksa peringatan",
                          ERROR: "Perlu diperbaiki",
                        } as const
                      )[row.status]
                    : row.status}
                </Badge>
              </header>
              {simple && row.parsed && (
                <div className="flex flex-col gap-1">
                  <p>
                    <strong>Tamu</strong> ·{" "}
                    {row.parsed.invitees.map((g) => g.fullName).join(", ")}
                  </p>
                  <p>
                    <strong>Acara untuk seluruh undangan</strong> ·{" "}
                    {row.parsed.eligibleEventNames?.join(" dan ")}
                  </p>
                  {row.parsed.inviter && (
                    <p>
                      <strong>Pengundang</strong> ·{" "}
                      {inviterLabel(row.parsed.inviter)}
                    </p>
                  )}
                  {row.parsed.recipientPhone && (
                    <p>
                      <strong>Nomor WhatsApp</strong> ·{" "}
                      <span className="tabular-nums">
                        {displayPhone(row.parsed.recipientPhone)}
                      </span>
                    </p>
                  )}
                  <ImportResolved parsed={row.parsed} />
                  {(row.parsed.allowPlusOne ||
                    row.parsed.maxAdditionalChildren > 0) && (
                    <p>
                      {[
                        row.parsed.allowPlusOne ? "1 pendamping" : null,
                        row.parsed.maxAdditionalChildren > 0
                          ? `perkiraan ${row.parsed.maxAdditionalChildren} anak`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  )}
                  {row.parsed.rsvp && (
                    <p data-testid="import-rsvp">
                      <strong>RSVP</strong> ·{" "}
                      {importRsvpSummary(row.parsed.rsvp)}
                      {row.parsed.rsvp.guestSelfServiceDisabled && (
                        <>
                          {" "}
                          <GuestRsvpOffBadge />
                        </>
                      )}
                    </p>
                  )}
                </div>
              )}
              {!simple && row.parsed && (
                <>
                  <dl className={settingsGrid}>
                    <div>
                      <dt>Sapaan</dt>
                      <dd>{row.parsed.greetingName ?? "Belum diisi"}</dd>
                    </div>
                    <div>
                      <dt>Izinkan pendamping</dt>
                      <dd>{row.parsed.allowPlusOne ? "Ya" : "Tidak"}</dd>
                    </div>
                    <div>
                      <dt>Perkiraan jumlah anak</dt>
                      <dd>{row.parsed.maxAdditionalChildren}</dd>
                    </div>
                    <div>
                      <dt>Batas waktu RSVP (WIB)</dt>
                      <dd>
                        {row.parsed.rsvpDeadlineAt ? (
                          <time dateTime={row.parsed.rsvpDeadlineAt}>
                            {row.parsed.rsvpDeadlineLocal}
                          </time>
                        ) : (
                          blankDeadline
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>
                        {workbook
                          ? "Acara yang dapat dihadiri"
                          : "Slug acara yang diizinkan"}
                      </dt>
                      <dd>
                        {(
                          row.parsed.eligibleEventNames ??
                          row.parsed.eligibleEventSlugs
                        ).join(", ") || "Tidak ada"}
                      </dd>
                    </div>
                  </dl>
                  <div className="flex flex-col gap-1">
                    <ImportResolved parsed={row.parsed} />
                  </div>
                  <Collapsible>
                    {disclosure(
                      <>
                        Tamu ({row.parsed.invitees.length}) — baris{" "}
                        {row.rowNumber}
                      </>,
                    )}
                    <CollapsibleContent
                      forceMount
                      className="data-[state=closed]:hidden"
                    >
                      <ol className="list-decimal pl-6">
                        {row.parsed.invitees.map((i, index) => (
                          <li key={index}>
                            {i.fullName}
                            {i.label !== null ? ` · ${i.label}` : ""}
                          </li>
                        ))}
                      </ol>
                    </CollapsibleContent>
                  </Collapsible>
                </>
              )}
              <div
                id={`issues-${row.rowNumber}`}
                className="flex flex-col gap-1 empty:hidden"
              >
                {row.errors.length > 0 && (
                  <>
                    <h4 className="font-semibold">Kesalahan</h4>
                    <ul className="list-disc pl-6">
                      {row.errors.map((issue, index) => (
                        <li key={index}>
                          {simple ? (
                            <>
                              <strong>Baris {issue.rowNumber}</strong>
                              {issue.column && ` · ${issue.column}`}:{" "}
                              {issue.message}
                            </>
                          ) : (
                            <>
                              <strong>{issue.code}</strong>
                              {issue.column
                                ? ` · Kolom: ${issue.column}`
                                : " · Seluruh baris"}
                              {issue.field === "eventIds"
                                ? " · Acara"
                                : issue.field
                                  ? ` · Kolom: ${issue.field}`
                                  : ""}
                              : {issue.message}
                            </>
                          )}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {!simple && row.warnings.length > 0 && (
                  <>
                    <h4 className="font-semibold">Peringatan</h4>
                    <ul className="list-disc pl-6">
                      {row.warnings.map((issue, index) => (
                        <li key={index}>
                          <strong>{issue.code}</strong>
                          {issue.column
                            ? ` · Kolom: ${issue.column}`
                            : " · Seluruh baris"}
                          {issue.field ? ` · Kolom: ${issue.field}` : ""}:{" "}
                          {issue.message}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
              {row.status === "VALID_WITH_WARNINGS" && (
                <div className="flex flex-col gap-3 rounded-lg bg-muted p-3">
                  {row.warnings.some(
                    (i) => i.code === "POSSIBLE_DUPLICATE",
                  ) && (
                    <p>
                      Undangan ini mungkin sudah terdaftar. Impor membuat
                      undangan baru tanpa menggabungkan atau memperbarui data
                      sebelumnya.
                    </p>
                  )}
                  {simple &&
                    row.warnings
                      .filter((i) => i.code !== "POSSIBLE_DUPLICATE")
                      .map((issue, index) => (
                        <p key={index}>{issue.message}</p>
                      ))}
                  <Field orientation="horizontal">
                    <Checkbox
                      id={`import-acknowledge-${row.rowNumber}`}
                      checked={state.acknowledged.includes(row.rowNumber)}
                      disabled={!editable}
                      aria-describedby={`issues-${row.rowNumber}`}
                      onCheckedChange={(checked) =>
                        dispatch({
                          type: "acknowledge",
                          rowNumber: row.rowNumber,
                          checked: checked === true,
                        })
                      }
                    />
                    <FieldLabel htmlFor={`import-acknowledge-${row.rowNumber}`}>
                      Saya sudah memeriksa peringatan pada baris {row.rowNumber}
                    </FieldLabel>
                  </Field>
                </div>
              )}
              <Field orientation="horizontal">
                <Checkbox
                  id={`import-select-${row.rowNumber}`}
                  checked={state.selected.includes(row.rowNumber)}
                  disabled={
                    !editable ||
                    row.status === "ERROR" ||
                    (row.status === "VALID_WITH_WARNINGS" &&
                      !state.acknowledged.includes(row.rowNumber))
                  }
                  aria-describedby={`issues-${row.rowNumber}`}
                  onCheckedChange={(checked) =>
                    dispatch({
                      type: "select",
                      rowNumber: row.rowNumber,
                      checked: checked === true,
                    })
                  }
                />
                <FieldLabel htmlFor={`import-select-${row.rowNumber}`}>
                  {simple
                    ? `Sertakan undangan · baris ${row.rowNumber}`
                    : `Pilih baris ${row.rowNumber}`}
                </FieldLabel>
              </Field>
              {row.status === "ERROR" && (
                <p className="text-sm text-muted-foreground">
                  Perbaiki baris ini di file, lalu periksa ulang.
                </p>
              )}
            </li>
          </Card>
        ))}
      </ol>
    </section>
  );
}
