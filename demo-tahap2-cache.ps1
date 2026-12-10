# =====================================================================
# DEMO TAHAP 2 - Cache Aktif (Redis melayani semua read request)
# =====================================================================

Write-Host ""
Write-Host "========================================================" -ForegroundColor Green
Write-Host "  TAHAP 2: Cache Aktif - Redis melayani read request" -ForegroundColor Green
Write-Host "========================================================" -ForegroundColor Green
Write-Host ""

$env:REDIS_URL = "redis://redis:6379"

Write-Host "[1/3] Menjalankan container Redis (profile: cache)..." -ForegroundColor Cyan
docker compose -f docker-compose.cache.yml --profile cache up -d --no-build
if ($LASTEXITCODE -ne 0) {
    Write-Host "ERROR: gagal menjalankan Redis." -ForegroundColor Red
    exit 1
}

Write-Host ""
Write-Host "Menunggu Redis siap..." -ForegroundColor Gray
Start-Sleep -Seconds 5

Write-Host "[2/3] Restart API agar terhubung ke Redis..." -ForegroundColor Cyan
docker compose -f docker-compose.cache.yml --profile cache up -d --build api
Start-Sleep -Seconds 8

Write-Host ""
try {
    $r = Invoke-RestMethod -Uri "http://localhost:3001/health" -TimeoutSec 5 -ErrorAction Stop
    $cacheStatus = $r.cache
    Write-Host "API status  : $($r.status)" -ForegroundColor Green
    if ($cacheStatus -eq "ok") {
        Write-Host "Cache status: $cacheStatus (Redis terhubung)" -ForegroundColor Green
    } else {
        Write-Host "Cache status: $cacheStatus" -ForegroundColor Red
        Write-Host "Cek log: docker compose -f docker-compose.cache.yml logs api" -ForegroundColor Yellow
    }
} catch {
    Write-Host "API tidak merespons: $_" -ForegroundColor Red
    exit 1
}

Write-Host ""
Write-Host "Container berjalan:" -ForegroundColor Cyan
docker ps --format "table {{.Names}}`t{{.Status}}`t{{.Ports}}"

Write-Host ""
Write-Host "[Pre-warm] Panggil endpoint sekali agar cache terisi..." -ForegroundColor Cyan
$loginBody = '{"username":"admin","password":"admin123"}'
try {
    $login = Invoke-RestMethod -Uri "http://localhost:3001/auth/login" -Method POST -Body $loginBody -ContentType "application/json"
    $token = $login.token
    $authHeaders = @{ "Authorization" = "Bearer $token" }
    $endpoints = @("/api/pasien?limit=50", "/api/dokter?limit=50", "/api/konsultasi?limit=50", "/api/ringkasan")
    foreach ($ep in $endpoints) {
        $res = Invoke-WebRequest -Uri "http://localhost:3001$ep" -Headers $authHeaders -TimeoutSec 10
        $cacheHeader = $res.Headers["X-Cache"]
        Write-Host "  $ep  ->  X-Cache: $cacheHeader" -ForegroundColor Gray
    }
    Write-Host "Pre-warm selesai. Request berikutnya akan HIT." -ForegroundColor Green
} catch {
    Write-Host "Pre-warm gagal (tidak fatal): $_" -ForegroundColor Yellow
}

Write-Host ""
Write-Host "========================================================" -ForegroundColor Green
Write-Host "  [3/3] Menjalankan load test 1000 VU dengan cache..." -ForegroundColor Green
Write-Host "  Buka terminal LAIN dan pantau CPU dengan:" -ForegroundColor White
Write-Host "    docker stats" -ForegroundColor Cyan
Write-Host "  Ekspektasi: CPU db = 0-2%, latensi p(95) < 50ms" -ForegroundColor Green
Write-Host "========================================================" -ForegroundColor Green
Write-Host ""

k6 run loadtest-cache.js

Write-Host ""
Write-Host "========================================================" -ForegroundColor Green
Write-Host "  Tahap 2 selesai!" -ForegroundColor Green
Write-Host "  Periksa laporan k6 di atas:" -ForegroundColor White
Write-Host "  - p(95) http_req_duration harus < 50ms" -ForegroundColor White
Write-Host "  - http_req_failed harus < 1 persen" -ForegroundColor White
Write-Host "========================================================" -ForegroundColor Green
