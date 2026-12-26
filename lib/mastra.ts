import { MastraClient } from "@mastra/client-js"
import { getRallyaClient, getStoredTokens, setStoredTokens } from "./rallya"
import { useAuthStore } from "./auth-store"

/** Canonical agent id (see `agents` in `rallya-agent/src/mastra/index.ts`). */
export const RALLYA_AGENT_ID = "rallya-agent"

export function mastraBaseUrl(): string {
  return process.env.NEXT_PUBLIC_MASTRA_BASE_URL ?? "http://localhost:4111"
}

export function mastraChatUrl(agentId: string = RALLYA_AGENT_ID): string {
  return `${mastraBaseUrl()}/chat/${agentId}`
}

/**
 * Auth + identity headers for the Mastra chat route. Read live per request.
 * - `Authorization: Bearer <rallya access token>` — ignored by the operator
 *   edge gate on this public route (verified live), sent for uniformity with
 *   the rest of the platform and future server-side use.
 * - `X-Rallya-*` — the identity `requireRallyaIdentity` actually verifies.
 */
export function rallyaChatHeaders(): Record<string, string> {
  const tokens = getStoredTokens()
  if (!tokens) return {}
  return {
    Authorization: `Bearer ${tokens.accessToken}`,
    "X-Rallya-Access-Token": tokens.accessToken,
    "X-Rallya-Refresh-Token": tokens.refreshToken,
  }
}

/**
 * MastraClient for auxiliary ops (threads, memory reads). Built per call so
 * headers never go stale. NOTE: most `/api/*` endpoints require the operator
 * JWT, which must never ship to the browser — use this client from route
 * handlers/proxies for those, or stick to the public chat route from the
 * browser (see `AssistantChatTransport` in `app/assistant.tsx`).
 */
export function createMastraClient(
  extraHeaders?: Record<string, string>
): MastraClient {
  return new MastraClient({
    baseUrl: mastraBaseUrl(),
    headers: { ...rallyaChatHeaders(), ...extraHeaders },
  })
}

/**
 * Per-user memory resource id. MUST match the server formula in
 * `rallya-agent/src/mastra/utils/request-context.ts`
 * (`rallya-user:<verified id>`) so browser and server address the same scope.
 */
export function mastraResourceId(): string | null {
  const userId = useAuthStore.getState().user?.id
  return userId ? `rallya-user:${userId}` : null
}

/**
 * Mastra SDK client routed through the same-origin Next proxy
 * (`app/api/mastra/[...path]`), which attaches the operator JWT server-side.
 * The browser only ever sends the session's Rallya headers — per-call
 * construction keeps them fresh across token rotation.
 */
export function createMastraProxyClient(
  extraHeaders?: Record<string, string>
): MastraClient {
  return new MastraClient({
    baseUrl: "",
    apiPrefix: "/api/mastra",
    headers: { ...rallyaChatHeaders(), ...extraHeaders },
  })
}

function accessTokenExp(accessToken: string): number | null {
  try {
    const segment = accessToken.split(".")[1] ?? ""
    const payload = JSON.parse(
      atob(segment.replace(/-/g, "+").replace(/_/g, "/"))
    ) as {
      exp?: unknown
    }
    return typeof payload.exp === "number" ? payload.exp : null
  } catch {
    return null
  }
}

/**
 * Proactively rotate the Rallya access token when it expires within
 * `skewSec`. Called before each chat send so 15-minute JWTs don't die
 * mid-conversation. Failures are swallowed: the request proceeds with the
 * current token and a 401 surfaces normally.
 */
export async function ensureFreshRallyaTokens(skewSec = 60): Promise<void> {
  if (typeof window === "undefined") return
  const tokens = getStoredTokens()
  if (!tokens) return
  const exp = accessTokenExp(tokens.accessToken)
  if (exp !== null && exp * 1000 - Date.now() > skewSec * 1000) return
  try {
    const pair = await getRallyaClient().auth.refresh(tokens.refreshToken)
    setStoredTokens(pair)
  } catch {
    // Leave the stale token; the 401 path handles it.
  }
}
