$ErrorActionPreference = 'Continue'
$fails = 0
function Assert-Ok([string]$label, [bool]$ok, [string]$detail = '') {
  if ($ok) { Write-Host "PASS  $label $(if($detail){"- $detail"})" }
  else { Write-Host "FAIL  $label $(if($detail){"- $detail"})"; $script:fails++ }
}
function Read-Json($response) { return $response.Content | ConvertFrom-Json }

$psql = 'C:\Program Files\PostgreSQL\17\bin\psql.exe'
$env:PGPASSWORD = '1234'
function Invoke-Sql([string]$sql) {
  $f = Join-Path $env:TEMP ("metr-cr-{0}.sql" -f [guid]::NewGuid())
  Set-Content -Path $f -Value $sql -Encoding ascii
  $out = & $psql -h 127.0.0.1 -U postgres -d metr -v ON_ERROR_STOP=1 -tA -f $f 2>&1
  Remove-Item $f -ErrorAction SilentlyContinue
  return ($out | Out-String).Trim()
}

Write-Host '======== HEALTH ========'
try {
  $h0 = Read-Json (Invoke-WebRequest http://localhost:3000/health -UseBasicParsing)
  Assert-Ok 'user health' ($h0.status -eq 'ok')
} catch { Assert-Ok 'user health' $false $_.Exception.Message }
try {
  $h1 = Read-Json (Invoke-WebRequest http://localhost:3001/health -UseBasicParsing)
  Assert-Ok 'content health' ($h1.status -eq 'ok')
} catch { Assert-Ok 'content health' $false $_.Exception.Message }

$videoId = Invoke-Sql @'
SELECT id FROM posts WHERE status = 'PUBLISHED' ORDER BY "publishedAt" DESC LIMIT 1;
'@
if (-not $videoId) {
  Assert-Ok 'published video available' $false 'none'
  Write-Host "SUMMARY fails=$fails"
  exit 1
}
Assert-Ok 'published video available' $true $videoId

Write-Host '======== SIGNUP ========'
$phone = '+9665' + (Get-Random -Minimum 10000000 -Maximum 99999999)
$signup = Read-Json (Invoke-WebRequest http://localhost:3000/auth/signup -Method POST -ContentType 'application/json' -Body (@{ phone = $phone; acceptedTerms = $true } | ConvertTo-Json) -UseBasicParsing)
Start-Sleep -Seconds 1
$code = $null
$termDir = 'C:\Users\pc\.cursor\projects\g-Projects-Metr\terminals'
foreach ($f in (Get-ChildItem $termDir -Filter '*.txt' | Sort-Object LastWriteTime -Descending)) {
  $log = Get-Content $f.FullName -Raw -ErrorAction SilentlyContinue
  if ($log -and $log -match "OTP for $([regex]::Escape($phone)): (\d{6})") {
    $code = $Matches[1]
    break
  }
}
Assert-Ok 'otp captured' ([bool]$code) "phone=$phone otp=$code"
$auth = Read-Json (Invoke-WebRequest http://localhost:3000/auth/otp/verify -Method POST -ContentType 'application/json' -Body (@{ sessionId = $signup.sessionId; code = $code } | ConvertTo-Json) -UseBasicParsing)
$hdr = @{ Authorization = "Bearer $($auth.accessToken)" }
Assert-Ok 'auth token' ([bool]$auth.accessToken)

Write-Host '======== COMMENTS ========'
try {
  $list0 = Read-Json (Invoke-WebRequest "http://localhost:3001/videos/$videoId/comments" -UseBasicParsing)
  Assert-Ok 'list comments' ($null -ne $list0.total) ("total=$($list0.total)")
} catch { Assert-Ok 'list comments' $false $_.Exception.Message }

try {
  $c1 = Read-Json (Invoke-WebRequest "http://localhost:3001/videos/$videoId/comments" -Method POST -Headers $hdr -ContentType 'application/json' -Body (@{ body = 'Smoke comment for verification' } | ConvertTo-Json) -UseBasicParsing)
  Assert-Ok 'create comment' ([bool]$c1.id) $c1.id
} catch { Assert-Ok 'create comment' $false $_.ErrorDetails.Message; Write-Host "SUMMARY fails=$fails"; exit 1 }

try {
  $reply = Read-Json (Invoke-WebRequest "http://localhost:3001/videos/$videoId/comments" -Method POST -Headers $hdr -ContentType 'application/json' -Body (@{ body = 'Smoke reply'; parentId = $c1.id } | ConvertTo-Json) -UseBasicParsing)
  Assert-Ok 'create reply' ($reply.parentId -eq $c1.id) $reply.id
} catch { Assert-Ok 'create reply' $false $_.ErrorDetails.Message }

try {
  $react = Read-Json (Invoke-WebRequest "http://localhost:3001/videos/$videoId/comments/$($c1.id)/reactions" -Method PUT -Headers $hdr -ContentType 'application/json' -Body (@{ type = 'LIKE' } | ConvertTo-Json) -UseBasicParsing)
  Assert-Ok 'set reaction' ($react.myReaction -eq 'LIKE') ("like=$($react.reactionCounts.LIKE)")
} catch { Assert-Ok 'set reaction' $false $_.ErrorDetails.Message }

try {
  $list1 = Read-Json (Invoke-WebRequest "http://localhost:3001/videos/$videoId/comments" -Headers $hdr -UseBasicParsing)
  $hit = @($list1.items) | Where-Object { $_.id -eq $c1.id } | Select-Object -First 1
  Assert-Ok 'comment in list with reply' ($hit -and @($hit.replies).Count -ge 1) ("replies=$(@($hit.replies).Count)")
} catch { Assert-Ok 'comment in list with reply' $false $_.Exception.Message }

try {
  $del = Read-Json (Invoke-WebRequest "http://localhost:3001/videos/$videoId/comments/$($c1.id)" -Method DELETE -Headers $hdr -UseBasicParsing)
  Assert-Ok 'delete comment' ($del.ok -eq $true)
} catch { Assert-Ok 'delete comment' $false $_.ErrorDetails.Message }

Write-Host '======== REPORTS ========'
try {
  $cats = Read-Json (Invoke-WebRequest http://localhost:3001/videos/report-categories -UseBasicParsing)
  Assert-Ok 'report categories' (@($cats.categories).Count -eq 4) ("count=$(@($cats.categories).Count)")
} catch { Assert-Ok 'report categories' $false $_.Exception.Message }

try {
  Invoke-WebRequest "http://localhost:3001/videos/$videoId/reports" -Method POST -Headers $hdr -ContentType 'application/json' -Body (@{ category = 'OTHER' } | ConvertTo-Json) -UseBasicParsing | Out-Null
  Assert-Ok 'OTHER requires message' $false 'should fail'
} catch {
  $body = $_.ErrorDetails.Message | ConvertFrom-Json
  Assert-Ok 'OTHER requires message' ($body.error -eq 'REPORT_OTHER_DETAILS_REQUIRED') $body.error
}

try {
  $rep = Read-Json (Invoke-WebRequest "http://localhost:3001/videos/$videoId/reports" -Method POST -Headers $hdr -ContentType 'application/json' -Body (@{ category = 'INAPPROPRIATE' } | ConvertTo-Json) -UseBasicParsing)
  Assert-Ok 'create report' ($rep.ok -eq $true) ($rep.message.en)
} catch { Assert-Ok 'create report' $false $_.ErrorDetails.Message }

try {
  Invoke-WebRequest "http://localhost:3001/videos/$videoId/reports" -Method POST -Headers $hdr -ContentType 'application/json' -Body (@{ category = 'FRAUD_SCAM' } | ConvertTo-Json) -UseBasicParsing | Out-Null
  Assert-Ok 'duplicate report blocked' $false 'should conflict'
} catch {
  $body = $_.ErrorDetails.Message | ConvertFrom-Json
  Assert-Ok 'duplicate report blocked' ($body.error -eq 'REPORT_ALREADY_EXISTS') $body.error
}

try {
  $admin = @{ 'x-admin-key' = 'metr-dev-admin-key' }
  $queue = Read-Json (Invoke-WebRequest http://localhost:3001/admin/video-reports -Headers $admin -UseBasicParsing)
  Assert-Ok 'admin report queue' ($queue.total -ge 1) ("total=$($queue.total)")
} catch { Assert-Ok 'admin report queue' $false $_.Exception.Message }

Write-Host ''
Write-Host "SUMMARY fails=$fails"
if ($fails -gt 0) { exit 1 }
Write-Host 'COMMENTS_REPORTS_SMOKE_PASS'
exit 0
