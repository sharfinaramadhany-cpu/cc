# 📐 Arsitektur & Peta Jaringan SehatKini
> On-Premise · Docker Swarm · 2 Laptop / 3 VM · Tanpa Cloud

---

## 1. Topologi Fisik — 2 Laptop, 3 Node

```
┌─────────────────────────────────────────────────────────────────────┐
│                     JARINGAN Wi-Fi / LAN LOKAL                      │
│                        192.168.1.0/24                               │
│                                                                     │
│   ┌──────────────────────────┐    ┌────────────────────────────┐    │
│   │  LAPTOP A                │    │  LAPTOP B                  │    │
│   │  RAM: 8 GB (fisik)       │    │  RAM: 8 GB (fisik)         │    │
│   │  CPU: 4 core             │    │  CPU: 4 core               │    │
│   │  IP: 192.168.1.10        │    │  IP: 192.168.1.11          │    │
│   │                          │    │                            │    │
│   │  ┌────────────────────┐  │    │  ┌──────────────────────┐  │    │
│   │  │ VM1 — NODE 1       │  │    │  │ VM2 — NODE 2         │  │    │
│   │  │ SWARM MANAGER      │  │    │  │ SWARM WORKER         │  │    │
│   │  │ (Master)           │  │    │  │                      │  │    │
│   │  │ RAM: 3 GB          │  │    │  │ RAM: 3 GB            │  │    │
│   │  │ CPU: 2 core        │  │    │  │ CPU: 2 core          │  │    │
│   │  │ IP: 192.168.1.10   │  │    │  │ IP: 192.168.1.11     │  │    │
│   │  └────────────────────┘  │    │  └──────────────────────┘  │    │
│   │                          │    │                            │    │
│   │  ┌────────────────────┐  │    │  ┌──────────────────────┐  │    │
│   │  │ VM3 — NODE 3       │  │    │  │  OS Host Laptop B    │  │    │
│   │  │ SWARM WORKER       │  │    │  │  (sisa RAM OS)       │  │    │
│   │  │ (Cadangan/Backup)  │  │    │  └──────────────────────┘  │    │
│   │  │ RAM: 3 GB          │  │    └────────────────────────────┘    │
│   │  │ CPU: 2 core        │  │                                      │
│   │  │ IP: 192.168.1.12   │  │                                      │
│   │  └────────────────────┘  │                                      │
│   │                          │                                      │
│   │  OS Host Laptop A        │                                      │
│   │  (sisa RAM OS)           │                                      │
│   └──────────────────────────┘                                      │
│                                                                     │
│   [ Router / Access Point ]                                         │
│   Gateway: 192.168.1.1                                              │
└─────────────────────────────────────────────────────────────────────┘

Klien (Browser / Mobile / k6):
  → Terhubung ke jaringan yang sama
  → Akses ke 192.168.1.10:3001 (Swarm Ingress)
```

---

## 2. Peran Setiap Node

| Node | Peran Swarm | Peran Aplikasi | IP | RAM VM | CPU VM |
|------|-------------|----------------|----|--------|--------|
| **VM1** | **Manager (Master)** | Swarm Ingress, DB Primary, Nginx LB, Redis | 192.168.1.10 | 3 GB | 2 core |
| **VM2** | Worker | API replika, CDN Edge | 192.168.1.11 | 3 GB | 2 core |
| **VM3** | Worker **(Cadangan)** | API replika, DB Replica/Backup | 192.168.1.12 | 3 GB | 2 core |

> **Siapa yang mengatur perpindahan?**
> Docker Swarm Manager (VM1) menggunakan algoritma **RAFT consensus** untuk memantau kesehatan setiap node.
> Jika VM2 mati → Swarm Manager **otomatis** menjadwalkan ulang container ke VM1 atau VM3 dalam waktu < 10 detik.
> Tidak ada campur tangan manual yang diperlukan.

---

## 3. Peta Jaringan Docker Internal

### 3.1 Overlay Network — `sehatkini-net` (Docker Swarm)

```
Subnet: 10.0.0.0/24   Driver: overlay   Scope: swarm

  10.0.0.2   → Nginx Load Balancer   (VM1)
  10.0.0.5   → PostgreSQL Primary    (VM1, constraint: manager)
  10.0.0.6   → Redis                 (VM1)
  10.0.0.10  → API replika-1         (VM1)
  10.0.0.11  → API replika-2         (VM2)
  10.0.0.12  → API replika-3         (VM3)
  10.0.0.13+ → API replika-4..10     (VM1/2/3, saat scale-up)
```

### 3.2 Bridge Network — `replica-net` (Server Backup)

```
Subnet: 172.20.0.0/24   Driver: bridge

  172.20.0.2  → db-primary    port host: 5434
  172.20.0.3  → db-replica    port host: 5435
  172.20.0.4  → API           port host: 3003
  172.20.0.5  → Redis         port: 6379
```

### 3.3 Bridge Network — CDN Edge

```
Subnet: 172.23.0.0/24   Driver: bridge

  172.23.0.2  → Edge Nginx (CDN cache 200MB RAM)   port host: 8080
  172.23.0.3  → Origin Server (file statis)         port host: 8081
```

### 3.4 Bridge Network — Microservices

```
public_net:   172.21.0.0/24
  172.21.0.2  → frontend_katalog   port host: 8082

internal_net: 172.22.0.0/24  (isolated, no internet)
  172.22.0.3  → backend_pembayaran (tidak ada port ke luar)
```

### 3.5 Bridge Network — Sharding

```
Subnet: 172.24.0.0/24   Driver: bridge

  172.24.0.2  → db-shard (PostgreSQL, 4 HASH partisi)   port: 5433
  172.24.0.3  → API shard                                port: 3002
  172.24.0.4  → Redis shard                              port: 6380
```

---

## 4. Spesifikasi Resource Per Container

> Budget total tidak boleh melebihi RAM laptop. Kalkulasi untuk laptop **8 GB RAM**.

```
┌──────────────────────────────────────────────────────────────────┐
│  BUDGET RAM — SKENARIO PUNCAK (10 API replika)                   │
├─────────────────────────────┬──────────┬──────────┬─────────────┤
│ Komponen                    │ CPU Limit│ RAM Limit│ Jumlah      │
├─────────────────────────────┼──────────┼──────────┼─────────────┤
│ OS + Docker Desktop (host)  │ —        │ ~1500 MB │ overhead    │
│ Nginx Load Balancer         │ 0.5 core │  64 MB   │ ×1 =  64 MB │
│ API (Node.js)               │ 0.5 core │ 256 MB   │ ×10= 2560 MB│
│ Redis                       │ 0.2 core │  96 MB   │ ×1 =  96 MB │
│ PostgreSQL Primary          │ 1.0 core │ 512 MB   │ ×1 = 512 MB │
│ PostgreSQL Replica          │ 0.5 core │ 256 MB   │ ×1 = 256 MB │
│ CDN Edge Nginx              │ 0.5 core │ 128 MB   │ ×1 = 128 MB │
│ k6 Load Tester + buffer     │ —        │ ~600 MB  │ overhead    │
├─────────────────────────────┼──────────┼──────────┼─────────────┤
│ TOTAL TERPAKAI (worst case) │          │ ~5716 MB │ ✅ < 8 GB   │
│ Sisa buffer                 │          │ ~2284 MB │             │
└─────────────────────────────┴──────────┴──────────┴─────────────┘

Normal ops (3 API replika):
  Total ≈ 3156 MB — sisa ~4844 MB untuk sistem dan tools lain.
```

---

## 5. Port yang Dibuka ke Luar (Host Ports)

| Port | Layanan | Dipakai Saat |
|------|---------|--------------|
| **3001** | Nginx LB → API (endpoint utama) | Semua minggu |
| **3002** | API Shard langsung | Minggu 6 (sharding) |
| **3003** | API Replica langsung | Server Backup |
| **5432** | PostgreSQL standar | Dev/debug |
| **5434** | PostgreSQL Primary | Server Backup |
| **5435** | PostgreSQL Replica | Server Backup |
| **6379** | Redis | Minggu 5 (cache) |
| **6380** | Redis Shard | Minggu 6 (shard) |
| **8080** | CDN Edge / frontend_katalog | Minggu 4 & 6 |
| **8081** | Origin Server (bypass CDN) | Minggu 6 Tahap 1 |

---

## 6. Kapan Pindah dari Set 1 ke Set 2?

```
SET 1 = Container berjalan di VM2 (Worker normal)
SET 2 = Container berpindah ke VM3 (Cadangan)

Siapa yang mengatur: Docker Swarm Manager (VM1)

Trigger perpindahan otomatis:
  ┌──────────────────────────────────────────────────────┐
  │ VM2 tidak merespons heartbeat selama > 5 detik       │
  │   → Swarm Manager tandai VM2 sebagai "Down"          │
  │   → Scheduler cari node sehat (VM1 atau VM3)         │
  │   → Container dari VM2 dibuat ulang di VM3           │
  │   → Proses selesai dalam < 30 detik                  │
  │   → Sesi login pengguna TIDAK terputus               │
  │     (JWT stateless + Redis shared di VM1)            │
  └──────────────────────────────────────────────────────┘

Trigger perpindahan manual (Minggu 2 — Scale):
  docker service scale sehatkini_api=10
  → Swarm distribusi 10 replika ke VM1, VM2, VM3
```
