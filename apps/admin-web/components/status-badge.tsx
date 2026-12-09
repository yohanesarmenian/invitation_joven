import { Archive, CircleCheck, CircleX, Clock } from "lucide-react";

import { Badge } from "./ui/badge";

// Status is never colour alone: each badge carries an icon (decorative) plus the glossary label.
const rsvp = {
  ACCEPTED: { variant: "success", Icon: CircleCheck, label: "Hadir" },
  DECLINED: { variant: "muted", Icon: CircleX, label: "Tidak hadir" },
  PENDING: { variant: "warning", Icon: Clock, label: "Belum menjawab" },
} as const;

export function RsvpStatusBadge({
  status,
}: {
  status: "PENDING" | "ACCEPTED" | "DECLINED";
}) {
  const { variant, Icon, label } = rsvp[status];
  return (
    <Badge variant={variant} data-rsvp-status={status}>
      <Icon aria-hidden="true" className="size-3" />
      {label}
    </Badge>
  );
}

export function InvitationStatusBadge({
  status,
}: {
  status: "ACTIVE" | "ARCHIVED";
}) {
  return status === "ACTIVE" ? (
    // The dot is a pseudo-element: no extra node per list row.
    <Badge
      variant="outline"
      className="before:size-1.5 before:rounded-full before:bg-success-foreground before:content-['']"
    >
      Aktif
    </Badge>
  ) : (
    <Badge variant="muted">
      <Archive aria-hidden="true" className="size-3" />
      Diarsipkan
    </Badge>
  );
}
