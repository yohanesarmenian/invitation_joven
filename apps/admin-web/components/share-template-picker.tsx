"use client";

import {
  AS_ASSIGNED,
  assignedTemplateLabel,
  resolveShare,
  shareChoices,
  type ShareContext,
} from "../src/invitations/message-templates";
import { RECORDED_RSVP_LABEL } from "../src/invitations/message-template";
import { sideLabel } from "../src/invitations/side";
import { FormSelect } from "./form-select";
import { Field, FieldDescription, FieldLabel } from "./ui/field";

export const NOT_PROOF_OF_DELIVERY =
  "Menyalin pesan atau membuka WhatsApp bukan bukti pesan sudah terkirim.";

/** Recipient, side and template of one personal message, with a one-time template override that is never saved. */
export function ShareTemplatePicker({
  id,
  context,
  choice,
  onChoice,
  disabled,
}: {
  id: string;
  context: ShareContext;
  choice: string;
  onChoice: (choice: string) => void;
  disabled?: boolean;
}) {
  const resolved = resolveShare(context, choice);
  return (
    <div className="grid min-w-0 gap-3">
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Penerima</dt>
        <dd className="wrap-anywhere">{context.name}</dd>
        <dt className="text-muted-foreground">Pihak</dt>
        <dd>{sideLabel(context.side)}</dd>
        <dt className="text-muted-foreground">Template</dt>
        <dd className="wrap-anywhere" data-testid="share-template">
          {resolved?.label ?? "Template tidak tersedia"}
          {choice !== AS_ASSIGNED && (
            <span className="text-muted-foreground">
              {" "}
              · hanya untuk pesan ini
            </span>
          )}
        </dd>
      </dl>
      {context.recorded ? (
        <p
          className="text-sm text-muted-foreground"
          data-testid="share-recorded"
        >
          {context.recorded.label === RECORDED_RSVP_LABEL
            ? "Tamu ini sudah menjawab RSVP, jadi pesan memuat jawaban yang tercatat per acara, bukan permintaan RSVP baru."
            : "Undangan ini tanpa RSVP dari tamu, jadi pesan tidak memuat permintaan RSVP."}
        </p>
      ) : (
        <Field>
          <FieldLabel htmlFor={id}>Template untuk pesan ini</FieldLabel>
          <FormSelect
            id={id}
            value={choice}
            disabled={disabled}
            emptyLabel={`Sesuai undangan (${assignedTemplateLabel(context.assigned)})`}
            options={shareChoices(context)}
            onValueChange={onChoice}
            aria-describedby={`${id}-hint`}
          />
          <FieldDescription id={`${id}-hint`}>
            Pilihan ini tidak disimpan dan tidak mengubah template undangan.
          </FieldDescription>
        </Field>
      )}
    </div>
  );
}
