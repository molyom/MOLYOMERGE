@echo off
rem ---------------------------------------------------------------------------
rem  Molyom Merge - copy the plugin into XrmToolBox
rem  by Moly Omidvar - support: https://www.linkedin.com/in/moly-omidvar/
rem
rem  Copies   RelatedRecordsAnalyzer\bin\Debug\Plugins\Molyom.Merge.dll
rem  to       %APPDATA%\MscrmTools\XrmToolBox\Plugins
rem           (= C:\Users\<you>\AppData\Roaming\MscrmTools\XrmToolBox\Plugins)
rem
rem  Every XrmToolBox installation on this PC loads its tools from that folder. Build the solution in Visual Studio (Debug) first.
rem
rem  Optional: deploy-to-xrmtoolbox.bat "D:\Other\Plugins"   copies to another folder.
rem ---------------------------------------------------------------------------
setlocal EnableExtensions

rem Always use the Windows tools (another "find" or "fc" on the PATH, e.g. from Git, behaves differently)
set "SYS=%SystemRoot%\System32"

set "SOURCE=%~dp0RelatedRecordsAnalyzer\bin\Debug\Plugins\Molyom.Merge.dll"
set "DEFAULT_TARGET=%APPDATA%\MscrmTools\XrmToolBox\Plugins"
set "TARGET=%~1"
if "%TARGET%"=="" set "TARGET=%DEFAULT_TARGET%"

echo.
echo  Molyom Merge - deploy to XrmToolBox
echo  ------------------------------------
echo  From: "%SOURCE%"
echo  To:   "%TARGET%"
echo.

if not exist "%SOURCE%" (
    echo  [X] The plugin was not found. Build the solution in Visual Studio ^(Debug^) first.
    goto :fail
)
for %%F in ("%SOURCE%") do echo  [i] Build:     %%~tF  ^(%%~zF bytes^)

if not exist "%TARGET%\" (
    echo  [X] The Plugins folder does not exist: "%TARGET%"
    echo      Start XrmToolBox once, it creates the folder.
    goto :fail
)

rem XrmToolBox locks the DLL while it runs - all installations use the same Plugins folder
if /I not "%TARGET%"=="%DEFAULT_TARGET%" goto :copy
:checkRunning
"%SYS%\tasklist.exe" /FI "IMAGENAME eq XrmToolBox.exe" 2>nul | "%SYS%\find.exe" /I "XrmToolBox.exe" >nul
if errorlevel 1 goto :copy
echo  [!] XrmToolBox is running. Close ALL XrmToolBox windows, then press any key.
echo      ^(Ctrl+C to cancel^)
pause >nul
goto :checkRunning

:copy
rem The "Unmerged" DLL needs a library XrmToolBox does not have - remove it if it was copied by mistake
if exist "%TARGET%\Molyom.Merge.Unmerged.dll" (
    del /F /Q "%TARGET%\Molyom.Merge.Unmerged.dll"
    echo  [i] Removed Molyom.Merge.Unmerged.dll ^(it was copied by mistake earlier^).
)

if exist "%TARGET%\Molyom.Merge.dll" (
    for %%F in ("%TARGET%\Molyom.Merge.dll") do echo  [i] Replacing: %%~tF  ^(%%~zF bytes^)
)

copy /Y "%SOURCE%" "%TARGET%\Molyom.Merge.dll" >nul
if errorlevel 1 (
    echo  [X] The copy failed. Is XrmToolBox still open, or is the folder read-only?
    goto :fail
)

rem Make sure the installed file is exactly the build
"%SYS%\fc.exe" /B "%SOURCE%" "%TARGET%\Molyom.Merge.dll" >nul
if errorlevel 1 (
    echo  [X] The installed file is different from the build. Try again with XrmToolBox closed.
    goto :fail
)

for %%F in ("%TARGET%\Molyom.Merge.dll") do echo  [OK] Installed: %%~tF  ^(%%~zF bytes^) - verified, identical to the build.

rem XrmToolBox caches the name, description and icon of every tool in manifest.json and only reads a DLL
rem again when its version changes. Removing the cache makes it show the new card; it is rebuilt at the next start.
if exist "%TARGET%\manifest.json" (
    del /F /Q "%TARGET%\manifest.json"
    if exist "%TARGET%\manifest.json" (
        echo  [!] Could not clear the tool list cache ^(manifest.json^). The tool card may show old text until the version changes.
    ) else (
        echo  [i] Cleared the tool list cache ^(manifest.json^) - XrmToolBox rebuilds it at the next start ^(a bit slower once^).
    )
)

if exist "%TARGET%\Rappen.XTB.RRA.dll" (
    echo.
    echo  [i] Note: Rappen.XTB.RRA.dll ^(old Related Records Analyzer test build^) is also in this folder.
    echo      It does not conflict, but you can delete it if you no longer need it.
)

echo.
echo  Start XrmToolBox and open "Molyom Merge - merge any record".
echo  The footer of the tool shows the installed version.
echo.
if "%~1"=="" pause
endlocal
exit /b 0

:fail
echo.
if "%~1"=="" pause
endlocal
exit /b 1
