import { NextResponse, type NextRequest } from "next/server";
import { INVITATION_OPEN_HEADER, isGuestView } from "@/src/server/guest-view";

// The page cannot see the request method (HEAD renders it too), so the
// view verdict is made here and handed to the page as a request header.
// This must run on every request that can render the page: it is the only
// thing that replaces a visitor-supplied marker.
export function proxy(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.delete(INVITATION_OPEN_HEADER);
  if (isGuestView(request.method, request.headers)) {
    headers.set(INVITATION_OPEN_HEADER, "1");
  }
  return NextResponse.next({ request: { headers } });
}

// No has/missing conditions: a skipped request would keep a forged marker.
// Router prefetches are marked here too (Next hides their headers from the
// proxy), but a prefetch of this dynamic page never runs the page body.
export const config = { matcher: "/i/:publicCredential" };
