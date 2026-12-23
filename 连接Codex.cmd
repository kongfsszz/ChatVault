@echo off
setlocal
cd /d "%~dp0"
set "CVNODE="
for %%N in (node.exe) do set "CVNODE=%%~$PATH:N"
if not defined CVNODE goto failed
"%CVNODE%" --no-warnings -e "if(!require('node:zlib').createZstdDecompress||!require('node:sqlite').DatabaseSync)process.exit(1)"
if errorlevel 1 goto failed
call codex.cmd mcp get chatvault --json >nul 2>nul
if not errorlevel 1 (
  echo A ChatVault MCP entry already exists. Keeping your current entry.
  call codex.cmd mcp get chatvault
  goto end
)
call codex.cmd mcp add chatvault -- "%CVNODE%" --no-warnings "%~dp0mcp.js"
if errorlevel 1 goto failed
echo Connected. Start a new conversation in Codex.
goto end
:failed
echo Check installation of Node.js 24 and Codex CLI, then reopen this script.
:end
pause
