# Cross-compile NetSpectre native Go agent using Docker (no local Go required)
$Root = Split-Path -Parent $PSScriptRoot
$AgentDir = Join-Path $Root "agent"
$BinDir = Join-Path $AgentDir "bin"
New-Item -ItemType Directory -Force $BinDir | Out-Null

Write-Output "[...] Building netspectre-agent.exe (windows/amd64) and netspectre-agent-linux (linux/amd64)"
docker run --rm -v "${AgentDir}:/src" -w /src golang:1.23-alpine sh -c "go test ./... && CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -ldflags='-s -w' -o /src/bin/netspectre-agent.exe ./cmd/netspectre-agent && CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags='-s -w' -o /src/bin/netspectre-agent-linux ./cmd/netspectre-agent"
if ($LASTEXITCODE -eq 0) {
    Write-Output "[OK] Built native agents in $BinDir"
} else {
    Write-Output "[!] Agent build failed"
    exit 1
}
