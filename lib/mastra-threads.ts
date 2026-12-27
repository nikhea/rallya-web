"use client"

import { useMemo } from "react"
import { createAssistantStream } from "assistant-stream"
import {
  useAuiState,
  type GenericThreadHistoryAdapter,
  type MessageFormatAdapter,
  type MessageFormatItem,
  type RemoteThreadListAdapter,
  type ThreadHistoryAdapter,
} from "@assistant-ui/react"
import type { UIMessage } from "ai"
import {
  createMastraProxyClient,
  ensureFreshRallyaTokens,
  mastraResourceId,
  RALLYA_AGENT_ID,
} from "./mastra"
import { getRallyaClient, getStoredTokens, setStoredTokens } from "./rallya"
import { useAuthStore } from "./auth-store"

function isUnauthorized(error: unknown): boolean {
  if (error !== null && typeof error === "object" && "status" in error) {
    if ((error as { status?: unknown }).status === 401) return true
  }
  const message = error instanceof Error ? error.message : String(error)
  return /status:\s*401\b/.test(message)
}

/**
 * Run a Mastra op with a fresh access token (rotated proactively — the chat
 * transport does this per send, but thread ops need it too). A 401 that
 * survives refresh means the session is dead: clear it and bounce to /login
 * instead of leaving the UI in a broken state.
 */
async function withSession<T>(operation: () => Promise<T>): Promise<T> {
  await ensureFreshRallyaTokens()
  try {
    return await operation()
  } catch (error) {
    if (!isUnauthorized(error)) throw error
    // The access token may have died between the freshness check and the
    // call (or carry no decodable expiry): rotate once and retry before
    // declaring the session dead.
    try {
      const tokens = getStoredTokens()
      if (!tokens) throw error
      const pair = await getRallyaClient().auth.refresh(tokens.refreshToken)
      setStoredTokens(pair)
      return await operation()
    } catch {
      useAuthStore.getState().handleAuthFailure()
      throw error
    }
  }
}

// ---------------------------------------------------------------------------
// Stored-message conversion. Mastra persists messages in its own storage
// shape (TEXT column: plain text or JSON-encoded parts, varying by version),
// so this parses defensively and keeps text only. Server-side memory retains
// the full context for the model; this is display state for reloads/switches.
// ---------------------------------------------------------------------------

function extractTexts(content: unknown): string[] {
  if (typeof content === "string") {
    const trimmed = content.trim()
    if (!trimmed) return []
    if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
      try {
        const parsed: unknown = JSON.parse(trimmed)
        const parts =
          Array.isArray(parsed) ||
          (parsed !== null && typeof parsed === "object" && "parts" in parsed
            ? (parsed as { parts: unknown }).parts
            : undefined)
        if (parts !== undefined) return extractTexts(parts)
        return [trimmed]
      } catch {
        return [trimmed]
      }
    }
    return [trimmed]
  }
  if (Array.isArray(content)) return content.flatMap(extractTexts)
  if (content !== null && typeof content === "object") {
    const part = content as {
      text?: unknown
      content?: unknown
      parts?: unknown
    }
    // Stored v2 envelope: { format: 2, parts: [...] }
    if (Array.isArray(part.parts)) return extractTexts(part.parts)
    if (typeof part.text === "string" && part.text.trim()) return [part.text]
    if (typeof part.content === "string" && part.content.trim())
      return [part.content]
  }
  return []
}

function toUIMessage(raw: unknown): UIMessage | null {
  if (raw === null || typeof raw !== "object") return null
  const message = raw as { id?: unknown; role?: unknown; content?: unknown }
  if (typeof message.id !== "string") return null
  const role =
    message.role === "user" ||
    message.role === "assistant" ||
    message.role === "system"
      ? message.role
      : null
  if (!role) return null
  const texts = extractTexts(message.content)
  if (texts.length === 0) return null
  return {
    id: message.id,
    role,
    parts: texts.map((text) => ({ type: "text" as const, text })),
  }
}

// ---------------------------------------------------------------------------
// Remote thread list adapter backed by Mastra memory via the Mastra SDK,
// routed through the same-origin Next proxy (operator JWT stays server-side).
// Thread ids ARE Mastra thread ids: initialize() creates the thread remotely
// and the chat transport sends it as memory.thread.
// ---------------------------------------------------------------------------

function toRemoteMetadata(thread: {
  id: unknown
  title?: unknown
  updatedAt?: unknown
  metadata?: unknown
}) {
  const metadata =
    thread.metadata !== null && typeof thread.metadata === "object"
      ? (thread.metadata as Record<string, unknown>)
      : {}
  return {
    status: (metadata.archived === true ? "archived" : "regular") as
      | "archived"
      | "regular",
    remoteId: String(thread.id),
    title:
      typeof thread.title === "string" && thread.title
        ? thread.title
        : undefined,
    lastMessageAt:
      typeof thread.updatedAt === "string"
        ? new Date(thread.updatedAt)
        : undefined,
  }
}

async function requireResourceId(): Promise<string> {
  const resourceId = mastraResourceId()
  if (!resourceId) throw new Error("Sign in required.")
  return resourceId
}

function deriveTitle(
  messages: readonly { role?: unknown; content?: unknown }[]
): string {
  for (const message of messages) {
    if (message.role !== "user") continue
    const texts = extractTexts(message.content)
    const first = texts.join(" ").trim()
    if (first) return first.length > 40 ? `${first.slice(0, 40)}…` : first
  }
  return "New Chat"
}

/**
 * Wait for the server-side title write (memory `generateTitle`) to land.
 * Polls the thread until it carries a non-empty title. Returns null on
 * timeout so the caller can fall back to a local title.
 */
async function pollThreadTitle(
  remoteId: string,
  {
    intervalMs = 2000,
    timeoutMs = 30000,
  }: { intervalMs?: number; timeoutMs?: number } = {}
): Promise<string | null> {
  const startedAt = Date.now()
  for (;;) {
    try {
      const thread = (await withSession(() =>
        createMastraProxyClient()
          .getMemoryThread({ threadId: remoteId, agentId: RALLYA_AGENT_ID })
          .get()
      )) as unknown as { title?: unknown }
      if (typeof thread.title === "string" && thread.title.trim()) {
        return thread.title
      }
    } catch {
      // Transient read failure (or a 401 that already bounced to /login):
      // give up polling; the caller falls back to a local title.
      return null
    }
    if (Date.now() - startedAt > timeoutMs) return null
    await new Promise((resolve) => setTimeout(resolve, intervalMs))
  }
}

/**
 * UUID for a new thread, generated on the frontend. crypto.randomUUID needs
 * a secure context (missing on plain-LAN http), so fall back to
 * getRandomValues which works everywhere.
 */
export function newThreadUuid(): string {
  try {
    if (typeof crypto.randomUUID === "function") return crypto.randomUUID()
  } catch {
    // fall through to manual v4
  }
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/**
 * Create a thread on the frontend (fresh UUID unless one is given) and
 * persist it to the backend via the Mastra SDK (through the same-origin
 * proxy). Returns the thread id for `/chat/:threadId` routing.
 * Idempotent per id: a duplicate create (e.g. React StrictMode double
 * effect) resolves to the same id instead of stranding the navigation.
 */
export async function createChatThread(
  title = "New Chat",
  threadId?: string
): Promise<string> {
  const resourceId = await requireResourceId()
  const id = threadId ?? newThreadUuid()
  try {
    await withSession(() =>
      createMastraProxyClient().createMemoryThread({
        threadId: id,
        title,
        resourceId,
        agentId: RALLYA_AGENT_ID,
      })
    )
  } catch (error) {
    // Already exists (retry/double-effect with the same UUID): the id is
    // still valid for routing and subsequent calls.
    if (!isConflictError(error)) throw error
  }
  return id
}

function isConflictError(error: unknown): boolean {
  if (error instanceof Response) return error.status === 409
  const status =
    error !== null && typeof error === "object" && "status" in error
      ? (error as { status?: unknown }).status
      : undefined
  if (status === 409) return true
  const message = error instanceof Error ? error.message : String(error)
  return /already exists|duplicate|conflict/i.test(message)
}

export function createMastraThreadListAdapter(): RemoteThreadListAdapter {
  const historyCache = new Map<string, ThreadHistoryAdapter>()

  const loadItems = async (
    remoteId: string
  ): Promise<MessageFormatItem<UIMessage>[]> => {
    const resourceId = await requireResourceId()
    const thread = createMastraProxyClient().getMemoryThread({
      threadId: remoteId,
      agentId: RALLYA_AGENT_ID,
    })
    const response = await withSession(() =>
      thread.listMessages({
        resourceId,
        perPage: 100,
        orderBy: { field: "createdAt", direction: "ASC" },
      })
    )
    const items: MessageFormatItem<UIMessage>[] = []
    for (const raw of response.messages ?? []) {
      const message = toUIMessage(raw)
      if (!message) continue
      items.push({
        message,
        parentId: items.length > 0 ? items[items.length - 1].message.id : null,
      })
    }
    return items
  }

  const historyFor = (remoteId: string): ThreadHistoryAdapter => {
    const cached = historyCache.get(remoteId)
    if (cached) return cached
    // Appends are no-ops: the chat route persists every turn server-side by
    // thread. Loads rebuild display state from Mastra memory.
    const history: ThreadHistoryAdapter = {
      load: async () => ({ headId: null, messages: [] }),
      append: async () => {},
      withFormat: <TMessage, TStorageFormat extends Record<string, unknown>>(
        _format: MessageFormatAdapter<TMessage, TStorageFormat>
      ): GenericThreadHistoryAdapter<TMessage> => ({
        load: async () => ({
          messages: (await loadItems(
            remoteId
          )) as unknown as MessageFormatItem<TMessage>[],
        }),
        append: async () => {},
      }),
    }
    historyCache.set(remoteId, history)
    return history
  }

  const updateMetadata = async (
    remoteId: string,
    patch: Record<string, unknown>
  ) => {
    await requireResourceId()
    const thread = createMastraProxyClient().getMemoryThread({
      threadId: remoteId,
      agentId: RALLYA_AGENT_ID,
    })
    await withSession(async () => {
      const current = (await thread.get()) as unknown as { metadata?: unknown }
      const metadata =
        current.metadata !== null && typeof current.metadata === "object"
          ? (current.metadata as Record<string, unknown>)
          : {}
      await thread.update({
        metadata: { ...metadata, ...patch },
        agentId: RALLYA_AGENT_ID,
      })
    })
  }

  return {
    async list() {
      const resourceId = mastraResourceId()
      if (!resourceId) return { threads: [] }
      const response = await withSession(() =>
        createMastraProxyClient().listMemoryThreads({
          resourceId,
          agentId: RALLYA_AGENT_ID,
        })
      )
      const threads = (
        Array.isArray(response)
          ? response
          : ((response as { threads?: unknown[] }).threads ?? [])
      ) as Parameters<typeof toRemoteMetadata>[0][]
      return { threads: threads.map(toRemoteMetadata) }
    },

    async initialize() {
      // Every new chat gets a frontend-generated UUID, created remotely
      // before first use so `/chat/:threadId` routing and history work
      // from the start.
      return { remoteId: await createChatThread() }
    },

    async rename(remoteId, newTitle) {
      await requireResourceId()
      await withSession(() =>
        createMastraProxyClient()
          .getMemoryThread({ threadId: remoteId, agentId: RALLYA_AGENT_ID })
          .update({ title: newTitle, agentId: RALLYA_AGENT_ID })
      )
    },

    async archive(remoteId) {
      await updateMetadata(remoteId, { archived: true })
    },

    async unarchive(remoteId) {
      await updateMetadata(remoteId, { archived: false })
    },

    async delete(remoteId) {
      await requireResourceId()
      await withSession(() =>
        createMastraProxyClient()
          .getMemoryThread({ threadId: remoteId, agentId: RALLYA_AGENT_ID })
          .delete({ agentId: RALLYA_AGENT_ID })
      )
    },

    async fetch(remoteId) {
      await requireResourceId()
      const thread = (await withSession(() =>
        createMastraProxyClient()
          .getMemoryThread({ threadId: remoteId, agentId: RALLYA_AGENT_ID })
          .get()
      )) as unknown as Parameters<typeof toRemoteMetadata>[0]
      return toRemoteMetadata(thread)
    },

    async generateTitle(remoteId, messages) {
      // Titles are owned server-side (memory `generateTitle`): wait for that
      // write to land, then stream it back. Per the adapter contract the
      // stream must not complete before the persisted write.
      const serverTitle = await pollThreadTitle(remoteId)
      if (serverTitle) {
        return createAssistantStream((controller) => {
          controller.appendText(serverTitle)
        })
      }
      // Fallback: name it locally so the sidebar never sticks on "New Chat".
      const title = deriveTitle(messages)
      await this.rename(remoteId, title)
      return createAssistantStream((controller) => {
        controller.appendText(title)
      })
    },

    unstable_useAdapters: () => {
      const mainThreadId = useAuiState((s) => s.threads.mainThreadId)
      const items = useAuiState((s) => s.threads.threadItems)
      const remoteId = items.find((item) => item.id === mainThreadId)?.remoteId
      return useMemo(
        () => (remoteId ? { history: historyFor(remoteId) } : null),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [remoteId]
      )
    },
  }
}
