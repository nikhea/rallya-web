// Server-only helpers for talking to the Mastra backend.
// NEVER import this module from client components: it reads MASTRA_JWT_SECRET,
// which must never ship to the browser (no NEXT_PUBLIC_ prefix, ever).
import { SignJWT } from "jose"

function requiredEnv(name: string): string {
  const value = process.env[name]
  if (!value) {
    throw new Error(
      `${name} is not set. Copy it into .env.local (see .env.example). ` +
        "MASTRA_JWT_SECRET must match the agent server's secret."
    )
  }
  return value
}

/** Mastra server base URL for server-to-server calls (localhost is correct here). */
export function mastraServerBaseUrl(): string {
  return process.env.MASTRA_BASE_URL ?? "http://localhost:4111"
}

/**
 * Mint a short-lived operator JWT for Mastra's edge gate (MastraJwtAuth =
 * plain HS256 signature check, no required claims). Minted per request batch
 * with a 5-minute expiry so a leaked token is worthless quickly.
 */
export async function mintOperatorToken(): Promise<string> {
  const secret = requiredEnv("MASTRA_JWT_SECRET")
  return await new SignJWT({ sub: "rallya-web" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(new TextEncoder().encode(secret))
}
