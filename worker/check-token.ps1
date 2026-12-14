# Prints what the Cloudflare API token in .cf-token can actually do.
# Run it after editing token permissions, or when a deploy starts failing with
# "Authentication error" / "Requires permission ...".
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File check-token.ps1
#
# It never prints the token, and it changes nothing.

$ErrorActionPreference = "Stop"
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$file = Join-Path $dir ".cf-token"

if (-not (Test-Path $file)) {
  Write-Host "No .cf-token next to this script." -ForegroundColor Red
  Write-Host "Create it with:  notepad $file"
  exit 1
}

$tok = (Get-Content $file -Raw).Trim()
Write-Host ("Token loaded: {0}... ({1} chars)" -f $tok.Substring(0, [Math]::Min(8, $tok.Length)), $tok.Length)
$h = @{ Authorization = "Bearer $tok" }
$ok = 0
$bad = 0

function Probe($label, $uri, $pick) {
  try {
    $r = Invoke-RestMethod -Uri $uri -Headers $h -TimeoutSec 30
    $detail = if ($pick) { & $pick $r } else { "" }
    Write-Host ("  OK    " + $label + $(if ($detail) { "  (" + $detail + ")" } else { "" })) -ForegroundColor Green
    $script:ok++
    return $r
  } catch {
    $m = $_.ErrorDetails.Message
    $short = if ($m -match '"message"\s*:\s*"([^"]+)"') { $matches[1] } else { "request failed" }
    Write-Host ("  MISS  " + $label + "  -> " + $short) -ForegroundColor Yellow
    $script:bad++
    return $null
  }
}

Write-Host "`nPermissions:" -ForegroundColor Cyan
$null = Probe "token verify" "https://api.cloudflare.com/client/v4/user/tokens/verify" { param($r) $r.result.status }

$zones = Probe "list zones (Zone Read)" "https://api.cloudflare.com/client/v4/zones?per_page=50" {
  param($r) "$($r.result.Count) zone(s): " + (($r.result | ForEach-Object { $_.name }) -join ", ")
}

if ($zones -and $zones.result.Count -gt 0) {
  $z = $zones.result[0]
  $null = Probe ("dns read on " + $z.name + " (Zone/DNS Edit)") "https://api.cloudflare.com/client/v4/zones/$($z.id)/dns_records?per_page=1" { param($r) "" }
}

$null = Probe "list D1 databases (D1 Edit)" "https://api.cloudflare.com/client/v4/accounts/55e91576b385a712051b840471b11087/d1/database" {
  param($r) (($r.result | ForEach-Object { $_.name }) -join ", ")
}

$null = Probe "list workers (Workers Scripts Edit)" "https://api.cloudflare.com/client/v4/accounts/55e91576b385a712051b840471b11087/workers/scripts" { param($r) "" }

Write-Host ""
if ($bad -eq 0) {
  Write-Host "Everything the deploy needs is in place." -ForegroundColor Green
} else {
  Write-Host "$bad check(s) missing. A zone-level MISS above means the Zone policy in the token" -ForegroundColor Yellow
  Write-Host "is either not saved, or its resources are not set to 'All zones from an account'."
}
Write-Host ""
Write-Host "Note: this cannot probe zone creation directly (that would create a zone), but"
Write-Host "Zone Edit on all zones is what unlocks creating inq.oemkitchenware.com."
