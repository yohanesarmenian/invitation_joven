import { AdminNavigation } from "./admin-navigation";
export function AdminShell({
  email,
  csrfToken,
  children,
}: {
  email: string;
  csrfToken: string;
  children: React.ReactNode;
}) {
  return (
    <div className="admin-shell">
      <a className="skip-link" href="#main-content">
        Langsung ke konten
      </a>
      <aside className="admin-sidebar" aria-label="Ruang kerja admin">
        <div className="brand">
          <p className="brand-wordmark">
            heyjo<span>.</span>
          </p>
          <p className="brand-couple">Jo &amp; Venta</p>
        </div>
        <AdminNavigation email={email} csrfToken={csrfToken} />
      </aside>
      <main id="main-content" className="admin-main" tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}
