@echo off
rem ---------------------------------------------------------------------------
rem  Molyom Merge - build the NuGet package for the XrmToolBox Tool Library
rem  by Moly Omidvar - support: https://www.linkedin.com/in/moly-omidvar/
rem
rem  Usage:  publish.bat https://github.com/<your-account>/<your-repository>
rem
rem  Before: build the solution in Visual Studio in RELEASE (not Debug).
rem  After:  upload publish\Molyom.Merge.<version>.nupkg to nuget.org - see PUBLISHING.md
rem  This script does NOT upload anything.
rem ---------------------------------------------------------------------------
setlocal EnableExtensions

set "REPO=%~1"
if "%REPO%"=="" (
    echo.
    echo  Usage: publish.bat https://github.com/^<your-account^>/^<your-repository^>
    echo  The URL is used as Project URL and for the icon ^(images/logo-150.png in that repository^).
    goto :fail
)
if "%REPO:~-1%"=="/" set "REPO=%REPO:~0,-1%"

set "ROOT=%~dp0"
set "NUSPEC=%ROOT%RelatedRecordsAnalyzer\Molyom.Merge.nuspec"
set "DLL=%ROOT%RelatedRecordsAnalyzer\bin\Release\Molyom.Merge.dll"
set "OUT=%ROOT%publish"

echo.
echo  Molyom Merge - NuGet package
echo  ----------------------------
if not exist "%DLL%" (
    echo  [X] Release build not found: "%DLL%"
    echo      In Visual Studio choose the Release configuration and build the solution.
    goto :fail
)
for %%F in ("%DLL%") do echo  [i] Release DLL: %%~tF  ^(%%~zF bytes^)

where nuget >nul 2>nul
if errorlevel 1 (
    echo  [X] nuget.exe was not found. Download it from https://www.nuget.org/downloads and put it in this folder or on the PATH.
    goto :fail
)

if not exist "%OUT%" mkdir "%OUT%"
pushd "%ROOT%RelatedRecordsAnalyzer"
nuget pack "%NUSPEC%" -Properties "repo=%REPO%" -OutputDirectory "%OUT%"
set "RESULT=%errorlevel%"
popd
if not "%RESULT%"=="0" (
    echo  [X] The package could not be created.
    goto :fail
)

echo.
echo  [OK] Package created in "%OUT%"
echo.
echo  Next steps ^(see PUBLISHING.md^):
echo   1. Check that %REPO%/raw/main/images/logo-150.png opens in a browser.
echo   2. Upload the .nupkg on https://www.nuget.org/packages/manage/upload  ^(or: nuget push ... -Source https://api.nuget.org/v3/index.json -ApiKey ^<your key^>^)
echo   3. When nuget.org shows it, register it on https://www.xrmtoolbox.com/plugins/new/ with the package id Molyom.Merge
echo.
pause
endlocal
exit /b 0

:fail
echo.
pause
endlocal
exit /b 1
