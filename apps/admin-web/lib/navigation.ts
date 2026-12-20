import {
  Calendar,
  Clock,
  History,
  ChartColumn,
  CircleCheck,
  FolderOpen,
  LayoutDashboard,
  Mail,
  MessageSquare,
  MessageSquareText,
  Music,
  Send,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { AccessArea } from "../src/auth/roles";
import { withListReturn, type ListReturn } from "./list-return";

type NavigationGroup = {
  label?: string;
  items: { label: string; href: string; icon: LucideIcon }[];
};

export const navigationGroups: NavigationGroup[] = [
  { items: [{ label: "Dashboard", href: "/", icon: LayoutDashboard }] },
  {
    label: "Tamu",
    items: [
      { label: "Undangan", href: "/invitations", icon: Mail },
      { label: "Pengiriman", href: "/pengiriman", icon: Send },
      { label: "RSVP", href: "/rsvps", icon: CircleCheck },
      { label: "Ucapan", href: "/messages", icon: MessageSquare },
      { label: "Laporan", href: "/reports", icon: ChartColumn },
    ],
  },
  {
    label: "Pengaturan",
    items: [
      { label: "Acara", href: "/events", icon: Calendar },
      { label: "Aturan RSVP", href: "/settings/rsvp", icon: Clock },
      { label: "Materi Acara", href: "/event-content", icon: FolderOpen },
      { label: "Musik", href: "/settings/music", icon: Music },
      {
        label: "Template Pesan",
        href: "/settings/message-template",
        icon: MessageSquareText,
      },
      { label: "Staf", href: "/settings/staff", icon: Users },
      { label: "Aktivitas", href: "/settings/activity", icon: History },
    ],
  },
];

const staffPages: Record<Exclude<AccessArea, "owner" | "none">, string[]> = {
  manager: ["/invitations"],
  "manager-sender": ["/invitations", "/pengiriman"],
  sender: ["/pengiriman"],
};

/** Staff see only their own workspaces; the API enforces the same split. */
export function navigationFor(area: Exclude<AccessArea, "none">) {
  if (area === "owner") return navigationGroups;
  const pages = staffPages[area];
  return [
    {
      label: "Tamu",
      items: navigationGroups[1]!.items.filter((item) =>
        pages.includes(item.href),
      ),
    },
  ];
}

export function isCurrentSection(pathname: string, href: string) {
  return href === "/"
    ? pathname === "/"
    : pathname === href || pathname.startsWith(`${href}/`);
}

export type Crumb = { label: string; href?: string };

const leaves: Record<string, string> = {
  antrean: "Antrean",
  import: "Impor",
  new: "Buat",
};
/** Sections whose /<id> page is an editor rather than a detail view. */
const idLeaves: Record<string, string> = {
  "/settings/message-template": "Ubah",
};

/** Group (text) / section / sub-pages; only ancestors of the current page carry a link.
 *  A list return swaps the section crumb for the list the detail was opened from. */
export function breadcrumbTrail(
  pathname: string,
  listReturn?: ListReturn | null,
): Crumb[] {
  const group = navigationGroups.find((g) =>
    g.items.some((item) => isCurrentSection(pathname, item.href)),
  );
  const section = group?.items.find((item) =>
    isCurrentSection(pathname, item.href),
  );
  if (!section) return [];
  const trail: Crumb[] = group?.label ? [{ label: group.label }] : [];
  const origin =
    listReturn && group?.items.find((item) => item.href === listReturn.section);
  trail.push(
    origin
      ? { label: origin.label, href: listReturn.href }
      : { label: section.label, href: section.href },
  );
  const [first, second] = pathname
    .slice(section.href.length)
    .split("/")
    .filter(Boolean);
  if (first) {
    trail.push({
      label: leaves[first] ?? idLeaves[section.href] ?? "Detail",
      href: withListReturn(`${section.href}/${first}`, listReturn?.href),
    });
    if (second === "edit") trail.push({ label: "Ubah" });
  }
  const last = trail.at(-1)!;
  delete last.href;
  return trail;
}
