# opencode-title-suffix

An OpenCode V2 Desktop plugin for Windows that keeps a readable marker on every
session title.

Whenever a session is created, renamed, or opened, the plugin appends:

```text
◄ <SUFFIX> ►
```

where `<SUFFIX>` is the value of the `SUFFIX` environment variable. If the title
already ends with a `◄ … ►` block, the plugin leaves the title alone. When that
existing block is not the configured suffix, the desktop app shows a toast (and,
when no window is focused, a system notification) explaining the mismatch.

## Example

With `$env:SUFFIX = "xyzzy"`:

| Event title                | Result title               |
| -------------------------- | -------------------------- |
| `Fix the login bug`        | `Fix the login bug ◄ xyzzy ►` |
| `Fix the login bug ◄ xyzzy ►` | unchanged               |
| `Fix the login bug ◄ old ►`   | unchanged, mismatch notice |

## Build

```sh
bun install
bun run build
```

The GUI half is built to `dist/gui-experimental.cjs`. For development, rebuild on
change with:

```sh
bun run dev
```

## Load

Add the plugin directory to the global `opencode.json(c)` so OpenCode Desktop can
load its GUI part:

```jsonc
{
  "plugins": ["D:/tmp/ai-title"]
}
```

The desktop app reloads GUI plugins on each rebuild. To disable the plugin
temporarily, use **Settings > Extensions > Plugins**.

## The SUFFIX environment variable

The server half reads `SUFFIX` from the environment of the OpenCode background
service. On Windows, set it before the service is started, for example as a user
environment variable:

```powershell
setx SUFFIX "xyzzy"
```

Then restart the service so it picks the value up:

```powershell
opencode service restart
```

Setting `$env:SUFFIX` in one terminal only affects processes started from that
terminal. If the desktop app was launched from a shortcut, it will not see a
terminal-local value.

As a fallback, the same value can be supplied as a plugin option. The
environment variable takes precedence when both are present:

```jsonc
{
  "plugins": [
    {
      "package": "D:/tmp/ai-title",
      "options": { "suffix": "xyzzy" }
    }
  ]
}
```

## How it works

- **Server half** (`src/index.ts`) subscribes to `session.created` and
  `session.renamed`, appends the suffix, and publishes a `mismatch` event through
  the plugin RPC when a different `◄ … ►` block is already present. It also
  answers the GUI's `check` RPC call for a session the user switched to.
- **GUI half** (`src/gui.ts`) watches the routed session and calls `check`
  whenever it changes, including the initial session on startup. It also
  subscribes to the `mismatch` event and shows the toast and system
  notification. Toasts are deduplicated by the desktop shell, and the
  notification id makes the system notification fire once across windows.
- **RPC contract** (`src/rpc.ts`) is shared by both halves.
