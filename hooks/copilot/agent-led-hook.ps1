# AgentLED-Solo Copilot hook writer (PowerShell direct execution).
# Verified 2026-12-19: the node-execution variant produced no log on the
# test PC, the PowerShell variant did. Records ONLY state / time /
# session id / tool name into ~/.agent-led/copilot-<session>.json.
# Prompt bodies and tool arguments are never written. Always answers {}
# so it never approves or blocks anything.
# State transitions mirror applyCopilotEvent in src/state.ts - keep in sync. ASCII only: PS 5.1 reads BOM-less UTF-8 as ANSI, so non-ASCII bytes can break parsing.
param([Parameter(Mandatory = $true)][string]$Event)
# The hook host may treat any stderr output as a hook failure and abort
# (verified 2026-12-19: Get-Content on a not-yet-existing state file
# printed a non-terminating error to stderr despite try/catch, and via
# Copilot no state file was written at all). Guarantee: stdout is "{}"
# only, stderr is empty. Non-terminating errors are silenced globally;
# operations whose failure matters use -ErrorAction Stop so they land
# in the catch below and are recorded in hook-error.log instead.
$ErrorActionPreference = "SilentlyContinue"
try {

  $raw = [Console]::In.ReadToEnd()
  $e = $null
  try { $e = $raw | ConvertFrom-Json -ErrorAction Stop } catch {}
  # Some payloads arrive without a sessionId (verified 2026-12-19: a
  # preToolUse just before the approval prompt). Writing them under a
  # placeholder id created a second, phantom lamp. Ignore them.
  if (-not ($e -and $e.sessionId)) { Write-Output "{}"; return }
  $sessionId = [string]$e.sessionId
  $tool = if ($e -and $e.toolName) { [string]$e.toolName } else { $null }
  $cwd = if ($e -and $e.cwd) { [string]$e.cwd } else { $null }

  $state = switch ($Event) {
    "sessionStart" { "idle" }
    "sessionEnd" { "idle" }
    "userPromptSubmitted" { "working" }
    "preToolUse" { "working" }
    "postToolUse" { "working" }
    "agentStop" { "completed" }
    default { $null }
  }

  # Internal bookkeeping tools must not move the lamp: rename_chat fires
  # after agentStop to title the chat, and treating it as work flipped a
  # completed session back to working with nothing after it to stop the
  # spinner (verified 2026-12-19). Only tools with that evidence belong here.
  $internalTools = @("rename_chat")
  $isToolEvent = ($Event -eq "preToolUse" -or $Event -eq "postToolUse")
  if ($isToolEvent -and $tool -and $internalTools -contains $tool) {
    $state = $null
  }

  if ($state) {
    $dir = Join-Path $env:USERPROFILE ".agent-led"
    New-Item -ItemType Directory -Force -Path $dir -ErrorAction Stop | Out-Null
    $safe = $sessionId -replace '[^A-Za-z0-9_-]', '_'
    $file = Join-Path $dir "copilot-$safe.json"
    $prev = $null
    try { if (Test-Path -LiteralPath $file) { $prev = Get-Content -Raw -LiteralPath $file -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop } } catch { $prev = $null }
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()

    # Trailing tool events right after agentStop are bookkeeping, not a new
    # run: while the completed lamp lingers (30s), only a real
    # userPromptSubmitted starts work again. Ignoring the event entirely
    # keeps the completed record's since/durationMs untouched.
    $completedGuardMs = 30000
    if ($isToolEvent -and $prev -and $prev.state -eq "completed" -and $prev.since -and ($now - [long]$prev.since) -le $completedGuardMs) {
      Write-Output "{}"
      return
    }

    $since = if ($prev -and $prev.state -eq $state -and $prev.since) { [long]$prev.since } else { $now }
    $rec = [ordered]@{
      agent = "copilot"
      sessionId = $sessionId
      state = $state
      since = $since
      updatedAt = $now
    }
    if ($tool) { $rec.tool = $tool }
    if ($Event -eq "preToolUse") { $rec.pendingToolSince = $now }
    if ($cwd) { $rec.label = Split-Path -Leaf $cwd -ErrorAction SilentlyContinue } elseif ($prev -and $prev.label) { $rec.label = [string]$prev.label }
    if ($state -eq "completed" -and $prev -and $prev.since) {
      if ($prev.state -eq "completed" -and $null -ne $prev.durationMs) {
        $rec.durationMs = [long]$prev.durationMs
      } else {
        $rec.durationMs = $now - [long]$prev.since
      }
    }
    $tmp = "$file.tmp"
    # BOM-less UTF-8: PS 5.1 Set-Content -Encoding utf8 adds a BOM that
    # JSON.parse on the extension side rejects.
    $json = $rec | ConvertTo-Json -Compress -ErrorAction Stop
    [System.IO.File]::WriteAllText($tmp, $json, (New-Object System.Text.UTF8Encoding($false)))
    Move-Item -Force -LiteralPath $tmp -Destination $file -ErrorAction Stop
  }
} catch {
  # Never fail silently, but never record prompt bodies or tool arguments:
  # only the time, event name and a truncated error message.
  try {
    $errDir = Join-Path $env:USERPROFILE ".agent-led"
    New-Item -ItemType Directory -Force -Path $errDir -ErrorAction SilentlyContinue | Out-Null
    $errFile = Join-Path $errDir "hook-error.log"
    if ((Test-Path -LiteralPath $errFile) -and (Get-Item -LiteralPath $errFile -ErrorAction SilentlyContinue).Length -gt 65536) {
      [System.IO.File]::WriteAllText($errFile, "", (New-Object System.Text.UTF8Encoding($false)))
    }
    $msg = [string]$_.Exception.Message
    if ($msg.Length -gt 200) { $msg = $msg.Substring(0, 200) }
    $line = (Get-Date -Format "yyyy-MM-ddTHH:mm:ssK") + " " + $Event + " " + $msg + "`n"
    [System.IO.File]::AppendAllText($errFile, $line, (New-Object System.Text.UTF8Encoding($false)))
  } catch {}
}
Write-Output "{}"
