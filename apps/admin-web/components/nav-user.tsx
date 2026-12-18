"use client";

import { ChevronsUpDown, KeyRound, LogOut, UserRound } from "lucide-react";
import Link from "next/link";
import type { AccessArea } from "../src/auth/roles";
import type { useLogout } from "./logout-button";
import { Avatar, AvatarFallback } from "./ui/avatar";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "./ui/sidebar";

const areaLabels: Record<Exclude<AccessArea, "none">, string> = {
  owner: "Pemilik",
  manager: "Admin undangan",
  sender: "Pengirim undangan",
  "manager-sender": "Admin dan pengirim undangan",
};

// The shell owns the sign-out state: the mobile sheet unmounts this footer when it closes.
export function NavUser({
  email,
  area,
  logout,
}: {
  email: string;
  area: Exclude<AccessArea, "none">;
  logout: ReturnType<typeof useLogout>;
}) {
  const { isMobile, setOpenMobile } = useSidebar();
  const { hydrated, pending, message, reload } = logout;
  return (
    <>
      <SidebarMenu>
        <SidebarMenuItem>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <SidebarMenuButton
                size="lg"
                className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
              >
                <Avatar className="rounded-lg">
                  {/* Email letters are not a person's initials, so one generic icon. */}
                  <AvatarFallback aria-hidden="true" className="rounded-lg">
                    <UserRound className="size-4" />
                  </AvatarFallback>
                </Avatar>
                <span className="sr-only">Menu akun</span>
                <span className="min-w-0 flex-1 truncate text-sm" title={email}>
                  {email}
                </span>
                <ChevronsUpDown aria-hidden="true" className="ml-auto" />
              </SidebarMenuButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              className="w-(--radix-dropdown-menu-trigger-width) min-w-56"
              side={isMobile ? "top" : "right"}
              align="end"
              collisionPadding={8}
            >
              {/* The trigger already shows the email; the label adds the role. */}
              <DropdownMenuLabel>{areaLabels[area]}</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuItem asChild>
                  <Link
                    href="/account/password"
                    prefetch={false}
                    onClick={() => setOpenMobile(false)}
                  >
                    <KeyRound aria-hidden="true" />
                    Ubah Kata Sandi
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={!hydrated || pending || reload}
                  onSelect={logout.logout}
                >
                  <LogOut aria-hidden="true" />
                  {pending ? "Sedang keluar…" : "Keluar"}
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </SidebarMenuItem>
      </SidebarMenu>
      <div
        role="status"
        aria-live="polite"
        className="px-2 text-sm group-data-[collapsible=icon]:hidden"
      >
        {pending ? "Sedang keluar…" : message}
      </div>
      {reload && (
        <Button
          variant="secondary"
          type="button"
          className="group-data-[collapsible=icon]:hidden"
          onClick={() => window.location.reload()}
        >
          Muat ulang halaman
        </Button>
      )}
    </>
  );
}
