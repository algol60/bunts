# Moving OpenCode paths on Windows (XDG environment variables)

Verified against `opencode v2.5.1` on Windows x64.

## Summary

OpenCode on Windows honors the XDG base-directory environment variables. Each
OpenCode path is derived from one of them, with `\opencode` appended:

| `opencode debug paths` | Controlled by | Example result |
|---|---|---|
| `config` | `XDG_CONFIG_HOME` + `\opencode` | `D:\config\opencode` |
| `data` | `XDG_DATA_HOME` + `\opencode` | `D:\config\data\opencode` |
| `cache` | `XDG_CACHE_HOME` + `\opencode` | `D:\config\cache\opencode` |
| `state` | `XDG_STATE_HOME` + `\opencode` | `D:\config\state\opencode` |
| `tmp` | `TEMP` / `TMP` + `\opencode` | `D:\config\tmp\opencode` |
| `bin` | `cache` + `\bin` | `D:\config\cache\opencode\bin` |
| `log` | `data` + `\log` | `D:\config\data\opencode\log` |
| `repos` | `data` + `\repos` | `D:\config\data\opencode\repos` |
| `db` | `data` + `\opencode.db` (or `OPENCODE_DB`) | `D:\config\data\opencode\opencode.db` |
| `home` | `%USERPROFILE%` | unchanged — not an OpenCode directory |

Do **not** point two XDG variables at the same directory: OpenCode appends
`\opencode` to each, so `config` and `data` (for example) would collide. Use
distinct subfolders such as `XDG_CONFIG_HOME=D:\config` and
`XDG_DATA_HOME=D:\config\data`.

The registry is **not** a way to relocate these paths. The only registry
integration is the managed configuration value
`HKLM\SOFTWARE\Policies\opencode\Config` (REG_SZ, inline JSON, deployed via
Intune/Group Policy). It is a config source, not a path pointer.

## Procedure

### 1. Stop the service first

Run this in a normal terminal **before** changing anything. If run from inside
an OpenCode session, it will end that session because the shared background
service hosts it.

```powershell
opencode service stop
```

### 2. Set the variables (persist for the user + current session)

```powershell
$root = 'D:\config'

[Environment]::SetEnvironmentVariable('XDG_CONFIG_HOME', $root,         'User')
[Environment]::SetEnvironmentVariable('XDG_DATA_HOME',   "$root\data",  'User')
[Environment]::SetEnvironmentVariable('XDG_CACHE_HOME',  "$root\cache", 'User')
[Environment]::SetEnvironmentVariable('XDG_STATE_HOME',  "$root\state", 'User')
[Environment]::SetEnvironmentVariable('TMP',             "$root\tmp",   'User')
[Environment]::SetEnvironmentVariable('TEMP',            "$root\tmp",   'User')

# apply to this terminal as well
$env:XDG_CONFIG_HOME = $root
$env:XDG_DATA_HOME   = "$root\data"
$env:XDG_CACHE_HOME  = "$root\cache"
$env:XDG_STATE_HOME  = "$root\state"
$env:TMP             = "$root\tmp"
$env:TEMP            = "$root\tmp"
```

`[Environment]::SetEnvironmentVariable(..., 'User')` writes to
`HKCU\Environment` and broadcasts the change, like `setx`. The registry is only
the storage for the environment variable here; OpenCode does not read paths
from the registry directly.

### 3. Move existing data

Preserves sessions, auth, database, and cloned references.

```powershell
$root = 'D:\config'
New-Item -ItemType Directory -Force "$root\data", "$root\cache", "$root\state", "$root\tmp" | Out-Null

$moves = @(
  @('D:\tmp\opencode\opencode',               "$root\opencode"),
  @("$env:USERPROFILE\.local\share\opencode", "$root\data\opencode"),
  @("$env:USERPROFILE\.cache\opencode",       "$root\cache\opencode"),
  @("$env:USERPROFILE\.local\state\opencode", "$root\state\opencode")
)
foreach ($m in $moves) {
  if (Test-Path -LiteralPath $m[0]) { Move-Item -LiteralPath $m[0] -Destination $m[1] }
}
```

`C:\Users\<you>\AppData\Local\Temp\opencode` can be left behind; it is scratch
space and will be recreated under the new `tmp` base.

### 4. Verify and start

In a **new** terminal so it picks up the persisted variables:

```powershell
opencode debug paths
opencode service start   # or just: opencode
```

All paths should now be under `D:\config`.

## Caveats

- **`home` cannot be moved** through OpenCode configuration; it is
  `%USERPROFILE%` and changing it would break Windows. `OPENCODE_TEST_HOME`
  exists in the binary but is an internal test hook — do not use it.
- **`TEMP`/`TMP` are shared** with every Windows application. To avoid changing
  temp behavior globally, skip those two variables and leave `tmp` at its
  default; it is transient.
- The **background service** is a separate process. Stop and start it (or run
  `opencode service restart` from a fresh terminal), otherwise a client with the
  new environment may start a second service while the old one keeps the old
  paths.
- To relocate only the database, set `OPENCODE_DB` (for example
  `D:\config\opencode.db`). Relative values resolve under the data directory;
  `:memory:` is used as-is.
- `OPENCODE_CONFIG_DIR` is present in the binary and sets the config directory
  directly (no `\opencode` suffix), but it is undocumented — prefer
  `XDG_CONFIG_HOME`.

## Observed reference output

Before (XDG_CONFIG_HOME=D:/tmp/opencode only):

```
home       C:\Users\frogger
data       C:\Users\frogger\.local\share\opencode
cache      C:\Users\frogger\.cache\opencode
config     D:\tmp\opencode\opencode
state      C:\Users\frogger\.local\state\opencode
tmp        C:\Users\frogger\AppData\Local\Temp\opencode
bin        C:\Users\frogger\.cache\opencode\bin
log        C:\Users\frogger\.local\share\opencode\log
repos      C:\Users\frogger\.local\share\opencode\repos
db         C:\Users\frogger\.local\share\opencode\opencode.db
```

After setting `XDG_CONFIG_HOME=D:/config/config`, `XDG_DATA_HOME=D:/config/data`,
`XDG_CACHE_HOME=D:/config/cache`, `XDG_STATE_HOME=D:/config/state`, and
`TMP=TEMP=D:/config/tmp`:

```
home       C:\Users\frogger
data       D:\config\data\opencode
cache      D:\config\cache\opencode
config     D:\config\config\opencode
state      D:\config\state\opencode
tmp        D:\config\tmp\opencode
bin        D:\config\cache\opencode\bin
log        D:\config\data\opencode\log
repos      D:\config\data\opencode\repos
db         D:\config\data\opencode\opencode.db
```

`OPENCODE_DB=D:/dbtest/custom.db` changed only the `db` line.
`OPENCODE_CONFIG_DIR=D:/cfgtest` changed only `config`, to `D:/cfgtest`.
