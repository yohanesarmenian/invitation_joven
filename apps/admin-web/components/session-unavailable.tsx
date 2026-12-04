import { AUTH_UNAVAILABLE, FORBIDDEN } from "../src/auth/auth-state";
export function SessionUnavailable({ forbidden }: { forbidden: boolean }) {
  return (
    <main className="login-page">
      <section className="panel login-card">
        <h1>Akses admin tidak tersedia</h1>
        <p role="alert">{forbidden ? FORBIDDEN : AUTH_UNAVAILABLE}</p>
        <a href="/login">Kembali untuk masuk</a>
      </section>
    </main>
  );
}
