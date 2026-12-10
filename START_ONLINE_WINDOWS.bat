@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto missing
where npm.cmd >nul 2>nul
if errorlevel 1 goto missing
node -e "const [major,minor]=process.versions.node.split('.').map(Number);process.exit(major>22||major===22&&minor>=12?0:1)"
if errorlevel 1 goto compatible
node cloudflare/start-local.mjs
goto check

:compatible
echo Starting with a compatible Node.js runtime. First launch requires internet.
call npm exec --yes --package=node@22.12.0 -- node cloudflare/start-local.mjs

:check
if errorlevel 1 goto failed
exit /b 0

:missing
echo Install Node.js and npm from https://nodejs.org/ and reopen this file.
pause
exit /b 1

:failed
echo Online startup failed. See the error above.
pause
exit /b 1
