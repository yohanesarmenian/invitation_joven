import { calendarFile, calendarFileName } from "@/src/events/calendar";
import {
  isPublicLinkSegment,
  retrievePublicInvitation,
} from "@/src/server/public-invitation";

const replyHeaders = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "sandbox; default-src 'none'",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex",
};

// Served from a URL (not a blob) so iOS opens its native "Add to Calendar" sheet.
export async function GET(
  _request: Request,
  {
    params,
  }: { params: Promise<{ publicCredential: string; eventId: string }> },
) {
  const { publicCredential, eventId } = await params;
  if (isPublicLinkSegment(publicCredential)) {
    try {
      const result = await retrievePublicInvitation(publicCredential);
      const event =
        result.status === "success"
          ? result.data.invitation.events.find(({ id }) => id === eventId)
          : undefined;
      const content = event ? calendarFile(event) : null;
      if (event && content)
        return new Response(content, {
          headers: {
            ...replyHeaders,
            "Content-Type": "text/calendar; charset=utf-8",
            "Content-Disposition": `inline; filename="${calendarFileName(event)}"`,
          },
        });
    } catch {
      // An API failure must never expose upstream details.
    }
  }
  return new Response(null, { status: 404, headers: replyHeaders });
}
