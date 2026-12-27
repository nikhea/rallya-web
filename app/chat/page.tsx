"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { useAuthStore } from "@/lib/auth-store"
import { createChatThread, newThreadUuid } from "@/lib/mastra-threads"

export default function ChatPage() {
  const router = useRouter()
  const { init, initialized, status } = useAuthStore()
  const [error, setError] = useState<string | null>(null)
  // Eager UUID: every new chat owns its id BEFORE anything mounts, so the
  // URL is always /chat/:uuid — never a local placeholder. The ref guards
  // React StrictMode double effects; the same UUID is reused, and the
  // backend create is idempotent per id.
  const threadIdRef = useRef<string | null>(null)

  useEffect(() => {
    void init()
  }, [init])

  useEffect(() => {
    if (!initialized) return
    if (status === "unauthenticated") {
      router.replace("/login")
      return
    }
    if (threadIdRef.current) {
      router.replace(`/chat/${threadIdRef.current}`)
      return
    }
    let cancelled = false
    const threadId = newThreadUuid()
    threadIdRef.current = threadId
    createChatThread("New Chat", threadId).then(
      (id) => {
        if (!cancelled) router.replace(`/chat/${id}`)
      },
      (e: unknown) => {
        if (cancelled) return
        threadIdRef.current = null
        setError(e instanceof Error ? e.message : "Could not create a chat.")
      }
    )
    return () => {
      cancelled = true
    }
  }, [initialized, status, router])

  return (
    <div className="flex min-h-dvh items-center justify-center">
      {error ? (
        <div className="flex flex-col items-center gap-3">
          <p className="text-sm text-destructive">{error}</p>
          <button
            type="button"
            className="text-sm text-primary underline-offset-4 hover:underline"
            onClick={() => window.location.reload()}
          >
            Retry
          </button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Starting a new chat…</p>
      )}
    </div>
  )
}
