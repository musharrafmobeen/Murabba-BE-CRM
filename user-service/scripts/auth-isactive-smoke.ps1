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
  $f = Join-Path $env:TEMP ("metr-auth-smoke-{0}.sql" -f [guid]::NewGuid())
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

Write-Host '======== UNKNOWN PHONE ========'
$unknown = '+9665' + (Get-Random -Minimum 10000000 -Maximum 99999999)
try {
  Invoke-WebRequest http://localhost:3000/auth/login -Method POST -ContentType 'application/json' -Body (@{ phone = $unknown } | ConvertTo-Json) -UseBasicParsing | Out-Null
  Assert-Ok 'unknown login 404' $false 'should 404'
} catch {
  $body = $_.ErrorDetails.Message | ConvertFrom-Json
  Assert-Ok 'unknown login 404' ($_.Exception.Response.StatusCode.value__ -eq 404 -and $body.error -eq 'PHONE_NOT_REGISTERED') ($body.error)
}

Write-Host '======== SIGNUP + ACTIVE LOGIN ========'
$phone = '+9665' + (Get-Random -Minimum 10000000 -Maximum 99999999)
$signup = Read-Json (Invoke-WebRequest http://localhost:3000/auth/signup -Method POST -ContentType 'application/json' -Body (@{ phone = $phone; acceptedTerms = $true } | ConvertTo-Json) -UseBasicParsing)
Start-Sleep -Seconds 1
$code = $null
$termDir = 'C:\Users\pc\.cursor\projects\g-Projects-Metr\terminals'
foreach ($f in (Get-ChildItem $termDir -Filter '*.txt' | Sort-Object LastWriteTime -Descending)) {
  $userLog = Get-Content $f.FullName -Raw -ErrorAction SilentlyContinue
  if ($userLog -and $userLog -match "OTP for $([regex]::Escape($phone)): (\d{6})") {
    $code = $Matches[1]
    break
  }
}
Assert-Ok 'signup otp captured' ([bool]$code) "phone=$phone otp=$code"

$auth = Read-Json (Invoke-WebRequest http://localhost:3000/auth/otp/verify -Method POST -ContentType 'application/json' -Body (@{ sessionId = $signup.sessionId; code = $code } | ConvertTo-Json) -UseBasicParsing)
$token = $auth.accessToken
$userId = $auth.user.id
Assert-Ok 'signup verify has isActive true' ($auth.isActive -eq $true) ("isActive=$($auth.isActive)")
Assert-Ok 'signup verified' ([bool]$token -and [bool]$userId) $userId

$loginActive = Read-Json (Invoke-WebRequest http://localhost:3000/auth/login -Method POST -ContentType 'application/json' -Body (@{ phone = $phone } | ConvertTo-Json) -UseBasicParsing)
Assert-Ok 'active login isActive true' ($loginActive.isActive -eq $true) ("isActive=$($loginActive.isActive)")
Assert-Ok 'active login has sessionId' ([bool]$loginActive.sessionId) $loginActive.sessionId
Assert-Ok 'active login has no recoverable flag' ($null -eq $loginActive.recoverable)

Write-Host '======== DEACTIVATE + INACTIVE LOGIN ========'
$hdr = @{ Authorization = "Bearer $token" }
$del = Read-Json (Invoke-WebRequest http://localhost:3000/auth/account -Method DELETE -Headers $hdr -UseBasicParsing)
Assert-Ok 'delete account soft' ($del.status -eq 'INACTIVE' -and $del.ok -eq $true) ($del | ConvertTo-Json -Compress)

$status = Invoke-Sql ("SELECT status FROM users WHERE id = '" + $userId + "';")
Assert-Ok 'db status INACTIVE' ($status -eq 'INACTIVE') $status

$loginInactive = Read-Json (Invoke-WebRequest http://localhost:3000/auth/login -Method POST -ContentType 'application/json' -Body (@{ phone = $phone } | ConvertTo-Json) -UseBasicParsing)
Assert-Ok 'inactive login isActive false' ($loginInactive.isActive -eq $false) ("isActive=$($loginInactive.isActive)")
Assert-Ok 'inactive login recoverable true' ($loginInactive.recoverable -eq $true)
Assert-Ok 'inactive login has no sessionId' (-not $loginInactive.sessionId) ("sessionId=$($loginInactive.sessionId)")

Write-Host '======== SIGNUP BLOCKED WHILE INACTIVE ========'
try {
  Invoke-WebRequest http://localhost:3000/auth/signup -Method POST -ContentType 'application/json' -Body (@{ phone = $phone; acceptedTerms = $true } | ConvertTo-Json) -UseBasicParsing | Out-Null
  Assert-Ok 'signup blocked for inactive phone' $false 'should conflict'
} catch {
  $body = $_.ErrorDetails.Message | ConvertFrom-Json
  Assert-Ok 'signup blocked for inactive phone' ($body.error -eq 'PHONE_ALREADY_REGISTERED') $body.error
}

Write-Host '======== ADMIN RESTORE + ACTIVE AGAIN ========'
$adminHdr = @{ 'x-admin-key' = 'metr-dev-admin-key' }
$restored = Read-Json (Invoke-WebRequest "http://localhost:3000/admin/users/$userId/restore" -Method POST -Headers $adminHdr -ContentType 'application/json' -Body '{}' -UseBasicParsing)
Assert-Ok 'admin restore' ($restored.status -eq 'ACTIVE' -or $restored.user.status -eq 'ACTIVE' -or $restored.id -eq $userId) ($restored | ConvertTo-Json -Compress -Depth 4)

$dbActive = Invoke-Sql ("SELECT status FROM users WHERE id = '" + $userId + "';")
Assert-Ok 'db status ACTIVE after restore' ($dbActive -eq 'ACTIVE') $dbActive

$loginAgain = Read-Json (Invoke-WebRequest http://localhost:3000/auth/login -Method POST -ContentType 'application/json' -Body (@{ phone = $phone } | ConvertTo-Json) -UseBasicParsing)
Assert-Ok 'restored login isActive true' ($loginAgain.isActive -eq $true) ("isActive=$($loginAgain.isActive)")
Assert-Ok 'restored login has sessionId' ([bool]$loginAgain.sessionId)

Write-Host ''
Write-Host "SUMMARY fails=$fails"
if ($fails -gt 0) { exit 1 }
Write-Host 'AUTH_ISACTIVE_SMOKE_PASS'
exit 0
