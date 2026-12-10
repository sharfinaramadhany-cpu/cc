# =====================================================================
# Demo Server Backup (Streaming Replication) - Minggu 6
# =====================================================================
# Jalankan dari root project:  .\demo-replica.ps1
# =====================================================================

$COMPOSE = "docker compose -f docker-compose.replica.yml"
$API     = "http://localhost:3003"

Write-Host ""
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  SehatKini - Demo Server Backup (Streaming Replication)"    -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host ""

# ── STEP 1: Jalankan stack ──────────────────────────────────────────
Write-Host "[1/6] Menjalankan stack primary + replica..." -ForegroundColor Yellow
Invoke-Expression "$COMPOSE up --build -d"
Write-Host "      Menunggu replica selesai basebackup (±25 detik)..." -ForegroundColor Gray
Start-Sleep -Seconds 30

# ── STEP 2: Cek status replikasi ────────────────────────────────────
Write-Host ""
Write-Host "[2/6] Status replikasi di PRIMARY:" -ForegroundColor Yellow
Invoke-Expression "$COMPOSE exec db-primary psql -U postgres -d sehatkini -c `"SELECT client_addr, state, sync_state, sent_lsn, replay_lsn FROM pg_stat_replication;`""

# ── STEP 3: Cek health API ──────────────────────────────────────────
Write-Host ""
Write-Host "[3/6] Cek health API (harus replica: true):" -ForegroundColor Yellow
try {
    $h = Invoke-RestMethod -Uri "$API/health" -Method GET
    $h | ConvertTo-Json -Depth 3
} catch {
    Write-Host "      (API belum siap, coba manual: $API/health)" -ForegroundColor Red
}

# ── STEP 4: Tulis ke primary, baca dari replica ─────────────────────
Write-Host ""
Write-Host "[4/6] Verifikasi data tersinkron ke replica:" -ForegroundColor Yellow
Write-Host "      Jumlah pasien di PRIMARY:" -ForegroundColor Gray
Invoke-Expression "$COMPOSE exec db-primary psql -U postgres -d sehatkini -c 'SELECT count(*) AS total_pasien FROM pasien;'"
Write-Host "      Jumlah pasien di REPLICA:" -ForegroundColor Gray
Invoke-Expression "$COMPOSE exec db-replica  psql -U postgres -d sehatkini -c 'SELECT count(*) AS total_pasien FROM pasien;'"

# ── STEP 5: Simulasi failover ───────────────────────────────────────
Write-Host ""
Write-Host "[5/6] Simulasi PRIMARY mati (docker stop db-primary)..." -ForegroundColor Yellow
Invoke-Expression "$COMPOSE stop db-primary"
Start-Sleep -Seconds 3
Write-Host "      Replica masih bisa READ (hot standby):" -ForegroundColor Gray
Invoke-Expression "$COMPOSE exec db-replica psql -U postgres -d sehatkini -c 'SELECT count(*) AS total_pasien FROM pasien;'"
Write-Host ""
Write-Host "      Memulihkan primary kembali..." -ForegroundColor Gray
Invoke-Expression "$COMPOSE start db-primary"
Start-Sleep -Seconds 8

# ── STEP 6: Konfirmasi replikasi pulih ──────────────────────────────
Write-Host ""
Write-Host "[6/6] Status replikasi setelah primary pulih:" -ForegroundColor Yellow
Invoke-Expression "$COMPOSE exec db-primary psql -U postgres -d sehatkini -c `"SELECT client_addr, state, sync_state FROM pg_stat_replication;`""

Write-Host ""
Write-Host "============================================================" -ForegroundColor Green
Write-Host "  Demo selesai!" -ForegroundColor Green
Write-Host ""
Write-Host "  Perintah berguna:"
Write-Host "  - Cek status replikasi : $COMPOSE exec db-primary psql -U postgres -d sehatkini -c 'SELECT * FROM pg_stat_replication;'" -ForegroundColor Gray
Write-Host "  - Monitor live         : $COMPOSE --profile monitor up replica-monitor" -ForegroundColor Gray
Write-Host "  - Hentikan stack       : $COMPOSE down" -ForegroundColor Gray
Write-Host "  - Reset total          : $COMPOSE down -v" -ForegroundColor Gray
Write-Host "============================================================" -ForegroundColor Green
