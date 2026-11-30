# Rotation local-only HTTP authentication smoke test (Windows PowerShell 5.1+).
# Creates one disposable account in the local production database.
$ErrorActionPreference = 'Stop'
$base = 'http://127.0.0.1:8080'
$dir = Join-Path ([System.IO.Path]::GetTempPath()) ('rotation-auth-' + [guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path $dir
$jar = Join-Path $dir 'current.cookies'
$beforeLogin = Join-Path $dir 'before-login.cookies'
$beforeLogout = Join-Path $dir 'before-logout.cookies'
$bodyPath = Join-Path $dir 'body.json'
$responsePath = Join-Path $dir 'response.json'
$utf8 = New-Object System.Text.UTF8Encoding($false)

function Get-CsrfToken([string]$CookieJar) {
    foreach ($line in (Get-Content -LiteralPath $CookieJar)) {
        $parts = $line -split "`t"
        if ($parts.Count -eq 7 -and $parts[5] -eq 'XSRF-TOKEN') {
            return [uri]::UnescapeDataString($parts[6])
        }
    }
    throw 'XSRF-TOKEN missing from cookie jar.'
}

function Test-Http {
    param(
        [string]$Label,
        [string]$Method,
        [string]$Path,
        [int]$Expected,
        [string]$CookieJar = $jar,
        [hashtable]$Body,
        [switch]$Csrf,
        [switch]$WrongCsrf,
        [switch]$CheckIdentity
    )
    $curlArgs = @('--silent', '--show-error', '--max-time', '30', '--request', $Method,
        '--header', 'Accept: application/json', '--cookie-jar', $CookieJar,
        '--output', $responsePath, '--write-out', '%{http_code}')
    if (Test-Path -LiteralPath $CookieJar) {
        $curlArgs += @('--cookie', $CookieJar)
    }
    if ($Csrf) {
        $curlArgs += @('--header', ('X-XSRF-TOKEN: ' + (Get-CsrfToken $CookieJar)))
    } elseif ($WrongCsrf) {
        $curlArgs += @('--header', 'X-XSRF-TOKEN: invalid-token')
    }
    if ($null -ne $Body) {
        [System.IO.File]::WriteAllText($bodyPath, ($Body | ConvertTo-Json -Compress), $utf8)
        $curlArgs += @('--header', 'Content-Type: application/json', '--data-binary', ('@' + $bodyPath))
    }
    $curlArgs += ($base + $Path)
    $status = & curl.exe @curlArgs
    if ($LASTEXITCODE -ne 0) { throw "curl failed for $Label (exit $LASTEXITCODE)." }
    if ([string]$status -ne [string]$Expected) {
        throw "$Label returned HTTP $status; expected $Expected. Response omitted to avoid exposing data."
    }
    if ($CheckIdentity) {
        $json = Get-Content -LiteralPath $responsePath -Raw | ConvertFrom-Json
        if ($json.data.email -ne $email -or $json.data.name -ne 'Rotation Smoke Test' -or -not $json.data.id) {
            throw "Unexpected profile returned by $Label."
        }
        if ($null -ne $json.data.PSObject.Properties['password'] -or $null -ne $json.data.PSObject.Properties['remember_token']) {
            throw "Private fields returned by $Label."
        }
    }
    Write-Host ('PASS  {0} -> {1}' -f $Label, $status)
}

try {
    $email = 'rotation-smoke-' + [guid]::NewGuid().ToString('N') + '@example.com'
    $password = 'Rotation-' + [guid]::NewGuid().ToString('N') + '!'
    $registration = @{ name = 'Rotation Smoke Test'; email = $email; password = $password; password_confirmation = $password }
    $login = @{ email = $email; password = $password }

    Test-Http 'Guest profile' GET '/api/v1/auth/me' 401
    Test-Http 'CSRF bootstrap' GET '/sanctum/csrf-cookie' 204
    Test-Http 'Register with wrong CSRF' POST '/api/v1/auth/register' 419 -Body $registration -WrongCsrf
    Test-Http 'Register with valid CSRF' POST '/api/v1/auth/register' 201 -Body $registration -Csrf -CheckIdentity
    Test-Http 'Registered session profile' GET '/api/v1/auth/me' 200 -CheckIdentity
    Test-Http 'First logout' POST '/api/v1/auth/logout' 204 -Csrf
    Test-Http 'Guest after first logout' GET '/api/v1/auth/me' 401
    Test-Http 'Fresh CSRF before login' GET '/sanctum/csrf-cookie' 204
    Copy-Item -LiteralPath $jar -Destination $beforeLogin
    Test-Http 'Login' POST '/api/v1/auth/login' 200 -Body $login -Csrf -CheckIdentity
    Test-Http 'Pre-login cookie cannot access account' GET '/api/v1/auth/me' 401 -CookieJar $beforeLogin
    Test-Http 'Authenticated profile' GET '/api/v1/auth/me' 200 -CheckIdentity
    Copy-Item -LiteralPath $jar -Destination $beforeLogout
    # Verify a copy of the active cookie really works before invalidation.
    Test-Http 'Copied active cookie before logout' GET '/api/v1/auth/me' 200 -CookieJar $beforeLogout -CheckIdentity
    Test-Http 'Logout with valid CSRF' POST '/api/v1/auth/logout' 204 -Csrf
    Test-Http 'Logged-out client is guest' GET '/api/v1/auth/me' 401
    Test-Http 'Old authenticated cookie after logout' GET '/api/v1/auth/me' 401 -CookieJar $beforeLogout
    Write-Host 'PASS  15/15 HTTP checks. Test account remains in local database.'
    Write-Host "Test account email: $email"
} finally {
    Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue
}
