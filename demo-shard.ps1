# =====================================================================
# Demo Sharding - Minggu 6
# =====================================================================
# Jalankan dari root project:  .\demo-shard.ps1
# =====================================================================

$COMPOSE = "docker compose -f docker-compose.shard.yml"
$API     = "http://localhost:3002"

Write-Host ""
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  SehatKini - Demo Database Sharding (Minggu 6)"             -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host ""

# ── STEP 1: Jalankan stack ──────────────────────────────────────────
Write-Host "[1/6] Menjalankan stack sharding..." -ForegroundColor Yellow
Invoke-Expression "$COMPOSE up --build -d"
Write-Host "      Menunggu database siap..." -ForegroundColor Gray
Start-Sleep -Seconds 15

# ── STEP 2: Seed data besar ─────────────────────────────────────────
Write-Host ""
Write-Host "[2/6] Memasukkan seed data (5000 pasien, 10000 konsultasi, 8000 rekam medis)..." -ForegroundColor Yellow
Invoke-Expression "$COMPOSE exec db psql -U postgres -d sehatkini -f /docker-entrypoint-initdb.d/02-seed-load-shard.sql"

# ── STEP 3: Cek distribusi shard ────────────────────────────────────
Write-Host ""
Write-Host "[3/6] Distribusi data per shard:" -ForegroundColor Yellow
Invoke-Expression "$COMPOSE exec db psql -U postgres -d sehatkini -c 'SELECT * FROM v_shard_stats ORDER BY tabel, shard;'"

# ── STEP 4: Buktikan partition pruning ──────────────────────────────
Write-Host ""
Write-Host "[4/6] Membuktikan partition pruning (query hanya scan 1 shard):" -ForegroundColor Yellow
Write-Host "      EXPLAIN untuk konsultasi dengan pasien_id tertentu:" -ForegroundColor Gray
Invoke-Expression "$COMPOSE exec db psql -U postgres -d sehatkini -c `"EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) SELECT * FROM konsultasi WHERE pasien_id = '11111111-1111-1111-1111-111111111111';`""

# ── STEP 5: Cek health API + shard stats ────────────────────────────
Write-Host ""
Write-Host "[5/6] Cek health API dan shard stats:" -ForegroundColor Yellow
Write-Host "      GET /health" -ForegroundColor Gray
try {
    $health = Invoke-RestMethod -Uri "$API/health" -Method GET
    $health | ConvertTo-Json -Depth 5
} catch {
    Write-Host "      (API belum siap — tunggu beberapa detik lalu cek manual: $API/health)" -ForegroundColor Red
}

# ── STEP 6: Load test ───────────────────────────────────────────────
Write-Host ""
Write-Host "[6/6] Menjalankan load test sharding (30 detik, 20 concurrent)..." -ForegroundColor Yellow
$env:BASE_URL    = $API
$env:DURATION    = "30"
$env:CONCURRENCY = "20"
node loadtest-shard.js

# ── Selesai ─────────────────────────────────────────────────────────
Write-Host ""
Write-Host "============================================================" -ForegroundColor Green
Write-Host "  Demo selesai!" -ForegroundColor Green
Write-Host ""
Write-Host "  Perintah berguna:"
Write-Host "  - Lihat shard stats  : curl $API/api/shard-stats" -ForegroundColor Gray
Write-Host "  - Lihat health       : curl $API/health" -ForegroundColor Gray
Write-Host "  - Monitor shard live : $COMPOSE --profile monitor up shard-monitor" -ForegroundColor Gray
Write-Host "  - Hentikan stack     : $COMPOSE down" -ForegroundColor Gray
Write-Host "  - Reset total        : $COMPOSE down -v" -ForegroundColor Gray
Write-Host "============================================================" -ForegroundColor Green
