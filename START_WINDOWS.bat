@echo off
cd /d "%~dp0"
where py >nul 2>nul
if not errorlevel 1 (
  py -3 serve.py
) else (
  python serve.py
)
if errorlevel 1 (
  echo Python 3 is required. See README.md.
  pause
)
