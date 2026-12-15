$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "==> Checking local .env files..." -ForegroundColor Cyan
if (-not (Test-Path "$Root\frontend\.env")) {
    Copy-Item "$Root\frontend\.env.example" "$Root\frontend\.env"
    Write-Host "Created frontend\.env from frontend\.env.example"
}
if (-not (Test-Path "$Root\backend\.env")) {
    Copy-Item "$Root\backend\.env.example" "$Root\backend\.env"
    Write-Host "Created backend\.env from backend\.env.example"
}

Write-Host "==> Checking frontend dependencies..." -ForegroundColor Cyan
if (-not (Test-Path "$Root\frontend\node_modules")) {
    Push-Location "$Root\frontend"
    npm install
    $NpmExit = $LASTEXITCODE
    Pop-Location
    if ($NpmExit -ne 0) { throw "npm install failed with exit code $NpmExit" }
}

Write-Host "==> Checking backend Python environment..." -ForegroundColor Cyan
$VenvPy = "$Root\backend\.venv\Scripts\python.exe"
$NeedVenv = $true
if (Test-Path $VenvPy) {
    try {
        & $VenvPy -c "import fastapi, uvicorn" 2>$null
        if ($LASTEXITCODE -eq 0) { $NeedVenv = $false }
    } catch {}
}

if ($NeedVenv) {
    Write-Host "Creating fresh backend\.venv..."
    if (Test-Path "$Root\backend\.venv") { Remove-Item -Recurse -Force "$Root\backend\.venv" }
    python -m venv "$Root\backend\.venv"
    if ($LASTEXITCODE -ne 0) { throw "Failed to create backend\.venv" }
    & "$Root\backend\.venv\Scripts\python.exe" -m pip install -r "$Root\backend\requirements.txt"
    if ($LASTEXITCODE -ne 0) { throw "pip install failed with exit code $LASTEXITCODE" }
}

Write-Host "==> Starting FastAPI backend on http://127.0.0.1:8000 ..." -ForegroundColor Green
$BackendProc = Start-Process -FilePath "$Root\backend\.venv\Scripts\python.exe" `
    -ArgumentList "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000" `
    -WorkingDirectory "$Root\backend" -PassThru

Write-Host "==> Starting Vite frontend on http://localhost:5173 ..." -ForegroundColor Green
try {
    Push-Location "$Root\frontend"
    npm run dev
} finally {
    Pop-Location
    if ($BackendProc -and -not $BackendProc.HasExited) {
        Stop-Process -Id $BackendProc.Id -Force
    }
}
