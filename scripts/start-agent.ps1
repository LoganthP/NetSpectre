# Run NetSpectre Native Windows Monitoring Agent
param(
    [string]$Server = "http://127.0.0.1:8083",
    [string]$EnrollCode = "",
    [int]$IntervalMs = 2500,
    [string]$ConfigPath = ""
)

$Root = Split-Path -Parent $PSScriptRoot
$Exe = Join-Path $Root "agent\bin\netspectre-agent.exe"

if (-not (Test-Path $Exe)) {
    Write-Output "[!] Agent binary not found. Running build-agent.ps1..."
    & (Join-Path $PSScriptRoot "build-agent.ps1")
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $Exe)) {
        Write-Output "[!] Agent build failed; refusing to start."
        exit 1
    }
}

$AgentArgs = @("--server", $Server, "--interval", "$IntervalMs")
if ($ConfigPath -ne "") {
    $AgentArgs += @("--config", $ConfigPath)
}
if ($EnrollCode -ne "") {
    Write-Output "[...] Enrolling and starting NetSpectre Agent against $Server"
    $AgentArgs += @("--enroll-code", $EnrollCode)
} else {
    Write-Output "[...] Starting NetSpectre Agent against $Server"
}

& $Exe @AgentArgs
exit $LASTEXITCODE
