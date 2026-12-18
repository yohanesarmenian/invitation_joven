import { NextResponse, type NextRequest } from "next/server";

// Without a session cookie nobody signed in, so the page they asked for rides along instead of
// a "session ended" notice. A cookie that the API no longer accepts still ends at the pages'
// own redirect to /login?session=ended. The login page validates `next` before using it.
export function proxy(request: NextRequest) {
  const cookie =
    process.env.NODE_ENV === "production"
      ? "__Host-admin_session"
      : "admin_session";
  if (request.cookies.has(cookie)) return NextResponse.next();
  const { pathname, search } = request.nextUrl;
  const login = new URL("/login", request.url);
  if (pathname !== "/" || search)
    login.searchParams.set("next", pathname + search);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/((?!login|api/|_next/|.*\\..*).*)"],
};
