# DEMO TAHAP 1 - Bypass Cache

Write-Host ""
Write-Host "========================================================" -ForegroundColor Yellow
Write-Host "  TAHAP 1: Bypass Cache - Query langsung ke PostgreSQL" -ForegroundColor Yellow
Write-Host "========================================================" -ForegroundColor Yellow
Write-Host ""

$env:REDIS_URL = ""

Write-Host "[1/3] Menghentikan container lama..." -ForegroundColor Cyan
docker compose -f docker-compose.cache.yml down -v 2>$null
Start-Sleep -Seconds 2

Write-Host "[2/3] Menjalankan database + API (TANPA Redis)..." -ForegroundColor Cyan
docker compose -f docker-compose.cache.yml up --build -d
if ($LASTEXITCODE -ne 0) {
    Write-Host "ERROR: docker compose gagal." -ForegroundColor Red
    exit 1
}

Write-Host ""
Write-Host "Menunggu API siap (seed 23000 baris, bisa 2-3 menit)..." -ForegroundColor Gray

$ready = $false
for ($i = 0; $i -lt 90; $i++) {
    Start-Sleep -Seconds 3
    try {
        $r = Invoke-RestMethod -Uri "http://localhost:3001/health" -TimeoutSec 3 -ErrorAction Stop
        if ($r.status -eq "ok") {
            $ready = $true
            break
        }
    } catch {}
    $detik = $i * 3
    Write-Host "  ... masih menunggu ($detik detik)" -ForegroundColor Gray
}

if (-not $ready) {
    Write-Host "API tidak merespons setelah 270 detik." -ForegroundColor Red
    Write-Host "Cek log DB : docker compose -f docker-compose.cache.yml logs db --tail 20" -ForegroundColor Yellow
    Write-Host "Cek log API: docker compose -f docker-compose.cache.yml logs api" -ForegroundColor Yellow
    exit 1
}

Write-Host ""
Write-Host "API siap. Cache: DISABLED" -ForegroundColor Green
Write-Host ""
Write-Host "Container berjalan:" -ForegroundColor Cyan
docker ps --format "table {{.Names}}`t{{.Status}}`t{{.Ports}}"

Write-Host ""
Write-Host "========================================================" -ForegroundColor Yellow
Write-Host "  [3/3] Menjalankan load test 1000 VU..." -ForegroundColor Yellow
Write-Host "  Buka terminal LAIN dan jalankan: docker stats" -ForegroundColor White
Write-Host "  Ekspektasi: CPU container db mendekati 100 persen" -ForegroundColor Red
Write-Host "========================================================" -ForegroundColor Yellow
Write-Host ""

k6 run loadtest-cache.js

Write-Host ""
Write-Host "Tahap 1 selesai. Lanjutkan dengan: .\demo-tahap2-cache.ps1" -ForegroundColor Green
