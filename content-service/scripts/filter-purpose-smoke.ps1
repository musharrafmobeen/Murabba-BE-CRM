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
  $f = Join-Path $env:TEMP ("metr-filter-{0}.sql" -f [guid]::NewGuid())
  Set-Content -Path $f -Value $sql -Encoding ascii
  $out = & $psql -h 127.0.0.1 -U postgres -d metr -v ON_ERROR_STOP=1 -tA -f $f 2>&1
  Remove-Item $f -ErrorAction SilentlyContinue
  return ($out | Out-String).Trim()
}

Write-Host '======== FILTER CATALOG ========'
$meta = Read-Json (Invoke-WebRequest 'http://localhost:3001/timeline/filters' -UseBasicParsing)
Assert-Ok 'catalog has RENT/BUY' ((@($meta.purposes | ForEach-Object { $_.value }) -join ',') -eq 'RENT,BUY')
Assert-Ok 'catalog has property types' (@($meta.propertyTypes).Count -ge 4)

Write-Host '======== VALIDATION ========'
try {
  Invoke-WebRequest 'http://localhost:3001/timeline?type=villa' -UseBasicParsing | Out-Null
  Assert-Ok 'purpose required with type' $false 'expected 400'
} catch {
  $body = $_.ErrorDetails.Message | ConvertFrom-Json
  Assert-Ok 'purpose required with type' ($body.error -eq 'FILTER_PURPOSE_REQUIRED') ("error=$($body.error)")
}

try {
  Invoke-WebRequest 'http://localhost:3001/timeline?purpose=lease' -UseBasicParsing | Out-Null
  Assert-Ok 'invalid purpose blocked' $false 'expected 400'
} catch {
  $body = $_.ErrorDetails.Message | ConvertFrom-Json
  Assert-Ok 'invalid purpose blocked' ($body.error -eq 'FILTER_PURPOSE_INVALID') ("error=$($body.error)")
}

try {
  Invoke-WebRequest 'http://localhost:3001/timeline?purpose=RENT&minPrice=9000&maxPrice=100' -UseBasicParsing | Out-Null
  Assert-Ok 'invalid price range blocked' $false 'expected 400'
} catch {
  $body = $_.ErrorDetails.Message | ConvertFrom-Json
  Assert-Ok 'invalid price range blocked' ($body.error -eq 'FILTER_PRICE_INVALID') ("error=$($body.error)")
}

Write-Host '======== AUTH + PUBLISH RENT + BUY ========'
$phone = '+9665' + (Get-Random -Minimum 10000000 -Maximum 99999999)
$signup = Read-Json (Invoke-WebRequest http://localhost:3000/auth/signup -Method POST -ContentType 'application/json' -Body (@{ phone = $phone; acceptedTerms = $true } | ConvertTo-Json) -UseBasicParsing)
$code = Capture-Otp $phone
$auth = Read-Json (Invoke-WebRequest http://localhost:3000/auth/otp/verify -Method POST -ContentType 'application/json' -Body (@{ sessionId = $signup.sessionId; code = $code } | ConvertTo-Json) -UseBasicParsing)
$hdr = @{ Authorization = "Bearer $($auth.accessToken)" }
$userId = $auth.user.id
$null = Invoke-Sql ("UPDATE users SET `"isAdvertiser`" = true WHERE id = '" + $userId + "';")
$cityId = Invoke-Sql "SELECT id FROM cities WHERE code = 'RIYADH' LIMIT 1;"

function Publish-Post([string]$adType, [string]$propertyType, [string]$price, [string]$desc) {
  $created = Read-Json (Invoke-WebRequest http://localhost:3001/posts -Method POST -Headers $hdr -UseBasicParsing)
  $postId = $created.id
  $patch = @{
    goal = 'REACH'; hasLicense = $true; licenseNumber = '512345356'; licenseIdType = 'NATIONAL_ID'
    propertyType = $propertyType; adType = $adType; cityId = $cityId; street = 'King Fahd Rd'; district = 'Al-Worood'
    areaSqm = 200; price = [int]$price; propertyUse = 'residential'
    description = $desc
  } | ConvertTo-Json
  $null = Invoke-WebRequest "http://localhost:3001/posts/$postId" -Method PATCH -Headers $hdr -ContentType 'application/json' -Body $patch -UseBasicParsing
  $null = Invoke-WebRequest "http://localhost:3001/posts/$postId/license/validate" -Method POST -Headers $hdr -ContentType 'application/json' -Body (@{ licenseNumber = '512345356'; licenseIdType = 'NATIONAL_ID' } | ConvertTo-Json) -UseBasicParsing
  $mediaId = Invoke-Sql @"
INSERT INTO post_media (id, "postId", kind, path, "originalName", "sizeBytes", "sortOrder")
VALUES (gen_random_uuid(), '$postId', 'IMAGE', 'smoke/filter.jpg', 'filter.jpg', 1000, 0)
RETURNING id;
"@
  $null = Invoke-Sql ("UPDATE posts SET `"coverMediaId`" = '" + $mediaId + "', `"licenseStatus`" = 'VALID' WHERE id = '" + $postId + "';")
  $pub = Read-Json (Invoke-WebRequest "http://localhost:3001/posts/$postId/publish" -Method POST -Headers $hdr -UseBasicParsing)
  Assert-Ok "publish $adType $propertyType" ($pub.status -eq 'PUBLISHED') ("id=$postId")
  return $postId
}

$rentId = Publish-Post 'rent' 'apartment' '2500' 'Filter smoke rent apartment Riyadh'
$buyId  = Publish-Post 'sale' 'villa' '1800000' 'Filter smoke buy villa Riyadh'

Write-Host '======== TIMELINE PURPOSE FILTERS ========'
$rentFeed = Read-Json (Invoke-WebRequest "http://localhost:3001/timeline?purpose=RENT&type=apartment&cityId=$cityId&minPrice=1000&maxPrice=5000" -UseBasicParsing)
$hitRent = @($rentFeed.items) | Where-Object { $_.videoId -eq $rentId } | Select-Object -First 1
$hitBuyInRent = @($rentFeed.items) | Where-Object { $_.videoId -eq $buyId } | Select-Object -First 1
Assert-Ok 'RENT feed includes rent post' ([bool]$hitRent) ("items=$($rentFeed.items.Count)")
Assert-Ok 'RENT feed excludes buy post' (-not $hitBuyInRent)
Assert-Ok 'RENT feed echoes purpose' ($rentFeed.filters.purpose -eq 'RENT')
Assert-Ok 'RENT item purpose field' ($hitRent.purpose -eq 'RENT')

$buyFeed = Read-Json (Invoke-WebRequest "http://localhost:3001/timeline?purpose=BUY&type=villa&cityId=$cityId" -UseBasicParsing)
$hitBuy = @($buyFeed.items) | Where-Object { $_.videoId -eq $buyId } | Select-Object -First 1
$hitRentInBuy = @($buyFeed.items) | Where-Object { $_.videoId -eq $rentId } | Select-Object -First 1
Assert-Ok 'BUY feed includes buy post' ([bool]$hitBuy) ("items=$($buyFeed.items.Count)")
Assert-Ok 'BUY feed excludes rent post' (-not $hitRentInBuy)

$empty = Read-Json (Invoke-WebRequest "http://localhost:3001/timeline?purpose=RENT&type=land&cityId=$cityId" -UseBasicParsing)
Assert-Ok 'empty filter state' ($empty.items.Count -eq 0 -and $null -ne $empty.empty) ("empty=$($empty.empty.en)")

$clear = Read-Json (Invoke-WebRequest 'http://localhost:3001/timeline' -UseBasicParsing)
Assert-Ok 'unfiltered feed works' ($null -eq $clear.filters.purpose -or $clear.filters.purpose -eq $null)

Write-Host '======== SEARCH PURPOSE FILTERS ========'
try {
  Invoke-WebRequest "http://localhost:3001/search/videos?type=villa&cityId=$cityId" -UseBasicParsing | Out-Null
  Assert-Ok 'search purpose required' $false 'expected 400'
} catch {
  $body = $_.ErrorDetails.Message | ConvertFrom-Json
  Assert-Ok 'search purpose required' ($body.error -eq 'FILTER_PURPOSE_REQUIRED') ("error=$($body.error)")
}

$searchBuy = Read-Json (Invoke-WebRequest "http://localhost:3001/search/videos?purpose=BUY&type=villa&cityId=$cityId&minPrice=1000000&maxPrice=2000000" -UseBasicParsing)
$hitSearchBuy = @($searchBuy.items) | Where-Object { $_.videoId -eq $buyId } | Select-Object -First 1
Assert-Ok 'search BUY finds villa' ([bool]$hitSearchBuy) ("total=$($searchBuy.total)")

$searchRent = Read-Json (Invoke-WebRequest "http://localhost:3001/search/videos?purpose=RENT&type=apartment&cityId=$cityId" -UseBasicParsing)
$hitSearchRent = @($searchRent.items) | Where-Object { $_.videoId -eq $rentId } | Select-Object -First 1
Assert-Ok 'search RENT finds apartment' ([bool]$hitSearchRent) ("total=$($searchRent.total)")

Write-Host ''
if ($fails -eq 0) { Write-Host 'ALL FILTER SMOKE CHECKS PASSED'; exit 0 }
Write-Host "FILTER SMOKE FAILURES: $fails"; exit 1
