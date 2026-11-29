$ErrorActionPreference = 'Continue'
$fails = 0
function Assert-Ok([string]$label, [bool]$ok, [string]$detail = '') {
  if ($ok) { Write-Host "PASS  $label $(if($detail){"- $detail"})" }
  else { Write-Host "FAIL  $label $(if($detail){"- $detail"})"; $script:fails++ }
}
function Read-Json($response) { return $response.Content | ConvertFrom-Json }
function Capture-Otp([string]$phone) {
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
  $f = Join-Path $env:TEMP ("metr-tags-{0}.sql" -f [guid]::NewGuid())
  Set-Content -Path $f -Value $sql -Encoding ascii
  $out = & $psql -h 127.0.0.1 -U postgres -d metr -v ON_ERROR_STOP=1 -tA -f $f 2>&1
  Remove-Item $f -ErrorAction SilentlyContinue
  return ($out | Out-String).Trim()
}

Write-Host '======== TAGS SUGGEST ========'
$sug = Read-Json (Invoke-WebRequest 'http://localhost:3001/search/tags?q=vil' -UseBasicParsing)
Assert-Ok 'tag suggest villa' (@($sug.items | Where-Object { $_.slug -eq 'villa' }).Count -ge 1) ("total=$($sug.total)")

Write-Host '======== AUTH + PUBLISH WITH TAGS ========'
$phone = '+9665' + (Get-Random -Minimum 10000000 -Maximum 99999999)
$signup = Read-Json (Invoke-WebRequest http://localhost:3000/auth/signup -Method POST -ContentType 'application/json' -Body (@{ phone = $phone; acceptedTerms = $true } | ConvertTo-Json) -UseBasicParsing)
$code = Capture-Otp $phone
$auth = Read-Json (Invoke-WebRequest http://localhost:3000/auth/otp/verify -Method POST -ContentType 'application/json' -Body (@{ sessionId = $signup.sessionId; code = $code } | ConvertTo-Json) -UseBasicParsing)
$hdr = @{ Authorization = "Bearer $($auth.accessToken)" }
$userId = $auth.user.id
$null = Invoke-Sql ("UPDATE users SET `"isAdvertiser`" = true WHERE id = '" + $userId + "';")
$cityId = Invoke-Sql "SELECT id FROM cities WHERE code = 'RIYADH' LIMIT 1;"
$created = Read-Json (Invoke-WebRequest http://localhost:3001/posts -Method POST -Headers $hdr -UseBasicParsing)
$postId = $created.id
$patch = @{
  goal = 'REACH'; hasLicense = $true; licenseNumber = '512345356'; licenseIdType = 'NATIONAL_ID'
  propertyType = 'villa'; adType = 'sale'; cityId = $cityId; street = 'King Fahd Rd'; district = 'Al-Worood'
  areaSqm = 320; price = 1500000; propertyUse = 'residential'
  description = 'Tags smoke villa garden pool Riyadh'
} | ConvertTo-Json
$null = Invoke-WebRequest "http://localhost:3001/posts/$postId" -Method PATCH -Headers $hdr -ContentType 'application/json' -Body $patch -UseBasicParsing
$null = Invoke-WebRequest "http://localhost:3001/posts/$postId/license/validate" -Method POST -Headers $hdr -ContentType 'application/json' -Body (@{ licenseNumber = '512345356'; licenseIdType = 'NATIONAL_ID' } | ConvertTo-Json) -UseBasicParsing
$tagged = Read-Json (Invoke-WebRequest "http://localhost:3001/posts/$postId/tags" -Method PATCH -Headers $hdr -ContentType 'application/json' -Body (@{ tags = @('Villa','Garden','Pool') } | ConvertTo-Json) -UseBasicParsing)
Assert-Ok 'set tags on draft' (@($tagged.tags).Count -eq 3) ("slugs=" + (($tagged.tags | ForEach-Object { $_.slug }) -join ','))
$mediaId = Invoke-Sql @"
INSERT INTO post_media (id, "postId", kind, path, "originalName", "sizeBytes", "sortOrder")
VALUES (gen_random_uuid(), '$postId', 'IMAGE', 'smoke/tags.jpg', 'tags.jpg', 1000, 0)
RETURNING id;
"@
$null = Invoke-Sql ("UPDATE posts SET `"coverMediaId`" = '" + $mediaId + "', `"licenseStatus`" = 'VALID' WHERE id = '" + $postId + "';")
$pub = Read-Json (Invoke-WebRequest "http://localhost:3001/posts/$postId/publish" -Method POST -Headers $hdr -UseBasicParsing)
Assert-Ok 'publish with tags' ($pub.status -eq 'PUBLISHED')

Write-Host '======== SEARCH BY TAGS ========'
$any = Read-Json (Invoke-WebRequest "http://localhost:3001/search/videos?tags=villa,garden&tagMode=ANY&sort=newest" -UseBasicParsing)
$hitAny = @($any.items) | Where-Object { $_.videoId -eq $postId } | Select-Object -First 1
Assert-Ok 'ANY tags finds post' ([bool]$hitAny) ("total=$($any.total)")
Assert-Ok 'response has chips' (@($any.tags).Count -ge 1)

$all = Read-Json (Invoke-WebRequest "http://localhost:3001/search/videos?tags=villa,garden,pool&tagMode=ALL" -UseBasicParsing)
$hitAll = @($all.items) | Where-Object { $_.videoId -eq $postId } | Select-Object -First 1
Assert-Ok 'ALL tags finds post' ([bool]$hitAll)

$miss = Read-Json (Invoke-WebRequest "http://localhost:3001/search/videos?tags=villa,sea-view&tagMode=ALL" -UseBasicParsing)
$hitMiss = @($miss.items) | Where-Object { $_.videoId -eq $postId } | Select-Object -First 1
Assert-Ok 'ALL missing tag excludes' (-not $hitMiss) ("total=$($miss.total)")

$priced = Read-Json (Invoke-WebRequest "http://localhost:3001/search/videos?purpose=BUY&tags=villa&minPrice=1000000&maxPrice=2000000&cityId=$cityId" -UseBasicParsing)
$hitPrice = @($priced.items) | Where-Object { $_.videoId -eq $postId } | Select-Object -First 1
Assert-Ok 'tags + city + price' ([bool]$hitPrice)

$liked = Read-Json (Invoke-WebRequest 'http://localhost:3001/search/videos?tags=villa&sort=liked' -UseBasicParsing)
Assert-Ok 'sort liked accepted' ($liked.sort -eq 'liked')

Write-Host ''
Write-Host "SUMMARY fails=$fails"
if ($fails -gt 0) { exit 1 }
Write-Host 'TAGS_SEARCH_SMOKE_PASS'
exit 0
