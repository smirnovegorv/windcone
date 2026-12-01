@echo off
setlocal EnableExtensions

rem Pull the published images, or build them from this checkout with --build,
rem download the Aurora weights once and start the stack.
rem Windows counterpart of scripts/docker-up.sh.

cd /d "%~dp0.."
if not exist "compose.yaml" (
  echo Failed to enter the repository root.
  exit /b 1
)

set "MODE=pull"
set "COMPOSE=docker compose -f compose.yaml"

:parse_args
if "%~1"=="" goto args_done
if /I "%~1"=="--build" goto build_arg
if /I "%~1"=="-b" goto build_arg
if /I "%~1"=="--help" goto usage
if /I "%~1"=="-h" goto usage
echo Unknown argument: %~1
echo Run scripts\docker-up.bat --help for usage.
exit /b 2

:build_arg
set "MODE=build"
shift
goto parse_args

:args_done
where docker >nul 2>&1
if errorlevel 1 (
  echo Docker CLI not found. Install Docker Desktop and open a new terminal.
  exit /b 1
)
docker info >nul 2>&1
if errorlevel 1 (
  echo Docker Desktop is not running. Start it and try again.
  exit /b 1
)
docker compose version >nul 2>&1
if errorlevel 1 (
  echo Docker Compose v2 not found. Update Docker Desktop.
  exit /b 1
)

if /I "%MODE%"=="build" goto build_mode

echo Pulling the published images from GHCR...
%COMPOSE% pull
if errorlevel 1 (
  echo.
  echo Failed to pull the images. Check Docker Desktop, your network and
  echo WINDCONE_TAG / WINDCONE_REGISTRY in .env.
  echo Or build the images from this checkout: scripts\docker-up.bat --build
  exit /b 1
)
goto init_weights

:build_mode
echo Building the base image: Python and PyTorch, this takes a few minutes...
docker build -f Dockerfile.base -t windcone-base:local .
if errorlevel 1 (
  echo Failed to build the base image.
  exit /b 1
)

set "COMPOSE=docker compose -f compose.yaml -f compose.build.yaml"
echo Building the engine and web images...
%COMPOSE% build
if errorlevel 1 (
  echo Failed to build the engine and web images.
  exit /b 1
)

:init_weights
echo.
echo Downloading the Aurora 1.5 weights: 4.8 GB, first run only...
%COMPOSE% run --rm app windcone init --model aurora-1.5-6h
if errorlevel 1 (
  echo Failed to download the weights.
  exit /b 1
)

echo.
echo Starting the containers...
%COMPOSE% up -d
if errorlevel 1 (
  echo Failed to start the containers.
  exit /b 1
)

echo.
%COMPOSE% ps
echo.
echo Ready: http://localhost:8080
echo.
echo First forecast: use the Update forecast button, or run:
echo   %COMPOSE% run --rm app windcone run --model aurora-1.5-6h --days 1 --source ifs
exit /b 0

:usage
echo Usage: scripts\docker-up.bat [--build]
echo.
echo   no flag   pull the published images, download Aurora weights, start the stack
echo   --build   build the base, engine and web images from this checkout
exit /b 0
