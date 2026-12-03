@echo off
echo ================================================================
echo   El Contador de Vidas Perdidas
echo   Backend:  http://localhost:7001
echo   Frontend: http://localhost:7000
echo   Admin:    http://localhost:7000/admin
echo ================================================================

echo.
echo Iniciando Backend (puerto 7001)...
start /min "Backend API" cmd /c "set API_PORT=7001 && npx tsx server.ts"

timeout /t 8 /nobreak >nul

echo Iniciando Frontend (puerto 7000)...
start /min "Frontend Vite" cmd /c "npx vite --port 7000 --strictPort"

timeout /t 5 /nobreak >nul

echo.
echo Servidores iniciados:
echo   Backend  → http://localhost:7001/api/health
echo   Frontend → http://localhost:7000
echo   Admin    → http://localhost:7000/admin
echo.
pause
