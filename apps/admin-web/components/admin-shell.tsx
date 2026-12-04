import { LogoutButton } from "./logout-button";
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
          <p className="brand-caption">Pengelolaan pernikahan</p>
          <p className="brand-couple">Jo &amp; Venta</p>
        </div>
        <AdminNavigation />
        <div className="admin-account">
          <p className="identity">
            <span>Akun pemilik</span> {email}
          </p>
          <LogoutButton csrfToken={csrfToken} />
        </div>
      </aside>
      <main id="main-content" className="admin-main" tabIndex={-1}>
        <div className="workspace-context">
          <span>Jo &amp; Venta / Pengelolaan pernikahan</span>
          <span className="workspace-owner">
            Pengelolaan undangan pribadi
          </span>
        </div>
        {children}
      </main>
    </div>
  );
}
