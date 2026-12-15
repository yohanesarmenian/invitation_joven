"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { FORBIDDEN } from "../src/auth/auth-state";
import { sessionEnded } from "../src/auth/session-expiry";
import {
  GENERAL_CHOICE,
  GENERAL_TEMPLATE_LABEL,
  assignMessageTemplate,
  bulkAssignPlan,
  compatible,
  type BulkRow,
  type TemplateMutation,
  type TemplateOption,
} from "../src/invitations/message-templates";
import { ActionFeedback } from "./action-feedback";
import { useSelection } from "./bulk-actions";
import { FormSelect } from "./form-select";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogFooter, DialogTitle } from "./ui/dialog";
import { Field, FieldLabel } from "./ui/field";

const REFRESHED =
  "Daftar sudah dimuat ulang dengan data terbaru. Periksa ringkasan lalu coba lagi.";

/** What went wrong, and whether the list must be reloaded to show the truth. */
function failure(
  result: Exclude<TemplateMutation<unknown>, { kind: "saved" }>,
): { message: string; refresh: boolean } {
  switch (result.kind) {
    case "csrf":
      return {
        message:
          "Halaman diperbarui. Periksa pilihan, lalu konfirmasi sekali lagi.",
        refresh: false,
      };
    case "conflict":
      if (result.code === "MESSAGE_TEMPLATE_INCOMPATIBLE")
        return {
          message: `Pihak salah satu undangan baru saja diubah dan tidak cocok lagi dengan templat ini. ${REFRESHED}`,
          refresh: true,
        };
      if (result.code === "MESSAGE_TEMPLATE_ARCHIVED")
        return {
          message: `Templat ini baru saja diarsipkan. ${REFRESHED}`,
          refresh: true,
        };
      if (result.code === "MESSAGE_TEMPLATE_LOCK_BUSY")
        return {
          message: "Templat sedang diubah. Tunggu sebentar lalu coba lagi.",
          refresh: false,
        };
      return {
        message: `Sebagian undangan baru saja diubah atau diarsipkan di tempat lain, jadi belum ada yang diubah. ${REFRESHED}`,
        refresh: true,
      };
    case "not-found":
      return {
        message: `Sebagian undangan atau templat sudah tidak ada, jadi belum ada yang diubah. ${REFRESHED}`,
        refresh: true,
      };
    case "forbidden":
      return { message: FORBIDDEN, refresh: false };
    case "validation":
      return {
        message:
          "Pilihan ini ditolak. Pilih paling banyak 100 undangan lalu coba lagi.",
        refresh: false,
      };
    default:
      return {
        message: `Hasilnya belum terkonfirmasi. ${REFRESHED}`,
        refresh: true,
      };
  }
}

/**
 * Assigns, replaces or clears the message template of the selected active invitations, all or
 * nothing. An action of <BulkActions>: it takes the page's rows and reads the selection.
 */
export function MessageTemplateBulkAssign({
  rows: pageRows,
  templates,
  csrfToken,
}: {
  rows: BulkRow[];
  templates: TemplateOption[];
  csrfToken: string;
}) {
  const { selected, setSelected, disabled } = useSelection();
  const rows = pageRows.filter((row) => selected.includes(row.id));
  const router = useRouter();
  const [open, setOpen] = useState(false);
  // "" = nothing chosen yet; GENERAL_CHOICE clears the assignment.
  const [chosen, setChosen] = useState("");
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState("");

  // Only templates that fit every selected row; the server still rejects a misfit atomically.
  const options = [
    ...templates
      .filter(
        (t) => !t.archived && rows.every((row) => compatible(t.side, row.side)),
      )
      .map((t) => [t.id, t.name] as const),
    [GENERAL_CHOICE, `${GENERAL_TEMPLATE_LABEL} (kosongkan templat)`] as const,
  ];
  const clearing = chosen === GENERAL_CHOICE;
  const template = templates.find((t) => t.id === chosen) ?? null;
  const plan = chosen ? bulkAssignPlan(rows, template) : null;
  const target = template?.name ?? GENERAL_TEMPLATE_LABEL;

  async function apply() {
    if (plan?.kind !== "ready" || pending) return;
    setPending(true);
    setProblem("");
    try {
      const result = await assignMessageTemplate(
        {
          invitations: rows.map(({ id, updatedAt }) => ({
            id,
            expectedUpdatedAt: updatedAt,
          })),
          messageTemplateId: template?.id ?? null,
        },
        csrfToken,
      );
      if (result.kind === "session-ended") {
        sessionEnded();
        return;
      }
      if (result.kind === "saved") {
        toast.success(
          template
            ? `${template.name} ditetapkan untuk ${plan.affected} undangan.`
            : `${plan.affected} undangan kembali memakai ${GENERAL_TEMPLATE_LABEL}.`,
        );
        setOpen(false);
        setSelected([]);
        router.refresh();
        return;
      }
      const { message, refresh } = failure(result);
      setProblem(message);
      if (refresh) router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        disabled={disabled}
        onClick={() => {
          setChosen("");
          setProblem("");
          setOpen(true);
        }}
      >
        Templat…
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => !next && !pending && setOpen(false)}
      >
        <DialogContent aria-describedby="bulk-template-description">
          <DialogTitle>Templat pesan</DialogTitle>
          <p
            id="bulk-template-description"
            className="mb-4 text-sm text-muted-foreground"
          >
            Untuk {rows.length} undangan terpilih. Hanya templat aktif yang
            cocok dengan pihak semua undangan ini yang ditampilkan.
          </p>
          <div className="flex flex-col gap-4">
            <Field>
              <FieldLabel htmlFor="bulk-template">Templat</FieldLabel>
              <FormSelect
                id="bulk-template"
                value={chosen}
                placeholder="Pilih templat"
                options={options}
                disabled={pending}
                onValueChange={(value) => {
                  setChosen(value);
                  setProblem("");
                }}
              />
            </Field>
            <div aria-live="polite" data-testid="bulk-template-plan">
              {plan?.kind === "blocked" ? (
                <ActionFeedback tone="warning">{plan.reason}</ActionFeedback>
              ) : plan?.kind === "ready" ? (
                <ul className="flex list-disc flex-col gap-1 ps-5 text-sm">
                  <li>
                    <strong>{plan.affected}</strong> undangan akan memakai{" "}
                    {target}.
                  </li>
                  {plan.replaced > 0 && (
                    <li>
                      {plan.replaced} di antaranya sudah punya templat lain yang{" "}
                      {template ? "akan diganti" : "akan dikosongkan"}.
                    </li>
                  )}
                  {plan.unchanged > 0 && (
                    <li>
                      {plan.unchanged} sudah memakai {target} dan tidak berubah.
                    </li>
                  )}
                </ul>
              ) : null}
            </div>
            {problem && <ActionFeedback tone="error">{problem}</ActionFeedback>}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={pending}
              onClick={() => setOpen(false)}
            >
              Batal
            </Button>
            <Button
              type="button"
              disabled={pending || plan?.kind !== "ready"}
              onClick={() => void apply()}
            >
              {pending
                ? "Menyimpan…"
                : plan?.kind !== "ready"
                  ? "Terapkan"
                  : clearing
                    ? `Kosongkan ${plan.affected} undangan`
                    : `Tetapkan ke ${plan.affected} undangan`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
