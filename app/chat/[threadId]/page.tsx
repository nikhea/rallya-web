"use client"

import { useEffect } from "react"
import { useParams, useRouter } from "next/navigation"
import { Assistant } from "../../assistant"
import { useAuthStore } from "@/lib/auth-store"

export default function ChatThreadPage() {
  const params = useParams<{ threadId: string }>()
  const router = useRouter()
  const { init, initialized, status } = useAuthStore()

  useEffect(() => {
    void init()
  }, [init])

  useEffect(() => {
    if (initialized && status === "unauthenticated") router.replace("/login")
  }, [initialized, status, router])

  if (!initialized || status !== "authenticated") {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <p className="text-sm text-muted-foreground">Loading…</p>
      </div>
    )
  }

  return <Assistant threadId={params.threadId} />
}
