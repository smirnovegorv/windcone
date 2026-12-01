@echo off
setlocal EnableExtensions

rem Stop the windcone containers. Extra arguments are passed to compose down,
rem for example: scripts\docker-down.bat --volumes

cd /d "%~dp0.."
if not exist "compose.yaml" (
  echo Failed to enter the repository root.
  exit /b 1
)

where docker >nul 2>&1
if errorlevel 1 (
  echo Docker CLI not found. Install Docker Desktop and open a new terminal.
  exit /b 1
)
docker info >nul 2>&1
if errorlevel 1 (
  echo Docker Desktop is not running.
  exit /b 1
)

docker compose -f compose.yaml down %*
if errorlevel 1 (
  echo Failed to stop the containers.
  exit /b 1
)

echo Stopped. The windcone-data volume is kept; pass --volumes to remove it.
exit /b 0
