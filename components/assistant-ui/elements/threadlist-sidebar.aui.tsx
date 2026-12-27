"use client"

import type * as React from "react"
import { useState } from "react"
import { useRouter } from "next/navigation"
import { MessagesSquare, PlusIcon } from "lucide-react"
import { GitHubIcon } from "@/components/icons/github"
import { Button } from "@/components/ui/button"
import { createChatThread } from "@/lib/mastra-threads"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@/components/ui/sidebar"
import { ThreadList } from "@/components/assistant-ui/elements/thread-list.aui"

function NewChatButton() {
  const router = useRouter()
  const [pending, setPending] = useState(false)

  const onClick = async () => {
    if (pending) return
    setPending(true)
    try {
      // Eager UUID: the thread exists in the backend BEFORE navigating,
      // so the URL is /chat/:uuid immediately — never a local placeholder.
      const threadId = await createChatThread()
      router.push(`/chat/${threadId}`)
    } catch (error) {
      console.error("Failed to create chat", error)
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="px-0.5 py-1">
      <Button
        variant="ghost"
        onClick={onClick}
        disabled={pending}
        className="hover:bg-muted data-active:bg-muted h-8 w-full justify-start gap-2 rounded-md px-2.5 text-sm font-normal"
      >
        <PlusIcon className="size-4 shrink-0" />
        <span className="whitespace-nowrap">
          {pending ? "Starting…" : "New Chat"}
        </span>
      </Button>
    </div>
  )
}

export function ThreadListSidebar({
  ...props
}: React.ComponentProps<typeof Sidebar>) {
  return (
    <Sidebar {...props}>
      <SidebarHeader className="aui-sidebar-header mb-2 border-b">
        <div className="aui-sidebar-header-content flex items-center justify-between">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                size="lg"
                render={
                  <a
                    href="https://assistant-ui.com"
                    target="_blank"
                    rel="noopener noreferrer"
                  />
                }
              >
                <div className="aui-sidebar-header-icon-wrapper bg-sidebar-primary text-sidebar-primary-foreground flex aspect-square size-8 items-center justify-center rounded-lg">
                  <MessagesSquare className="aui-sidebar-header-icon size-4" />
                </div>
                <div className="aui-sidebar-header-heading me-6 flex flex-col gap-0.5 leading-none">
                  <span className="aui-sidebar-header-title font-semibold">
                    assistant-ui
                  </span>
                </div>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </div>
      </SidebarHeader>
      <SidebarContent className="aui-sidebar-content px-2">
        <NewChatButton />
        <ThreadList />
      </SidebarContent>
      {props.collapsible !== "none" && <SidebarRail />}
      <SidebarFooter className="aui-sidebar-footer border-t">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="lg"
              render={
                <a
                  href="https://github.com/assistant-ui/assistant-ui"
                  target="_blank"
                  rel="noopener noreferrer"
                />
              }
            >
              <div className="aui-sidebar-footer-icon-wrapper bg-sidebar-primary text-sidebar-primary-foreground flex aspect-square size-8 items-center justify-center rounded-lg">
                <GitHubIcon className="aui-sidebar-footer-icon size-4" />
              </div>
              <div className="aui-sidebar-footer-heading flex flex-col gap-0.5 leading-none">
                <span className="aui-sidebar-footer-title font-semibold">
                  GitHub
                </span>
                <span>View Source</span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}
