import { NextResponse, type NextRequest } from "next/server";

import { DEFAULT_AFTER_LOGIN, loginPathFor, safeNextPath } from "@/lib/auth/safe-next";
import { PATHNAME_HEADER, SESSION_COOKIE } from "@/lib/auth/session-cookie";

// FR-1.1. Only checks that the cookie is present; requireUser() verifies it.
// Also passes the current path to Server Components (for requireUser's `next`), and
// clears a dead cookie when requireUser sends the user to /login?expired=1.

const APP_ROUTES = [
  "/dashboard",
  "/transactions",
  "/budgets",
  "/savings",
  "/debts",
  "/analytics",
  "/assistant",
  "/settings",
];

function isAppRoute(pathname: string) {
  return APP_ROUTES.some((r) => pathname === r || pathname.startsWith(`${r}/`));
}

export function middleware(req: NextRequest) {
  const { pathname, search, searchParams } = req.nextUrl;
  const hasSession = req.cookies.has(SESSION_COOKIE);

  if (pathname === "/login") {
    if (searchParams.get("expired") === "1") {
      const next = searchParams.get("next");
      const target = next ? loginPathFor(safeNextPath(next)) : "/login";
      const res = NextResponse.redirect(new URL(target, req.url));
      res.cookies.delete(SESSION_COOKIE);
      return res;
    }
    if (hasSession) {
      return NextResponse.redirect(new URL(DEFAULT_AFTER_LOGIN, req.url));
    }
    return NextResponse.next();
  }

  if (isAppRoute(pathname) && !hasSession) {
    return NextResponse.redirect(new URL(loginPathFor(`${pathname}${search}`), req.url));
  }

  const headers = new Headers(req.headers);
  headers.set(PATHNAME_HEADER, `${pathname}${search}`); // overwrites any client-sent value
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.[\\w]+$).*)"],
};
