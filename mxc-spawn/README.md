# mxc-spawn

Runs `opencode --standalone` (or PowerShell, with `--shell`) inside an
[MXC](https://github.com/microsoft/mxc) container, attached to the calling
process's own console using the SDK's
[spawn-with-this-process's-own-console](https://github.com/microsoft/mxc/blob/main/sdk/node/README.md#spawn-with-this-processs-own-console)
example.

```bash
bun install
bun run index.ts                           # open opencode on the current directory
bun run index.ts notes.txt                 # open opencode on a path in the current directory
bun run index.ts --ro ~/shared             # also grant ~/shared read-only
bun run index.ts --rw ~/scratch            # also grant ~/scratch read/write
bun run index.ts notes.txt --ro a b --rw c # each option takes multiple paths
bun run index.ts --shell                   # open PowerShell instead of opencode
```

`--ro` and `--rw` are multi-valued and repeatable. Relative paths are resolved
against the current directory and are added to the launcher's default grants.
Because yargs array options consume every following value up to the next
option, put a positional `target` before them (as above) or separate it with
`--`.

`--shell` spawns Windows PowerShell (`powershell.exe`) instead of opencode,
with the same console and filesystem grants. It cannot be combined with a
target path. This is useful for inspecting the container or running commands
inside it.

## How it works

```ts
const proc = await spawnWithExtendedOptions(
  { command: 'opencode --standalone', filesystem: { readwritePaths: [process.cwd()] }, ... },
  { stdio: 'inherit' },
)
const result = await proc.wait()
proc.dispose()
```

`opencode` is a full-screen console application: it reads keystrokes from stdin
and paints the screen on stdout. `stdio: 'inherit'` hands it this process's real
console handles, so MXC allocates no pipes and no PTY, and the returned
`MxcProcess` has no streams to take. Pipes (`spawn`) and a PTY (`spawnWithPty`)
do not give it a console, so it fails there with `Error 0x80070006: The handle
is invalid.`

Because the workload shares the console, opencode only works when this
program is started from an interactive terminal (Windows Terminal, conhost,
cmd.exe, PowerShell). Running it with redirected stdin/stdout produces the
same `handle is invalid` error from opencode, and the program warns about that
up front.

The request grants read-only access to the Bun install tree (`~/.bun`), which
contains the `opencode` launcher shim, its `.bunx` metadata file, and the real
opencode binary. Without that grant, the shim fails to start with
`error: could not open bin metadata file`. It also grants read/write access to
the current directory and to opencode's config, data, state, and cache
directories, which is where it stores sessions and settings. Each `--ro` path
is added to the read-only grants and each `--rw` path to the read/write grants,
so opencode can reach files outside the current directory when the task needs
them.

The request also sets `ui: { disable: false }`. MXC applies Win32k system-call
lockdown by default; opencode's OpenTUI renderer extracts a native DLL that
imports `user32`/`shell32`, and Windows refuses to load it under that mitigation
with `ERROR_INTERNAL_ERROR` (1359). Turning the UI mitigation off lets the TUI
render. The DLL still lives in the container's own AppContainer temp directory
(`...\Packages\sandbox.{...}\AC\Temp`), so that directory does not need an
explicit writable grant.

## Shutdown and the `taskkill` shim

opencode stops its private server with `taskkill /pid <pid> /T /F` when the TUI
exits. The real `taskkill.exe` cannot do that inside the container: it fails with
`ERROR: The user name or password is incorrect.` (`ERROR_LOGON_FAILURE`, 1326)
and the server stays alive, so opencode's shutdown never returns.

This is not a filesystem restriction. `taskkill.exe` loads and runs fine
(`taskkill /?` works, and `System32`/`C:\Windows` are readable through the
`ALL APPLICATION PACKAGES` baseline); `tasklist` fails the same way. Both use
the Terminal Services/WTS process-lookup path, which the container's
low-integrity restricted token is not allowed to use. The same failure occurs
for a PID that does not exist, so it happens during lookup, before any kill is
attempted. `Stop-Process`, which uses `OpenProcess`/`TerminateProcess` directly,
kills the same processes successfully.

`shims/taskkill.cmd` and `shims/taskkill.ps1` are therefore placed first on
`PATH` (and granted read-only) so opencode's `taskkill` call resolves to a
small wrapper that reimplements `/pid <id> [/T] [/F]` with `Stop-Process`.
Bun resolves `.cmd` files through `PATHEXT`, so this works for both opencode's
`execFile` and shell-based invocations.

## Network

Outbound access is limited to `opencode.ai`. MXC's egress policy only accepts
numeric destinations (CIDR peers, protocol, and port) and has no durable
DNS-name rules, so a hostname allowlist cannot live in the MXC request. The
launcher starts a loopback HTTP/S proxy (`proxy.ts`) and points the workload at
it with the standard `HTTP_PROXY`/`HTTPS_PROXY`/`ALL_PROXY` variables (upper and
lower case), while `NO_PROXY` keeps loopback destinations direct. MXC's
`hostLoopback: "allow"` grant lets the container reach the proxy;
`egress.default: "deny"` keeps every other destination blocked, and
`ingress.default: "deny"` keeps LAN access out. The proxy tunnels `opencode.ai`
and its subdomains on port 443 (and forwards plain HTTP on port 80), resolving
and dialing the real host from the launcher; every other destination is refused
with `403`. opencode's Bun `fetch` honors the proxy variables.

MXC's own `runtimeConfig.networkProxy` mode is deliberately not used: it scopes
loopback egress to the proxy endpoint alone, and opencode's private server
listens on a random loopback port, which fails there with `EACCES` (and the TUI
never paints). Pointing opencode at the proxy with environment variables keeps
that local server working while egress stays deny-default.

Remote model providers remain unreachable unless their hosts are added to
`allowedDomains` in `index.ts`. Windows Schannel clients also fetch certificate
revocation lists from other hosts (`c.pki.goog` for `curl.exe`, for example), so
those requests are refused and such clients fail revocation checking;
opencode's Bun TLS stack does not do that.

## Notes

- The SDK requires Node.js 24+; this project runs it under Bun, which loads the
  SDK's `koffi` FFI bindings fine on Windows x64.
- No `timeoutMs` is set, so opencode stays open until you quit it.
- `bun run typecheck` type-checks the project.
