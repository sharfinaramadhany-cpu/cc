# Arsitektur SehatKini - Mermaid Live

Paste masing-masing blok ke **https://mermaid.live**

---

## Diagram 1 - Peta Jaringan Lengkap (sesuai desain final)

```mermaid
graph TB
    classDef user    fill:#1a1a2e,stroke:#9a76db,color:#e0e0ff
    classDef dns     fill:#1a0a1a,stroke:#d29922,color:#ffd700
    classDef router  fill:#1a0a00,stroke:#ffa657,color:#ffd700
    classDef fw      fill:#2a0010,stroke:#ff6b9d,color:#ffccdd
    classDef cdn     fill:#0a1a0a,stroke:#3fb950,color:#90ee90
    classDef lb      fill:#0a0a2a,stroke:#1f6feb,color:#87ceeb
    classDef worker  fill:#002200,stroke:#238636,color:#90ee90
    classDef redis   fill:#1a1000,stroke:#d29922,color:#ffd700
    classDef backend fill:#001a1a,stroke:#26c6da,color:#87d7ff
    classDef dbpri   fill:#2a0000,stroke:#da3633,color:#ffaaaa
    classDef dbrep   fill:#002200,stroke:#2ea043,color:#90ee90
    classDef shard   fill:#001a00,stroke:#3fb950,color:#98fb98
    classDef kp      fill:#0a0a2a,stroke:#8957e5,color:#d8b4fe
    classDef s1box   fill:#0d1117,stroke:#1f6feb,color:#e6edf3
    classDef s2box   fill:#0d1117,stroke:#2ea043,color:#e6edf3

    USER["Pengguna / Browser
    http://sehatkini.local"]:::user

    DNS["DNS: sehatkini.local
    IP Virtual: 192.168.137.100
    Menunjuk ke Server 1 aktif
    Pindah ke Server 2 saat Master mati"]:::dns

    ROUTER["ROUTER / SWITCH LAN
    192.168.1.1
    LAN kabel
    Hubungkan Server 1 dan Server 2"]:::router

    subgraph S1["SERVER 1 - MASTER AKTIF - 192.168.137.10 - HP AMD Ryzen 5 5500U 8GB NVMe 512GB - VM 2vCPU 4096MB - Batas Container 1.9vCPU 2384MB"]

        subgraph S1_GK["GERBANG KEAMANAN"]
            S1_FW["Firewall + HTTPS Nginx
            0.05 vCPU | 32 MB
            Rate limit login 10r/m
            Rate limit API 100r/s
            Security headers HSTS"]:::fw
        end

        subgraph S1_CDN["CDN"]
            S1_CDN_EDGE["CDN Edge Cache
            0.1 vCPU | 128 MB
            Cache 100MB tmpfs TTL 1jam
            HIT: dari RAM kurang 5ms"]:::cdn
            S1_ORI["Origin Statis
            0.05 vCPU | 32 MB
            File foto dokter banner"]:::cdn
        end

        subgraph S1_LB["LOAD BALANCER + HEALTH CHECK"]
            S1_LB_SVC["Load Balancer Nginx
            0.1 vCPU | 48 MB
            Round Robin ke 4 Worker
            Health check tiap 2 detik"]:::lb
        end

        subgraph S1_FE["FRONT END"]
            S1_W1["Worker 1
            0.15 vCPU | 192 MB
            Node.js Express
            JWT stateless"]:::worker
            S1_W2["Worker 2
            0.15 vCPU | 192 MB
            JWT stateless"]:::worker
            S1_W3["Worker 3
            0.15 vCPU | 192 MB
            JWT stateless"]:::worker
            S1_W4["Worker 4
            0.15 vCPU | 192 MB
            JWT stateless"]:::worker
        end

        subgraph S1_SES["LOGIN / SESI - JWT Stateless"]
            S1_REDIS["Redis 7 Primary
            0.1 vCPU | 96 MB
            Rate limit login shared
            Cache data API
            JWT_SECRET sama semua worker"]:::redis
        end

        subgraph S1_BE["BACKEND"]
            S1_PAY["Backend Pembayaran
            0.1 vCPU | 128 MB
            internal network only
            Degradasi anggun jika mati"]:::backend
        end

        subgraph S1_DB["DATABASE - SHARDING hash pasien_id"]
            S1_SR["Shard Router
            0.1 vCPU | 96 MB
            HASH pasien_id mod 4
            Monitor distribusi 30 detik"]:::shard
            S1_DB1["Shard 1 PostgreSQL 16 primary
            0.15 vCPU | 256 MB
            25pct data hash mod4=0"]:::dbpri
            S1_DB2["Shard 2 PostgreSQL 16 primary
            0.15 vCPU | 256 MB
            25pct data hash mod4=1"]:::dbpri
            S1_DB3["Shard 3 PostgreSQL 16 primary
            0.15 vCPU | 256 MB
            25pct data hash mod4=2"]:::dbpri
            S1_DB4["Shard 4 PostgreSQL 16 primary
            0.15 vCPU | 256 MB
            25pct data hash mod4=3"]:::dbpri
        end

        subgraph S1_FAIL["PENGATUR FAILOVER"]
            S1_KA["Keepalived
            0.05 vCPU | 16 MB
            MASTER priority 100
            IP Virtual 192.168.137.100
            Heartbeat VRRP tiap 1 detik"]:::kp
            S1_WD["Watchdog
            0.05 vCPU | 16 MB
            Monitor health tiap 2 detik
            Kirim sinyal ke Server 2"]:::kp
        end

    end

    subgraph S2["SERVER 2 - BACKUP SIAGA - 192.168.137.11 - Intel Pentium 6405U 8GB SSD 512GB - VM 2vCPU 4016MB - Batas Container 1.9vCPU 2384MB"]

        subgraph S2_GK["GERBANG KEAMANAN"]
            S2_FW["Firewall + HTTPS Nginx
            0.05 vCPU | 32 MB
            Identik dengan Server 1"]:::fw
        end

        subgraph S2_CDN["CDN"]
            S2_CDN_EDGE["CDN Edge Cache
            0.1 vCPU | 128 MB
            Identik dengan Server 1"]:::cdn
            S2_ORI["Origin Statis
            0.05 vCPU | 32 MB"]:::cdn
        end

        subgraph S2_LB["LOAD BALANCER + HEALTH CHECK"]
            S2_LB_SVC["Load Balancer Nginx
            0.1 vCPU | 48 MB
            Round Robin ke 4 Worker"]:::lb
        end

        subgraph S2_FE["FRONT END"]
            S2_W1["Worker 1
            0.15 vCPU | 192 MB
            Node.js Express
            JWT stateless"]:::worker
            S2_W2["Worker 2
            0.15 vCPU | 192 MB
            JWT stateless"]:::worker
            S2_W3["Worker 3
            0.15 vCPU | 192 MB
            JWT stateless"]:::worker
            S2_W4["Worker 4
            0.15 vCPU | 192 MB
            JWT stateless"]:::worker
        end

        subgraph S2_SES["LOGIN / SESI - JWT Stateless"]
            S2_REDIS["Redis 7 Replica
            0.1 vCPU | 96 MB
            Sinkron dari Redis Server 1
            JWT_SECRET sama dengan Server 1"]:::redis
        end

        subgraph S2_BE["BACKEND"]
            S2_PAY["Backend Pembayaran
            0.1 vCPU | 128 MB
            Identik dengan Server 1"]:::backend
        end

        subgraph S2_DB["DATABASE - SHARDING hash pasien_id"]
            S2_SR["Shard Router
            0.1 vCPU | 96 MB
            Monitor distribusi replica"]:::shard
            S2_DB1["Shard 1 PostgreSQL 16 replica
            0.15 vCPU | 256 MB
            Sinkron real-time dari Shard 1 S1"]:::dbrep
            S2_DB2["Shard 2 PostgreSQL 16 replica
            0.15 vCPU | 256 MB
            Sinkron real-time dari Shard 2 S1"]:::dbrep
            S2_DB3["Shard 3 PostgreSQL 16 replica
            0.15 vCPU | 256 MB
            Sinkron real-time dari Shard 3 S1"]:::dbrep
            S2_DB4["Shard 4 PostgreSQL 16 replica
            0.15 vCPU | 256 MB
            Sinkron real-time dari Shard 4 S1"]:::dbrep
        end

        subgraph S2_FAIL["PENGATUR FAILOVER"]
            S2_KA["Keepalived
            0.05 vCPU | 16 MB
            BACKUP priority 90
            Ambil VIP saat Server 1 mati
            Heartbeat VRRP tiap 1 detik"]:::kp
            S2_WD["Watchdog
            0.05 vCPU | 16 MB
            Monitor Server 1 tiap 2 detik
            Ambil alih jika Server 1 mati 3x"]:::kp
        end

    end

    USER -->|"http://sehatkini.local"| DNS
    DNS  -->|"resolve ke IP Virtual 192.168.137.100"| ROUTER
    ROUTER -->|"ke Server 1 aktif port 80/443"| S1_FW
    ROUTER -->|"ke Server 2 siaga port 80/443"| S2_FW

    S1_FW -->|"req auth /auth/login rate limited"| S1_LB_SVC
    S1_FW -->|"GET /media/ ke CDN"| S1_CDN_EDGE
    S1_CDN_EDGE -->|"Cache MISS ambil dari Origin"| S1_ORI

    S1_LB_SVC -->|"Round Robin"| S1_W1
    S1_LB_SVC -->|"Round Robin"| S1_W2
    S1_LB_SVC -->|"Round Robin"| S1_W3
    S1_LB_SVC -->|"Round Robin"| S1_W4

    S1_W1 -->|"rate limit cek dan cache"| S1_REDIS
    S1_W2 -->|"rate limit cek dan cache"| S1_REDIS
    S1_W3 -->|"rate limit cek dan cache"| S1_REDIS
    S1_W4 -->|"rate limit cek dan cache"| S1_REDIS

    S1_W1 -->|"request pembayaran"| S1_PAY

    S1_W1 -->|"WRITE INSERT UPDATE DELETE"| S1_SR
    S1_W1 -->|"READ SELECT"| S1_SR
    S1_SR -->|"hash mod4=0"| S1_DB1
    S1_SR -->|"hash mod4=1"| S1_DB2
    S1_SR -->|"hash mod4=2"| S1_DB3
    S1_SR -->|"hash mod4=3"| S1_DB4

    S1_DB1 -->|"WAL streaming real-time ke Server 2"| S2_DB1
    S1_DB2 -->|"WAL streaming real-time ke Server 2"| S2_DB2
    S1_DB3 -->|"WAL streaming real-time ke Server 2"| S2_DB3
    S1_DB4 -->|"WAL streaming real-time ke Server 2"| S2_DB4

    S1_KA -->|"VRRP heartbeat tiap 1 detik"| S2_KA
    S1_WD -->|"cek health Server 2 tiap 2 detik"| S2_WD

    S2_FW -->|"req auth rate limited"| S2_LB_SVC
    S2_FW -->|"GET /media/ ke CDN"| S2_CDN_EDGE
    S2_CDN_EDGE -->|"Cache MISS"| S2_ORI

    S2_LB_SVC -->|"Round Robin"| S2_W1
    S2_LB_SVC -->|"Round Robin"| S2_W2
    S2_LB_SVC -->|"Round Robin"| S2_W3
    S2_LB_SVC -->|"Round Robin"| S2_W4

    S2_W1 -->|"rate limit cek dan cache"| S2_REDIS
    S2_W1 -->|"request pembayaran"| S2_PAY
    S2_W1 -->|"READ dari replica lokal"| S2_SR
    S2_SR -->|"hash mod4=0"| S2_DB1
    S2_SR -->|"hash mod4=1"| S2_DB2
    S2_SR -->|"hash mod4=2"| S2_DB3
    S2_SR -->|"hash mod4=3"| S2_DB4
```

---

## Diagram 2 - Mekanisme Failover

```mermaid
sequenceDiagram
    participant U as Pengguna
    participant VIP as IP Virtual 192.168.137.100
    participant KA1 as Keepalived Server 1
    participant KA2 as Keepalived Server 2
    participant S1 as Server 1 Master
    participant S2 as Server 2 Backup

    Note over U,S2: KONDISI NORMAL
    U->>VIP: http://sehatkini.local
    VIP->>S1: diarahkan ke Server 1 priority 100
    S1-->>U: 200 OK dilayani Server 1
    KA1->>KA2: VRRP heartbeat tiap 1 detik
    S1->>S2: WAL streaming data real-time

    Note over U,S2: SERVER 1 MATI
    S1->>S1: MATI laptop dimatikan

    KA2->>KA2: heartbeat dari Server 1 hilang
    KA2->>KA2: tunggu 3 detik tidak ada respon
    KA2->>VIP: ambil alih IP Virtual 192.168.137.100
    Note over KA2: Server 2 kini jadi MASTER

    U->>VIP: http://sehatkini.local request lanjut
    VIP->>S2: diarahkan ke Server 2 priority 90 yang kini jadi master
    S2-->>U: 200 OK dilayani Server 2
    Note over U: Token JWT lama MASIH VALID
    Note over U: Data terbaru ADA di Server 2
    Note over U: User tidak perlu login ulang
```

---

## Diagram 3 - Alur Login dan Data

```mermaid
sequenceDiagram
    actor User as Pengguna
    participant FW as Firewall Nginx
    participant LB as Load Balancer
    participant W as Worker N
    participant Redis as Redis Cache
    participant DB as DB Primary Shard N

    Note over User,DB: ALUR LOGIN
    User->>FW: POST /auth/login
    FW->>FW: cek rate limit 10r/menit
    FW->>LB: lolos rate limit
    LB->>W: Round Robin ke worker tersedia

    W->>Redis: GET ratelimit:login:IP
    Redis-->>W: counter N

    alt counter lebih dari 8
        W-->>User: 429 Too Many Requests
    else counter aman
        W->>DB: SELECT FROM pengguna WHERE crypt password
        DB-->>W: user ditemukan
        W->>W: buat JWT HMAC-SHA256 exp 12 jam
        W-->>User: 200 OK token
        Note over User: Token disimpan di klien
        Note over User: Tidak ada session di server
    end

    Note over User,DB: ALUR BACA DATA
    User->>LB: GET /api/pasien Bearer token
    LB->>W: ke worker manapun karena stateless
    W->>W: verify JWT lokal tanpa DB
    W->>Redis: GET list:pasien:50:0
    Redis-->>W: HIT atau MISS

    alt Cache HIT
        W-->>User: 200 OK dari Redis kurang 50ms
    else Cache MISS
        W->>DB: SELECT dari shard yang tepat
        DB-->>W: data
        W->>Redis: SET cache TTL 60 detik
        W-->>User: 200 OK data
    end
```

---

## Diagram 4 - WAL Streaming Server 1 ke Server 2

```mermaid
flowchart LR
    subgraph S1["SERVER 1 MASTER"]
        W["Worker tulis data baru"]
        SR1["Shard Router routing"]
        DB1["DB Shard 1 Primary"]
        DB2["DB Shard 2 Primary"]
        DB3["DB Shard 3 Primary"]
        DB4["DB Shard 4 Primary"]
    end

    subgraph WAL["WAL STREAMING REAL-TIME via LAN"]
        WAL1["WAL Shard 1 lag hampir 0"]
        WAL2["WAL Shard 2 lag hampir 0"]
        WAL3["WAL Shard 3 lag hampir 0"]
        WAL4["WAL Shard 4 lag hampir 0"]
    end

    subgraph S2["SERVER 2 BACKUP"]
        SR2["Shard Router routing"]
        R1["DB Shard 1 Replica READ ONLY"]
        R2["DB Shard 2 Replica READ ONLY"]
        R3["DB Shard 3 Replica READ ONLY"]
        R4["DB Shard 4 Replica READ ONLY"]
    end

    subgraph FAIL["JIKA SERVER 1 MATI"]
        F1["Server 1 tidak merespons"]
        F2["Keepalived Server 2 ambil VIP"]
        F3["Data tetap ada di semua replica"]
        F4["Server 2 mulai melayani pengguna"]
    end

    W --> SR1
    SR1 --> DB1 & DB2 & DB3 & DB4
    DB1 --> WAL1 --> R1
    DB2 --> WAL2 --> R2
    DB3 --> WAL3 --> R3
    DB4 --> WAL4 --> R4
    R1 & R2 & R3 & R4 --> SR2

    DB1 -->|"Server 1 mati"| F1
    F1 --> F2 --> F3 --> F4
```
