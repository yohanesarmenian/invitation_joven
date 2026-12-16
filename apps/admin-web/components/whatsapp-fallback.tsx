"use client";
import { whatsappUrl, whatsappWebUrl } from "../src/distribution/contract";
import { lastHandoff } from "../src/distribution/handoff";

const link = "font-medium text-foreground underline underline-offset-4";

/** After a hand-off: explicit links in case no app took it. Never re-records "WhatsApp dibuka". */
export function WhatsAppFallback({ invitationId }: { invitationId: string }) {
  const target = lastHandoff(invitationId);
  if (!target) return null;
  return (
    <p className="text-sm text-muted-foreground" data-testid="wa-fallback">
      WhatsApp tidak terbuka?{" "}
      <a className={link} href={whatsappUrl(target.phone, target.message)}>
        Buka aplikasi lagi
      </a>{" "}
      atau{" "}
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
