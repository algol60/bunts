import { Plugin } from "@opencode/plugin"
import { TitleSuffix } from "./rpc.js"

const OPEN = "\u25C4" // ◄
const CLOSE = "\u25BA" // ►

/** Matches a trailing `◄ … ►` block, ignoring trailing whitespace. */
const TRAILING_SUFFIX = /\u25C4[^\u25C4\u25BA]*\u25BA\s*$/

function resolveSuffix(options: Readonly<Record<string, unknown>>): string | undefined {
  const fromEnv = typeof process !== "undefined" ? process.env.SUFFIX : undefined
  if (typeof fromEnv === "string" && fromEnv.trim().length > 0) return fromEnv.trim()

  const fromOptions = options.suffix
  if (typeof fromOptions === "string" && fromOptions.trim().length > 0) return fromOptions.trim()

  return undefined
}

export default Plugin.define({
  id: "title-suffix",
  async setup(ctx) {
    const suffix = resolveSuffix(ctx.options)
    if (!suffix) {
      console.warn(
        "[title-suffix] SUFFIX is not set. Set the SUFFIX environment variable (or the plugin's `suffix` option) to enable title suffixes.",
      )

      // The GUI calls `check` on every session switch. Register a no-op so a
      // disabled plugin does not make those calls fail.
      try {
        const registration = await ctx.rpc.register(TitleSuffix, { check: async () => ({}) })
        return () => void registration.dispose()
      } catch (error) {
        console.warn("[title-suffix] could not register the no-op check RPC:", error)
        return
      }
    }

    const expected = `${OPEN} ${suffix} ${CLOSE}`

    // The RPC is how the server half asks the desktop half to show a toast,
    // and how the desktop half asks this half to check a session the user
    // switched to. If another location already registered the same RPC, keep
    // enforcing titles here even though this instance cannot publish mismatch
    // events or answer those checks.
    let emitMismatch:
      | ((data: { sessionID: string; title: string; found: string; expected: string }) => Promise<void>)
      | undefined
    let disposeRegistration: (() => Promise<void>) | undefined

    // Avoid repeating the same notice for duplicate events or for the
    // `session.renamed` event our own update produces.
    const recentlyNotified = new Map<string, number>()
    const shouldNotify = (key: string) => {
      const now = Date.now()
      for (const [seenKey, at] of recentlyNotified) {
        if (now - at > 10_000) recentlyNotified.delete(seenKey)
      }
      if (recentlyNotified.has(key)) return false
      recentlyNotified.set(key, now)
      return true
    }

    const notifyMismatch = async (sessionID: string, title: string, found: string) => {
      if (!emitMismatch) return
      const key = `${sessionID}\u0000${title}`
      if (!shouldNotify(key)) return
      try {
        await emitMismatch({ sessionID, title, found, expected })
      } catch (error) {
        console.error("[title-suffix] failed to emit the mismatch notification:", error)
      }
    }

    const reconcile = async (sessionID: string, title: string) => {
      const match = TRAILING_SUFFIX.exec(title)

      if (match) {
        const found = match[0].trim()
        if (found !== expected) await notifyMismatch(sessionID, title, found)
        return
      }

      const base = title.replace(/\s+$/, "")
      const next = base.length > 0 ? `${base} ${expected}` : expected
      if (next === title) return

      try {
        await ctx.session.update({ sessionID, title: next })
      } catch (error) {
        console.error(`[title-suffix] failed to update the title of session ${sessionID}:`, error)
      }
    }

    // Every window asks this half to check the session the user routes to.
    // Several windows can restore the same session at once, so coalesce the
    // reads instead of letting them race each other into duplicate updates.
    const checking = new Set<string>()
    const checkSession = async (sessionID: string) => {
      if (checking.has(sessionID)) return
      checking.add(sessionID)

      try {
        const { title } = await ctx.session.get({ sessionID })
        await reconcile(sessionID, typeof title === "string" ? title : "")
      } catch (error) {
        console.error(`[title-suffix] failed to read session ${sessionID}:`, error)
      } finally {
        checking.delete(sessionID)
      }
    }

    try {
      const registration = await ctx.rpc.register(TitleSuffix, {
        check: async (input) => {
          const { sessionID } = input as { sessionID: string }
          await checkSession(sessionID)
          return {}
        },
      })
      emitMismatch = (data) => registration.events.emit("mismatch", data)
      disposeRegistration = () => registration.dispose()
    } catch (error) {
      console.warn("[title-suffix] could not register the mismatch RPC; notifications may be limited:", error)
    }

    const controller = new AbortController()
    void (async () => {
      try {
        for await (const event of ctx.event.subscribe({
          types: ["session.created", "session.renamed"],
          signal: controller.signal,
        })) {
          if (event.type === "session.created") {
            let title = event.data.title
            if (typeof title !== "string") {
              try {
                title = (await ctx.session.get({ sessionID: event.data.sessionID })).title
              } catch (error) {
                console.error(`[title-suffix] failed to read session ${event.data.sessionID}:`, error)
              }
            }

            // A session can be created without a title. Treat that as an empty
            // title so the suffix is still applied.
            await reconcile(event.data.sessionID, typeof title === "string" ? title : "")
            continue
          }

          await reconcile(event.data.sessionID, event.data.title)
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          console.error("[title-suffix] event subscription failed:", error)
        }
      }
    })()

    return () => {
      controller.abort()
      void disposeRegistration?.()
    }
  },
})
