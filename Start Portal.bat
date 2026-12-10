@echo off
setlocal
title Sutha Traders Painter Rewards
cd /d "%~dp0"

rem Find Python 3: the "py" launcher first, then "python".
set "PYTHON="
py -3 --version >nul 2>&1
if not errorlevel 1 set "PYTHON=py -3"
if not defined PYTHON (
  python --version >nul 2>&1
  if not errorlevel 1 set "PYTHON=python"
)
if not defined PYTHON (
  echo Python 3 is not installed on this computer.
  echo.
  echo 1. Download it from https://www.python.org/downloads/
  echo 2. In the installer, tick "Add python.exe to PATH", then click Install Now.
  echo 3. Double-click "Start Portal.bat" again.
  echo.
  pause
  exit /b 1
)

%PYTHON% serve_portal.py
if errorlevel 1 pause
