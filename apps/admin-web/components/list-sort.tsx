import { FormSelect } from "./form-select";
import { Field, FieldLabel } from "./ui/field";
const dateOptions = [
  ["createdAt:desc", "Terbaru"],
  ["createdAt:asc", "Terlama"],
  ["updatedAt:desc", "Baru diubah"],
  ["updatedAt:asc", "Lama diubah"],
] as const;
const invitationOptions = [
  ["displayName:asc", "Nama A–Z"],
  ["displayName:desc", "Nama Z–A"],
  ["lastOpenedAt:desc", "Baru dibuka"],
  ["lastOpenedAt:asc", "Lama dibuka"],
  ["status:asc", "Aktif dahulu"],
  ["status:desc", "Diarsipkan dahulu"],
] as const;
const rsvpOptions = [
  ["status:asc", "Belum menjawab dahulu"],
  ["status:desc", "Tidak hadir dahulu"],
] as const;

export function ListSort({
  invitations,
  value,
  disabled,
  onChange,
}: {
  invitations?: boolean;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <Field className="min-w-48 flex-1">
      <FieldLabel htmlFor="sort">Urutkan</FieldLabel>
      <FormSelect
        id="sort"
        value={value}
        disabled={disabled}
        onValueChange={onChange}
        options={[
          ...dateOptions,
          ...(invitations ? invitationOptions : rsvpOptions),
        ]}
      />
    </Field>
  );
}
