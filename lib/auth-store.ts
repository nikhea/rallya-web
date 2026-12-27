"use client"

import { create } from "zustand"
import { RallyaError, type Me } from "@rallya/sdk"
import { getRallyaClient, getStoredTokens, setStoredTokens } from "./rallya"

export type AuthStatus =
  | "idle"
  | "loading"
  | "authenticated"
  | "unauthenticated"

interface AuthState {
  user: Me | null
  status: AuthStatus
  error: string | null
  initialized: boolean
  init: () => Promise<void>
  login: (input: { email: string; password: string }) => Promise<void>
  register: (input: {
    email: string
    password: string
    firstName?: string
    lastName?: string
  }) => Promise<void>
  logout: () => Promise<void>
  handleAuthFailure: () => void
}

function errorMessage(e: unknown): string {
  if (e instanceof RallyaError) return e.message
  return e instanceof Error ? e.message : "Something went wrong"
}

function redirectToLogin() {
  if (typeof window !== "undefined" && window.location.pathname !== "/login") {
    window.location.href = "/login"
  }
}

export const useAuthStore = create<AuthState>()((set, get) => ({
  user: null,
  status: "idle",
  error: null,
  initialized: false,

  init: async () => {
    if (get().initialized) return
    const tokens = getStoredTokens()
    if (!tokens) {
      set({ status: "unauthenticated", initialized: true })
      return
    }
    set({ status: "loading", error: null })
    try {
      const me = await getRallyaClient(get().handleAuthFailure).auth.me()
      set({ user: me, status: "authenticated", initialized: true })
    } catch {
      // Refresh already attempted by the SDK; a 401 here means the session is dead.
      setStoredTokens(null)
      set({
        user: null,
        status: "unauthenticated",
        error: null,
        initialized: true,
      })
    }
  },

  login: async (input) => {
    set({ status: "loading", error: null })
    try {
      const client = getRallyaClient(get().handleAuthFailure)
      const pair = await client.auth.login(input)
      setStoredTokens(pair)
      const me = await client.auth.me()
      set({ user: me, status: "authenticated", initialized: true })
    } catch (e) {
      setStoredTokens(null)
      set({ user: null, status: "unauthenticated", error: errorMessage(e) })
      throw e
    }
  },

  register: async (input) => {
    set({ status: "loading", error: null })
    try {
      const client = getRallyaClient(get().handleAuthFailure)
      const pair = await client.auth.register(input)
      setStoredTokens(pair)
      const me = await client.auth.me()
      set({ user: me, status: "authenticated", initialized: true })
    } catch (e) {
      setStoredTokens(null)
      set({ user: null, status: "unauthenticated", error: errorMessage(e) })
      throw e
    }
  },

  logout: async () => {
    try {
      await getRallyaClient(get().handleAuthFailure).auth.logout()
    } catch {
      // Clearing local state matters more than a server 401 here.
    } finally {
      setStoredTokens(null)
      set({ user: null, status: "unauthenticated", error: null })
      redirectToLogin()
    }
  },

  handleAuthFailure: () => {
    setStoredTokens(null)
    set({ user: null, status: "unauthenticated", error: null })
    redirectToLogin()
  },
}))
