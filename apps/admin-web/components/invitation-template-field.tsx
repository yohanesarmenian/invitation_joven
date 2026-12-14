"use client";

import {
  formTemplateOptions,
  formTemplateProblem,
  type AssignedTemplate,
  type TemplateOption,
  type TemplateSide,
} from "../src/invitations/message-templates";
import { FormSelect } from "./form-select";
import { Field, FieldDescription, FieldError, FieldLabel } from "./ui/field";

/** OWNER-only "Templat pesan" choice for the create and edit forms. "" is Templat umum. */
export function InvitationTemplateField({
  templates,
  side,
  current = null,
  value,
  onChange,
}: {
  templates: TemplateOption[];
  side: TemplateSide;
  /** The saved assignment, kept as a choice even when archived. */
  current?: AssignedTemplate | null;
  value: string;
  onChange: (value: string) => void;
}) {
  const problem = formTemplateProblem(templates, side, value, current);
  return (
    <Field data-invalid={Boolean(problem) || undefined}>
      <FieldLabel htmlFor="messageTemplateId">Templat pesan</FieldLabel>
      <FormSelect
        id="messageTemplateId"
        value={value}
        emptyLabel="Templat umum (tanpa templat)"
        options={formTemplateOptions(templates, side, current, value)}
        onValueChange={onChange}
        aria-invalid={Boolean(problem)}
        aria-describedby={
          problem ? "messageTemplateId-error" : "messageTemplateId-help"
        }
      />
      {problem ? (
        <FieldError id="messageTemplateId-error" role={undefined}>
          {problem}
        </FieldError>
      ) : (
        <FieldDescription id="messageTemplateId-help">
          Dipakai untuk pesan WhatsApp undangan ini.
        </FieldDescription>
      )}
    </Field>
  );
}
