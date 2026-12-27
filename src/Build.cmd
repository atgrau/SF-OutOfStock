@echo off
rem Builds output\OutOfStock.esm and "output\OutOfStock - Main.ba2" from the
rem script, the installed Starfield.esm, src\config.json and loc. Requires Node.js and the
rem Creation Kit (Archive2). The Creation Kit does not need to be opened.
set GAME=C:\Program Files (x86)\Steam\steamapps\common\Starfield
set ARCHIVE2=%GAME%\Tools\Archive2\Archive2.exe
set OUTPUT=%~dp0..\output
set STAGING=%OUTPUT%\staging
set MAIN_BA2=%OUTPUT%\OutOfStock - Main.ba2

call "%~dp0Compile.cmd"
if errorlevel 1 (
  pause
  exit /b 1
)

node "%~dp0Build.js" "%GAME%"
if errorlevel 1 (
  echo ERROR: build failed.
  pause
  exit /b 1
)

echo Packing Main BA2...
if exist "%STAGING%" rmdir /s /q "%STAGING%"
mkdir "%STAGING%\Strings"
mkdir "%STAGING%\Scripts"
copy /y "%OUTPUT%\OutOfStock.pex" "%STAGING%\Scripts\" >nul
copy /y "%OUTPUT%\Strings\*.*strings" "%STAGING%\Strings\" >nul
if exist "%MAIN_BA2%" del "%MAIN_BA2%"
rem Uncompressed: the game fails to load compressed string tables.
"%ARCHIVE2%" "%STAGING%" -create="%MAIN_BA2%" -root="%STAGING%" -compression=None -quiet
rmdir /s /q "%STAGING%"
if not exist "%MAIN_BA2%" (
  echo ERROR: could not create the BA2. Is the Creation Kit installed?
  pause
  exit /b 1
)
echo Done.
