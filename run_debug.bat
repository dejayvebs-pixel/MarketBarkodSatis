@echo off
set "ELECTRON_ENABLE_LOGGING=1"
echo Starting Electron in Dev Mode...
"%~dp0node_modules\electron\dist\electron.exe" "%~dp0" > "%~dp0run_stdout.log" 2> "%~dp0run_stderr.log"
echo Dev app exited.
