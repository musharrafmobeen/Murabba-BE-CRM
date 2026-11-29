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
  $f = Join-Path $env:TEMP ("metr-acct-{0}.sql" -f [guid]::NewGuid())
  Set-Content -Path $f -Value $sql -Encoding ascii
  $out = & $psql -h 127.0.0.1 -U postgres -d metr -v ON_ERROR_STOP=1 -tA -f $f 2>&1
  Remove-Item $f -ErrorAction SilentlyContinue
  return ($out | Out-String).Trim()
}

Write-Host '======== SIGNUP ========'
$phone = '+9665' + (Get-Random -Minimum 10000000 -Maximum 99999999)
$signup = Read-Json (Invoke-WebRequest http://localhost:3000/auth/signup -Method POST -ContentType 'application/json' -Body (@{ phone = $phone; acceptedTerms = $true } | ConvertTo-Json) -UseBasicParsing)
$code = Capture-Otp $phone
$auth = Read-Json (Invoke-WebRequest http://localhost:3000/auth/otp/verify -Method POST -ContentType 'application/json' -Body (@{ sessionId = $signup.sessionId; code = $code } | ConvertTo-Json) -UseBasicParsing)
$hdr = @{ Authorization = "Bearer $($auth.accessToken)" }
$userId = $auth.user.id
Assert-Ok 'signup ok' ([bool]$auth.accessToken) $userId

Write-Host '======== ACCOUNT MANAGEMENT CATALOG ========'
$catalog = Read-Json (Invoke-WebRequest http://localhost:3000/auth/account -Headers $hdr -UseBasicParsing)
Assert-Ok 'has changeMobile' (@($catalog.options | Where-Object { $_.key -eq 'changeMobile' }).Count -eq 1)
Assert-Ok 'has deleteAccount' (@($catalog.options | Where-Object { $_.key -eq 'deleteAccount' }).Count -eq 1)
Assert-Ok 'delete warning body' ([bool]$catalog.deleteWarning.body.en -and [bool]$catalog.deleteWarning.body.ar)
Assert-Ok 'confirm label' ($catalog.deleteWarning.confirmLabel.en -match 'Delete')

Write-Host '======== CHANGE MOBILE VALIDATION ========'
try {
  Invoke-WebRequest http://localhost:3000/auth/account/phone -Method POST -Headers $hdr -ContentType 'application/json' -Body (@{ phone = $phone } | ConvertTo-Json) -UseBasicParsing | Out-Null
  Assert-Ok 'unchanged phone blocked' $false
} catch {
  $body = $_.ErrorDetails.Message | ConvertFrom-Json
  Assert-Ok 'unchanged phone blocked' ($body.error -eq 'PHONE_UNCHANGED') ($body.error)
}

Write-Host '======== CHANGE MOBILE SUCCESS ========'
$newPhone = '+9665' + (Get-Random -Minimum 10000000 -Maximum 99999999)
$start = Read-Json (Invoke-WebRequest http://localhost:3000/auth/account/phone -Method POST -Headers $hdr -ContentType 'application/json' -Body (@{ phone = $newPhone } | ConvertTo-Json) -UseBasicParsing)
Assert-Ok 'change-phone session' ([bool]$start.sessionId)
$otpNew = Capture-Otp $newPhone
Assert-Ok 'otp for new phone' ([bool]$otpNew) $otpNew

# wrong OTP
try {
  Invoke-WebRequest http://localhost:3000/auth/otp/verify -Method POST -ContentType 'application/json' -Body (@{ sessionId = $start.sessionId; code = '000000' } | ConvertTo-Json) -UseBasicParsing | Out-Null
  Assert-Ok 'wrong otp fails' $false
} catch {
  $body = $_.ErrorDetails.Message | ConvertFrom-Json
  Assert-Ok 'wrong otp fails' ($body.error -eq 'OTP_INVALID') ($body.error)
}

# restart session after failed attempt still valid if not locked - use same session with correct code
$changed = Read-Json (Invoke-WebRequest http://localhost:3000/auth/otp/verify -Method POST -ContentType 'application/json' -Body (@{ sessionId = $start.sessionId; code = $otpNew } | ConvertTo-Json) -UseBasicParsing)
Assert-Ok 'phone changed' ($changed.phoneChanged -eq $true -and $changed.user.phone -eq $newPhone) ("phone=$($changed.user.phone)")

$me = Read-Json (Invoke-WebRequest http://localhost:3000/auth/me -Headers $hdr -UseBasicParsing)
Assert-Ok 'me shows new phone' ($me.phone -eq $newPhone) $me.phone

# old phone no longer logs in as registered active path
try {
  $oldLogin = Read-Json (Invoke-WebRequest http://localhost:3000/auth/login -Method POST -ContentType 'application/json' -Body (@{ phone = $phone } | ConvertTo-Json) -UseBasicParsing)
  Assert-Ok 'old phone not registered' ($false) ("got=$($oldLogin | ConvertTo-Json -Compress)")
} catch {
  $body = $_.ErrorDetails.Message | ConvertFrom-Json
  Assert-Ok 'old phone not registered' ($body.error -eq 'PHONE_NOT_REGISTERED') ($body.error)
}

$newLogin = Read-Json (Invoke-WebRequest http://localhost:3000/auth/login -Method POST -ContentType 'application/json' -Body (@{ phone = $newPhone } | ConvertTo-Json) -UseBasicParsing)
Assert-Ok 'new phone login starts otp' ($newLogin.isActive -eq $true -and [bool]$newLogin.sessionId)

Write-Host '======== DELETE ACCOUNT ========'
# use a fresh user so we don't break the change-phone user mid-flow assertions above
$delPhone = '+9665' + (Get-Random -Minimum 10000000 -Maximum 99999999)
$delSignup = Read-Json (Invoke-WebRequest http://localhost:3000/auth/signup -Method POST -ContentType 'application/json' -Body (@{ phone = $delPhone; acceptedTerms = $true } | ConvertTo-Json) -UseBasicParsing)
$delCode = Capture-Otp $delPhone
$delAuth = Read-Json (Invoke-WebRequest http://localhost:3000/auth/otp/verify -Method POST -ContentType 'application/json' -Body (@{ sessionId = $delSignup.sessionId; code = $delCode } | ConvertTo-Json) -UseBasicParsing)
$delHdr = @{ Authorization = "Bearer $($delAuth.accessToken)" }
$delId = $delAuth.user.id

$warn = Read-Json (Invoke-WebRequest http://localhost:3000/auth/account -Headers $delHdr -UseBasicParsing)
Assert-Ok 'pre-delete warning present' ([bool]$warn.deleteWarning.body.en)

$deleted = Read-Json (Invoke-WebRequest http://localhost:3000/auth/account -Method DELETE -Headers $delHdr -UseBasicParsing)
Assert-Ok 'delete ok' ($deleted.ok -eq $true -and $deleted.status -eq 'INACTIVE') ("role=$($deleted.role)")
Assert-Ok 'delete success message' ($deleted.message.en -match 'deleted' -and [bool]$deleted.message.ar)

try {
  Invoke-WebRequest http://localhost:3000/auth/me -Headers $delHdr -UseBasicParsing | Out-Null
  Assert-Ok 'old token blocked' $false
} catch {
  Assert-Ok 'old token blocked' ($_.Exception.Response.StatusCode.value__ -eq 401)
}

$inactiveLogin = Read-Json (Invoke-WebRequest http://localhost:3000/auth/login -Method POST -ContentType 'application/json' -Body (@{ phone = $delPhone } | ConvertTo-Json) -UseBasicParsing)
Assert-Ok 'login blocked recoverable' ($inactiveLogin.isActive -eq $false -and $inactiveLogin.recoverable -eq $true)

$status = Invoke-Sql ("SELECT status FROM users WHERE id = '" + $delId + "';")
Assert-Ok 'db status INACTIVE' ($status -eq 'INACTIVE') $status
$uname = Invoke-Sql ("SELECT username FROM users WHERE id = '" + $delId + "';")
Assert-Ok 'username anonymized' ($uname -like 'delete_user_*') $uname

Write-Host ''
if ($fails -eq 0) { Write-Host 'ACCOUNT_MANAGEMENT_SMOKE_PASS'; exit 0 }
Write-Host "ACCOUNT_MANAGEMENT_SMOKE_FAILS: $fails"; exit 1
