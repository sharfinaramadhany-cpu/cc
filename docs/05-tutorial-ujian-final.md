# Tutorial Ujian SehatKini — 2 Laptop, Docker Compose
> Arsitektur: Server 1 Master (Aktif) + Server 2 Backup (Siaga)
> Tidak pakai Docker Swarm. Murni Docker Compose di masing-masing laptop.

---

## Gambaran Singkat

```
Pengguna / Browser
        |
   DNS: sehatkini.local → IP Virtual 192.168.137.100
        |
   ROUTER / SWITCH LAN
   |                  |
SERVER 1 (MASTER)    SERVER 2 (BACKUP)
192.168.137.10       192.168.137.11
   |                       |
Firewall+HTTPS         Firewall+HTTPS
Load Balancer          Load Balancer
Worker 1-4             Worker 1-4
Redis Primary          Redis Replica
DB Primary (tulis) ──WAL──► DB Replica (baca)
Keepalived MASTER      Keepalived BACKUP
   |                       |
   └── IP Virtual 192.168.137.100 ──┘
       (pindah otomatis saat Master mati)
```

---

## Spesifikasi

| | Server 1 (Master) | Server 2 (Backup) |
|---|---|---|
| Laptop | HP, AMD Ryzen 5 5500U | Intel Pentium 6405U |
| RAM fisik | 8 GB | 8 GB |
| SSD | NVMe 512 GB | 512 GB |
| VM | 2 vCPU, 4096 MB | 2 vCPU, 4016 MB |
| IP | 192.168.137.10 | 192.168.137.11 |
| Batas container | 1.9 vCPU, 2384 MB | 1.9 vCPU, 2384 MB |

---

## PERSIAPAN AWAL (Lakukan Sekali)

### Langkah 1 — Set IP Statis di Kedua Laptop

**Laptop A** (jalankan sebagai Administrator):
```powershell
netsh interface ip set address "Wi-Fi" static 192.168.137.10 255.255.255.0 192.168.137.1
```

**Laptop B** (jalankan sebagai Administrator):
```powershell
netsh interface ip set address "Wi-Fi" static 192.168.137.11 255.255.255.0 192.168.137.1
```

Verifikasi ping:
```powershell
# Di Laptop A
ping 192.168.137.11

# Di Laptop B
ping 192.168.137.10
```

### Langkah 2 — Buka Port Firewall (Kedua Laptop, sebagai Administrator)

```powershell
netsh advfirewall firewall add rule name="SehatKini-80"   protocol=TCP dir=in localport=80   action=allow
netsh advfirewall firewall add rule name="SehatKini-443"  protocol=TCP dir=in localport=443  action=allow
netsh advfirewall firewall add rule name="SehatKini-5432" protocol=TCP dir=in localport=5432 action=allow
netsh advfirewall firewall add rule name="SehatKini-6379" protocol=TCP dir=in localport=6379 action=allow
```

### Langkah 3 — Generate SSL Certificate (Laptop A saja)

```powershell
cd "C:\Users\HP\Downloads\tugas-akhir CC"
.\generate-certs.ps1
```

Lalu copy folder `server2\nginx\certs\` ke Laptop B.

### Langkah 4 — Tambah DNS Lokal (Kedua Laptop, sebagai Administrator)

```powershell
Add-Content -Path "C:\Windows\System32\drivers\etc\hosts" -Value "192.168.137.100  sehatkini.local"
```

---

## MENJALANKAN SERVER 1 (Laptop A)

```powershell
cd "C:\Users\HP\Downloads\tugas-akhir CC"
docker compose -f server1/docker-compose.server1.yml up -d --build
```

Pantau hingga semua container running:
```powershell
docker compose -f server1/docker-compose.server1.yml ps
```

Verifikasi DB Primary bisa diakses dari luar:
```powershell
# Harus muncul: accepting connections
docker exec s1-db-primary pg_isready -U postgres -d sehatkini

# Verifikasi listen_addresses sudah bintang
docker exec s1-db-primary psql -U postgres -c "SHOW listen_addresses;"
```

Harus tampil `*`. Kalau masih `localhost`, jalankan:
```powershell
docker exec s1-db-primary psql -U postgres -c "ALTER SYSTEM SET listen_addresses = '*';"
docker restart s1-db-primary
```

Verifikasi API bisa diakses:
```powershell
Invoke-RestMethod http://192.168.137.10/health
```

---

## MENJALANKAN SERVER 2 (Laptop B)

> Server 1 harus sudah jalan dan healthy sebelum ini dijalankan.

```powershell
# Sesuaikan path project di Laptop B
cd "C:\Users\HP\Downloads\tugas-akhir CC"
docker compose -f server2/docker-compose.server2.yml up -d --build
```

Pantau replica DB (butuh 30-60 detik untuk pg_basebackup selesai):
```powershell
docker logs s2-db-replica -f
```

Tunggu sampai muncul:
```
[replica] Basebackup selesai. Jalankan sebagai standby...
```

Verifikasi replikasi dari Laptop A:
```powershell
docker exec s1-db-primary psql -U postgres -d sehatkini `
  -c "SELECT client_addr, state, sent_lsn, replay_lsn FROM pg_stat_replication;"
```

Harus ada 1 baris dengan `state = streaming` dan `client_addr = 192.168.137.11`.

---

## SKENARIO UJIAN 1
### Worker Dimatikan — Aplikasi Tetap Hidup dan User Tetap Login

**Tujuan:** Nginx LB round-robin ke worker yang masih hidup.

#### Langkah 1 — Login dan simpan token

Di Laptop A:
```powershell
$resp = Invoke-RestMethod -Method POST `
  -Uri "http://sehatkini.local/auth/login" `
  -ContentType "application/json" `
  -Body '{"username":"admin","password":"admin123"}'
$token = $resp.token
Write-Host "Token OK: $($token.Substring(0,20))..."
```

#### Langkah 2 — Loop request pakai token

```powershell
while ($true) {
    try {
        $r = Invoke-RestMethod `
          -Uri "http://sehatkini.local/api/pasien" `
          -Headers @{ Authorization = "Bearer $token" }
        Write-Host "$(Get-Date -f 'HH:mm:ss') OK - $($r.Count) pasien" -ForegroundColor Green
    } catch {
        Write-Host "$(Get-Date -f 'HH:mm:ss') ERROR" -ForegroundColor Red
    }
    Start-Sleep 1
}
```

#### Langkah 3 — Matikan Worker 2 dan 3 saat loop berjalan

Di terminal lain di Laptop A:
```powershell
docker stop s1-worker2 s1-worker3
Write-Host "Worker 2 dan 3 dimatikan"
```

#### Yang diharapkan

Loop tetap mencetak OK — LB otomatis hanya kirim ke Worker 1 dan 4 yang masih hidup.

```powershell
# Hidupkan kembali setelah demo
docker start s1-worker2 s1-worker3
```

---

## SKENARIO UJIAN 2
### Pindah dari Worker 1 ke Worker 2 — User Tidak Logout

**Tujuan:** JWT stateless — token valid di semua worker karena JWT_SECRET sama.

#### Mengapa tidak logout

```
JWT disimpan di KLIEN (browser/app), bukan di server.
Semua worker pakai JWT_SECRET yang sama.
Worker manapun bisa verify token tanpa tanya Redis atau DB.
Pindah worker = tidak ada state yang hilang = tidak logout.
```

#### Langkah 1 — Identifikasi worker mana yang melayani

```powershell
# Lihat access log tiap worker
docker logs s1-worker1 --tail 5
docker logs s1-worker2 --tail 5
```

#### Langkah 2 — Matikan Worker 1 saat request berjalan

```powershell
docker stop s1-worker1
```

Loop request (dari Skenario 1) tetap berjalan.

#### Yang diharapkan

Mungkin ada 1 request yang error (saat koneksi ke Worker 1 putus), lalu langsung OK lagi karena LB kirim ke Worker 2.

**Tidak ada `401 Unauthorized`** = tidak logout.

---

## SKENARIO UJIAN 3
### Server Master Dimatikan — Data Terbaru Ada di Server Backup

#### Langkah 1 — Tambah data baru ke Server 1

```powershell
$resp = Invoke-RestMethod -Method POST `
  -Uri "http://sehatkini.local/auth/login" `
  -ContentType "application/json" `
  -Body '{"username":"admin","password":"admin123"}'
$token = $resp.token

Invoke-RestMethod -Method POST `
  -Uri "http://sehatkini.local/api/pasien" `
  -Headers @{ Authorization = "Bearer $token" } `
  -ContentType "application/json" `
  -Body '{"nama":"Ujian Master Mati","nik":"1111222233334444","lahir":"1990-01-01","gol":"O"}'

Write-Host "Data berhasil ditambahkan ke Server 1"
```

#### Langkah 2 — Verifikasi data sudah di Server 2 (sebelum Server 1 mati)

Di Laptop B:
```powershell
docker exec s2-db-replica psql -U postgres -d sehatkini `
  -c "SELECT nama, nik, created_at FROM pasien ORDER BY created_at DESC LIMIT 3;"
```

Data "Ujian Master Mati" harus sudah ada di Server 2.

#### Langkah 3 — Matikan Server 1 (Laptop A)

```powershell
# Di Laptop A
docker compose -f server1/docker-compose.server1.yml stop
Write-Host "Server 1 MATI"
```

#### Langkah 4 — Verifikasi data masih ada di Server 2

Di Laptop B:
```powershell
docker exec s2-db-replica psql -U postgres -d sehatkini `
  -c "SELECT nama, nik, created_at FROM pasien ORDER BY created_at DESC LIMIT 3;"
```

Data "Ujian Master Mati" masih ada. Ini membuktikan WAL streaming berhasil menyalin data sebelum Server 1 mati.

#### Langkah 5 — Akses aplikasi via Server 2

```powershell
Invoke-RestMethod http://192.168.137.11/health
```

Harus muncul `{"status":"ok","server":"2"}`.

---

## SKENARIO UJIAN 4
### Semua Skenario di 2 Laptop (End-to-End)

#### Setup

```
Laptop A (192.168.137.10) : Server 1 — docker compose server1
Laptop B (192.168.137.11) : Server 2 — docker compose server2
Klien                     : browser atau k6 di salah satu laptop
Target URL                : http://sehatkini.local (via IP virtual 192.168.137.100)
```

#### Urutan demo

1. Akses `http://sehatkini.local` — dilayani Server 1
2. Login → dapat token
3. Matikan beberapa worker di Server 1 → app tetap jalan
4. Tambah data baru
5. Matikan Server 1 sepenuhnya
6. Akses `http://sehatkini.local` — kini dilayani Server 2 (Keepalived pindahkan VIP)
7. Data yang baru ditambahkan tadi masih ada di Server 2

---

## TROUBLESHOOTING

| Masalah | Penyebab | Solusi |
|---|---|---|
| DB replica terus "no response" | Server 1 belum `listen_addresses='*'` | `docker exec s1-db-primary psql -U postgres -c "ALTER SYSTEM SET listen_addresses='*';"` lalu `docker restart s1-db-primary` |
| ping antar laptop timeout | Firewall Windows | Jalankan `netsh advfirewall set allprofiles state off` sebagai Administrator |
| IP berubah setelah restart | DHCP otomatis ganti IP | Set IP statis dengan `netsh interface ip set address` |
| Container restart terus | Dependensi tidak terpenuhi | Jalankan `docker compose logs` untuk lihat error spesifik |
| Keepalived tidak ada di Docker Hub | Image tidak ditemukan | Ganti ke `--network host` Alpine dengan script manual |
