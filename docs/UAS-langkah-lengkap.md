# UAS SehatKini — Langkah Lengkap 2 Laptop
# Laptop A = Master (192.168.137.250)
# Laptop B = Backup (IP Laptop B)

---

## CEK AWAL — Jalankan di LAPTOP A sebelum mulai

```powershell
# Pastikan Docker jalan
docker ps

# Jalankan stack replica (master + backup DB)
cd "C:\Users\HP\Downloads\tugas-akhir CC"
docker compose -f docker-compose.replica.yml up -d --build

# Tunggu semua healthy (ulangi sampai semua running)
docker compose -f docker-compose.replica.yml ps
```

Tunggu sampai:
- `sehatkini-db-primary` → healthy
- `sehatkini-db-replica` → healthy
- `api` → running

---

## SOAL 5 — DISASTER RECOVERY (Lakukan Pertama)
### Karena butuh 1 menit tunggu replikasi

---

### LAPTOP A — Entry data

```powershell
cd "C:\Users\HP\Downloads\tugas-akhir CC"

# Login
$r = Invoke-RestMethod -Method POST `
  -Uri "http://localhost:3003/auth/login" `
  -ContentType "application/json" `
  -Body '{"username":"admin","password":"admin123"}'
$token = $r.token
Write-Host "Login OK"

# Tambah data baru — catat nama ini untuk dicek di Laptop B nanti
Invoke-RestMethod -Method POST `
  -Uri "http://localhost:3003/api/pasien" `
  -Headers @{Authorization="Bearer $token"} `
  -ContentType "application/json" `
  -Body '{"nama":"UAS Disaster Recovery","nik":"1234567890123456","lahir":"1990-01-01","gol":"O"}'

Write-Host "Data berhasil masuk. Tunggu 1 menit..."
Start-Sleep 60
Write-Host "1 menit selesai. Siap matikan Laptop A"
```

### LAPTOP A — Verifikasi replikasi dulu sebelum mematikan

```powershell
docker exec sehatkini-db-primary psql -U postgres -d sehatkini `
  -c "SELECT client_addr, state FROM pg_stat_replication;"
```
Harus muncul `state = streaming`.

### LAPTOP A — Matikan semua container (simulasi PC mati)

```powershell
docker compose -f docker-compose.replica.yml stop
Write-Host "LAPTOP A MATI — semua container stopped"
```

### LAPTOP B — Cek data masih ada

```powershell
# Cek di replica Laptop B
docker exec sehatkini-db-replica psql -U postgres -d sehatkini `
  -c "SELECT nama, nik FROM pasien ORDER BY created_at DESC LIMIT 5;"
```

Data "UAS Disaster Recovery" harus muncul ✅

### LAPTOP B — Hidupkan API di Laptop B (layani user)

```powershell
# API Laptop B sudah jalan, test
Invoke-RestMethod http://localhost:3001/health
```

---

## SOAL 1 — MANUAL SCALE + STATELESS LOGIN

### LAPTOP A — Jalankan stack scale

```powershell
cd "C:\Users\HP\Downloads\tugas-akhir CC"

# Hidupkan Laptop A kembali dulu jika dimatikan dari soal 5
docker compose -f docker-compose.replica.yml up -d

# Jalankan stack scale terpisah
docker compose -f docker-compose.scale.yml up -d
```

### LAPTOP A — Scale ke 2 worker

```powershell
docker compose -f docker-compose.scale.yml up -d --scale api=2
docker compose -f docker-compose.scale.yml ps
```

### LAPTOP A — Login dan simpan token

```powershell
$r = Invoke-RestMethod -Method POST `
  -Uri "http://localhost:3001/auth/login" `
  -ContentType "application/json" `
  -Body '{"username":"admin","password":"admin123"}'
$token = $r.token
Write-Host "Token: $($token.Substring(0,30))..."
```

### LAPTOP A — Matikan 2 worker yang sedang jalan

```powershell
# Lihat nama container worker
docker compose -f docker-compose.scale.yml ps

# Matikan 2 worker (ganti nama sesuai output di atas)
docker stop tugas-akhircc-api-1 tugas-akhircc-api-2
Write-Host "2 worker dimatikan"
```

### LAPTOP A — Scale up ke 4-5 worker baru

```powershell
docker compose -f docker-compose.scale.yml up -d --scale api=5
Write-Host "5 worker baru jalan"
```

### LAPTOP A — Buktikan token lama masih valid (tidak logout)

```powershell
# Pakai token yang sama dari sebelumnya
Invoke-RestMethod `
  -Uri "http://localhost:3001/api/pasien" `
  -Headers @{Authorization="Bearer $token"}
```

Harus berhasil dapat data — **tidak 401, tidak logout** ✅

---

## SOAL 2 — UJI CDN

### LAPTOP A — Jalankan CDN

```powershell
cd "C:\Users\HP\Downloads\tugas-akhir CC"
docker compose -f cdn-edge/docker-compose.yml up -d
Start-Sleep 5
```

### LAPTOP A — Tahap 1: Langsung ke Origin (MISS)

```powershell
# Request pertama — langsung ke origin, belum ada cache
$r1 = Invoke-WebRequest "http://localhost:8081/media/foto/dr-anita-wijaya.jpg" `
  -UseBasicParsing -ErrorAction SilentlyContinue
Write-Host "Status: $($r1.StatusCode)"
Write-Host "Ini dari ORIGIN langsung (bypass CDN)"
```

### LAPTOP A — Tahap 2: Lewat CDN Edge

```powershell
# Request pertama ke CDN — MISS (ambil dari origin, simpan di cache)
$r2 = Invoke-WebRequest "http://localhost:8080/media/foto/dr-anita-wijaya.jpg" `
  -UseBasicParsing -ErrorAction SilentlyContinue
Write-Host "Cache Status: $($r2.Headers['X-Cache-Status'])"
# Harusnya: MISS

# Request kedua ke CDN — HIT (dari RAM cache)
$r3 = Invoke-WebRequest "http://localhost:8080/media/foto/dr-anita-wijaya.jpg" `
  -UseBasicParsing -ErrorAction SilentlyContinue
Write-Host "Cache Status: $($r3.Headers['X-Cache-Status'])"
# Harusnya: HIT
```

### LAPTOP A — Lihat log CDN (buktikan HIT)

```powershell
docker logs edge_proxy --tail 10
```

Cari baris dengan `cache=HIT`.

---

## SOAL 3 — AUTO SCALING

### LAPTOP A — Pastikan stack scale jalan

```powershell
docker compose -f docker-compose.scale.yml ps
```

### LAPTOP A — Terminal 1: Jalankan autoscaler

```powershell
# Buka terminal BARU, jalankan:
cd "C:\Users\HP\Downloads\tugas-akhir CC"
.\autoscale.ps1
```

Biarkan berjalan di terminal ini.

### LAPTOP A — Terminal 2: Jalankan load test 1000 VU

```powershell
# Di terminal LAIN:
cd "C:\Users\HP\Downloads\tugas-akhir CC"
k6 run --vus 1000 --duration 60s loadtest-ramp.js
```

### Yang harus terlihat di terminal autoscaler:

```
[SCALE UP] CPU tinggi (xx% > 50%) -> Scale UP: 1 -> 3 replika
[SCALE UP] CPU tinggi (xx% > 50%) -> Scale UP: 3 -> 5 replika
...
[SCALE DOWN] CPU rendah (xx% < 20%) -> Scale DOWN: 5 -> 4 replika
```

Ini membuktikan auto scaling naik dan turun otomatis ✅

---

## SOAL 4 — SHARDING

### LAPTOP A — Jalankan stack shard

```powershell
cd "C:\Users\HP\Downloads\tugas-akhir CC"
docker compose -f docker-compose.shard.yml up -d
Start-Sleep 15
```

### LAPTOP A — Seed data besar

```powershell
docker compose -f docker-compose.shard.yml exec db `
  psql -U postgres -d sehatkini `
  -f /docker-entrypoint-initdb.d/02-seed-load-shard.sql
```

### LAPTOP A — Lihat distribusi data ke 4 shard

```powershell
docker compose -f docker-compose.shard.yml exec db `
  psql -U postgres -d sehatkini `
  -c "SELECT * FROM v_shard_stats ORDER BY tabel, shard;"
```

Hasilnya menunjukkan data terbagi ke 4 shard masing-masing ~25% ✅

### LAPTOP A — Buktikan query pruning (hanya scan 1 shard)

```powershell
docker compose -f docker-compose.shard.yml exec db `
  psql -U postgres -d sehatkini `
  -c "EXPLAIN SELECT * FROM konsultasi WHERE pasien_id = '11111111-1111-1111-1111-111111111111';"
```

Output menunjukkan planner hanya scan 1 partisi, bukan semua 4 ✅

---

## RINGKASAN PORT

| Layanan | Laptop A | Laptop B |
|---|---|---|
| API utama | localhost:3001 | localhost:3001 |
| API replica | localhost:3003 | - |
| DB Primary | localhost:5432 | - |
| DB Replica | localhost:5435 | localhost:5435 |
| CDN Edge | localhost:8080 | - |
| Origin CDN | localhost:8081 | - |
| API Shard | localhost:3002 | - |

## AKUN LOGIN

| Username | Password | Peran |
|---|---|---|
| admin | admin123 | Admin (semua akses) |
| dokter | dokter123 | Dokter |
| budi | pasien123 | Pasien |
