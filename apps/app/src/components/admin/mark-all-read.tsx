"use client"

import { useTransition } from "react"
import { useRouter } from "next/navigation"

import { Button } from "@/components/ui/button"

import { markNotificationsRead } from "./affiliate-actions"

/** Clears the notification centre's unread marks in one press. */
export const MarkAllRead = ({ label }: { label: string }) => {
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await markNotificationsRead(null)
          router.refresh()
        })
      }
    >
      {label}
    </Button>
  )
}
