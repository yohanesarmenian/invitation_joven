import { FormSelect } from "./form-select";
const dateOptions = [
  ["createdAt:desc", "Terbaru"],
  ["createdAt:asc", "Terlama"],
  ["updatedAt:desc", "Terakhir diubah"],
  ["updatedAt:asc", "Paling lama diubah"],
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
  withOpens = true,
  value,
  disabled,
  onChange,
}: {
  invitations?: boolean;
  /** False when open tracking is hidden (admin undangan). */
  withOpens?: boolean;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    // Pushed to the row's end; no width floor on phones so it shares the filter row.
    <FormSelect
      id="sort"
      aria-label="Urutkan"
      className="w-auto sm:ml-auto sm:min-w-40"
      value={value}
      disabled={disabled}
      onValueChange={onChange}
      options={[
        ...dateOptions,
        ...(invitations
          ? invitationOptions.filter(
              ([option]) => withOpens || !option.startsWith("lastOpenedAt"),
            )
          : rsvpOptions),
      ]}
    />
  );
}
