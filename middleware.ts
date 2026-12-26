import { NextResponse, type NextRequest } from "next/server"

// Mirrors RALLYA_AUTH_COOKIE in lib/rallya.ts (kept literal so edge middleware
// never bundles the SDK).

/**
 * Presence-based routing only. The cookie is a non-HttpOnly flag mirrored
 * from localStorage (see `lib/rallya.ts`); real session validation happens
 * client-side via `auth/me` in `lib/auth-store.ts`.
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl
  const hasAuth = request.cookies.get("rallya_auth")?.value === "1"

  if (pathname === "/") {
    return NextResponse.redirect(
      new URL(hasAuth ? "/chat" : "/login", request.url)
    )
  }

  if (pathname.startsWith("/chat") && !hasAuth) {
    return NextResponse.redirect(new URL("/login", request.url))
  }

  if ((pathname === "/login" || pathname === "/register") && hasAuth) {
    return NextResponse.redirect(new URL("/chat", request.url))
  }

  return NextResponse.next()
}

export const config = {
  matcher: ["/", "/chat/:path*", "/login", "/register"],
}
