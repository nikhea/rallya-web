import { mastraServerBaseUrl, mintOperatorToken } from "@/lib/mastra-server"

const RALLYA_HEADERS = [
  "x-rallya-access-token",
  "x-rallya-refresh-token",
  "x-rallya-api-key",
] as const

async function proxy(req: Request, params: Promise<{ path: string[] }>) {
  const { path } = await params
  const url = new URL(req.url)

  // The proxy mints operator access: never serve anonymous callers, or the
  // operator gate becomes public. Mastra re-verifies the credential itself.
  const hasRallyaCredential =
    req.headers.has("x-rallya-access-token") ||
    req.headers.has("x-rallya-api-key")
  if (!hasRallyaCredential) {
    return Response.json({ error: "Rallya sign-in required." }, { status: 401 })
  }

  let operatorToken: string
  try {
    operatorToken = await mintOperatorToken()
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : "Mastra proxy misconfigured" },
      { status: 500 }
    )
  }

  const headers = new Headers()
  headers.set("authorization", `Bearer ${operatorToken}`)
  for (const name of RALLYA_HEADERS) {
    const value = req.headers.get(name)
    if (value) headers.set(name, value)
  }
  const contentType = req.headers.get("content-type")
  if (contentType) headers.set("content-type", contentType)

  const hasBody = req.method !== "GET" && req.method !== "HEAD"
  let upstream: Response
  try {
    upstream = await fetch(
      `${mastraServerBaseUrl()}/api/${path.join("/")}${url.search}`,
      {
        method: req.method,
        headers,
        body: hasBody ? await req.arrayBuffer() : undefined,
      }
    )
  } catch (e) {
    return Response.json(
      {
        error: `Mastra server unreachable: ${e instanceof Error ? e.message : e}`,
      },
      { status: 502 }
    )
  }

  const resHeaders = new Headers()
  const upstreamContentType = upstream.headers.get("content-type")
  if (upstreamContentType) resHeaders.set("content-type", upstreamContentType)
  return new Response(upstream.body, {
    status: upstream.status,
    headers: resHeaders,
  })
}

type Ctx = { params: Promise<{ path: string[] }> }

export async function GET(req: Request, ctx: Ctx) {
  return proxy(req, ctx.params)
}
export async function POST(req: Request, ctx: Ctx) {
  return proxy(req, ctx.params)
}
export async function PATCH(req: Request, ctx: Ctx) {
  return proxy(req, ctx.params)
}
export async function PUT(req: Request, ctx: Ctx) {
  return proxy(req, ctx.params)
}
export async function DELETE(req: Request, ctx: Ctx) {
  return proxy(req, ctx.params)
}
