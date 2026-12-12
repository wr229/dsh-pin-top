$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}
Set-Location 'F:\win11\dsh-pin-top'
$owner = 'wr229'; $repo = 'dsh-pin-top'; $tag = 'v1.0.0'; $tgz = 'dsh-pin-top-1.0.0.tgz'

function Step($m) { Write-Output "==> $m" }

Step 'packing'
if (Test-Path $tgz) { Remove-Item $tgz -Force }
& npm pack --silent 2>&1 | Out-Null
if (-not (Test-Path $tgz)) { throw 'npm pack produced no tarball' }
Step ("tarball: " + (Get-Item $tgz).Length + ' bytes')

$out = ("protocol=https`nhost=github.com`n`n" | git credential fill 2>$null) -join "`n"
$token = [regex]::Match($out, '(?m)^password=(.+)$').Groups[1].Value
if (-not $token) { throw 'no cached github token' }
$h = @{ Authorization = "token $token"; 'User-Agent' = 'dsh-pin-top-publish'; Accept = 'application/vnd.github+json' }

$install = "https://github.com/$owner/$repo/releases/latest/download/$tgz"
$rel = Invoke-RestMethod -Uri "https://api.github.com/repos/$owner/$repo/releases/tags/$tag" -Headers $h -Method Get
Step "release id $($rel.id)"

$body = @{
  body = "Always-on-top for the DeepSeek Harness desktop window.`n`n### Install`n`nPlugins -> Install, paste:`n`n``````n$install```````n`nThen restart once if the pin button does not show up by itself. Requires Windows 10/11 and the DSH desktop app with its own caption row."
} | ConvertTo-Json
$null = Invoke-RestMethod -Uri "https://api.github.com/repos/$owner/$repo/releases/$($rel.id)" -Headers $h -Method Patch -Body $body -ContentType 'application/json'
Step 'release notes rewritten'

$existing = Invoke-RestMethod -Uri "https://api.github.com/repos/$owner/$repo/releases/$($rel.id)/assets" -Headers $h -Method Get
foreach ($a in $existing) {
  if ($a.name -eq $tgz) {
    Step "removing stale asset $($a.name)"
    $null = Invoke-RestMethod -Uri "https://api.github.com/repos/$owner/$repo/releases/assets/$($a.id)" -Headers $h -Method Delete
  }
}

Step 'uploading asset'
$bytes = [IO.File]::ReadAllBytes((Join-Path (Get-Location) $tgz))
$asset = Invoke-RestMethod -Uri "https://uploads.github.com/repos/$owner/$repo/releases/$($rel.id)/assets?name=$tgz" -Headers $h -Method Post -Body $bytes -ContentType 'application/gzip'
Step "asset: $($asset.browser_download_url)"
Step "size: $($asset.size) bytes, state: $($asset.state)"

Write-Output "INSTALL=$install"
