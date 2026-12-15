@echo off
rem See taskkill.ps1: opencode's shutdown calls taskkill, which cannot terminate
rem processes inside an MXC AppContainer. This wrapper puts the shim earlier on
rem PATH than %SystemRoot%\System32\taskkill.exe and forwards every argument.
powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0taskkill.ps1" %*
exit /b %ERRORLEVEL%
