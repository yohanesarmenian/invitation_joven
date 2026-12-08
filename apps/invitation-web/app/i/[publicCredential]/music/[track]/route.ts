import { isMusicTrack, musicApiPath } from "@/src/server/invitation-music";
import {
  getInvitationApiBaseUrl,
  guestAddressHeaders,
  isPublicLinkSegment,
} from "@/src/server/public-invitation";

const replyHeaders = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "sandbox; default-src 'none'",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
};

export async function GET(
  request: Request,
  { params }: { params: Promise<{ publicCredential: string; track: string }> },
) {
  const { publicCredential, track } = await params;
  if (isPublicLinkSegment(publicCredential) && isMusicTrack(track)) {
    try {
      const range = request.headers.get("range");
      const upstream = await fetch(
        new URL(
          `${musicApiPath(publicCredential)}/${track}`,
          getInvitationApiBaseUrl(),
        ),
        {
          headers: {
            ...(range ? { range } : {}),
            ...(await guestAddressHeaders()),
          },
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.any([
            request.signal,
            AbortSignal.timeout(20_000),
          ]),
        },
      );
      const type = upstream.headers.get("content-type");
      if (
        upstream.status === 416 ||
        ((upstream.status === 200 || upstream.status === 206) &&
          type === (track === "default" ? "audio/wav" : "audio/mpeg"))
      ) {
        const headers = new Headers(replyHeaders);
        for (const name of [
          "content-type",
          "content-length",
          "content-range",
          "accept-ranges",
        ]) {
          const value = upstream.headers.get(name);
          if (value) headers.set(name, value);
        }
        return new Response(upstream.body, {
          status: upstream.status,
          headers,
        });
      }
      await upstream.body?.cancel();
    } catch {
      // A soundtrack failure must never expose upstream details or affect RSVP.
    }
  }
  return new Response(null, { status: 404, headers: replyHeaders });
}
