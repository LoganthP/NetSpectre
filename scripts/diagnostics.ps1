# NetSpectre Diagnostics (secrets automatically redacted)
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
Write-Output "=== Docker Containers ==="
docker compose ps
Write-Output "=== API Health ==="
try {
    $h = Invoke-RestMethod -Uri "http://127.0.0.1:8083/api/v1/health" -TimeoutSec 5
    $h | ConvertTo-Json -Depth 4
} catch {
    Write-Output "[!] API unreachable on http://127.0.0.1:8083"
}
Write-Output "=== Native Agent Capabilities ==="
$Exe = Join-Path $Root "agent\bin\netspectre-agent.exe"
if (Test-Path $Exe) {
    & $Exe --print-capabilities
} else {
    Write-Output "[!] agent\bin\netspectre-agent.exe not built yet"
}
