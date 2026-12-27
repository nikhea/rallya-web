"use client"

import { useMemo } from "react"
import { useRouter } from "next/navigation"
import {
  AssistantRuntimeProvider,
  useRemoteThreadListRuntime,
} from "@assistant-ui/react"
import { useChatRuntime, AssistantChatTransport } from "@assistant-ui/ai-sdk"
import {
  lastAssistantMessageIsCompleteWithApprovalResponses,
  lastAssistantMessageIsCompleteWithToolCalls,
} from "ai"
import { Thread } from "@/components/assistant-ui/elements/thread.aui"
import { Button } from "@/components/ui/button"
import { useAuthStore } from "@/lib/auth-store"
import {
  ensureFreshRallyaTokens,
  mastraChatUrl,
  rallyaChatHeaders,
} from "@/lib/mastra"
import { createMastraThreadListAdapter } from "@/lib/mastra-threads"
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar"
import { ThreadListSidebar } from "@/components/assistant-ui/elements/threadlist-sidebar.aui"
import { Separator } from "@/components/ui/separator"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"

// Per-thread chat runtime: fresh transport per thread so concurrent threads
// never share fetch/header state. memory.thread resolves to the remote
// (Mastra) thread id via initialize().
const useMastraChatRuntime = () =>
  useChatRuntime({
    // Auto-send when tool calls complete AND when approval responses land
    // (rallyaAgent pauses destructive/billing tools for human approval).
    sendAutomaticallyWhen: (options) =>
      lastAssistantMessageIsCompleteWithToolCalls(options) ||
      lastAssistantMessageIsCompleteWithApprovalResponses(options),
    transport: new AssistantChatTransport({
      api: mastraChatUrl(),
      // Fresh Rallya identity on every send (15-min JWTs) + per-thread
      // Mastra memory so observational/working memory resolve.
      // `resource` is NOT sent: the server derives it from the verified
      // token, so clients can't impersonate another user's memory.
      fetch: async (input, init) => {
        await ensureFreshRallyaTokens()
        const headers = new Headers(init?.headers)
        for (const [key, value] of Object.entries(rallyaChatHeaders())) {
          headers.set(key, value)
        }
        return fetch(input, { ...init, headers })
      },
      prepareSendMessagesRequest: (options) => ({
        // Mirror DefaultChatTransport's body shape (id/messages/trigger/
        // messageId/metadata) plus Mastra memory. Returning a body REPLACES
        // the default — omitting `messages` here is what broke the stream
        // ("Messages must be an array of UIMessage objects").
        body: {
          ...options.body,
          id: options.id,
          messages: options.messages,
          trigger: options.trigger,
          messageId: options.messageId,
          metadata: options.requestMetadata,
          memory: { thread: options.id },
        },
      }),
    }),
  })

export const Assistant = ({ threadId }: { threadId?: string }) => {
  const { user, logout } = useAuthStore()
  const router = useRouter()
  const adapter = useMemo(() => createMastraThreadListAdapter(), [])
  const runtime = useRemoteThreadListRuntime({
    adapter,
    runtimeHook: useMastraChatRuntime,
    threadId,
    onThreadIdChange: (id) => {
      // Every new chat lands on its own URL once the remote thread resolves.
      router.replace(id ? `/chat/${id}` : "/chat")
    },
  })

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <SidebarProvider>
        <div className="flex h-dvh w-full pr-0.5">
          <ThreadListSidebar />
          <SidebarInset>
            <header className="flex h-16 shrink-0 items-center gap-2 border-b px-4">
              <SidebarTrigger />
              <Separator orientation="vertical" className="mr-2 h-4" />
              <Breadcrumb>
                <BreadcrumbList>
                  <BreadcrumbItem className="hidden md:block">
                    <BreadcrumbLink
                      href="https://www.assistant-ui.com/docs/getting-started"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Build Your Own ChatGPT UX
                    </BreadcrumbLink>
                  </BreadcrumbItem>
                  <BreadcrumbSeparator className="hidden md:block" />
                  <BreadcrumbItem>
                    <BreadcrumbPage>Starter Template</BreadcrumbPage>
                  </BreadcrumbItem>
                </BreadcrumbList>
              </Breadcrumb>
              <div className="ml-auto flex items-center gap-2">
                {user && (
                  <span className="hidden truncate text-sm text-muted-foreground sm:block">
                    {user.email}
                  </span>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void logout()}
                >
                  Log out
                </Button>
              </div>
            </header>
            <div className="flex-1 overflow-hidden">
              <Thread />
            </div>
          </SidebarInset>
        </div>
      </SidebarProvider>
    </AssistantRuntimeProvider>
  )
}
