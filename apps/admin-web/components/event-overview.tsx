import type { EventOverview } from "../src/events/contract";
import { Badge } from "./ui/badge";

export function publishedMaterialVisibility(isActive: boolean) {
  return isActive
    ? "Tamu dengan undangan yang berlaku untuk acara ini dapat melihat materi yang sudah diterbitkan."
    : "Versi terbit tetap tersimpan. Tamu tidak dapat melihat materi untuk acara yang tidak aktif ini.";
}

type MaterialState = EventOverview["parking"];
// Shape differs per state (filled, ring, dashed) so the dot never relies on colour alone.
const states: Record<
  MaterialState,
  { short: string; long: string; dot: string }
> = {
  published: {
    short: "terbit",
    long: "Sudah diterbitkan",
    dot: "bg-success-foreground",
  },
  changed: {
    short: "draf",
    long: "Sudah diterbitkan · draf telah berubah",
    dot: "border-[1.5px] border-warning-foreground",
  },
  draft: {
    short: "draf",
    long: "Draf tersimpan · belum diterbitkan",
    dot: "border-[1.5px] border-warning-foreground",
  },
  missing: {
    short: "belum",
    long: "Belum diatur · opsional",
    dot: "border border-dashed border-muted-foreground",
  },
  unavailable: {
    short: "tidak tersedia",
    long: "Tidak tersedia",
    dot: "border border-dashed border-muted-foreground",
  },
};

export function MaterialBadge({
  label,
  state,
}: {
  label: string;
  state: MaterialState;
}) {
  const { short, long, dot } = states[state];
  return (
    <Badge
      variant="outline"
      title={`${label}: ${long}`}
      className="font-normal"
    >
      <span aria-hidden="true" className={`size-2 rounded-full ${dot}`} />
      {label}
      {/* The state word stays visible: touch users never see the title. */}
      <span className="text-muted-foreground">· {short}</span>
    </Badge>
  );
}
