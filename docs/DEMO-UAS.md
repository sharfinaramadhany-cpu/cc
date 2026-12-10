# PANDUAN DEMO UAS SehatKini
## Setup: Laptop A = PC1 (Master), Laptop B = PC2 (Backup)

---

## PERSIAPAN (Lakukan SEBELUM rekam video)

### PC1 dan PC2 — Buka firewall (PowerShell sebagai Administrator)
```powershell
netsh advfirewall firewall add rule name="SK-80"   protocol=TCP dir=in localport=80   action=allow
netsh advfirewall firewall add rule name="SK-3001" protocol=TCP dir=in localport=3001 action=allow
netsh advfirewall firewall add rule name="SK-3003" protocol=TCP dir=in localport=3003 action=allow
netsh advfirewall firewall add rule name="SK-5434" protocol=TCP dir=in localport=5434 action=allow
netsh advfirewall firewall add rule name="SK-6379" protocol=TCP dir=in localport=6379 action=allow
netsh advfirewall firewall add rule name="SK-8080" protocol=TCP dir=in localport=8080 action=allow
netsh advfirewall firewall add rule name="SK-8081" protocol=TCP dir=in localport=8081 action=allow
```

### PC1 — Cek IP dan catat
```powershell
ipconfig
# Catat IPv4 Wi-Fi, contoh: 20.5.26.22
```

### PC1 — Jalankan stack replica (DB Primary + Replica lokal + API)
```powershell
cd "C:\Users\HP\Downloads\tugas-akhir CC"
docker compose -f docker-compose.replica.yml up -d --build
```

Tunggu semua healthy:
```powershell
docker compose -f docker-compose.replica.yml ps
```

---

## SOAL 1 — Manual Scale + Stateless Login
### Semua dilakukan di PC1

```powershell
cd "C:\Users\HP\Downloads\tugas-akhir CC"

# STEP 1: Jalankan stack scale dengan 2 worker
docker compose -f docker-compose.scale.yml up -d --build
docker compose -f docker-compose.scale.yml ps
# Tunjukkan: 1 replika api (default)

# Scale ke 2 worker
docker compose -f docker-compose.scale.yml up -d --scale api=2
docker compose -f docker-compose.scale.yml ps
# Tunjukkan: 2 replika api running

# STEP 2: Login dan simpan token
$r = Invoke-RestMethod -Method POST `
  -Uri "http://localhost:3001/auth/login" `
  -ContentType "application/json" `
  -Body '{"username":"admin","password":"admin123"}'
$token = $r.token
Write-Host "LOGIN OK — Token: $($token.Substring(0,25))..."

# STEP 3: Matikan 2 worker yang sedang jalan
$workers = docker compose -f docker-compose.scale.yml ps api -q 2>$null
$workers | Select-Object -First 2 | ForEach-Object { docker stop $_ }
Write-Host "2 worker DIMATIKAN"
docker compose -f docker-compose.scale.yml ps

# STEP 4: Nyalakan worker 4 dan 5
docker compose -f docker-compose.scale.yml up -d --scale api=4
Start-Sleep 5
docker compose -f docker-compose.scale.yml ps
Write-Host "Worker 4 dan 5 jalan"

# STEP 5: Buktikan token LAMA masih valid (tidak logout)
Write-Host "`nTest stateless login dengan token lama:"
Invoke-RestMethod `
  -Uri "http://localhost:3001/api/pasien" `
  -Headers @{ Authorization = "Bearer $token" }
Write-Host "BERHASIL — Token tetap valid, tidak logout!" -ForegroundColor Green
```

**Bukti stateless:** JWT disimpan di klien, semua worker pakai `JWT_SECRET` yang sama,
verify HMAC-SHA256 dilakukan lokal tanpa akses DB.

---

## SOAL 2 — Uji CDN
### Di PC1 (stop microservices dulu jika jalan di port 8080)

```powershell
cd "C:\Users\HP\Downloads\tugas-akhir CC"

# Pastikan port 8080 bebas
docker stop frontend_katalog 2>$null

# Jalankan CDN
docker compose -f cdn-edge/docker-compose.yml up -d
Start-Sleep 5

# TAHAP 1: Langsung ke origin (lambat, belum ada cache)
Write-Host "=== TAHAP 1: Origin langsung (bypass CDN) ==="
$start = Get-Date
Invoke-WebRequest "http://localhost:8081/media/foto/dr-anita-wijaya.jpg" -UseBasicParsing | Out-Null
$ms = ((Get-Date) - $start).TotalMilliseconds
Write-Host "Origin: $([math]::Round($ms))ms (lambat karena rate-limited 256KB/s)"

# TAHAP 2: Lewat CDN edge
Write-Host "`n=== TAHAP 2: Lewat CDN edge ==="

# Request 1 — MISS (ambil dari origin, simpan ke cache)
$r1 = Invoke-WebRequest "http://localhost:8080/media/foto/dr-anita-wijaya.jpg" -UseBasicParsing
Write-Host "CDN Request 1: $($r1.Headers['X-Cache-Status']) — $($r1.Headers['X-Served-By'])"

# Request 2 — HIT (dari RAM, cepat)
$r2 = Invoke-WebRequest "http://localhost:8080/media/foto/dr-anita-wijaya.jpg" -UseBasicParsing
Write-Host "CDN Request 2: $($r2.Headers['X-Cache-Status']) — $($r2.Headers['X-Served-By'])"

# Lihat log CDN
Write-Host "`nLog CDN edge (cari cache=MISS dan cache=HIT):"
docker logs edge_proxy --tail 10
```

---

## SOAL 3 — Auto Scaling
### Di PC1 — Butuh 2 terminal

**Terminal 1 — Jalankan autoscaler:**
```powershell
cd "C:\Users\HP\Downloads\tugas-akhir CC"
.\autoscale.ps1
```

**Terminal 2 — Jalankan load test:**
```powershell
cd "C:\Users\HP\Downloads\tugas-akhir CC"

# Pastikan stack scale jalan
docker compose -f docker-compose.scale.yml up -d --build

# Jalankan load test 1000 VU
k6 run --vus 1000 --duration 60s loadtest-ramp.js
```

**Yang dibuktikan:**
- CPU > 50% → autoscaler tambah replika (+2)
- Load test selesai, CPU turun → autoscaler kurangi replika (-1)
- Lihat output terminal autoscaler untuk log scale up/down

---

## SOAL 4 — Uji Sharding (otomatis naik dan turun)
### Di PC1

```powershell
cd "C:\Users\HP\Downloads\tugas-akhir CC"

# Jalankan stack shard
docker compose -f docker-compose.shard.yml up -d
Start-Sleep 15

# Lihat distribusi AWAL (dari seed data)
Write-Host "=== Distribusi Shard AWAL ==="
docker compose -f docker-compose.shard.yml exec db `
  psql -U postgres -d sehatkini `
  -c "SELECT * FROM v_shard_stats ORDER BY tabel, shard;"

# Seed data besar (otomatis terdistribusi ke shard)
Write-Host "`nSeed data besar..."
docker compose -f docker-compose.shard.yml exec db `
  psql -U postgres -d sehatkini `
  -f /docker-entrypoint-initdb.d/02-seed-load-shard.sql

# Lihat distribusi SETELAH seed
Write-Host "`n=== Distribusi Shard SETELAH SEED (data bertambah) ==="
docker compose -f docker-compose.shard.yml exec db `
  psql -U postgres -d sehatkini `
  -c "SELECT * FROM v_shard_stats ORDER BY tabel, shard;"

# Buktikan query pruning (planner hanya scan 1 shard)
Write-Host "`n=== Query Pruning (shard yang spesifik) ==="
docker compose -f docker-compose.shard.yml exec db `
  psql -U postgres -d sehatkini `
  -c "EXPLAIN SELECT * FROM konsultasi WHERE pasien_id = '11111111-1111-1111-1111-111111111111';"

# Hapus sebagian data (tunjukkan shard berkurang)
Write-Host "`n=== Hapus data salah satu pasien ==="
docker compose -f docker-compose.shard.yml exec db `
  psql -U postgres -d sehatkini `
  -c "DELETE FROM konsultasi WHERE pasien_id = '11111111-1111-1111-1111-111111111111';"

Write-Host "`n=== Distribusi Shard SETELAH HAPUS (data berkurang) ==="
docker compose -f docker-compose.shard.yml exec db `
  psql -U postgres -d sehatkini `
  -c "SELECT * FROM v_shard_stats ORDER BY tabel, shard;"
```

---

## SOAL 5 — Disaster Recovery (2 Laptop)
### PC1 entry data, PC2 cek data

### PC1 — Pastikan replica jalan dan terima koneksi dari luar

```powershell
cd "C:\Users\HP\Downloads\tugas-akhir CC"

# Pastikan primary jalan dengan listen_addresses=*
docker compose -f docker-compose.replica.yml up -d
docker exec sehatkini-db-primary psql -U postgres -c "SHOW listen_addresses;"
# Harus: *

# Pastikan replikator sudah ada
docker exec sehatkini-db-primary psql -U postgres -c "\du replikator"
```

### PC2 — Jalankan stack backup (ganti IP_PC1 dengan IP Laptop A)

```powershell
cd "C:\Users\HP\Downloads\tugas-akhir CC"

# WAJIB: ganti IP ini dengan IP Wi-Fi Laptop A yang sebenarnya
$env:PC1_IP = "20.5.26.22"

# Hapus volume lama jika ada
docker rm -f sk-pc2-db-replica 2>$null
docker volume rm sehatkini-pc2_dbdata_pc2 2>$null

# Jalankan PC2
docker compose -f docker-compose.pc2.yml up -d --build
```

Pantau basebackup:
```powershell
docker logs sk-pc2-db-replica -f
# Tunggu: [pc2-replica] Basebackup selesai!
```

### PC1 — Verifikasi replikasi streaming aktif

```powershell
docker exec sehatkini-db-primary psql -U postgres -d sehatkini `
  -c "SELECT client_addr, state FROM pg_stat_replication;"
# Harus ada: state = streaming
```

### PC1 — Entry data baru

```powershell
$r = Invoke-RestMethod -Method POST `
  -Uri "http://localhost:3003/auth/login" `
  -ContentType "application/json" `
  -Body '{"username":"admin","password":"admin123"}'
$token = $r.token

Invoke-RestMethod -Method POST `
  -Uri "http://localhost:3003/api/pasien" `
  -Headers @{ Authorization = "Bearer $token" } `
  -ContentType "application/json" `
  -Body '{"nama":"UAS Disaster Recovery Test","nik":"9999888877776666","lahir":"1995-05-05","gol":"B"}'

Write-Host "Data berhasil masuk ke PC1. Tunggu 1 menit..."
Start-Sleep 60
Write-Host "1 menit selesai."
```

### PC1 — Matikan semua container (simulasi PC1 mati)

```powershell
docker compose -f docker-compose.replica.yml stop
Write-Host "PC1 MATI — semua container stopped" -ForegroundColor Red
```

### PC2 — Verifikasi data ada di backup

```powershell
# Cek data di replica PC2
docker exec sk-pc2-db-replica psql -U postgres -d sehatkini `
  -c "SELECT nama, nik, created_at FROM pasien ORDER BY created_at DESC LIMIT 5;"
# Data 'UAS Disaster Recovery Test' harus muncul!

# API PC2 masih bisa melayani
Invoke-RestMethod http://localhost:3003/health
# status: ok, replica: true
```

**Bukti disaster recovery:** Data yang dientry di PC1 tersalin ke PC2 via WAL streaming
sebelum PC1 dimatikan. PC2 tetap bisa melayani read request.

---

## AKUN LOGIN

| Username | Password | Peran |
|---|---|---|
| admin | admin123 | Admin |
| dokter | dokter123 | Dokter |
| budi | pasien123 | Pasien |

## PORT SUMMARY

| Port | Layanan | Stack |
|---|---|---|
| 3001 | API + Nginx LB | scale |
| 3003 | API direct | replica / pc2 |
| 5434 | DB Primary | replica |
| 5435 | DB Replica | replica |
| 8080 | CDN Edge | cdn-edge |
| 8081 | CDN Origin | cdn-edge |
| 5433 | DB Shard | shard |
| 3002 | API Shard | shard |
