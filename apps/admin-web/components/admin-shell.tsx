import { AdminNavigation } from "./admin-navigation";
import { SidebarProvider } from "./ui/sidebar";
import { UnsavedChangesProvider } from "./unsaved-changes";

export function AdminShell({
  email,
  role,
  csrfToken,
  children,
}: {
  email: string;
  role: "OWNER" | "INVITATION_MANAGER";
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
          <AdminNavigation email={email} role={role} csrfToken={csrfToken}>
            {children}
          </AdminNavigation>
        </SidebarProvider>
      </UnsavedChangesProvider>
    </>
  );
}
