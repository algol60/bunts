# Minimal replacement for taskkill.exe inside MXC containers.
#
# opencode shuts its private server down with `taskkill /pid <pid> /T /F`.
# Inside an MXC AppContainer the real taskkill cannot terminate container
# processes: it fails with "The user name or password is incorrect" and the
# child can hang forever, so opencode's shutdown never finishes and the caller
# never gets its console back. This shim performs the same job with
# Stop-Process, which does work in the container.
#
# Supported: /pid <id> [/T] [/F]. Anything else is rejected, so a mistyped call
# fails loudly instead of killing the wrong process.

$ErrorActionPreference = "Stop"

$target = 0
$tree = $false
$index = 0
while ($index -lt $args.Count) {
    $arg = ([string]$args[$index]).ToLowerInvariant()
    if ($arg -eq "/pid") {
        if ($index + 1 -ge $args.Count) {
            Write-Error "taskkill shim: /pid needs a value"
            exit 2
        }
        $parsed = 0
        if (-not [int]::TryParse([string]$args[$index + 1], [ref]$parsed)) {
            Write-Error "taskkill shim: invalid pid '$($args[$index + 1])'"
            exit 2
        }
        $target = $parsed
        $index += 2
    }
    elseif ($arg -eq "/t") {
        $tree = $true
        $index++
    }
    elseif ($arg -eq "/f") {
        $index++
    }
    elseif ($arg -like "/?") {
        Write-Output "taskkill shim: taskkill /pid <id> [/T] [/F]"
        exit 0
    }
    else {
        Write-Error "taskkill shim: unsupported argument '$($args[$index])'"
        exit 2
    }
}

if ($target -le 0) {
    Write-Error "taskkill shim: taskkill /pid <id> [/T] [/F]"
    exit 2
}

# Win32_Process is the only way to find children from PowerShell on this
# Windows version. If WMI is unreachable (some container configurations), fall
# back to killing just the requested process, which is what opencode needs in
# practice: its private server has no process children of its own.
function Get-ChildIds([int]$parent) {
    try {
        return @(Get-CimInstance Win32_Process -Filter "ParentProcessId = $parent" -ErrorAction Stop |
                Select-Object -ExpandProperty ProcessId)
    }
    catch {
        return @()
    }
}

$failed = $false
function Stop-Tree([int]$processId) {
    if ($tree) {
        foreach ($childId in Get-ChildIds $processId) {
            Stop-Tree $childId
        }
    }
    try {
        Stop-Process -Id $processId -Force -ErrorAction Stop
    }
    catch [System.ArgumentException] {
        # Already gone.
    }
    catch {
        Write-Error "taskkill shim: cannot terminate ${processId}: $($_.Exception.Message)"
        $script:failed = $true
    }
}

Stop-Tree $target
if ($failed) { exit 1 }
exit 0
