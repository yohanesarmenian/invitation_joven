import {
  Archive,
  CircleCheck,
  CircleDashed,
  CircleMinus,
  CircleX,
  Clock,
  EyeOff,
  SkipForward,
} from "lucide-react";
import { statusLabels } from "../src/distribution/contract";

import { Badge } from "./ui/badge";

// Status is never colour alone: each badge carries an icon (decorative) plus the glossary label.
// `color` is the badge's text token, reused by the dashboard RSVP bar so a status keeps one colour.
export const rsvp = {
  ACCEPTED: {
    variant: "success",
    Icon: CircleCheck,
    label: "Hadir",
    color: "var(--success-foreground)",
  },
  DECLINED: {
    variant: "muted",
    Icon: CircleX,
    label: "Tidak hadir",
    color: "var(--muted-foreground)",
  },
  PENDING: {
    variant: "warning",
    Icon: Clock,
    label: "Belum menjawab",
    color: "var(--warning-foreground)",
  },
  NOT_REQUIRED: {
    variant: "outline",
    Icon: CircleMinus,
    label: "Tanpa RSVP",
    color: "var(--chart-4)",
  },
} as const;

type RsvpStatus = "PENDING" | "ACCEPTED" | "DECLINED";

/** An unanswered invitation whose events all skip RSVP is not waiting on the guest. */
export function rsvpDisplayStatus(
  status: RsvpStatus,
  rsvpRequired?: boolean,
): keyof typeof rsvp {
  return status === "PENDING" && rsvpRequired === false
    ? "NOT_REQUIRED"
    : status;
}

export function RsvpStatusBadge({
  status,
  rsvpRequired,
}: {
  status: RsvpStatus;
  rsvpRequired?: boolean;
}) {
  const shown = rsvpDisplayStatus(status, rsvpRequired);
  const { variant, Icon, label } = rsvp[shown];
  return (
    <Badge variant={variant} data-rsvp-status={shown}>
      {/* Below 375px the label alone carries the status, so names keep room to stay on one line. */}
      <Icon aria-hidden="true" className="size-3 max-[375px]:hidden" />
      {label}
    </Badge>
  );
}

export function GuestRsvpOffBadge() {
  return (
    <Badge variant="outline" data-guest-rsvp-off>
      Tanpa RSVP dari tamu
    </Badge>
  );
}

/** One "Aktif" look for invitations, staff and events. */
export function ActiveBadge({ active }: { active: boolean }) {
  return active ? (
    // The dot is a pseudo-element: no extra node per list row.
    <Badge
      variant="outline"
      className="before:size-1.5 before:rounded-full before:bg-success-foreground before:content-['']"
    >
      Aktif
    </Badge>
  ) : (
    <Badge variant="muted">Nonaktif</Badge>
  );
}

export function InvitationStatusBadge({
  status,
}: {
  status: "ACTIVE" | "ARCHIVED";
}) {
  return status === "ACTIVE" ? (
    <ActiveBadge active />
  ) : (
    <Badge variant="muted">
      <Archive aria-hidden="true" className="size-3" />
      Diarsipkan
    </Badge>
  );
}

/** Moderation state only: "Tampil" lifts no gallery rule (archived and legacy-private stay out). */
export function MessageStatusBadge({ hidden }: { hidden: boolean }) {
  return hidden ? (
    <Badge variant="muted">
      <EyeOff aria-hidden="true" className="size-3" />
      Tersembunyi
    </Badge>
  ) : (
    <Badge variant="outline">Tampil</Badge>
  );
}

const distribution = {
  PENDING: { variant: "outline", Icon: CircleDashed },
  NEEDS_CHECK: { variant: "warning", Icon: Clock },
  SENT: { variant: "success", Icon: CircleCheck },
  SKIPPED: { variant: "muted", Icon: SkipForward },
} as const;

export function DistributionStatusBadge({
  status,
}: {
  status: keyof typeof distribution;
}) {
  const { variant, Icon } = distribution[status];
  return (
    <Badge variant={variant} data-distribution-status={status}>
      <Icon aria-hidden="true" className="size-3 max-[375px]:hidden" />
      {statusLabels[status]}
    </Badge>
  );
}
