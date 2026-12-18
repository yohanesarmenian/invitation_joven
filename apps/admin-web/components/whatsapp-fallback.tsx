"use client";
import { whatsappUrl, whatsappWebUrl } from "../src/distribution/contract";
import { lastHandoff } from "../src/distribution/handoff";

const link = "font-medium text-foreground underline underline-offset-4";

/**
 * After a hand-off: explicit links in case no app took it. Never re-records "WhatsApp dibuka".
 * `webOnly` drops the app link where a "Buka WhatsApp lagi" button already sits next to it.
 */
export function WhatsAppFallback({
  invitationId,
  webOnly = false,
}: {
  invitationId: string;
  webOnly?: boolean;
}) {
  const target = lastHandoff(invitationId);
  if (!target) return null;
  return (
    <p className="text-sm text-muted-foreground" data-testid="wa-fallback">
      WhatsApp tidak terbuka?{" "}
      {webOnly ? (
        "Coba "
      ) : (
        <>
          <a className={link} href={whatsappUrl(target.phone, target.message)}>
            Buka aplikasi lagi
          </a>{" "}
          atau{" "}
        </>
      )}
      <a
        className={link}
        href={whatsappWebUrl(target.phone, target.message)}
        target="_blank"
        rel="noopener noreferrer"
        referrerPolicy="no-referrer"
      >
        WhatsApp Web
      </a>
      .
    </p>
  );
}
