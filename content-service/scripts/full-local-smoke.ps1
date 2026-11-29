$ErrorActionPreference = 'Continue'
$fails = 0
function Assert-Ok([string]$label, [bool]$ok, [string]$detail = '') {
  if ($ok) { Write-Host "PASS  $label $(if($detail){"- $detail"})" }
  else { Write-Host "FAIL  $label $(if($detail){"- $detail"})"; $script:fails++ }
}
function Read-Json($response) { return $response.Content | ConvertFrom-Json }
function Capture-Otp([string]$phone) {
  # Prefer the latest OTP for this phone (signup + later login both log the same pattern).
  Start-Sleep -Milliseconds 900
  $termDir = 'C:\Users\pc\.cursor\projects\g-Projects-Metr\terminals'
  $pattern = "OTP for $([regex]::Escape($phone)): (\d{6})"
  foreach ($f in (Get-ChildItem $termDir -Filter '*.txt' | Sort-Object LastWriteTime -Descending)) {
    $log = Get-Content $f.FullName -Raw -ErrorAction SilentlyContinue
    if (-not $log) { continue }
    $ms = [regex]::Matches($log, $pattern)
    if ($ms.Count -gt 0) { return $ms[$ms.Count - 1].Groups[1].Value }
  }
  return $null
}

$psql = 'C:\Program Files\PostgreSQL\17\bin\psql.exe'
$env:PGPASSWORD = '1234'
function Invoke-Sql([string]$sql) {
  $f = Join-Path $env:TEMP ("metr-full-{0}.sql" -f [guid]::NewGuid())
  Set-Content -Path $f -Value $sql -Encoding ascii
  $out = & $psql -h 127.0.0.1 -U postgres -d metr -v ON_ERROR_STOP=1 -tA -f $f 2>&1
  Remove-Item $f -ErrorAction SilentlyContinue
  return ($out | Out-String).Trim()
}

Write-Host '======== 1. HEALTH ========'
try { Assert-Ok 'user health' ((Read-Json (Invoke-WebRequest http://localhost:3000/health -UseBasicParsing)).status -eq 'ok') } catch { Assert-Ok 'user health' $false $_.Exception.Message }
try { Assert-Ok 'content health' ((Read-Json (Invoke-WebRequest http://localhost:3001/health -UseBasicParsing)).status -eq 'ok') } catch { Assert-Ok 'content health' $false $_.Exception.Message }

Write-Host '======== 2. AUTH isActive ========'
$unknown = '+9665' + (Get-Random -Minimum 10000000 -Maximum 99999999)
try {
  Invoke-WebRequest http://localhost:3000/auth/login -Method POST -ContentType 'application/json' -Body (@{ phone = $unknown } | ConvertTo-Json) -UseBasicParsing | Out-Null
  Assert-Ok 'unknown phone 404' $false
} catch {
  $b = $_.ErrorDetails.Message | ConvertFrom-Json
  Assert-Ok 'unknown phone 404' ($b.error -eq 'PHONE_NOT_REGISTERED') $b.error
}

$phone = '+9665' + (Get-Random -Minimum 10000000 -Maximum 99999999)
$signup = Read-Json (Invoke-WebRequest http://localhost:3000/auth/signup -Method POST -ContentType 'application/json' -Body (@{ phone = $phone; acceptedTerms = $true } | ConvertTo-Json) -UseBasicParsing)
$code = Capture-Otp $phone
Assert-Ok 'signup otp' ([bool]$code) $code
$auth = Read-Json (Invoke-WebRequest http://localhost:3000/auth/otp/verify -Method POST -ContentType 'application/json' -Body (@{ sessionId = $signup.sessionId; code = $code } | ConvertTo-Json) -UseBasicParsing)
$token = $auth.accessToken
$userId = $auth.user.id
$hdr = @{ Authorization = "Bearer $token" }
Assert-Ok 'verify isActive true' ($auth.isActive -eq $true)

$loginA = Read-Json (Invoke-WebRequest http://localhost:3000/auth/login -Method POST -ContentType 'application/json' -Body (@{ phone = $phone } | ConvertTo-Json) -UseBasicParsing)
Assert-Ok 'login active' ($loginA.isActive -eq $true -and [bool]$loginA.sessionId)

$del = Read-Json (Invoke-WebRequest http://localhost:3000/auth/account -Method DELETE -Headers $hdr -UseBasicParsing)
Assert-Ok 'soft delete' ($del.status -eq 'INACTIVE')
$loginI = Read-Json (Invoke-WebRequest http://localhost:3000/auth/login -Method POST -ContentType 'application/json' -Body (@{ phone = $phone } | ConvertTo-Json) -UseBasicParsing)
Assert-Ok 'login inactive recoverable' ($loginI.isActive -eq $false -and $loginI.recoverable -eq $true)

$admin = @{ 'x-admin-key' = 'metr-dev-admin-key' }
$rest = Read-Json (Invoke-WebRequest "http://localhost:3000/admin/users/$userId/restore" -Method POST -Headers $admin -ContentType 'application/json' -Body '{}' -UseBasicParsing)
Assert-Ok 'admin restore' ($rest.status -eq 'ACTIVE')
# re-login after restore (token bumped)
$login2 = Read-Json (Invoke-WebRequest http://localhost:3000/auth/login -Method POST -ContentType 'application/json' -Body (@{ phone = $phone } | ConvertTo-Json) -UseBasicParsing)
Assert-Ok 'login after restore' ($login2.isActive -eq $true)
$code2 = Capture-Otp $phone
Assert-Ok 'restore login otp' ([bool]$code2) $code2
if (-not $code2 -or -not $login2.sessionId) {
  Write-Host 'ABORT: cannot continue without auth token after restore'
  Write-Host "SUMMARY fails=$fails"
  exit 1
}
$auth2 = Read-Json (Invoke-WebRequest http://localhost:3000/auth/otp/verify -Method POST -ContentType 'application/json' -Body (@{ sessionId = $login2.sessionId; code = $code2 } | ConvertTo-Json) -UseBasicParsing)
Assert-Ok 'restore verify token' ([bool]$auth2.accessToken)
if (-not $auth2.accessToken) {
  Write-Host 'ABORT: otp verify after restore failed'
  Write-Host "SUMMARY fails=$fails"
  exit 1
}
$hdr = @{ Authorization = "Bearer $($auth2.accessToken)" }
$userId = $auth2.user.id

Write-Host '======== 3. PUBLISH POST FOR ENGAGEMENT ========'
$null = Invoke-Sql ("UPDATE users SET `"isAdvertiser`" = true WHERE id = '" + $userId + "';")
$cityId = Invoke-Sql "SELECT id FROM cities WHERE code = 'RIYADH' LIMIT 1;"
Assert-Ok 'city' ([bool]$cityId) $cityId
$created = Read-Json (Invoke-WebRequest http://localhost:3001/posts -Method POST -Headers $hdr -UseBasicParsing)
$postId = $created.id
Assert-Ok 'draft' ([bool]$postId) $postId
if (-not $postId) {
  Write-Host 'ABORT: draft create failed'
  Write-Host "SUMMARY fails=$fails"
  exit 1
}
$patch = @{
  goal = 'REACH'; hasLicense = $true; licenseNumber = '512345356'; licenseIdType = 'NATIONAL_ID'
  propertyType = 'villa'; adType = 'sale'; cityId = $cityId; street = 'King Fahd Rd'; district = 'Al-Worood'
  areaSqm = 320; price = 1500000; propertyUse = 'residential'
  description = 'Full local smoke villa garden Riyadh detail payload'
} | ConvertTo-Json
$null = Invoke-WebRequest "http://localhost:3001/posts/$postId" -Method PATCH -Headers $hdr -ContentType 'application/json' -Body $patch -UseBasicParsing
$null = Invoke-WebRequest "http://localhost:3001/posts/$postId/license/validate" -Method POST -Headers $hdr -ContentType 'application/json' -Body (@{ licenseNumber = '512345356'; licenseIdType = 'NATIONAL_ID' } | ConvertTo-Json) -UseBasicParsing
$mediaId = Invoke-Sql @"
INSERT INTO post_media (id, "postId", kind, path, "originalName", "sizeBytes", "sortOrder")
VALUES (gen_random_uuid(), '$postId', 'IMAGE', 'smoke/full.jpg', 'full.jpg', 1000, 0)
RETURNING id;
"@
$null = Invoke-Sql ("UPDATE posts SET `"coverMediaId`" = '" + $mediaId + "', `"licenseStatus`" = 'VALID' WHERE id = '" + $postId + "';")
$pub = Read-Json (Invoke-WebRequest "http://localhost:3001/posts/$postId/publish" -Method POST -Headers $hdr -UseBasicParsing)
Assert-Ok 'publish' ($pub.status -eq 'PUBLISHED') $pub.status
$videoId = $postId
if (-not $videoId -or $pub.status -ne 'PUBLISHED') {
  Write-Host 'ABORT: publish failed — skipping engagement cases'
  Write-Host "SUMMARY fails=$fails"
  exit 1
}

Write-Host '======== 4. SEARCH ROUTING + PAYLOAD ========'
try {
  $empty = Read-Json (Invoke-WebRequest 'http://localhost:3001/search?q=' -UseBasicParsing)
  Assert-Ok 'search empty' ($empty.totalVideos -eq 0)
} catch { Assert-Ok 'search empty' $false $_.Exception.Message }
try {
  $byCity = Read-Json (Invoke-WebRequest "http://localhost:3001/search/videos?purpose=BUY&cityId=$cityId&type=villa" -UseBasicParsing)
  $hit = @($byCity.items) | Where-Object { $_.videoId -eq $videoId } | Select-Object -First 1
  Assert-Ok 'keyed city feed' ([bool]$hit) ("total=$($byCity.total)")
  Assert-Ok 'feed has likeCount field' ($null -ne $hit.likeCount)
  Assert-Ok 'feed has commentCount field' ($null -ne $hit.commentCount)
} catch { Assert-Ok 'keyed city feed' $false $_.Exception.Message }
try {
  $detail = Read-Json (Invoke-WebRequest "http://localhost:3001/search/videos/$videoId" -UseBasicParsing)
  Assert-Ok 'detail payload' ([bool]$detail.description -and $null -ne $detail.media -and $null -ne $detail.price)
  Assert-Ok 'detail engagement counts' ($null -ne $detail.likeCount -and $null -ne $detail.commentCount)
} catch { Assert-Ok 'detail payload' $false $_.Exception.Message }
try {
  $uni = Read-Json (Invoke-WebRequest 'http://localhost:3001/search?q=Riyadh' -UseBasicParsing)
  Assert-Ok 'unified city' ($uni.totalVideos -ge 1)
} catch { Assert-Ok 'unified city' $false $_.Exception.Message }
try {
  $ft = Read-Json (Invoke-WebRequest 'http://localhost:3001/search?q=garden' -UseBasicParsing)
  Assert-Ok 'free-text' ($ft.totalVideos -ge 1) ("total=$($ft.totalVideos)")
} catch { Assert-Ok 'free-text' $false $_.Exception.Message }

Write-Host '======== 5. COMMENTS + REPLIES + REACTIONS ========'
try {
  Invoke-WebRequest "http://localhost:3001/videos/$videoId/comments" -Method POST -ContentType 'application/json' -Body (@{ body = 'guest' } | ConvertTo-Json) -UseBasicParsing | Out-Null
  Assert-Ok 'guest comment blocked' $false
} catch { Assert-Ok 'guest comment blocked' ([int]$_.Exception.Response.StatusCode -eq 401) }
try {
  Invoke-WebRequest "http://localhost:3001/videos/$videoId/comments" -Method POST -Headers $hdr -ContentType 'application/json' -Body (@{ body = '  ' } | ConvertTo-Json) -UseBasicParsing | Out-Null
  Assert-Ok 'empty comment blocked' $false
} catch {
  $b = $_.ErrorDetails.Message | ConvertFrom-Json
  Assert-Ok 'empty comment blocked' ($b.error -eq 'COMMENT_EMPTY') $b.error
}
$c1 = Read-Json (Invoke-WebRequest "http://localhost:3001/videos/$videoId/comments" -Method POST -Headers $hdr -ContentType 'application/json' -Body (@{ body = 'Full smoke comment on villa' } | ConvertTo-Json) -UseBasicParsing)
Assert-Ok 'create comment' ([bool]$c1.id) $c1.id
$reply = Read-Json (Invoke-WebRequest "http://localhost:3001/videos/$videoId/comments" -Method POST -Headers $hdr -ContentType 'application/json' -Body (@{ body = 'Full smoke reply'; parentId = $c1.id } | ConvertTo-Json) -UseBasicParsing)
Assert-Ok 'create reply' ($reply.parentId -eq $c1.id)
try {
  Invoke-WebRequest "http://localhost:3001/videos/$videoId/comments" -Method POST -Headers $hdr -ContentType 'application/json' -Body (@{ body = 'too deep'; parentId = $reply.id } | ConvertTo-Json) -UseBasicParsing | Out-Null
  Assert-Ok 'nested reply blocked' $false
} catch {
  $b = $_.ErrorDetails.Message | ConvertFrom-Json
  Assert-Ok 'nested reply blocked' ($b.error -eq 'COMMENT_REPLY_DEPTH') $b.error
}
$react = Read-Json (Invoke-WebRequest "http://localhost:3001/videos/$videoId/comments/$($c1.id)/reactions" -Method PUT -Headers $hdr -ContentType 'application/json' -Body (@{ type = 'LOVE' } | ConvertTo-Json) -UseBasicParsing)
Assert-Ok 'comment reaction' ($react.myReaction -eq 'LOVE')
$listC = Read-Json (Invoke-WebRequest "http://localhost:3001/videos/$videoId/comments" -Headers $hdr -UseBasicParsing)
$item = @($listC.items) | Where-Object { $_.id -eq $c1.id } | Select-Object -First 1
Assert-Ok 'list has reply' (@($item.replies).Count -ge 1)

Write-Host '======== 6. LIKES ========'
$like0 = Read-Json (Invoke-WebRequest "http://localhost:3001/videos/$videoId/likes" -UseBasicParsing)
Assert-Ok 'guest like status' ($like0.liked -eq $false)
try {
  Invoke-WebRequest "http://localhost:3001/videos/$videoId/likes" -Method POST -UseBasicParsing | Out-Null
  Assert-Ok 'guest like blocked' $false
} catch { Assert-Ok 'guest like blocked' ([int]$_.Exception.Response.StatusCode -eq 401) }
$like1 = Read-Json (Invoke-WebRequest "http://localhost:3001/videos/$videoId/likes" -Method POST -Headers $hdr -UseBasicParsing)
Assert-Ok 'like' ($like1.liked -eq $true -and $like1.likeCount -ge 1) ("count=$($like1.likeCount)")
$like2 = Read-Json (Invoke-WebRequest "http://localhost:3001/videos/$videoId/likes" -Method POST -Headers $hdr -UseBasicParsing)
Assert-Ok 'like idempotent' ($like2.likeCount -eq $like1.likeCount)
$mine = Read-Json (Invoke-WebRequest 'http://localhost:3001/videos/liked' -Headers $hdr -UseBasicParsing)
Assert-Ok 'liked list' ($mine.total -ge 1)
$unlike = Read-Json (Invoke-WebRequest "http://localhost:3001/videos/$videoId/likes" -Method DELETE -Headers $hdr -UseBasicParsing)
Assert-Ok 'unlike' ($unlike.liked -eq $false)
$tog = Read-Json (Invoke-WebRequest "http://localhost:3001/videos/$videoId/likes/toggle" -Method PUT -Headers $hdr -UseBasicParsing)
Assert-Ok 'toggle like on' ($tog.liked -eq $true)

Write-Host '======== 7. REPORTS ========'
$cats = Read-Json (Invoke-WebRequest http://localhost:3001/videos/report-categories -UseBasicParsing)
Assert-Ok 'report categories' (@($cats.categories).Count -eq 4)
try {
  Invoke-WebRequest "http://localhost:3001/videos/$videoId/reports" -Method POST -Headers $hdr -ContentType 'application/json' -Body (@{ category = 'OTHER' } | ConvertTo-Json) -UseBasicParsing | Out-Null
  Assert-Ok 'OTHER needs message' $false
} catch {
  $b = $_.ErrorDetails.Message | ConvertFrom-Json
  Assert-Ok 'OTHER needs message' ($b.error -eq 'REPORT_OTHER_DETAILS_REQUIRED') $b.error
}
$rep = Read-Json (Invoke-WebRequest "http://localhost:3001/videos/$videoId/reports" -Method POST -Headers $hdr -ContentType 'application/json' -Body (@{ category = 'INAPPROPRIATE' } | ConvertTo-Json) -UseBasicParsing)
Assert-Ok 'create report' ($rep.ok -eq $true) $rep.message.en
try {
  Invoke-WebRequest "http://localhost:3001/videos/$videoId/reports" -Method POST -Headers $hdr -ContentType 'application/json' -Body (@{ category = 'FRAUD_SCAM' } | ConvertTo-Json) -UseBasicParsing | Out-Null
  Assert-Ok 'duplicate report blocked' $false
} catch {
  $b = $_.ErrorDetails.Message | ConvertFrom-Json
  Assert-Ok 'duplicate report blocked' ($b.error -eq 'REPORT_ALREADY_EXISTS') $b.error
}
$queue = Read-Json (Invoke-WebRequest http://localhost:3001/admin/video-reports -Headers $admin -UseBasicParsing)
Assert-Ok 'admin report queue' ($queue.total -ge 1) ("total=$($queue.total)")

Write-Host '======== 8. PUBLIC ROUTES ========'
foreach ($path in @('/about','/help','/version','/languages','/contact/types')) {
  try {
    $r = Invoke-WebRequest "http://localhost:3001$path" -UseBasicParsing
    Assert-Ok "GET $path" ($r.StatusCode -eq 200)
  } catch { Assert-Ok "GET $path" $false $_.Exception.Message }
}

Write-Host '======== 9. SOFT-HIDE POST FROM SEARCH ========'
$deact = Read-Json (Invoke-WebRequest "http://localhost:3001/admin/posts/advertisers/$userId/deactivate" -Method POST -Headers $admin -UseBasicParsing)
Assert-Ok 'deactivate posts' ($deact.ok -eq $true)
try {
  Invoke-WebRequest "http://localhost:3001/search/videos/$videoId" -UseBasicParsing | Out-Null
  Assert-Ok 'inactive detail 404' $false
} catch { Assert-Ok 'inactive detail 404' ([int]$_.Exception.Response.StatusCode -eq 404) }

Write-Host ''
Write-Host "SUMMARY fails=$fails"
Write-Host 'NOTE Scylla CONTACT_POINTS empty locally → engagement sync no-ops; Postgres canonical OK'
if ($fails -gt 0) { exit 1 }
Write-Host 'FULL_LOCAL_SMOKE_PASS'
exit 0
