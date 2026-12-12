$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}
Set-Location 'F:\win11\dsh-pin-top'
$owner = 'wr229'; $repo = 'dsh-pin-top'
function Step($m) { Write-Output "==> $m" }

$pkg = Get-Content package.json -Raw | ConvertFrom-Json
$version = $pkg.version
$tag = "v$version"
$tgz = "dsh-pin-top-$version.tgz"
Step "publishing $tgz"

$out = ("protocol=https`nhost=github.com`n`n" | git credential fill 2>$null) -join "`n"
$token = [regex]::Match($out, '(?m)^password=(.+)$').Groups[1].Value
if (-not $token) { throw 'no github token' }
$h = @{ Authorization = "token $token"; 'User-Agent' = 'dsh-pin-top-publish'; Accept = 'application/vnd.github+json' }
Step 'token acquired'

Step 'committing'
git add -A
try { git commit -q -m "chore: 1.0.1 - point repository links at wr229" } catch { Step 'nothing to commit' }

Step 'packing'
if (Test-Path $tgz) { Remove-Item $tgz -Force }
& npm pack --silent 2>&1 | Out-Null
if (-not (Test-Path $tgz)) { throw 'pack failed' }
Step ("tarball: " + (Get-Item $tgz).Length + ' bytes')

Step 'pushing main'
$b64 = [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes("x-access-token:$token"))
git -c http.extraheader="AUTHORIZATION: basic $b64" push origin main --quiet
if ($LASTEXITCODE -ne 0) { throw "push failed: $LASTEXITCODE" }

Step "creating release $tag"
$notes = "Always-on-top for the DeepSeek Harness desktop window.`n`n### Install`n`nPlugins -> Install, paste:`n`n    https://github.com/$owner/$repo/releases/download/$tag/$tgz`n`nRequires Windows 10/11 and the DSH desktop app with its own caption row."
$relBody = @{ tag_name = $tag; target_commitish = 'main'; name = $tag; body = $notes; draft = $false; prerelease = $false } | ConvertTo-Json
$rel = $null
try {
  $rel = Invoke-RestMethod -Uri "https://api.github.com/repos/$owner/$repo/releases" -Headers $h -Method Post -Body $relBody -ContentType 'application/json'
} catch {
  $code = $_.Exception.Response.StatusCode.value__
  if ($code -eq 422) { $rel = Invoke-RestMethod -Uri "https://api.github.com/repos/$owner/$repo/releases/tags/$tag" -Headers $h -Method Get; Step 'release existed' }
  else { throw "release failed: HTTP $code" }
}
Step "release: $($rel.html_url)"

$existing = Invoke-RestMethod -Uri "https://api.github.com/repos/$owner/$repo/releases/$($rel.id)/assets" -Headers $h -Method Get
foreach ($a in $existing) {
  if ($a.name -eq $tgz) { $null = Invoke-RestMethod -Uri "https://api.github.com/repos/$owner/$repo/releases/assets/$($a.id)" -Headers $h -Method Delete }
}
$bytes = [IO.File]::ReadAllBytes((Join-Path (Get-Location) $tgz))
$asset = Invoke-RestMethod -Uri "https://uploads.github.com/repos/$owner/$repo/releases/$($rel.id)/assets?name=$tgz" -Headers $h -Method Post -Body $bytes -ContentType 'application/gzip'
Step "asset uploaded: $($asset.browser_download_url) ($($asset.size) bytes)"

Write-Output "INSTALL=https://github.com/$owner/$repo/releases/download/$tag/$tgz"
