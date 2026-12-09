import { createKeyed, Plugin } from "@opencode/plugin/gui"
import { TitleSuffix } from "./rpc.js"

interface Mismatch {
  sessionID: string
  title: string
  found: string
  expected: string
}

function isMismatch(value: unknown): value is Mismatch {
  if (typeof value !== "object" || value === null) return false
  const data = value as Record<string, unknown>
  return (
    typeof data.sessionID === "string" &&
    typeof data.title === "string" &&
    typeof data.found === "string" &&
    typeof data.expected === "string"
  )
}

export default Plugin.define({
  setup(ctx) {
    // Every location loads its own server plugin instance, so one title change
    // can produce several identical events. Keep one notice per title per window.
    const seen = new Map<string, number>()
    const firstSighting = (key: string) => {
      const now = Date.now()
      for (const [seenKey, at] of seen) {
        if (now - at > 10_000) seen.delete(seenKey)
      }
      if (seen.has(key)) return false
      seen.set(key, now)
      return true
    }

    const unsubscribe = ctx.client.rpc(TitleSuffix).events.on("mismatch", (event) => {
      if (!isMismatch(event.data)) return

      const { sessionID, title, found, expected } = event.data
      if (!firstSighting(`${sessionID}\u0000${title}`)) return

      const description = `The title “${title}” ends with “${found}”, but SUFFIX expects “${expected}”.`

      ctx.toast.show({
        variant: "error",
        title: "Session title suffix mismatch",
        description,
        duration: 10_000,
      })

      // Each window runs its own copy of the plugin. The notification id makes
      // the system notification and sound fire only once across all windows.
      void ctx.attention.notify({
        variant: "default",
        title: "Session title suffix mismatch",
        message: description,
        id: `title-suffix:${sessionID}:${title}`,
      })
    })

    // `current()` changes each time a session is routed, and the first route
    // after a window starts counts too. Ask the server that owns the session to
    // check its title, so titles that predate the plugin, or were edited
    // elsewhere, get the suffix as soon as they are opened.
    createKeyed(
      () => ctx.sessions.current(),
      (session) => {
        void session.server.client
          .rpc(TitleSuffix)
          .check({ sessionID: session.id }, { location: { directory: session.directory } })
          .catch((error) => {
            console.error(`[title-suffix] failed to check the title of session ${session.id}:`, error)
          })
      },
    )

    return () => unsubscribe()
  },
})
