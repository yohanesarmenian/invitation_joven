"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useHydrated } from "../src/invitations/use-hydrated";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";

export const detailTabs = [
  ["ringkasan", "Ringkasan"],
  ["tamu", "Tamu"],
  ["aktivitas", "Aktivitas"],
  ["pengaturan", "Pengaturan"],
] as const;

// Old section links (list menu, sharing menu, bookmarks) open their tab and focus the heading.
const targets = new Map<string, [tab: string, id: string]>([
  ["#invitation-overview", ["ringkasan", "invitation-overview"]],
  ["#sharing", ["ringkasan", "invitation-sharing-heading"]],
  ["#guest-management", ["tamu", "guest-management"]],
  ["#eligible-events-title", ["tamu", "eligible-events-title"]],
  ["#invitation-activity", ["aktivitas", "invitation-activity"]],
  ["#invitation-advanced", ["pengaturan", "invitation-advanced"]],
]);

export function InvitationDetailTabs({
  invitationId,
  owner,
  children,
}: {
  invitationId: string;
  /** Admin undangan has no Aktivitas tab (RSVP, messages, opens). */
  owner: boolean;
  children: ReactNode;
}) {
  const tabs = owner
    ? detailTabs
    : detailTabs.filter(([value]) => value !== "aktivitas");
  const pathname = usePathname();
  const hydrated = useHydrated();
  // ?tab= reopens a tab after a full reload (guest editor reloads, archive).
  const queried = useSearchParams().get("tab");
  const [tab, setTab] = useState<string>(
    tabs.find(([value]) => value === queried)?.[0] ?? "ringkasan",
  );
  const [focus, setFocus] = useState<{ id: string }>();

  useEffect(() => {
    if (pathname !== `/invitations/${invitationId}`) return;
    function open(hash: string) {
      const target = targets.get(hash);
      if (!target || (!owner && target[0] === "aktivitas")) return;
      setTab(target[0]);
      setFocus({ id: target[1] });
    }
    open(window.location.hash);
    const onHash = () => open(window.location.hash);
    // Next.js updates same-page fragments with pushState, which fires no hashchange.
    function onClick(event: MouseEvent) {
      const link = (event.target as Element | null)?.closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement)) return;
      const url = new URL(link.href);
      if (url.pathname === pathname) open(url.hash);
    }
    window.addEventListener("hashchange", onHash);
    document.addEventListener("click", onClick);
    return () => {
      window.removeEventListener("hashchange", onHash);
      document.removeEventListener("click", onClick);
    };
  }, [invitationId, pathname, owner]);

  useEffect(() => {
    if (!focus) return;
    // The route shell can commit before the streamed detail contains the target.
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(focus.id);
      if (!target) return;
      const active = document.activeElement;
      if (
        active === target ||
        (active?.closest("[data-invitation-detail]") &&
          active.matches("input, select, textarea, [contenteditable]"))
      )
        return;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "start", behavior: "instant" });
    });
    return () => cancelAnimationFrame(frame);
  }, [focus]);

  return (
    <Tabs value={tab} onValueChange={setTab} className="gap-6">
      {/* Tighter on phones so all four tabs fit 320px, Linux fonts included, without a scroll strip;
          colour-only transitions so a resize applies the phone sizes at once. */}
      <TabsList
        variant="line"
        aria-label="Bagian detail undangan"
        className="max-sm:gap-0"
      >
        {tabs.map(([value, label]) => (
          // A click before hydration would be lost, so other tabs wait like the row buttons;
          // full opacity so the brief lock does not flash dimmed, low-contrast tabs.
          <TabsTrigger
            key={value}
            value={value}
            disabled={!hydrated && value !== tab}
            className="transition-colors disabled:opacity-100 max-sm:px-0.5 max-sm:text-[13px]"
          >
            {label}
          </TabsTrigger>
        ))}
      </TabsList>
      {children}
    </Tabs>
  );
}
