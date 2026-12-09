"use client";

export default function PublicInvitationError({
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <main
      className="public-invitation-error"
      aria-labelledby="invitation-error-title"
    >
      <h1 id="invitation-error-title">Undangan belum bisa dimuat</h1>
      <p>Silakan coba lagi sebentar lagi.</p>
      <button type="button" onClick={() => retry()}>
        Coba lagi
      </button>
    </main>
  );
}
