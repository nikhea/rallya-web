import { RallyaClient, type TokenPair } from "@rallya/sdk"

export const RALLYA_TOKENS_KEY = "rallya_tokens"

/** Non-HttpOnly presence flag so edge `middleware.ts` can route. Real validation is client-side via `auth/me`. */
export const RALLYA_AUTH_COOKIE = "rallya_auth"

export function rallyaBaseUrl(): string {
  return (
    process.env.NEXT_PUBLIC_RALLYA_API_URL ?? "http://localhost:8080/api/v1"
  )
}

export function getStoredTokens(): TokenPair | null {
  if (typeof window === "undefined") return null
  try {
    const raw = window.localStorage.getItem(RALLYA_TOKENS_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as TokenPair
    if (
      typeof parsed.accessToken !== "string" ||
      typeof parsed.refreshToken !== "string"
    )
      return null
    return parsed
  } catch {
    return null
  }
}

function syncAuthCookie(present: boolean) {
  if (typeof document === "undefined") return
  document.cookie = present
    ? `${RALLYA_AUTH_COOKIE}=1; path=/; max-age=2592000; SameSite=Lax`
    : `${RALLYA_AUTH_COOKIE}=; path=/; max-age=0; SameSite=Lax`
}

export function setStoredTokens(tokens: TokenPair | null) {
  if (typeof window === "undefined") return
  try {
    if (tokens) {
      window.localStorage.setItem(RALLYA_TOKENS_KEY, JSON.stringify(tokens))
    } else {
      window.localStorage.removeItem(RALLYA_TOKENS_KEY)
    }
  } finally {
    syncAuthCookie(tokens !== null)
  }
}

let client: RallyaClient | null = null

/** Singleton wired to localStorage. `onAuthFailure` is injected by the auth store to avoid a cycle. */
export function getRallyaClient(onAuthFailure?: () => void): RallyaClient {
  if (!client) {
    client = new RallyaClient({
      baseUrl: rallyaBaseUrl(),
      getTokens: () => getStoredTokens(),
      setTokens: (t) => {
        setStoredTokens(t)
      },
      onAuthFailure,
    })
  }
  return client
}
