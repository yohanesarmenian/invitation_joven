import { Archive, CircleCheck, CircleX, Clock } from "lucide-react";

import { Badge } from "./ui/badge";

// Status is never colour alone: each badge carries an icon (decorative) plus the glossary label.
const rsvp = {
  ACCEPTED: { variant: "default", Icon: CircleCheck, label: "Hadir" },
  DECLINED: { variant: "outline", Icon: CircleX, label: "Tidak hadir" },
  PENDING: { variant: "secondary", Icon: Clock, label: "Belum menjawab" },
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
    <Badge variant="outline">Aktif</Badge>
  ) : (
    <Badge variant="secondary">
      <Archive aria-hidden="true" className="size-3" />
      Diarsipkan
    </Badge>
  );
}
