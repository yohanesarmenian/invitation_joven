import type { ReactNode } from "react";
import Link from "next/link";
import { Alert } from "./ui/alert";
import { Button } from "./ui/button";
import { RetryHint } from "./retry-hint";

/** The one page-level error block: what failed, one sentence, then "Coba lagi" or a way out. */
export function PageError({
  title,
  children,
  retry,
  link,
}: {
  title: string;
  children: ReactNode;
  /** A URL retries with a full document request (rechecks the session, skips the router cache); a function retries in place. */
  retry?: string | (() => void);
  /** Where to go instead: alone for errors a retry cannot fix, or beside the retry. */
  link?: { href: string; label: string };
}) {
  return (
    <Alert variant="error" className="flex flex-col items-start gap-2">
      <h2 className="text-base font-semibold">{title}</h2>
      <p>{children}</p>
      {(retry || link) && (
        <div className="flex flex-wrap gap-2">
          {typeof retry === "string" ? (
            <Button asChild variant="secondary">
              <a href={retry}>Coba lagi</a>
            </Button>
          ) : retry ? (
            <Button type="button" variant="secondary" onClick={retry}>
              Coba lagi
            </Button>
          ) : null}
          {link && (
            <Button asChild variant="secondary">
              <Link href={link.href} prefetch={false}>
                {link.label}
              </Link>
            </Button>
          )}
        </div>
      )}
    </Alert>
  );
}

/** Access denied is not temporary, so it leads away instead of retrying. "/" sends each role to its own home. */
export const homeLink = { href: "/", label: "Buka halaman utama" };

/** A failed read of `subject` ("undangan", "aktivitas"), or a role without access to it. */
export function ReadError({
  subject,
  href,
  forbidden = false,
}: {
  subject: string;
  href: string;
  forbidden?: boolean;
}) {
  return forbidden ? (
    <PageError title="Akses tidak tersedia" link={homeLink}>
      Akun Anda tidak memiliki akses ke {subject}.
    </PageError>
  ) : (
    <LoadError subject={subject} retry={href} />
  );
}

/** "Belum dapat memuat {subject}." with the shared retry sentence; the connection is named only when the browser is offline. */
export function LoadError({
  subject,
  retry,
  link,
}: {
  subject: string;
  retry?: string | (() => void);
  link?: { href: string; label: string };
}) {
  return (
    <PageError
      title={`Belum dapat memuat ${subject}`}
      retry={retry}
      link={link}
    >
      <RetryHint />
    </PageError>
  );
}
