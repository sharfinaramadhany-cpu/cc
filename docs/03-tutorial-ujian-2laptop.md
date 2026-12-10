# 🎓 Tutorial Ujian SehatKini — Skenario 2 Laptop

> Panduan ini mencakup 4 skenario ujian secara berurutan dan tepat.
> Baca seluruh bagian sebelum memulai.

---

## ⚙️ Persiapan Sebelum Ujian

### Yang Dibutuhkan
- **2 laptop** terhubung ke Wi-Fi / LAN yang sama
- Docker Desktop terinstall di kedua laptop
- Git clone project SehatKini di kedua laptop

### Tentukan IP Masing-Masing Laptop

Di setiap laptop, buka PowerShell dan jalankan:
```powershell
ipconfig
```
Catat IP di bagian **Wireless LAN adapter Wi-Fi** atau **Ethernet adapter**.

Contoh:
- **Laptop A** (Manager/Master): `192.168.1.10`
- **Laptop B** (Worker): `192.168.1.11`

---

## 🔧 Setup Awal — Lakukan Sekali Sebelum Ujian

### Langkah 1 — Laptop A: Build image API

```powershell
cd "C:\Users\HP\Downloads\tugas-akhir CC"
docker build -t sehatkini-api:latest ./api
```

### Langkah 2 — Laptop A: Inisiasi Docker Swarm (Jadi Manager)

```powershell
docker swarm init --advertise-addr 192.168.1.10
```

Output akan menampilkan token seperti ini — **salin seluruh perintah `docker swarm join`**:
```
To add a worker to this swarm, run the following command:
    docker swarm join --token SWMTKN-1-xxxxxxx 192.168.1.10:2377
```

### Langkah 3 — Laptop B: Bergabung sebagai Worker

Paste perintah yang disalin dari Laptop A:
```powershell
docker swarm join --token SWMTKN-1-xxxxxxx 192.168.1.10:2377
```

Output: `This node joined a swarm as a worker.`

### Langkah 4 — Laptop A: Verifikasi Cluster

```powershell
docker node ls
```

Hasil yang diharapkan:
```
ID          HOSTNAME   STATUS  AVAILABILITY  MANAGER STATUS
abc123 *    laptop-a   Ready   Active        Leader
def456      laptop-b   Ready   Active
```

Harus ada 2 node status **Ready**. ✅

### Langkah 5 — Laptop A: Deploy Stack ke Swarm

```powershell
cd "C:\Users\HP\Downloads\tugas-akhir CC"
docker stack deploy -c docker-compose.swarm.yml sehatkini
```

Tunggu semua service Running:
```powershell
docker service ls
```

Tunggu kolom **REPLICAS** menunjukkan `3/3` untuk service `sehatkini_api`. ✅

### Langkah 6 — Verifikasi Aplikasi Berjalan

Buka browser di salah satu laptop:
```
http://192.168.1.10:3001/health
```

Harus muncul:
```json
{"status":"ok","replica":false,"cache":"disabled"}
```

---

## 🧪 SKENARIO UJIAN 1
### "Beberapa Worker Dimatikan — Apakah Aplikasi Masih Nyala? Masih Bisa Login?"

**Tujuan:** Membuktikan Docker Swarm Failover bekerja otomatis.

#### Persiapan
Pastikan k6 sudah diinstall di Laptop A:
```powershell
winget install k6
```

#### Langkah 1 — Jalankan Load Test 500 VU dari Laptop A

Buka PowerShell baru di Laptop A:
```powershell
cd "C:\Users\HP\Downloads\tugas-akhir CC"
k6 run --vus 500 --duration 120s loadtest.js
```

Biarkan berjalan. Pantau output k6 — semua request harus `status: 200`.

#### Langkah 2 — Pantau Container di Laptop A (terminal lain)

```powershell
docker service ps sehatkini_api
```

Catat di node mana saja container berjalan. Contoh:
```
NAME                  NODE      DESIRED STATE  CURRENT STATE
sehatkini_api.1       laptop-a  Running        Running 2 min
sehatkini_api.2       laptop-b  Running        Running 2 min
sehatkini_api.3       laptop-a  Running        Running 2 min
```

#### Langkah 3 — Matikan Laptop B (Worker) Secara Paksa

> Simulasi: cabut kabel LAN / matikan Wi-Fi / matikan paksa Laptop B.

Matikan Laptop B atau jalankan di Laptop B:
```powershell
docker swarm leave --force
```

#### Langkah 4 — Amati di Laptop A

Segera jalankan di Laptop A:
```powershell
docker service ps sehatkini_api
```

Dalam 10–30 detik, Swarm akan mendeteksi Laptop B mati dan membuat ulang container:
```
NAME                  NODE      DESIRED STATE  CURRENT STATE
sehatkini_api.1       laptop-a  Running        Running 3 min
sehatkini_api.2       laptop-a  Running        Running 15 sec  ← pindah dari laptop-b!
sehatkini_api.3       laptop-a  Running        Running 3 min
```

#### Langkah 5 — Verifikasi Login Masih Bisa

Saat k6 masih berjalan, buka browser dan coba login:
```
POST http://192.168.1.10:3001/auth/login
Body: { "username": "admin", "password": "admin123" }
```

Atau gunakan curl di Laptop A:
```powershell
Invoke-RestMethod -Method POST -Uri "http://192.168.1.10:3001/auth/login" `
  -ContentType "application/json" `
  -Body '{"username":"admin","password":"admin123"}'
```

**Indikator Keberhasilan ✅:**
- k6 tidak menunjukkan lonjakan error besar (error rate < 5%)
- Login masih berhasil mendapat token JWT
- `docker service ps` menunjukkan container pindah ke Laptop A

---

## 🧪 SKENARIO UJIAN 2
### "Pindah Server dari Worker 1 ke Worker 2 — Tidak Boleh Sampai Logout"

**Tujuan:** Membuktikan JWT stateless — sesi tidak putus saat failover.

#### Mengapa Sesi Tidak Putus?

```
Tanpa Redis (session-based):
  User login → session disimpan di memori API replika-2
  Replika-2 mati → session hilang → user dilogout paksa ❌

Dengan JWT stateless (SehatKini):
  User login → JWT token dikirim ke klien (browser/app)
  JWT disimpan di klien → tidak ada state di server
  Replika-2 mati → Nginx kirim ke replika-1 atau replika-3
  Replika-1 baca JWT dari header → verifikasi HMAC-SHA256 (lokal)
  Tidak perlu tanya Redis atau DB untuk verifikasi
  → Sesi tetap valid ✅
```

#### Langkah 1 — Login dan Dapatkan Token

```powershell
$resp = Invoke-RestMethod -Method POST `
  -Uri "http://192.168.1.10:3001/auth/login" `
  -ContentType "application/json" `
  -Body '{"username":"admin","password":"admin123"}'

$token = $resp.token
Write-Host "Token: $token"
```

#### Langkah 2 — Simpan Token, Lakukan Request Berulang

```powershell
# Script loop — kirim request setiap 2 detik dengan token yang sama
while ($true) {
  $result = Invoke-RestMethod `
    -Uri "http://192.168.1.10:3001/api/pasien" `
    -Headers @{ Authorization = "Bearer $token" }
  Write-Host "$(Get-Date -Format 'HH:mm:ss') - Sukses, total pasien: $($result.Count)"
  Start-Sleep 2
}
```

Biarkan script berjalan.

#### Langkah 3 — Matikan Container di Worker Saat Script Berjalan

Di Laptop A, identifikasi container yang berjalan di Laptop B:
```powershell
docker service ps sehatkini_api
```

Pindahkan beban secara paksa dengan mematikan Laptop B atau:
```powershell
# Di Laptop B — matikan Docker Desktop atau jalankan:
docker swarm leave --force
```

#### Langkah 4 — Amati Output Script

Script di Laptop A harus **terus mencetak "Sukses"** tanpa jeda panjang.
Mungkin ada 1–2 timeout saat container berpindah (normal, < 10 detik).
Setelah itu, request lanjut sukses dengan **token yang sama**.

**Indikator Keberhasilan ✅:**
- Token tidak perlu di-refresh
- Tidak ada response `401 Unauthorized`
- Setelah container berpindah, request kembali `200 OK` dengan token lama

---

## 🧪 SKENARIO UJIAN 3
### "Matikan Master — Cek Data Sudah Masuk ke Server Backup"

**Tujuan:** Membuktikan PostgreSQL Streaming Replication (WAL) berfungsi — data tidak hilang saat primary mati.

> **Catatan:** Skenario ini menggunakan `docker-compose.replica.yml`, bukan Swarm stack.
> Jalankan di Laptop A saja untuk demo yang lebih mudah dikontrol.

#### Langkah 1 — Jalankan Stack Replica

```powershell
cd "C:\Users\HP\Downloads\tugas-akhir CC"
docker compose -f docker-compose.replica.yml up --build -d
```

Tunggu semua container Running:
```powershell
docker compose -f docker-compose.replica.yml ps
```

Semua harus **healthy**. ✅

#### Langkah 2 — Verifikasi Replikasi Berjalan

```powershell
docker compose -f docker-compose.replica.yml exec db-primary `
  psql -U postgres -d sehatkini `
  -c "SELECT client_addr, state, sync_state, sent_lsn, replay_lsn FROM pg_stat_replication;"
```

Harus ada 1 baris dengan `state = streaming`. ✅

#### Langkah 3 — Masukkan Data Baru ke Primary

```powershell
# Tambah pasien baru melalui API
Invoke-RestMethod -Method POST `
  -Uri "http://192.168.1.10:3003/auth/login" `
  -ContentType "application/json" `
  -Body '{"username":"admin","password":"admin123"}' | ForEach-Object {
    $global:token = $_.token
    Write-Host "Login OK, token didapat"
  }

# Tambah pasien baru
Invoke-RestMethod -Method POST `
  -Uri "http://192.168.1.10:3003/api/pasien" `
  -Headers @{ Authorization = "Bearer $global:token" } `
  -ContentType "application/json" `
  -Body '{"nama":"Ujian Backup","nik":"1234567890123456","lahir":"2000-01-01","gol":"O"}'

Write-Host "Data pasien baru berhasil ditambahkan"
```

#### Langkah 4 — Cek Data Ada di Replica (Sebelum Primary Mati)

```powershell
docker compose -f docker-compose.replica.yml exec db-replica `
  psql -U postgres -d sehatkini `
  -c "SELECT id, nama, nik FROM pasien ORDER BY created_at DESC LIMIT 3;"
```

Data "Ujian Backup" harus **sudah ada di replica**. ✅

#### Langkah 5 — Matikan Primary (Simulasi Bencana)

```powershell
docker compose -f docker-compose.replica.yml stop db-primary
Write-Host "Primary MATI"
```

#### Langkah 6 — Verifikasi Data Masih Ada di Replica

```powershell
docker compose -f docker-compose.replica.yml exec db-replica `
  psql -U postgres -d sehatkini `
  -c "SELECT id, nama, nik FROM pasien ORDER BY created_at DESC LIMIT 3;"
```

**Indikator Keberhasilan ✅:**
- Data "Ujian Backup" masih ada di replica meskipun primary sudah mati
- Replica masih menerima query SELECT (READ-ONLY)
- Tidak ada data yang hilang

#### Langkah 7 — Hidupkan Kembali Primary

```powershell
docker compose -f docker-compose.replica.yml start db-primary
```

---

## 🧪 SKENARIO UJIAN 4
### "Jalankan di 2 Laptop — End-to-End Demo"

**Tujuan:** Membuktikan seluruh sistem berjalan terdistribusi di 2 laptop nyata.

#### Setup Lengkap di 2 Laptop

**Laptop A (192.168.1.10) — Manager:**

```powershell
# 1. Init Swarm
docker swarm init --advertise-addr 192.168.1.10

# 2. Catat token dari output, contoh:
#    docker swarm join --token SWMTKN-1-xxx 192.168.1.10:2377

# 3. Build image
cd "C:\Users\HP\Downloads\tugas-akhir CC"
docker build -t sehatkini-api:latest ./api

# 4. Deploy stack
docker stack deploy -c docker-compose.swarm.yml sehatkini

# 5. Pantau
docker service ls
docker service ps sehatkini_api
```

**Laptop B (192.168.1.11) — Worker:**

```powershell
# Paste perintah join dari output Laptop A:
docker swarm join --token SWMTKN-1-xxx 192.168.1.10:2377
```

#### Verifikasi Distribusi Container

Di Laptop A:
```powershell
docker service ps sehatkini_api --format "table {{.Name}}\t{{.Node}}\t{{.CurrentState}}"
```

Harus terlihat container tersebar di **laptop-a** dan **laptop-b**:
```
NAME              NODE      CURRENT STATE
sehatkini_api.1   laptop-a  Running
sehatkini_api.2   laptop-b  Running   ← berjalan di Laptop B!
sehatkini_api.3   laptop-a  Running
```

#### Jalankan Load Test 1000 VU dari Laptop A

```powershell
k6 run --vus 1000 --duration 60s loadtest.js
```

Pantau bahwa semua request berhasil dan response time < 1 detik.

#### Demo Failover Live

1. Saat k6 masih berjalan dengan 1000 VU
2. **Cabut kabel LAN / matikan Wi-Fi Laptop B**
3. Di Laptop A, jalankan:
   ```powershell
   docker service ps sehatkini_api
   ```
4. Dalam < 30 detik, container dari Laptop B pindah ke Laptop A
5. k6 tetap berjalan, error rate kembali ke 0

**Indikator Keberhasilan ✅:**
- Container berpindah otomatis tanpa perintah manual
- Load test tetap berjalan (error sementara < 10 detik, lalu pulih)
- Login dengan token lama tetap valid

---

## 📋 Ringkasan Perintah Penting

```powershell
# Lihat semua service di Swarm
docker service ls

# Lihat di node mana container berjalan
docker service ps sehatkini_api

# Scale manual API
docker service scale sehatkini_api=10

# Lihat penggunaan resource real-time
docker stats

# Cek replikasi database
docker compose -f docker-compose.replica.yml exec db-primary `
  psql -U postgres -d sehatkini `
  -c "SELECT client_addr, state FROM pg_stat_replication;"

# Health check API
Invoke-RestMethod http://192.168.1.10:3001/health

# Login cepat
Invoke-RestMethod -Method POST `
  -Uri "http://192.168.1.10:3001/auth/login" `
  -ContentType "application/json" `
  -Body '{"username":"admin","password":"admin123"}'

# Hapus semua stack (cleanup)
docker stack rm sehatkini
docker compose -f docker-compose.replica.yml down -v
```

---

## ❗ Troubleshooting Umum

| Masalah | Penyebab | Solusi |
|---------|----------|--------|
| Laptop B tidak bisa join | Firewall Windows memblokir port 2377 | Nonaktifkan firewall sementara atau buka port 2377, 7946, 4789 |
| Container tidak mau pindah ke Laptop B | Image tidak ada di Laptop B | Push image ke Docker Hub lalu update `docker-compose.swarm.yml` dengan image name, atau gunakan registry lokal |
| Login gagal 401 | JWT_SECRET berbeda antar container | Pastikan `JWT_SECRET` sama di semua replika (dari file yml yang sama) |
| Replica tidak sync | db-replica belum selesai pg_basebackup | Tunggu 20–30 detik, cek log `docker logs sehatkini-db-replica` |
| k6 tidak terinstall | — | `winget install k6` atau download dari `https://k6.io/docs/getting-started/installation/` |
| Port 3001 ditolak dari Laptop lain | Firewall Windows di Laptop A | Buka port: `netsh advfirewall firewall add rule name="Swarm API" protocol=TCP dir=in localport=3001 action=allow` |
