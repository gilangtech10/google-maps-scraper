@echo off
cd /d "%~dp0"
echo == Python environment ==
if not exist ".venv\Scripts\python.exe" py -3 -m venv .venv || goto :err
".venv\Scripts\python.exe" -m pip install -q --disable-pip-version-check -r requirements.txt || goto :err
echo == Interface ==
pushd frontend
call npm install --no-fund --no-audit || (popd & goto :err)
call npm run build || (popd & goto :err)
popd
if not exist ".env" (
    copy ".env.example" ".env" >nul
    echo.
    echo Fill in PGPASSWORD in the file that opens now, save it, then start the app.
    notepad .env
)
echo.
echo Done. Open the app with "Google Maps Scraper.bat".
pause
exit /b 0
:err
echo.
echo FAILED - see the message above.
pause
exit /b 1
