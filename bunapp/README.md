# bunapp

Print the sum of the numbers given on the command line.

```sh
bunx bunapp 1 2 3        # 6
bunx bunapp -2.5 0.5     # -2
bunx bunapp 1e3 0.1 0.2  # 1000.3
```

The same commands work in PowerShell, `cmd.exe`, Git Bash, and on Linux and macOS.

## Requirements

- [Bun](https://bun.com) 1.1 or newer. The program ships as TypeScript and runs on Bun, so `bunx` is all you need — no separate runtime.

## Usage

```
Usage: bunapp <number...>

Print the sum of the numbers given on the command line.

Examples:
  bunx bunapp 1 2 3        # 6
  bunx bunapp -2.5 0.5     # -2
  bunx bunapp 1e3 0.1 0.2  # 1000.3

Options:
  -h, --help               Show this help and exit
```

- Numbers may be integers, decimals, negative values, or exponent notation (`1e3`) — anything `Number()` accepts, except `Infinity`, `NaN` and blank strings, which are rejected.
- The output is the arithmetic sum. Binary floating point noise is trimmed, so `0.1 + 0.2` prints `0.3` rather than `0.30000000000000004`.
- Exit codes: `0` on success, `1` for a value that is not a number, `2` when no numbers are given. Diagnostics go to stderr.

## Running it

From the registry it is published to:

```sh
bun publish            # or: npm publish
bunx bunapp 1 2 3      # installs into Bun's cache on first use, then runs
```

Replace `bunapp` in `package.json` with a package name that is available on the
registry, and keep `bin.bunapp` as the command name you want (`bunx bunapp ...`
resolves the package, then runs its `bunapp` binary).

Without publishing:

```sh
bun install            # installs @types/bun for editor/typecheck support
bun run start 1 2 3    # run from the checkout
bun link               # then: bunx bunapp 1 2 3
bun install -g .       # or: bunapp 1 2 3
```

## Development

```sh
bun install
bun test               # unit + CLI end-to-end tests
bun check              # typecheck
bun pm pack            # inspect exactly what would be published
```

```
src/cli.ts       entry point (argument handling, output, exit codes)
src/sum.ts       parsing, adding and formatting (no I/O)
test/sum.test.ts unit tests and tests that spawn the real CLI
```

## How the cross-platform wiring works

- `package.json` declares `"bin": { "bunapp": "src/cli.ts" }`. `bunx` and
  `bun install -g` create a shim/symlink for that file on every platform.
- `src/cli.ts` starts with `#!/usr/bin/env bun`, so on Linux and macOS the
  installed command runs under Bun (Bun respects any shebang). On Windows Bun
  creates a `.exe` shim, so no shebang handling is needed there.
- `.gitattributes` forces LF line endings in the working tree. A CRLF after the
  shebang (`#!/usr/bin/env bun\r`) breaks execution on Linux/macOS, and
  `bun publish` packs files from disk, not from git — so this matters when
  publishing from Windows.
- `bun pm pack` marks the `bin` file executable (`-rwxr-xr-x`), which Bun and
  npm both require on Linux/macOS.
- Nothing is shell-specific: arguments are read from `process.argv`, output uses
  `console.log`, and the exit code is set via `process.exitCode` so stdout is
  flushed before the process ends.
