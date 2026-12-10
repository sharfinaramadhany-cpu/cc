# 🔄 Aliran Data SehatKini — Satu Alur Terpadu (Minggu 1–6)

> Semua fitur mingguan adalah **satu sistem yang sama**, bukan sistem terpisah.
> Alur di bawah menunjukkan perjalanan setiap request dari klien sampai database,
> melewati semua lapisan yang diaktifkan bertahap setiap minggu.

---

## 1. Diagram Alur Utama (Satu Alur Terpadu)

```
┌─────────────────────────────────────────────────────────────────────────┐
│  KLIEN (Browser / Mobile App Expo / k6 Load Tester)                     │
│  IP: 192.168.1.x  —  Kirim request ke 192.168.1.10:3001                 │
└───────────────────────────┬─────────────────────────────────────────────┘
                            │  HTTP Request
                            ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  [CDN EDGE — Minggu 6]  Nginx Proxy Cache                               │
│  IP: 172.23.0.2  port host: 8080                                        │
│  CPU: 0.5 core  RAM: 128 MB  Cache: 200 MB (tmpfs)                      │
│                                                                         │
│  Request aset statis? (GET /media/*)                                    │
│       ├── Cache HIT  ──→ Kirim dari RAM (<5ms)  ──→ KLIEN               │
│       └── Cache MISS ──→ Ambil dari Origin Server ──→ Simpan ──→ KLIEN  │
│                                                                         │
│  Request API? (POST /auth/login, GET /api/*)                            │
│       └──────────────────────────────────────────────────────────────── │
└───────────────────────────┬─────────────────────────────────────────────┘
                            │  Hanya request API yang lolos
                            ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  [LOAD BALANCER — Minggu 1 & 2]  Nginx + Docker Swarm Ingress           │
│  IP: 10.0.0.2  port host: 3001  (Swarm VIP: 192.168.1.10)              │
│  CPU: 0.5 core  RAM: 64 MB                                              │
│                                                                         │
│  Strategy: Round Robin ke semua replika API yang sehat                  │
│  Failover: Swarm Manager (RAFT) deteksi node mati                       │
│       → Reschedule container ke node lain dalam < 30 detik              │
│  Stateless: JWT di header → replika manapun bisa handle request         │
└───────────────────────────┬─────────────────────────────────────────────┘
                            │  Diteruskan ke salah satu replika API
                            ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  [API SERVER × N — Minggu 2 & 3]  Node.js / Express                    │
│  IP: 10.0.0.10–19  port internal: 3000                                 │
│  CPU: 0.5 core/replika  RAM: 256 MB/replika                             │
│  Replika: 1 (normal) sampai 10 (saat beban puncak)                     │
│                                                                         │
│  ┌─────────────────────────────────────────────────────────────────┐    │
│  │  MIDDLEWARE 1 — Auth Check                                      │    │
│  │  POST /auth/login → verify bcrypt di DB Primary                 │    │
│  │  GET/POST /api/* → verify JWT HMAC-SHA256 (stateless)           │    │
│  │  Rate limit: Redis INCR (shared semua replika)                  │    │
│  └───────────────────────────┬─────────────────────────────────────┘    │
│                              │                                          │
│  ┌─────────────────────────────────────────────────────────────────┐    │
│  │  MIDDLEWARE 2 — Cache Check (Minggu 5)                          │    │
│  │  Cek Redis: cacheGet(key)                                       │    │
│  │       ├── HIT  → Kirim data dari Redis → KLIEN (< 50ms)         │    │
│  │       └── MISS → Lanjut ke DB → Simpan ke Redis → KLIEN         │    │
│  └───────────────────────────┬─────────────────────────────────────┘    │
│                              │                                          │
│  ┌─────────────────────────────────────────────────────────────────┐    │
│  │  MIDDLEWARE 3 — Shard Router (Minggu 6)                         │    │
│  │  SHARD_COUNT=4 aktif?                                           │    │
│  │       ├── YA  → shardOf(pasien_id) % 4                          │    │
│  │       │        → konsultasi_shard_N / rekam_medis_shard_N       │    │
│  │       └── TIDAK → tabel biasa (konsultasi, rekam_medis)         │    │
│  └───────────────────────────┬─────────────────────────────────────┘    │
│                              │                                          │
│  ┌─────────────────────────────────────────────────────────────────┐    │
│  │  MICROSERVICE CHECK (Minggu 4)                                  │    │
│  │  Request ke /api/bayar → fetch() ke backend_pembayaran          │    │
│  │       ├── Sukses → Proses pembayaran                            │    │
│  │       └── Gagal  → Degradasi anggun (tombol abu-abu, no 500)    │    │
│  └───────────────────────────┬─────────────────────────────────────┘    │
└───────────────────────────────┼─────────────────────────────────────────┘
                                │
           ┌────────────────────┼────────────────────┐
           │ TULIS (INSERT/     │                     │ BACA (SELECT)
           │ UPDATE/DELETE)     │                     │
           ▼                   │                     ▼
┌──────────────────────┐       │       ┌──────────────────────────┐
│  REDIS CACHE         │       │       │  PostgreSQL REPLICA       │
│  [Minggu 5]          │       │       │  (Server Backup — Baca)   │
│  IP: 10.0.0.6        │       │       │  IP: 172.20.0.3           │
│  port: 6379          │       │       │  port host: 5435          │
│  CPU: 0.2 core       │       │       │  CPU: 0.5 core            │
│  RAM: 96 MB          │       │       │  RAM: 256 MB              │
│  maxmemory: 64 MB    │       │       │  Mode: Hot Standby        │
│  policy: allkeys-lru │       │       │  READ-ONLY queries        │
│                      │       │       │  Sync: WAL streaming      │
│  Keys:               │       │       └──────────────┬───────────┘
│  - list:*:*          │       │                      │
│  - ringkasan         │       │                WAL stream
│  - konsultasi-detail │       │                (real-time)
│  - ratelimit:login:* │       │                      │
└──────────────────────┘       │                      ▼
                               │       ┌──────────────────────────┐
                               └──────►│  PostgreSQL PRIMARY       │
                                       │  (Master — Tulis & Baca) │
                                       │  IP: 172.20.0.2           │
                                       │  port host: 5434          │
                                       │  CPU: 1.0 core            │
                                       │  RAM: 512 MB              │
                                       │  wal_level: replica       │
                                       │  max_wal_senders: 5       │
                                       │  Tables:                  │
                                       │  - pasien                 │
                                       │  - dokter                 │
                                       │  - konsultasi (+ shards)  │
                                       │  - rekam_medis (+ shards) │
                                       │  - pengguna               │
                                       │  - audit_log              │
                                       └──────────────────────────┘
```

---

## 2. Detail Aliran Per Jenis Request

### A. Login (POST /auth/login)

```
Klien ──► CDN Edge (lewat) ──► Nginx LB ──► API replika-N
  │
  ├─► Redis: cek rate limit (ratelimit:login:{IP})
  │     ├── Sudah ≥ 8x dalam 1 menit → 429 Too Many Requests
  │     └── OK → lanjut
  │
  ├─► PostgreSQL Primary: SELECT WHERE username=? AND crypt(password)
  │     ├── Gagal → Redis INCR counter → 401 Unauthorized
  │     └── Sukses → buat JWT token (HS256, exp 12 jam)
  │
  └─► Klien menerima: { token, user }
      Token disimpan di klien → dipakai untuk semua request berikutnya
      Tidak ada session di server → stateless → replika manapun bisa proses
```

### B. Baca Data (GET /api/pasien)

```
Klien ──► CDN Edge (lewat) ──► Nginx LB ──► API replika-N
  │
  ├─► Verify JWT (di memori API, tanpa DB)
  │
  ├─► Redis: cacheGet("list:pasien:50:0")
  │     ├── HIT  → kirim JSON langsung ke klien  ⏱ < 50ms
  │     └── MISS → lanjut ke DB
  │
  ├─► PostgreSQL Replica: SELECT * FROM pasien LIMIT 50
  │
  ├─► Redis: cacheSet("list:pasien:50:0", data, TTL=60s)
  │
  └─► Klien menerima data  X-Cache: MISS
```

### C. Tambah Data (POST /api/konsultasi)

```
Klien ──► Nginx LB ──► API replika-N
  │
  ├─► Verify JWT
  │
  ├─► Cek SHARD_COUNT > 0?
  │     ├── YA:  shardOf(pasien_id) % 4 = N
  │     │        → INSERT INTO konsultasi_shard_N
  │     └── TIDAK: INSERT INTO konsultasi
  │
  ├─► PostgreSQL Primary: INSERT ... RETURNING *
  │
  ├─► Redis: cacheDel("list:konsultasi:*")
  │     (invalidasi cache agar tidak stale)
  │
  └─► Klien menerima: 201 Created + data baru
```

### D. Aset Statis Foto Dokter (GET /media/foto/dr-anita.jpg)

```
Klien ──► CDN Edge Nginx (port 8080)
  │
  ├─► Cek cache /var/cache/nginx/cdn
  │     ├── HIT  → kirim dari RAM (tmpfs, 200MB)   ⏱ < 5ms
  │     │          header: X-Cache-Status: HIT
  │     │          Origin Server I/O = 0
  │     └── MISS → proxy ke Origin Server (port 8081)
  │                 Origin kirim file → Edge simpan di cache
  │                 header: X-Cache-Status: MISS
  │
  └─► Klien menerima file gambar
```

### E. Proses Pembayaran (Microservices — Minggu 4)

```
Klien (1000 VU) ──► frontend_katalog (172.21.0.2:8080)
  │
  ├─► Tampilkan halaman katalog (selalu sukses, dari file statis)
  │
  └─► Tombol "Beli" di-klik:
        fetch("http://backend_pembayaran/bayar", {method:"POST"})
          │
          ├── backend_pembayaran HIDUP  → proses pembayaran → 200 OK
          └── backend_pembayaran MATI  → fetch gagal (network error)
                │
                └─► frontend menangkap error
                    → tampilkan: "Sistem pembayaran sedang gangguan"
                    → tombol "Beli" berubah abu-abu
                    → TIDAK muncul error 500 ke user
                    → Halaman katalog tetap berjalan normal
```

---

## 3. Aliran WAL Streaming (Server Backup / Replikasi)

```
PostgreSQL PRIMARY                    PostgreSQL REPLICA (Backup)
─────────────────                     ───────────────────────────
INSERT/UPDATE/DELETE                  
        │                             
        ▼                             
  WAL (Write-Ahead Log)               
  di disk primary                     
        │                             
        ├──── WAL stream ────────────► replikator@replica:5432
        │      (real-time)                    │
        │                             pg_basebackup (saat boot)
        │                                     │
        │                             Data identik dengan primary
        │                                     │
        │                             hot_standby = on
        │                             → menerima SELECT query
        │                             → menolak INSERT/UPDATE/DELETE
        │
  pg_stat_replication:
  client_addr = 172.20.0.3
  state = streaming
  sync_state = async
  sent_lsn ≈ replay_lsn  (lag hampir nol)

FAILOVER (saat Primary mati):
  Primary mati ──► Replica tetap berjalan
  API: DATABASE_REPLICA_URL masih bisa SELECT
  Data tidak hilang (semua sudah di-replay ke replica)
  Untuk promosi replica menjadi primary: pg_ctl promote
```

---

## 4. Aliran Autoscale (Minggu 2)

```
autoscale.ps1 (berjalan di Manager Node)
        │
        ▼ setiap 5 detik
  docker stats API containers
        │
        ├─► CPU rata-rata > 50%?
        │       └── YA → docker compose up --scale api=N+2
        │                 Swarm distribusi replika baru ke VM1/2/3
        │
        └─► CPU rata-rata < 20%?
                └── YA → docker compose up --scale api=N-1
                          (minimum 1 replika)

Stateless login (kunci tidak berantakan saat scale):
  - JWT disimpan di klien, bukan di server
  - Rate limit counter disimpan di Redis (bukan in-memory)
  - Replika baru langsung bisa handle request tanpa warm-up
  - Sesi pengguna TIDAK terputus saat scale up/down
```

---

## 5. Aliran Shard Database (Minggu 6)

```
API menerima request INSERT konsultasi untuk pasien_id:
  "11111111-1111-1111-1111-111111111111"
        │
        ▼
  hex("11111111") = 0x11111111
  parseInt("11111111", 16) = 286331153
  286331153 % 4 = 1
        │
        ▼
  INSERT INTO konsultasi_shard_1 (...)

Distribusi 4 shard (masing-masing ~25% data):
  konsultasi_shard_0  ←── pasien_id hash % 4 == 0
  konsultasi_shard_1  ←── pasien_id hash % 4 == 1
  konsultasi_shard_2  ←── pasien_id hash % 4 == 2
  konsultasi_shard_3  ←── pasien_id hash % 4 == 3

  Hal yang sama berlaku untuk rekam_medis_shard_0..3

Query SELECT dengan pasien_id tertentu:
  PostgreSQL query planner → partition pruning
  → hanya scan 1 shard (bukan semua 4)
  → lebih cepat untuk dataset besar
```
