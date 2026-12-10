# 🖥️ Setup 2 Laptop — Docker Swarm Cluster SehatKini
> Panduan ini menghasilkan cluster yang memenuhi semua 4 skenario ujian.

---

## Gambaran Arsitektur

```
                    ┌─────────────────────────────────────────┐
                    │         ROUTER / ACCESS POINT           │
                    │         Gateway: 192.168.1.1            │
                    └──────────────┬──────────────────────────┘
                                   │
                    ┌──────────────┴──────────────┐
                    │      Jaringan Wi-Fi/LAN      │
                    │       192.168.1.0/24         │
                    └──────┬───────────────┬───────┘
                           │               │
          ┌────────────────┴──┐       ┌────┴───────────────────┐
          │   LAPTOP A        │       │   LAPTOP B              │
          │   192.168.1.10    │       │   192.168.1.11          │
          │                   │       │                         │
          │  SWARM MANAGER    │       │  SWARM WORKER           │
          │  (Master)         │       │  (Worker + Cadangan)    │
          │                   │       │                         │
          │  Container:       │       │  Container:             │
          │  ┌─────────────┐  │       │  ┌────────────────────┐ │
          │  │ nginx LB    │  │       │  │ api replika-2      │ │
          │  │ CPU: 0.5    │  │       │  │ CPU: 0.5 core      │ │
          │  │ RAM: 64 MB  │  │       │  │ RAM: 256 MB        │ │
          │  └─────────────┘  │       │  └────────────────────┘ │
          │  ┌─────────────┐  │       │  ┌────────────────────┐ │
          │  │ api rep-1   │  │       │  │ api replika-3      │ │
          │  │ CPU: 0.5    │  │       │  │ CPU: 0.5 core      │ │
          │  │ RAM: 256 MB │  │       │  │ RAM: 256 MB        │ │
          │  └─────────────┘  │       │  └────────────────────┘ │
          │  ┌─────────────┐  │       │                         │
          │  │ db-primary  │  │       │  RAM Total dipakai:     │
          │  │ CPU: 1.0    │  │       │  ~512 MB (3 replika)    │
          │  │ RAM: 512 MB │  │       │  Sisa: ~7.5 GB bebas    │
          │  └─────────────┘  │       └─────────────────────────┘
          │  ┌─────────────┐  │
          │  │ db-replica  │  │
          │  │ CPU: 0.5    │  │
          │  │ RAM: 256 MB │  │
          │  └─────────────┘  │
          │  ┌─────────────┐  │
          │  │ redis       │  │
          │  │ CPU: 0.2    │  │
          │  │ RAM: 96 MB  │  │
          │  └─────────────┘  │
          │                   │
          │  RAM dipakai:     │
          │  ~1224 MB         │
          │  Sisa: ~6.8 GB    │
          └───────────────────┘

Klien (Browser / Mobile / k6):
  Akses → http://192.168.1.10:3001
  Router meneruskan ke Laptop A → Swarm Ingress
  Swarm mendistribusi ke replika di Laptop A atau B
```

---

## Siapa yang Mengatur Perpindahan?

```
┌──────────────────────────────────────────────────────────────────┐
│  DOCKER SWARM MANAGER (berjalan di Laptop A)                     │
│                                                                  │
│  Memantau kesehatan semua node setiap 5 detik                    │
│                                                                  │
│  Jika Worker (Laptop B) tidak merespons > 5 detik:              │
│    → Swarm tandai Laptop B sebagai "Down"                        │
│    → Swarm buat ulang container dari Laptop B di Laptop A        │
│    → Proses otomatis, tanpa perintah manual                      │
│    → Selesai dalam < 30 detik                                    │
│                                                                  │
│  Jika Manager (Laptop A) mati:                                   │
│    → Laptop B tidak bisa reschedule (butuh manager)              │
│    → Tapi DB Replica di Laptop A masih ada datanya               │
│    → Ini yang dibuktikan di Skenario 3                           │
└──────────────────────────────────────────────────────────────────┘

Kapan pindah Set 1 → Set 2:
  Set 1 = Container jalan normal di Laptop B
  Set 2 = Container dipindah ke Laptop A karena Laptop B mati
  Yang memutuskan: Swarm Manager OTOMATIS
  Pemicu: Laptop B tidak kirim heartbeat selama > 5 detik
```

---

## PERSIAPAN — Lakukan di Kedua Laptop

### Cek IP Laptop

Buka PowerShell di masing-masing laptop:
```powershell
ipconfig
```
Lihat bagian **Wireless LAN adapter Wi-Fi → IPv4 Address**.

Contoh:
- Laptop A = `192.168.1.10`
- Laptop B = `192.168.1.11`

Catat IP masing-masing. Sesuaikan di setiap langkah berikut.

### Buka Port Firewall — Jalankan di KEDUA Laptop

Buka PowerShell sebagai **Administrator** (klik kanan → Run as Administrator):

```powershell
# Port wajib Docker Swarm
netsh advfirewall firewall add rule name="Swarm-2377" protocol=TCP dir=in localport=2377 action=allow
netsh advfirewall firewall add rule name="Swarm-7946-TCP" protocol=TCP dir=in localport=7946 action=allow
netsh advfirewall firewall add rule name="Swarm-7946-UDP" protocol=UDP dir=in localport=7946 action=allow
netsh advfirewall firewall add rule name="Swarm-4789" protocol=UDP dir=in localport=4789 action=allow

# Port aplikasi SehatKini
netsh advfirewall firewall add rule name="SehatKini-3001" protocol=TCP dir=in localport=3001 action=allow
netsh advfirewall firewall add rule name="SehatKini-5434" protocol=TCP dir=in localport=5434 action=allow
netsh advfirewall firewall add rule name="SehatKini-5435" protocol=TCP dir=in localport=5435 action=allow
```

### Verifikasi Koneksi

Di Laptop A:
```powershell
ping 192.168.1.11
```
Di Laptop B:
```powershell
ping 192.168.1.10
```
Harus ada **Reply**, bukan Request timed out.

---

## SETUP LAPTOP A — Manager (Master)

### Langkah A-1: Build Image API

```powershell
cd "C:\Users\HP\Downloads\tugas-akhir CC"
docker build -t sehatkini-api:latest ./api
```

Tunggu sampai selesai. Verifikasi:
```powershell
docker images | Select-String "sehatkini"
```

### Langkah A-2: Buat Registry Lokal

Karena tidak pakai internet, Laptop B perlu ambil image dari Laptop A:

```powershell
docker run -d -p 5000:5000 --restart always --name registry registry:2
```

### Langkah A-3: Push Image ke Registry Lokal

```powershell
docker tag sehatkini-api:latest 192.168.1.10:5000/sehatkini-api:latest
docker push 192.168.1.10:5000/sehatkini-api:latest
```

Verifikasi berhasil:
```powershell
Invoke-RestMethod http://localhost:5000/v2/sehatkini-api/tags/list
```
Harus muncul: `{"name":"sehatkini-api","tags":["latest"]}`

### Langkah A-4: Init Docker Swarm

```powershell
docker swarm init --advertise-addr 192.168.1.10
```

Output:
```
Swarm initialized: current node (abc123xyz) is now a manager.

To add a worker to this swarm, run the following command:

    docker swarm join --token SWMTKN-1-xxxxxxxxxxxxxxxx 192.168.1.10:2377
```

**SALIN perintah `docker swarm join --token ...` — akan dipakai di Laptop B.**

---

## SETUP LAPTOP B — Worker

### Langkah B-1: Izinkan Registry Lokal Laptop A

Buka Docker Desktop di Laptop B → klik ikon gear (Settings) → Docker Engine.

Tambahkan baris `insecure-registries` sehingga menjadi:
```json
{
  "builder": { "gc": { "enabled": true } },
  "insecure-registries": ["192.168.1.10:5000"]
}
```
Klik **Apply & Restart**. Tunggu Docker restart.

### Langkah B-2: Pull Image dari Laptop A

```powershell
docker pull 192.168.1.10:5000/sehatkini-api:latest
```

Verifikasi:
```powershell
docker images | Select-String "sehatkini"
```

### Langkah B-3: Join Swarm sebagai Worker

Paste perintah yang disalin dari output Laptop A:
```powershell
docker swarm join --token SWMTKN-1-xxxxxxxxxxxxxxxx 192.168.1.10:2377
```

Output: `This node joined a swarm as a worker.` ✅

---

## SETUP LAPTOP A — Deploy Aplikasi

### Langkah A-5: Buat File docker-compose.swarm-final.yml

Buat file baru di folder project:

```powershell
cd "C:\Users\HP\Downloads\tugas-akhir CC"
```

Buat file `docker-compose.swarm-final.yml` dengan isi berikut:

```yaml
version: "3.9"

services:

  # ── LOAD BALANCER ─────────────────────────────────────────────
  nginx:
    image: nginx:alpine
    ports:
      - target: 80
        published: 3001
        protocol: tcp
        mode: ingress
    volumes:
      - ./nginx.conf:/etc/nginx/nginx.conf:ro
    deploy:
      replicas: 1
      placement:
        constraints:
          - node.role == manager    # LB di Manager saja
      resources:
        limits:
          cpus: '0.5'
          memory: 64M
    networks:
      - sehatkini-net

  # ── API SERVER (tersebar ke semua node) ───────────────────────
  api:
    image: 192.168.1.10:5000/sehatkini-api:latest
    environment:
      DATABASE_URL: postgres://postgres:postgres@db-primary:5432/sehatkini
      DATABASE_REPLICA_URL: postgres://postgres:postgres@db-replica:5432/sehatkini
      JWT_SECRET: sehatkini-ujian-secret-2024
      REDIS_URL: redis://redis:6379
      CACHE_TTL_SEC: 60
    deploy:
      replicas: 3
      restart_policy:
        condition: on-failure
        delay: 5s
        max_attempts: 3
      update_config:
        parallelism: 1
        delay: 10s
        failure_action: rollback
      resources:
        limits:
          cpus: '0.5'
          memory: 256M
    networks:
      - sehatkini-net

  # ── REDIS (stateless session + cache) ─────────────────────────
  redis:
    image: redis:7-alpine
    command: redis-server --maxmemory 64mb --maxmemory-policy allkeys-lru
    deploy:
      replicas: 1
      placement:
        constraints:
          - node.role == manager    # Redis di Manager agar shared
      resources:
        limits:
          cpus: '0.2'
          memory: 96M
    networks:
      - sehatkini-net

  # ── DATABASE PRIMARY (Master) ──────────────────────────────────
  db-primary:
    image: postgres:16
    environment:
      POSTGRES_PASSWORD: postgres
      POSTGRES_DB: sehatkini
      PGDATA: /var/lib/postgresql/data/pgdata
    volumes:
      - dbdata_primary:/var/lib/postgresql/data
      - ./database/sehatkini.sql:/docker-entrypoint-initdb.d/01-sehatkini.sql:ro
      - ./database/replica-init.sh:/docker-entrypoint-initdb.d/02-replica-init.sh:ro
      - ./database/primary-postgresql.conf:/etc/postgresql/postgresql.conf:ro
      - ./database/primary-pg_hba.conf:/etc/postgresql/pg_hba.conf:ro
    command: >
      postgres
        -c config_file=/etc/postgresql/postgresql.conf
        -c hba_file=/etc/postgresql/pg_hba.conf
    deploy:
      replicas: 1
      placement:
        constraints:
          - node.role == manager    # DB Primary HARUS di Manager
      resources:
        limits:
          cpus: '1.0'
          memory: 512M
    networks:
      - sehatkini-net
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U postgres -d sehatkini"]
      interval: 5s
      retries: 15

  # ── DATABASE REPLICA (Cadangan/Backup) ────────────────────────
  db-replica:
    image: postgres:16
    environment:
      POSTGRES_PASSWORD: postgres
      PGPASSWORD: replikasi_rahasia
      PGDATA: /var/lib/postgresql/data/pgdata
    volumes:
      - dbdata_replica:/var/lib/postgresql/data
    entrypoint: >
      bash -c "
        if [ ! -f /var/lib/postgresql/data/pgdata/PG_VERSION ]; then
          until pg_isready -h db-primary -U postgres; do sleep 2; done
          PGPASSWORD=replikasi_rahasia pg_basebackup
            -h db-primary -U replikator
            -D /var/lib/postgresql/data/pgdata
            -R -P --wal-method=stream
        fi
        exec docker-entrypoint.sh postgres
          -c hot_standby=on
          -c max_standby_streaming_delay=30s
      "
    deploy:
      replicas: 1
      placement:
        constraints:
          - node.role == manager    # Replica juga di Manager (data aman)
      resources:
        limits:
          cpus: '0.5'
          memory: 256M
    networks:
      - sehatkini-net

networks:
  sehatkini-net:
    driver: overlay

volumes:
  dbdata_primary:
  dbdata_replica:
```

### Langkah A-6: Verifikasi Node Sebelum Deploy

```powershell
docker node ls
```

Harus tampil 2 node **Ready**:
```
ID            HOSTNAME   STATUS   AVAILABILITY   MANAGER STATUS
abc123 *      laptop-a   Ready    Active         Leader
def456        laptop-b   Ready    Active
```

### Langkah A-7: Deploy Stack

```powershell
docker stack deploy -c docker-compose.swarm-final.yml sehatkini
```

Pantau hingga semua running (ulangi sampai REPLICAS = x/x):
```powershell
# Jalankan berulang tiap 5 detik
watch docker service ls

# Di Windows PowerShell:
while ($true) { docker service ls; Start-Sleep 5; Clear-Host }
```

Tunggu semua kolom **REPLICAS** penuh:
```
ID       NAME                  REPLICAS   IMAGE
xxx      sehatkini_nginx       1/1        nginx:alpine
xxx      sehatkini_api         3/3        .../sehatkini-api:latest
xxx      sehatkini_redis       1/1        redis:7-alpine
xxx      sehatkini_db-primary  1/1        postgres:16
xxx      sehatkini_db-replica  1/1        postgres:16
```

### Langkah A-8: Lihat Distribusi Container

```powershell
docker service ps sehatkini_api
```

Contoh output — container tersebar ke Laptop A dan B:
```
NAME              NODE      CURRENT STATE
sehatkini_api.1   laptop-a  Running
sehatkini_api.2   laptop-b  Running   ← jalan di Laptop B!
sehatkini_api.3   laptop-a  Running
```

### Langkah A-9: Test Aplikasi

```powershell
# Health check
Invoke-RestMethod http://192.168.1.10:3001/health

# Login
Invoke-RestMethod -Method POST `
  -Uri "http://192.168.1.10:3001/auth/login" `
  -ContentType "application/json" `
  -Body '{"username":"admin","password":"admin123"}'
```

Harus muncul token JWT. ✅

---

## SKENARIO UJIAN 1
### Worker Dimatikan — App Masih Nyala? Masih Bisa Login?

#### Di Laptop A — Jalankan Load Test

Install k6 dulu jika belum ada:
```powershell
winget install k6
```

Jalankan:
```powershell
cd "C:\Users\HP\Downloads\tugas-akhir CC"
k6 run --vus 500 --duration 120s loadtest.js
```

#### Di Laptop A — Terminal Lain, Pantau Container

```powershell
# Update terus setiap 3 detik
while ($true) {
  docker service ps sehatkini_api --format "table {{.Name}}\t{{.Node}}\t{{.CurrentState}}"
  Start-Sleep 3
  Clear-Host
}
```

#### Matikan Laptop B

> Cabut kabel LAN, matikan Wi-Fi Laptop B, atau shutdown Laptop B.

#### Amati di Laptop A

Dalam 10–30 detik terminal akan berubah:
```
NAME              NODE      CURRENT STATE
sehatkini_api.1   laptop-a  Running
sehatkini_api.2   laptop-a  Running 15s ago  ← pindah dari laptop-b!
sehatkini_api.3   laptop-a  Running
```

k6 mungkin ada error sebentar (< 10 detik), lalu pulih ke 0 error.

#### Verifikasi Login Masih Bisa

```powershell
Invoke-RestMethod -Method POST `
  -Uri "http://192.168.1.10:3001/auth/login" `
  -ContentType "application/json" `
  -Body '{"username":"admin","password":"admin123"}'
```

**Harus berhasil mendapat token.** ✅

---

## SKENARIO UJIAN 2
### Pindah Server — Tidak Boleh Logout

Kunci: JWT disimpan di **klien**, bukan di server. Redis menyimpan rate-limit saja.
Saat container berpindah node, token tetap valid karena semua replika pakai JWT_SECRET yang sama.

#### Langkah 1 — Login, Simpan Token

```powershell
$resp = Invoke-RestMethod -Method POST `
  -Uri "http://192.168.1.10:3001/auth/login" `
  -ContentType "application/json" `
  -Body '{"username":"admin","password":"admin123"}'

$token = $resp.token
Write-Host "Token tersimpan"
```

#### Langkah 2 — Loop Request Pakai Token Itu

Buka terminal baru, jalankan:
```powershell
$token = "PASTE_TOKEN_DISINI"

while ($true) {
  try {
    $r = Invoke-RestMethod `
      -Uri "http://192.168.1.10:3001/api/pasien" `
      -Headers @{ Authorization = "Bearer $token" }
    Write-Host "$(Get-Date -Format 'HH:mm:ss') OK - $($r.Count) pasien" -ForegroundColor Green
  } catch {
    Write-Host "$(Get-Date -Format 'HH:mm:ss') ERROR: $($_.Exception.Message)" -ForegroundColor Red
  }
  Start-Sleep 2
}
```

#### Langkah 3 — Matikan Laptop B Saat Loop Berjalan

Cabut Wi-Fi / shutdown Laptop B.

#### Langkah 4 — Amati Output

```
14:32:01 OK - 3 pasien
14:32:03 OK - 3 pasien
14:32:05 ERROR: ...          ← container sedang pindah (normal, < 10 detik)
14:32:07 ERROR: ...
14:32:09 OK - 3 pasien       ← pulih otomatis, TOKEN SAMA, tidak logout!
14:32:11 OK - 3 pasien
```

**Tidak ada `401 Unauthorized` = tidak logout.** ✅

---

## SKENARIO UJIAN 3
### Master Dimatikan — Data Sudah Masuk ke Server Backup?

#### Langkah 1 — Tambah Data Baru

```powershell
# Login dulu
$resp = Invoke-RestMethod -Method POST `
  -Uri "http://192.168.1.10:3001/auth/login" `
  -ContentType "application/json" `
  -Body '{"username":"admin","password":"admin123"}'
$token = $resp.token

# Tambah pasien baru
Invoke-RestMethod -Method POST `
  -Uri "http://192.168.1.10:3001/api/pasien" `
  -Headers @{ Authorization = "Bearer $token" } `
  -ContentType "application/json" `
  -Body '{"nama":"Test Backup Ujian","nik":"9876543210987654","lahir":"1995-05-05","gol":"B"}'

Write-Host "Data berhasil ditambahkan ke PRIMARY"
```

#### Langkah 2 — Verifikasi Data Sudah di Replica (Sebelum Primary Mati)

```powershell
# Cek langsung ke db-replica via port 5435
docker exec $(docker ps -q -f name=sehatkini_db-replica) `
  psql -U postgres -d sehatkini `
  -c "SELECT nama, nik, created_at FROM pasien ORDER BY created_at DESC LIMIT 3;"
```

Data "Test Backup Ujian" harus sudah ada. ✅

#### Langkah 3 — Cek Status Replikasi

```powershell
docker exec $(docker ps -q -f name=sehatkini_db-primary) `
  psql -U postgres -d sehatkini `
  -c "SELECT client_addr, state, sync_state, sent_lsn, replay_lsn FROM pg_stat_replication;"
```

Harus ada baris dengan `state = streaming`. ✅

#### Langkah 4 — Matikan Primary (Simulasi Master Mati)

```powershell
docker service scale sehatkini_db-primary=0
Write-Host "PRIMARY DIMATIKAN"
```

#### Langkah 5 — Verifikasi Data Masih Ada di Replica

```powershell
docker exec $(docker ps -q -f name=sehatkini_db-replica) `
  psql -U postgres -d sehatkini `
  -c "SELECT nama, nik, created_at FROM pasien ORDER BY created_at DESC LIMIT 3;"
```

**Data "Test Backup Ujian" masih ada.** ✅  
Data tidak hilang karena WAL streaming sudah menyalin ke replica sebelum primary mati.

#### Langkah 6 — Hidupkan Kembali Primary

```powershell
docker service scale sehatkini_db-primary=1
```

---

## SKENARIO UJIAN 4
### Demo End-to-End 2 Laptop + 1000 VU

#### Di Laptop A — Jalankan Load Test 1000 VU

```powershell
k6 run --vus 1000 --duration 60s loadtest.js
```

#### Di Laptop A — Terminal Lain, Pantau Real-Time

```powershell
# Lihat container di node mana
docker service ps sehatkini_api

# Lihat penggunaan resource
docker stats --no-stream
```

#### Cabut Wi-Fi Laptop B Saat Load Test Berjalan

Amati:
1. k6 ada error sesaat (< 10 detik)
2. `docker service ps` menunjukkan container pindah ke Laptop A
3. k6 pulih, error kembali ke 0
4. 1000 VU tetap terlayani

---

## Ringkasan Perintah Paling Penting

```powershell
# Cek semua service
docker service ls

# Cek container di node mana
docker service ps sehatkini_api

# Scale API
docker service scale sehatkini_api=10

# Health check
Invoke-RestMethod http://192.168.1.10:3001/health

# Hapus semua (cleanup)
docker stack rm sehatkini

# Keluar dari swarm (Laptop B)
docker swarm leave --force

# Keluar dari swarm (Laptop A — harus setelah Laptop B leave)
docker swarm leave --force
```

---

## Troubleshooting

| Masalah | Solusi |
|---------|--------|
| Laptop B tidak bisa join | Jalankan perintah buka firewall port 2377 di Laptop A |
| Container tidak mau jalan di Laptop B | Pastikan Laptop B sudah pull image dari registry lokal |
| `insecure-registries` tidak mau tersimpan | Edit via Docker Desktop Settings → Docker Engine, bukan lewat file manual |
| Replica tidak sync | Tunggu 30 detik, cek `docker logs` container db-replica |
| k6 tidak dikenal | Jalankan `winget install k6` atau download dari k6.io |
| Token tidak valid setelah scale | Pastikan JWT_SECRET sama persis di semua container (dari file yml yang sama) |
