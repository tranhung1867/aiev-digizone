@echo off
title Tao shortcut AI Edit Video
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0create-shortcut.ps1" -Force
pause
