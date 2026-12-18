import type { ReactNode } from "react";

/** The frame for pages outside the admin shell (login, password, check-in, not found): brand mark above one card. */
export function StandalonePage({ children }: { children: ReactNode }) {
  return (
    // Anchored from the top: a centred card jumps whenever an error line appears or goes.
    <main className="flex min-h-svh flex-col items-center gap-6 bg-muted px-6 pt-[15vh] pb-6 md:px-10 md:pb-10">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <p className="flex items-center gap-2 self-center font-semibold">
          <span
            aria-hidden="true"
            className="flex size-8 items-center justify-center rounded-md bg-primary text-sm text-primary-foreground"
          >
            hj
          </span>
          heyjo.
        </p>
        {children}
      </div>
    </main>
  );
}
