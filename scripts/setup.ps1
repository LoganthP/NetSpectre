# NetSpectre Setup Script (Windows PowerShell)
Set-StrictMode -Version Latest
$ErrorActionPreference = "Continue"

$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

if (-not (Test-Path (Join-Path $Root ".env"))) {
    Copy-Item (Join-Path $Root ".env.example") (Join-Path $Root ".env")
    Write-Output "[OK] Created .env from .env.example"
} else {
    Write-Output "[i] .env already exists"
}

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Write-Output "[!] Docker Desktop is required. Install it and re-run setup.ps1"
    exit 1
}

Write-Output "[...] Building and starting NetSpectre stack on http://localhost:8083"
docker compose up --build -d
if ($LASTEXITCODE -ne 0) {
    Write-Output "[!] docker compose up failed"
    exit 1
}

Write-Output "[OK] NetSpectre web platform is starting at http://localhost:8083"
Write-Output "[i] Next step: open http://localhost:8083/agents to generate a pairing code, then run:"
Write-Output "    .\scripts\start-agent.ps1 -EnrollCode <YOUR_CODE>"
