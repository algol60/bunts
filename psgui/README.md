# psgui

PowerShell + WPF port of the Bun/webview-bun app in `..\gui`. It has the same
functionality in a single script, `psgui.ps1`, plus the custom icon
`psgui.ico` (drawn by `make-icon.ps1`):

- **Counter** kept in PowerShell script state, with `-` / `+` buttons
- **Color** dropdown below the title offering `red`, `green`, `blue`
  (selection kept in script state as `$selectedColor`, default `red`)
- **System info** card: PowerShell version, platform, working dir, time
- **Select directory** — WinForms `FolderBrowserDialog` (description
  "Select directory", current directory preselected, modal to the window);
  picking a folder updates `cwd` in the info card
- **Open edit** — starts `wt.exe -w -1 new-tab -- edit` (a new Windows Terminal
  window) in the current working directory, then closes the window. Falls back
  to `Start-Process edit` (its own console window) if Windows Terminal isn't
  installed
- Error status line for failed launches
- **Custom icon** (`psgui.ico`) drawn by `make-icon.ps1` — a mini app window
  on a deep navy tile (title bar with red/green/blue dots, light body with a
  slate bar and a blue button bar). Used by the window (title bar, taskbar
  button, Alt+Tab) and by the optional Start Menu shortcut

## Run

```powershell
powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -File .\psgui.ps1
```

or without leaving a console window around:

```powershell
Start-Process powershell.exe -ArgumentList '-NoProfile','-STA','-ExecutionPolicy','Bypass','-File',"$PWD\psgui.ps1" -WorkingDirectory $PWD
```

### Start Menu shortcut

A `.ps1` has no Start Menu entry of its own, so the script can create one
(`%APPDATA%\Microsoft\Windows\Start Menu\Programs\psgui.lnk`) that launches the
GUI with a hidden console and carries the custom icon. Pin that shortcut to
Start or the taskbar to keep the icon there too:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\psgui.ps1 -InstallShortcut
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\psgui.ps1 -RemoveShortcut
```

### Icon

`psgui.ico` contains 16, 24, 32, 48, 64, 128 and 256 px frames, each drawn
from vector shapes so the mini-window motif and its three colored dots stay
crisp at small sizes. To rebuild it after tweaking the design in
`make-icon.ps1`:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\make-icon.ps1
```

Requirements: Windows PowerShell 5.1 (inbox on Windows 10/11) with WPF and
WinForms assemblies, Microsoft Edge WebView2 not needed, `edit` (Microsoft
Edit) on PATH and optionally Windows Terminal (`wt.exe`). PowerShell 7 also
works — the script relaunches itself with `-STA` if needed.

## Notes

- The script is pure ASCII on purpose: Windows PowerShell 5.1 reads `.ps1`
  files without a BOM as ANSI, so non-ASCII characters would be mangled.
- Same UX quirks as the webview version: the folder dialog's caption is
  "Browse For Folder" with "Select directory" as the instruction text, and the
  GUI is unresponsive while the modal picker is open.
