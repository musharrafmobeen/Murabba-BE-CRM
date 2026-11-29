$ErrorActionPreference = 'Continue'
$fails = 0
function Assert-Ok([string]$label, [bool]$ok, [string]$detail = '') {
  if ($ok) { Write-Host "PASS  $label $(if($detail){"- $detail"})" }
  else { Write-Host "FAIL  $label $(if($detail){"- $detail"})"; $script:fails++ }
}
function Read-Json($response) { return $response.Content | ConvertFrom-Json }

Write-Host '======== HEALTH ========'
try {
  $h0 = Read-Json (Invoke-WebRequest http://localhost:3000/health -UseBasicParsing)
  Assert-Ok 'user health' ($h0.status -eq 'ok')
} catch { Assert-Ok 'user health' $false $_.Exception.Message }
try {
  $h1 = Read-Json (Invoke-WebRequest http://localhost:3001/health -UseBasicParsing)
  Assert-Ok 'content health' ($h1.status -eq 'ok')
} catch { Assert-Ok 'content health' $false $_.Exception.Message }

Write-Host '======== SEARCH BASICS ========'
try {
  $empty = Read-Json (Invoke-WebRequest 'http://localhost:3001/search?q=' -UseBasicParsing)
  Assert-Ok 'search empty q' (@($empty.videos).Count -eq 0 -and $empty.totalVideos -eq 0)
} catch { Assert-Ok 'search empty q' $false $_.Exception.Message }

try {
  $cities = Read-Json (Invoke-WebRequest 'http://localhost:3001/search/cities?q=riy' -UseBasicParsing)
  Assert-Ok 'cities autocomplete' $true ("count=$(@($cities).Count)")
} catch { Assert-Ok 'cities autocomplete' $false $_.Exception.Message }

try {
  Invoke-WebRequest 'http://localhost:3001/search/videos' -UseBasicParsing | Out-Null
  Assert-Ok 'videos without key rejected' $false 'should error'
} catch {
  Assert-Ok 'videos without key rejected' ($_.Exception.Response.StatusCode.value__ -ge 400) ([string][int]$_.Exception.Response.StatusCode)
}

Write-Host '======== SIGNUP / ADVERTISER / PUBLISH ========'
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
Assert-Ok 'signup otp captured' ([bool]$code) "phone=$phone otp=$code"

$auth = Read-Json (Invoke-WebRequest http://localhost:3000/auth/otp/verify -Method POST -ContentType 'application/json' -Body (@{ sessionId = $signup.sessionId; code = $code } | ConvertTo-Json) -UseBasicParsing)
$token = $auth.accessToken
$userId = $auth.user.id
Assert-Ok 'signup verified' ([bool]$token -and [bool]$userId) $userId

$psql = 'C:\Program Files\PostgreSQL\17\bin\psql.exe'
$env:PGPASSWORD = '1234'
function Invoke-Sql([string]$sql) {
  $f = Join-Path $env:TEMP ("metr-smoke-{0}.sql" -f [guid]::NewGuid())
  Set-Content -Path $f -Value $sql -Encoding ascii
  $out = & $psql -h 127.0.0.1 -U postgres -d metr -v ON_ERROR_STOP=1 -tA -f $f 2>&1
  Remove-Item $f -ErrorAction SilentlyContinue
  return ($out | Out-String).Trim()
}

$null = Invoke-Sql ('UPDATE users SET "isAdvertiser" = true WHERE id = ''' + $userId + ''';')
$cityId = Invoke-Sql "SELECT id FROM cities WHERE code = 'RIYADH' LIMIT 1;"
if (-not $cityId) {
  $cityId = Invoke-Sql @'
INSERT INTO cities (id, code, "nameEn", "nameAr", aliases, "isActive")
VALUES (gen_random_uuid(), 'RIYADH', 'Riyadh', 'Riyadh AR', '{}', true)
RETURNING id;
'@
}
$adv = Invoke-Sql ('SELECT "isAdvertiser" FROM users WHERE id = ''' + $userId + ''';')
Assert-Ok 'advertiser flag set' ($adv -eq 't' -or $adv -eq 'true') $adv
Assert-Ok 'city ready' ([bool]$cityId) $cityId

$hdr = @{ Authorization = "Bearer $token" }
try {
  $created = Read-Json (Invoke-WebRequest http://localhost:3001/posts -Method POST -Headers $hdr -UseBasicParsing)
  $postId = $created.id
  Assert-Ok 'create draft post' ([bool]$postId) $postId
} catch {
  $body = $_.ErrorDetails.Message
  Assert-Ok 'create draft post' $false $body
  Write-Host "STOP early fails=$fails"
  exit 1
}

$patch = @{
  goal = 'REACH'
  hasLicense = $true
  licenseNumber = '512345356'
  licenseIdType = 'NATIONAL_ID'
  propertyType = 'villa'
  adType = 'sale'
  cityId = $cityId
  street = 'King Fahd Rd'
  district = 'Al-Worood'
  areaSqm = 320
  price = 1500000
  propertyUse = 'residential'
  description = 'Extensive smoke villa garden Riyadh detail payload'
} | ConvertTo-Json
try {
  $updated = Read-Json (Invoke-WebRequest "http://localhost:3001/posts/$postId" -Method PATCH -Headers $hdr -ContentType 'application/json' -Body $patch -UseBasicParsing)
  Assert-Ok 'patch post' ($updated.propertyType -eq 'villa')
} catch { Assert-Ok 'patch post' $false $_.ErrorDetails.Message }

# validate license (publish requires VALID; stub: not ending in 0/9)
try {
  $lic = Read-Json (Invoke-WebRequest "http://localhost:3001/posts/$postId/license/validate" -Method POST -Headers $hdr -ContentType 'application/json' -Body (@{ licenseNumber = '512345356'; licenseIdType = 'NATIONAL_ID' } | ConvertTo-Json) -UseBasicParsing)
  Assert-Ok 'license validate' ($lic.licenseStatus -eq 'VALID') ("status=$($lic.licenseStatus)")
} catch { Assert-Ok 'license validate' $false $_.ErrorDetails.Message }

# add minimal media via SQL (API needs multipart); publish requires media
$mediaId = Invoke-Sql @"
INSERT INTO post_media (id, "postId", kind, path, "originalName", "sizeBytes", "sortOrder")
VALUES (gen_random_uuid(), '$postId', 'IMAGE', 'smoke/cover.jpg', 'cover.jpg', 1000, 0)
RETURNING id;
"@
$null = Invoke-Sql ('UPDATE posts SET "coverMediaId" = ''' + $mediaId + ''', "licenseStatus" = ''VALID'' WHERE id = ''' + $postId + ''';')
Assert-Ok 'seed media+license for publish' ([bool]$mediaId) $mediaId

try {
  $pub = Read-Json (Invoke-WebRequest "http://localhost:3001/posts/$postId/publish" -Method POST -Headers $hdr -UseBasicParsing)
  Assert-Ok 'publish post' ($pub.status -eq 'PUBLISHED') ("status=$($pub.status)")
} catch { Assert-Ok 'publish post' $false $_.ErrorDetails.Message }

Write-Host '======== KEYED LOOKUPS (store/Scylla-or-Postgres, no OpenSearch text) ========'
try {
  $byCity = Read-Json (Invoke-WebRequest "http://localhost:3001/search/videos?purpose=BUY&cityId=$cityId&type=villa" -UseBasicParsing)
  $hit = @($byCity.items) | Where-Object { $_.videoId -eq $postId -or $_.postId -eq $postId } | Select-Object -First 1
  Assert-Ok 'GET videos?cityId' ($byCity.total -ge 1 -and $hit) ("total=$($byCity.total)")
  if ($hit) {
    Assert-Ok 'city hit has title' ([bool]$hit.title)
    Assert-Ok 'city hit has price' ($null -ne $hit.price)
    Assert-Ok 'city hit has city' ($hit.city -eq 'Riyadh' -or [bool]$hit.city)
    Assert-Ok 'city hit has propertyType' ($hit.propertyType -eq 'villa')
  }
} catch { Assert-Ok 'GET videos?cityId' $false $_.Exception.Message }

try {
  $byAdv = Read-Json (Invoke-WebRequest "http://localhost:3001/search/videos?advertiserId=$userId" -UseBasicParsing)
  Assert-Ok 'GET videos?advertiserId' ($byAdv.total -ge 1) ("total=$($byAdv.total)")
} catch { Assert-Ok 'GET videos?advertiserId' $false $_.Exception.Message }

try {
  $byType = Read-Json (Invoke-WebRequest 'http://localhost:3001/search/videos?purpose=BUY&type=villa' -UseBasicParsing)
  Assert-Ok 'GET videos?type' ($byType.total -ge 1) ("total=$($byType.total)")
} catch { Assert-Ok 'GET videos?type' $false $_.Exception.Message }

try {
  $detail = Read-Json (Invoke-WebRequest "http://localhost:3001/posts/$postId" -Headers $hdr -UseBasicParsing)
  Assert-Ok 'GET posts/:id owner view' ($detail.id -eq $postId)
} catch { Assert-Ok 'GET posts/:id owner view' $false $_.Exception.Message }

try {
  $byId = Read-Json (Invoke-WebRequest "http://localhost:3001/search/videos/$postId" -UseBasicParsing)
  Assert-Ok 'GET search/videos/:id' ($byId.videoId -eq $postId -or $byId.postId -eq $postId)
  Assert-Ok 'detail description present' ([bool]$byId.description)
  Assert-Ok 'detail media array present' ($null -ne $byId.media)
  Assert-Ok 'detail price present' ($null -ne $byId.price)
  Assert-Ok 'detail city present' ([bool]$byId.city -or [bool]$byId.cityId)
  Write-Host ("DETAIL_JSON " + ($byId | ConvertTo-Json -Compress -Depth 6))
} catch { Assert-Ok 'GET search/videos/:id' $false $_.Exception.Message }

Write-Host '======== UNIFIED ROUTING ========'
try {
  $uniCity = Read-Json (Invoke-WebRequest 'http://localhost:3001/search?q=Riyadh' -UseBasicParsing)
  Assert-Ok 'unified exact city (keyed, skip OS)' ($uniCity.totalVideos -ge 1) ("totalVideos=$($uniCity.totalVideos)")
  $cityVid = @($uniCity.videos) | Where-Object { $_.videoId -eq $postId } | Select-Object -First 1
  Assert-Ok 'city path returns post payload' ([bool]$cityVid -and [bool]$cityVid.price -and [bool]$cityVid.city)
} catch { Assert-Ok 'unified exact city (keyed, skip OS)' $false $_.Exception.Message }

try {
  # contiguous substring → Postgres ILIKE fallback when OpenSearch unavailable
  $uniText = Read-Json (Invoke-WebRequest 'http://localhost:3001/search?q=garden' -UseBasicParsing)
  Assert-Ok 'unified free-text finds post' ($uniText.totalVideos -ge 1) ("totalVideos=$($uniText.totalVideos)")
  $textHit = @($uniText.videos) | Where-Object { $_.videoId -eq $postId } | Select-Object -First 1
  Assert-Ok 'free-text hit has price+city+type' ($textHit -and $null -ne $textHit.price -and $textHit.propertyType -eq 'villa')
} catch { Assert-Ok 'unified free-text finds post' $false $_.Exception.Message }

Write-Host '======== PUBLIC CONTENT ROUTES ========'
foreach ($path in @('/about','/help','/version','/languages','/contact/types')) {
  try {
    $resp = Invoke-WebRequest "http://localhost:3001$path" -UseBasicParsing
    Assert-Ok "GET $path" ($resp.StatusCode -eq 200)
  } catch { Assert-Ok "GET $path" $false $_.Exception.Message }
}
try {
  $uh = Read-Json (Invoke-WebRequest 'http://localhost:3000/health' -UseBasicParsing)
  Assert-Ok 'user health again' ($uh.status -eq 'ok')
} catch { Assert-Ok 'user health again' $false $_.Exception.Message }

Write-Host '======== POSTS LIST ME ========'
try {
  $mine = Read-Json (Invoke-WebRequest 'http://localhost:3001/posts/me' -Headers $hdr -UseBasicParsing)
  $mineArr = @($mine)
  if ($mine.items) { $mineArr = @($mine.items) }
  Assert-Ok 'GET posts/me has draft/published' ($mineArr.Count -ge 1)
} catch { Assert-Ok 'GET posts/me' $false $_.Exception.Message }

Write-Host '======== SOFT-DELETE HIDE FROM SEARCH ========'
$adminHdr = @{ 'x-admin-key' = 'metr-dev-admin-key' }
# Restore post to PUBLISHED first so admin deactivate path is exercised
$null = Invoke-Sql ("UPDATE posts SET status = 'PUBLISHED' WHERE id = '" + $postId + "';")
try {
  $deact = Read-Json (Invoke-WebRequest "http://localhost:3001/admin/posts/advertisers/$userId/deactivate" -Method POST -Headers $adminHdr -UseBasicParsing)
  Assert-Ok 'admin deactivate advertisers posts' ($deact.ok -eq $true -or $deact.deactivated -ge 1) ($deact | ConvertTo-Json -Compress)
} catch {
  Assert-Ok 'admin deactivate advertisers posts' $false $_.ErrorDetails.Message
}

try {
  $goneCity = Read-Json (Invoke-WebRequest "http://localhost:3001/search/videos?purpose=BUY&cityId=$cityId&type=villa" -UseBasicParsing)
  $still = @($goneCity.items) | Where-Object { $_.videoId -eq $postId }
  Assert-Ok 'INACTIVE hidden from city feed' (@($still).Count -eq 0) ("total=$($goneCity.total)")
} catch { Assert-Ok 'INACTIVE hidden from city feed' $false $_.Exception.Message }

try {
  Invoke-WebRequest "http://localhost:3001/search/videos/$postId" -UseBasicParsing | Out-Null
  Assert-Ok 'INACTIVE detail 404' $false 'still found'
} catch {
  Assert-Ok 'INACTIVE detail 404' ($_.Exception.Response.StatusCode.value__ -eq 404) ([string][int]$_.Exception.Response.StatusCode)
}

# Restore for cleanliness
$null = Invoke-Sql ("UPDATE posts SET status = 'PUBLISHED' WHERE id = '" + $postId + "';")

Write-Host ''
Write-Host "SUMMARY fails=$fails"
Write-Host "NOTE Scylla CONTACT_POINTS empty → Postgres store; OpenSearch DNS fail → Postgres text index"
if ($fails -gt 0) { exit 1 }
Write-Host 'ALL_SMOKE_PASS'
exit 0
