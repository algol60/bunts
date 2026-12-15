import { getPlatformSupport, spawnWithExtendedOptions } from '@microsoft/mxc-sdk/v1'
import type { ContainerRequest } from '@microsoft/mxc-sdk/v1'
import { homedir } from 'node:os'
import { resolve } from 'node:path'
import yargs from 'yargs'
import { hideBin } from 'yargs/helpers'
import { proxyEnvironment, startAllowlistProxy } from './proxy'

// Run `opencode --standalone` (or PowerShell with --shell) inside an MXC
// container, attached to this process's own console via inherited stdio.
//
//   bun run index.ts                          # open opencode on the current directory
//   bun run index.ts notes.txt                # open opencode on a path in the current directory
//   bun run index.ts --ro ~/shared            # also grant ~/shared read-only
//   bun run index.ts --rw ~/scratch           # also grant ~/scratch read/write
//   bun run index.ts notes.txt --ro a b       # options take multiple paths
//   bun run index.ts --shell                  # open PowerShell instead of opencode
//
// opencode is an interactive console UI: it reads keystrokes from stdin and
// paints the screen on stdout. `stdio: 'inherit'` is the only mode that gives
// it a real console (no pipes, no PTY), which is what the SDK README's
// "Spawn with this process's own console" section describes.

interface LauncherOptions {
  /** Positional path opencode should open, relative to the current directory. */
  target?: string
  /** Spawn PowerShell instead of opencode. */
  shell: boolean
  /** Extra paths to grant read-only access to, as given on the command line. */
  readonlyPaths: string[]
  /** Extra paths to grant read/write access to, as given on the command line. */
  readwritePaths: string[]
}

const argv = await yargs(hideBin(process.argv))
  .scriptName('mxc-spawn')
  .usage('$0 [options] [target]')
  .option('ro', {
    type: 'string',
    array: true,
    default: [] as string[],
    describe: 'Path to grant read-only access to (repeatable)',
  })
  .option('rw', {
    type: 'string',
    array: true,
    default: [] as string[],
    describe: 'Path to grant read/write access to (repeatable)',
  })
  .option('shell', {
    type: 'boolean',
    default: false,
    describe: 'Spawn PowerShell instead of opencode',
  })
  .command('$0 [target]', 'Run opencode (or PowerShell) in an MXC container', (command) =>
    command.positional('target', {
      type: 'string',
      describe: 'Path opencode should open, relative to the current directory',
    }),
  )
  .strict()
  .help()
  .alias('help', 'h')
  .parse()

const options: LauncherOptions = {
  target: typeof argv.target === 'string' ? argv.target : undefined,
  shell: argv.shell,
  readonlyPaths: argv.ro,
  readwritePaths: argv.rw,
}

const support = getPlatformSupport()
if (!support.isSupported) {
  throw new Error(`MXC is not available on this host: ${support.reason}`)
}

const target = options.target
const workingDirectory = process.cwd()

if (options.shell && target !== undefined) {
  console.error('error: --shell cannot be combined with a target path')
  process.exit(1)
}

if (!process.stdin.isTTY) {
  console.error(
    'warning: no interactive console detected; opencode and PowerShell need one to run.',
  )
}

// Windows PowerShell shares this process's console, so it starts interactively.
const shell = `powershell.exe -NoExit -Command "function prompt { 'Sandbox ' + \$(Get-Location) + '> ' }"`
const command = options.shell
  ? shell
  : target
    ? `opencode --standalone "${resolve(workingDirectory, target)}"`
    : 'opencode --standalone'
console.log(command)

// opencode is installed as a Bun shim in ~/.bun/bin: it has to read its
// opencode.bunx metadata file and the real binary under ~/.bun/install before
// it can start. MXC denies reads outside the paths it is given, so the install
// tree must be granted explicitly (read-only is enough; opencode never writes
// there). Its config, data, state, and cache directories are writable because
// opencode persists sessions and settings in them.
const home = homedir()
const opencodeInstall = resolve(home, '.bun')
const opencodeStatePaths = [
  resolve(home, '.config', 'opencode'),
  resolve(home, '.local', 'share', 'opencode'),
  resolve(home, '.local', 'state', 'opencode'),
  resolve(home, '.cache', 'opencode'),
]

// Extra grants from --ro/--rw are resolved against the directory this launcher
// was started from, so relative paths behave like the positional target does.
const extraReadonlyPaths = options.readonlyPaths.map((path) => resolve(workingDirectory, path))
const extraReadwritePaths = options.readwritePaths.map((path) => resolve(workingDirectory, path))

// opencode stops its private server with `taskkill /pid <pid> /T /F` when the
// TUI exits. Inside an MXC AppContainer the real taskkill cannot terminate
// container processes: it fails with "The user name or password is incorrect"
// and can hang, so opencode's shutdown never returns and this launcher never
// gets its console back. `shims/taskkill.cmd` (and `shims/taskkill.ps1`) is a
// small replacement that uses Stop-Process, which does work there. Putting its
// directory first on PATH makes opencode's own shutdown succeed.
const shims = resolve(import.meta.dir, 'shims')

// The only reachable internet hosts: opencode.ai and its subdomains, over
// HTTPS (the proxy also forwards plain HTTP to port 80). Everything else is
// refused by the proxy and blocked by the container's WFP rules.
const allowedDomains = ['opencode.ai']
const proxy = await startAllowlistProxy(allowedDomains)

console.error(`proxy: ${allowedDomains.join(', ')} via ${proxy.url.href}`)

const request: ContainerRequest = {
  command,

  filesystem: {
    readonlyPaths: [opencodeInstall, shims, ...extraReadonlyPaths],
    readwritePaths: [workingDirectory, ...opencodeStatePaths, ...extraReadwritePaths],
  },
  // MXC's egress rules can only name numeric destinations (CIDR, protocol,
  // port); the contract has no durable DNS-name rules. The container therefore
  // has no direct egress and reaches the allowlisted hosts through the
  // launcher's loopback proxy instead. `hostLoopback` lets the container
  // connect to that proxy; `ingress.default` stays denied so LAN access does
  // not come along with it.
  //
  // MXC's own `runtimeConfig.networkProxy` mode is deliberately not used: it
  // scopes loopback egress to the proxy endpoint alone, and opencode's private
  // server listens on its own loopback port, which fails there with EACCES.
  // Pointing the workload at the proxy with environment variables keeps that
  // local server working while egress stays deny-default.
  network: {
    egress: { default: 'deny' },
    ingress: { default: 'deny', hostLoopback: 'allow' },
  },
  environment: { ...proxyEnvironment(proxy.url), PATH: `${shims};${process.env.PATH ?? ''}` },
  inheritDefaultEnvironment: true,
  // MXC disables Win32k system calls by default (ui.disable). opencode's
  // OpenTUI renderer extracts a native DLL that imports user32/shell32, and
  // Windows fails to load it under Win32k lockdown with ERROR_INTERNAL_ERROR
  // (1359), so the UI mitigation has to be turned off for the TUI to start.
  ui: { disable: false },
  workingDirectory,
  // No timeout: an interactive session ends when the user quits opencode.
}

try {
  const proc = await spawnWithExtendedOptions(request, { stdio: 'inherit' })

  try {
    const result = await proc.wait()
    console.log(`opencode exited with code ${result.exitCode}`)
    if (proc.warnings.length > 0) {
      console.error(proc.warnings.join('\n'))
    }
    process.exitCode = result.exitCode

    // opencode is gone, so nothing this process still does is needed. If some
    // leftover handle nonetheless keeps Bun's event loop alive, end the process
    // anyway so the caller gets its console back. The timer is unref'd, so it
    // never delays a clean exit.
    setTimeout(() => {
      console.error('warning: opencode exited but this process did not; forcing exit')
      process.exit()
    }, 3000).unref()
  } finally {
    proc.dispose()
  }
} finally {
  await proxy.close()
}
