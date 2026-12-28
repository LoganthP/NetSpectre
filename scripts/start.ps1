# Start NetSpectre Docker Stack
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
docker compose up -d
if ($LASTEXITCODE -eq 0) {
    Write-Output "[OK] NetSpectre running at http://localhost:8083"
} else {
    Write-Output "[!] Failed to start NetSpectre"
    exit 1
}
