import type { AccessArea } from "../src/auth/roles";
import { AdminNavigation } from "./admin-navigation";
import { SidebarProvider } from "./ui/sidebar";
import { UnsavedChangesProvider } from "./unsaved-changes";

export function AdminShell({
  email,
  area,
  csrfToken,
  children,
}: {
  email: string;
  area: Exclude<AccessArea, "none">;
  csrfToken: string;
  children: React.ReactNode;
}) {
  return (
    <>
      {/* Centred so the focused link never covers the menu toggle in the top-left corner. */}
      <a
        className="skip-link left-1/2 z-50 -translate-x-1/2 rounded-md border shadow-sm"
        href="#main-content"
      >
        Langsung ke konten
      </a>
      <UnsavedChangesProvider>
        <SidebarProvider>
          <AdminNavigation email={email} area={area} csrfToken={csrfToken}>
            {children}
          </AdminNavigation>
        </SidebarProvider>
      </UnsavedChangesProvider>
    </>
  );
}
