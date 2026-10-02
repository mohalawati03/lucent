"use client"

import dynamic from "next/dynamic"

import { WhenIdle } from "@/components/shared/deferred"

/* The guided chat's code (its tree, its animations) loads once the page has
   settled — the launcher arrives a moment after first paint instead of
   competing with it. */
const ChatWidget = dynamic(() => import("@/components/chat/widget").then((m) => m.ChatWidget), {
  ssr: false,
})

export function LazyChatWidget() {
  return (
    <WhenIdle>
      <ChatWidget />
    </WhenIdle>
  )
}
