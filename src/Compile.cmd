@echo off
rem Compiles OutOfStock.psc to output\OutOfStock.pex.
rem The base game script sources (src\Base) are not in the repository: on the
rem first run they are unzipped from the Creation Kit's ContentResources.zip.
set GAME=C:\Program Files (x86)\Steam\steamapps\common\Starfield
set COMPILER=%GAME%\Tools\Papyrus Compiler\PapyrusCompiler.exe
set RESOURCES=%GAME%\Tools\ContentResources.zip
set IMPORT=%~dp0Base
set FLAGS=%IMPORT%\Starfield_Papyrus_Flags.flg
set OUTPUT=%~dp0..\output

cd /d "%~dp0"
if not exist "%FLAGS%" (
  echo Unzipping the base game script sources from the Creation Kit...
  powershell -NoProfile -Command "Add-Type -AssemblyName System.IO.Compression.FileSystem; $z=[IO.Compression.ZipFile]::OpenRead($env:RESOURCES); New-Item -ItemType Directory -Force $env:IMPORT | Out-Null; foreach($e in $z.Entries){ if($e.FullName -like 'Scripts/Source/*' -and $e.Name){ [IO.Compression.ZipFileExtensions]::ExtractToFile($e, (Join-Path $env:IMPORT $e.Name), $true) } }; $z.Dispose()"
  if not exist "%FLAGS%" (
    echo ERROR: could not unzip the script sources. Is the Creation Kit installed?
    pause
    exit /b 1
  )
)
if not exist "%OUTPUT%" mkdir "%OUTPUT%"
if exist "%OUTPUT%\OutOfStock.pex" del "%OUTPUT%\OutOfStock.pex"
echo Compiling OutOfStock.psc...
"%COMPILER%" "OutOfStock.psc" -i="%IMPORT%" -f="%FLAGS%" -o="%OUTPUT%"
if not exist "%OUTPUT%\OutOfStock.pex" (
  echo ERROR: compilation failed.
  exit /b 1
)
