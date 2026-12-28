# Run NetSpectre Native Windows Monitoring Agent
param(
    [string]$Server = "http://127.0.0.1:8083",
    [string]$EnrollCode = "",
    [int]$IntervalMs = 2500
)

$Root = Split-Path -Parent $PSScriptRoot
$Exe = Join-Path $Root "agent\bin\netspectre-agent.exe"

if (-not (Test-Path $Exe)) {
    Write-Output "[!] Agent binary not found. Running build-agent.ps1..."
    & (Join-Path $PSScriptRoot "build-agent.ps1")
}

if ($EnrollCode -ne "") {
    Write-Output "[...] Enrolling and starting NetSpectre Agent against $Server"
    & $Exe --server $Server --enroll-code $EnrollCode --interval $IntervalMs
} else {
    Write-Output "[...] Starting NetSpectre Agent with saved credentials against $Server"
    & $Exe --server $Server --interval $IntervalMs
}
