import { Rpc } from "@opencode/plugin/rpc"

/**
 * Server <-> desktop bridge. The GUI part calls `check` when the user switches
 * to a session, and the server part runs the suffix check for it. The server
 * part emits `mismatch` when a title already carries a `◄ … ►` suffix that
 * differs from the configured one; the GUI part turns that into a toast and a
 * system notification.
 */
export const TitleSuffix = Rpc.define({
  id: "title-suffix",
  methods: {
    check: {
      input: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
        },
        required: ["sessionID"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        additionalProperties: false,
      },
    },
  },
  events: {
    mismatch: {
      schema: {
        type: "object",
        properties: {
          sessionID: { type: "string" },
          title: { type: "string" },
          found: { type: "string" },
          expected: { type: "string" },
        },
        required: ["sessionID", "title", "found", "expected"],
        additionalProperties: false,
      },
    },
  },
})
