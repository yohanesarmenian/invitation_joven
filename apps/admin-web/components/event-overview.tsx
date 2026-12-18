import type { EventOverview } from "../src/events/contract";
import { Badge } from "./ui/badge";

export function publishedMaterialVisibility(isActive: boolean) {
  return isActive
    ? "Tamu dengan undangan yang berlaku untuk acara ini dapat melihat materi yang sudah diterbitkan."
    : "Versi terbit tetap tersimpan. Tamu tidak dapat melihat materi untuk acara yang tidak aktif ini.";
}

type MaterialState = EventOverview["parking"];
// The state word carries the meaning; the variant only reinforces it.
const states: Record<
  MaterialState,
  { short: string; long: string; variant: "default" | "secondary" | "outline" }
> = {
  published: { short: "Terbit", long: "Sudah diterbitkan", variant: "default" },
  changed: {
    short: "Draf",
    long: "Sudah diterbitkan · draf telah berubah",
    variant: "secondary",
  },
  draft: {
    short: "Draf",
    long: "Draf tersimpan · belum diterbitkan",
    variant: "secondary",
  },
  missing: {
    short: "Belum diisi",
    long: "Belum diatur · opsional",
    variant: "outline",
  },
  unavailable: {
    short: "Tidak tersedia",
    long: "Tidak tersedia",
    variant: "outline",
  },
};

export function MaterialBadge({
  label,
  state,
}: {
  label: string;
  state: MaterialState;
}) {
  const { short, long, variant } = states[state];
  return (
    <Badge
      variant={variant}
      title={`${label}: ${long}`}
      className="font-normal"
    >
      {/* The state word stays visible: touch users never see the title. */}
      {label} · {short}
    </Badge>
  );
}
