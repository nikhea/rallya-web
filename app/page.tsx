import { redirect } from "next/navigation"
import { cookies } from "next/headers"

/**
 * Redirect-only landing (Phase 1). Middleware also covers this, but a server
 * redirect here avoids any client flash.
 */
export default async function Home() {
  const hasAuth = (await cookies()).get("rallya_auth")?.value === "1"
  redirect(hasAuth ? "/chat" : "/login")
}
