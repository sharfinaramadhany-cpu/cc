# ================================================================
# SOAL 1 — Manual Scale + Stateless Login
# Jalankan di LAPTOP A
# ================================================================

$BASE = "http://localhost:8080"
$COMPOSE = "uas/pc1.yml"

Write-Host "=== SOAL 1: Manual Scale + Stateless Login ===" -ForegroundColor Cyan

# --- LANGKAH 1: Pastikan hanya worker1 & worker2 yang jalan ---
Write-Host "`n[1] Jalankan stack dengan 2 worker..." -ForegroundColor Yellow
docker compose -f $COMPOSE up -d worker1 worker2 gateway redis db 2>&1 | Select-Object -Last 5

Write-Host "Tunggu semua healthy..."
Start-Sleep 15

# --- LANGKAH 2: Login dan simpan token ---
Write-Host "`n[2] Login ke aplikasi..." -ForegroundColor Yellow
try {
    $r = Invoke-RestMethod -Method POST `
        -Uri "$BASE/auth/login" `
        -ContentType "application/json" `
        -Body '{"username":"admin","password":"admin123"}'
    $global:TOKEN = $r.token
    Write-Host "Login BERHASIL. Token: $($global:TOKEN.Substring(0,25))..." -ForegroundColor Green
} catch {
    Write-Host "Login GAGAL: $_" -ForegroundColor Red
    exit 1
}

# --- LANGKAH 3: Verifikasi siapa yang melayani ---
Write-Host "`n[3] Worker yang aktif:" -ForegroundColor Yellow
docker ps --filter "name=sk-w" --format "{{.Names}} | {{.Status}}"

# --- LANGKAH 4: Matikan worker1 dan worker2 ---
Write-Host "`n[4] Matikan worker1 dan worker2..." -ForegroundColor Red
docker stop sk-w1 sk-w2
Write-Host "Worker1 dan Worker2 MATI" -ForegroundColor Red

# --- LANGKAH 5: Nyalakan worker4 dan worker5 ---
Write-Host "`n[5] Nyalakan worker4 dan worker5..." -ForegroundColor Yellow
docker compose -f $COMPOSE --profile scale up -d worker4 worker5
Start-Sleep 5

# --- LANGKAH 6: Buktikan token lama MASIH VALID ---
Write-Host "`n[6] Test token lama di worker baru..." -ForegroundColor Yellow
$counter401 = 0
for ($i = 1; $i -le 5; $i++) {
    try {
        $resp = Invoke-RestMethod `
            -Uri "$BASE/api/pasien" `
            -Headers @{ Authorization = "Bearer $global:TOKEN" }
        Write-Host "  Request $i: OK ($($resp.Count) pasien) — TIDAK LOGOUT" -ForegroundColor Green
    } catch {
        $counter401++
        Write-Host "  Request $i: ERROR $_" -ForegroundColor Red
    }
    Start-Sleep 1
}

# --- HASIL ---
Write-Host "`n=== HASIL SOAL 1 ===" -ForegroundColor Cyan
docker ps --filter "name=sk-w" --format "{{.Names}} | {{.Status}}"
Write-Host ""
if ($counter401 -eq 0) {
    Write-Host "LULUS: Token tetap valid, 0 kali 401 Unauthorized" -ForegroundColor Green
    Write-Host "BUKTI STATELESS: JWT disimpan di klien, semua worker pakai JWT_SECRET yang sama" -ForegroundColor Green
} else {
    Write-Host "GAGAL: Ada $counter401 request dengan 401" -ForegroundColor Red
}

# Simpan token untuk soal lain
$global:TOKEN | Out-File -FilePath "uas\token.txt" -Encoding UTF8
Write-Host "`nToken disimpan ke uas\token.txt untuk dipakai di soal lain"
