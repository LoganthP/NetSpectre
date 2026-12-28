# Stop NetSpectre Docker Stack (preserves PostgreSQL volume)
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
docker compose down
Write-Output "[OK] NetSpectre stopped. Persistent database volume preserved."
