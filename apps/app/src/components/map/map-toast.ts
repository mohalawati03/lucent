import { toast as sonner, type ExternalToast } from "sonner"

/**
 * The map's toasts: at the TOP of the screen and brief. The app's toasts rise
 * from the bottom corner, which on the map is exactly where the capture
 * button is — a confirmation sitting on the button for four seconds would
 * block the next building, at forty kilometres an hour.
 */
const place = (o?: ExternalToast): ExternalToast => ({ position: "top-center", duration: 2600, ...o })

type Message = Parameters<typeof sonner>[0]

export const toast = Object.assign((message: Message, o?: ExternalToast) => sonner(message, place(o)), {
  success: (message: Message, o?: ExternalToast) => sonner.success(message, place(o)),
  error: (message: Message, o?: ExternalToast) => sonner.error(message, place({ duration: 4000, ...o })),
})
