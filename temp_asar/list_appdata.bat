@echo off
set "OUT_FILE=%~dp0appdata_check.txt"
set "OUT_DIR=%~dp0"

echo Searching AppData folders... > "%OUT_FILE%"
echo APPDATA env: "%APPDATA%" >> "%OUT_FILE%"
echo. >> "%OUT_FILE%"

echo Folders in APPDATA: >> "%OUT_FILE%"
dir "%APPDATA%\*De-Ja*" /B >> "%OUT_FILE%" 2> nul
dir "%APPDATA%\*market*" /B >> "%OUT_FILE%" 2> nul

echo. >> "%OUT_FILE%"

if exist "%APPDATA%\De-Ja Market Yazılımları" (
    echo --- De-Ja Market Yazılımları folder exists --- >> "%OUT_FILE%"
    dir "%APPDATA%\De-Ja Market Yazılımları" /B >> "%OUT_FILE%" 2> nul
    
    echo Copying logs...
    copy /Y "%APPDATA%\De-Ja Market Yazılımları\*.log" "%OUT_DIR%\" > nul 2> nul
    copy /Y "%APPDATA%\De-Ja Market Yazılımları\*.txt" "%OUT_DIR%\" > nul 2> nul
) else (
    echo --- De-Ja Market Yazılımları folder does NOT exist --- >> "%OUT_FILE%"
)

if exist "%APPDATA%\marketbarkodsatis" (
    echo --- marketbarkodsatis folder exists --- >> "%OUT_FILE%"
    dir "%APPDATA%\marketbarkodsatis" /B >> "%OUT_FILE%" 2> nul
    
    echo Copying logs...
    copy /Y "%APPDATA%\marketbarkodsatis\*.log" "%OUT_DIR%\" > nul 2> nul
    copy /Y "%APPDATA%\marketbarkodsatis\*.txt" "%OUT_DIR%\" > nul 2> nul
) else (
    echo --- marketbarkodsatis folder does NOT exist --- >> "%OUT_FILE%"
)

echo Done. >> "%OUT_FILE%"
