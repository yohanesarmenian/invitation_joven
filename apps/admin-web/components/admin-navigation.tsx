"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { LogoutControls, useLogout } from "./logout-button";
import { Button } from "./ui/button";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from "./ui/sheet";

const groups = [
  {
    label: "Tamu",
    items: [
      {
        label: "Dashboard",
        href: "/",
        icon: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
      },
      {
        label: "Undangan",
        href: "/invitations",
        icon: "M3 5h18v14H3zM3 5l9 8 9-8",
      },
      { label: "RSVP", href: "/rsvps", icon: "M5 12l4 4L19 6M4 21h16" },
      {
        label: "Pesan",
        href: "/messages",
        icon: "M3 4h18v13H8l-5 4zM7 8h10M7 12h6",
      },
    ],
  },
  {
    label: "Perencanaan",
    items: [
      {
        label: "Laporan",
        href: "/reports",
        icon: "M4 3v18h17M9 16V9M14 16V5M19 16v-5",
      },
    ],
  },
  {
    label: "Pengaturan",
    items: [
      {
        label: "Acara",
        href: "/events",
        icon: "M4 5h16v16H4zM8 2v6M16 2v6M4 11h16",
      },
      {
        label: "Materi acara",
        href: "/event-content",
        icon: "M3 4h7l2 3h9v14H3zM8 12h8M8 16h5",
      },
      {
        label: "Musik Undangan",
        href: "/settings/music",
        icon: "M9 18V5l12-2v13M9 18a3 2 0 1 1-6 0 3 2 0 0 1 6 0M21 16a3 2 0 1 1-6 0 3 2 0 0 1 6 0",
      },
      {
        label: "Staf",
        href: "/settings/staff",
        icon: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M2 21v-3a7 7 0 0 1 14 0v3M17 4a4 4 0 0 1 0 7M19 15a6 6 0 0 1 3 6",
      },
      {
        label: "Ubah kata sandi",
        href: "/account/password",
        icon: "M5 10h14v11H5zM8 10V6a4 4 0 0 1 8 0v4M12 14v3",
      },
    ],
  },
];
const destinations = groups.flatMap((group) => group.items);
const subscribeHydration = () => () => {};
const clientHydrated = () => true;
const serverHydrated = () => false;

export function isCurrentSection(pathname: string, href: string) {
  return href === "/"
    ? pathname === "/"
    : pathname === href || pathname.startsWith(`${href}/`);
}

export function AdminNavigation({
  email,
  csrfToken,
}: {
  email: string;
  csrfToken: string;
}) {
  const pathname = usePathname();
  const hydrated = useSyncExternalStore(
    subscribeHydration,
    clientHydrated,
    serverHydrated,
  );
  const [open, setOpen] = useState(false);
  // The sheet is mobile-only: close it when the viewport grows past the breakpoint.
  useEffect(() => {
    const mobile = window.matchMedia("(max-width: 760px)");
    const close = () => !mobile.matches && setOpen(false);
    mobile.addEventListener("change", close);
    return () => mobile.removeEventListener("change", close);
  }, []);
  const logout = useLogout(csrfToken);
  const current = destinations.find((item) =>
    isCurrentSection(pathname, item.href),
  )?.label;
  const eventEditor = (href: string) =>
    href === "/events" || href === "/event-content";
  const links = groups.map((group) => (
    <div className="navigation-group" key={group.label}>
      <p className="navigation-group-label">{group.label}</p>
      <ul>
        {group.items.map((item) => {
          const RouteLink =
            eventEditor(pathname) || eventEditor(item.href) ? "a" : Link;
          return (
            <li key={item.href}>
              <RouteLink
                href={item.href}
                {...(RouteLink === Link ? { prefetch: false } : {})}
                aria-current={
                  isCurrentSection(pathname, item.href) ? "page" : undefined
                }
                onClick={() => setOpen(false)}
              >
                <svg
                  className="navigation-icon"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d={item.icon} />
                </svg>
                {item.label}
              </RouteLink>
            </li>
          );
        })}
      </ul>
    </div>
  ));
  return (
    <>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <Button
            type="button"
            className="navigation-toggle hidden justify-between gap-2.5 border-0 bg-transparent p-2 text-[0.75rem] [@media(max-width:760px)]:flex"
            disabled={!hydrated}
            aria-controls="primary-navigation"
          >
            <span>Buka navigasi</span>
            <span aria-hidden="true">+</span>
          </Button>
        </SheetTrigger>
        <SheetContent
          aria-describedby={undefined}
          className="navigation-sheet focus:outline-none"
          // Focus the sheet itself so the first Tab lands on the first link.
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            (event.currentTarget as HTMLElement).focus();
          }}
        >
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <nav
            id="primary-navigation"
            aria-label="Navigasi utama"
            className="primary-navigation block"
          >
            {links}
          </nav>
          {/* Sign-out sits inside the menu so a header mis-tap cannot end the session. */}
          <LogoutControls state={logout} />
          {/* Last in tab order, shown first: the first Tab after opening reaches Dashboard. */}
          <SheetClose asChild>
            <Button
              variant="ghost"
              type="button"
              className="order-first self-end text-white hover:not-disabled:bg-[#294257]"
            >
              Tutup navigasi
            </Button>
          </SheetClose>
        </SheetContent>
      </Sheet>
      <p className="mobile-current">Halaman saat ini: {current ?? "Admin"}</p>
      <nav aria-label="Navigasi utama" className="primary-navigation">
        {links}
      </nav>
      <div className="admin-account">
        <p className="identity">
          <span>Akun pemilik</span> {email}
        </p>
        <LogoutControls state={logout} />
      </div>
    </>
  );
}
