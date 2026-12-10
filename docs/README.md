# 📚 Dokumentasi SehatKini — Tugas Akhir CC

> On-Premise · Docker Swarm · 2 Laptop · Tanpa Cloud

## Daftar Dokumen

| File | Isi |
|------|-----|
| [01-arsitektur-jaringan.md](./01-arsitektur-jaringan.md) | Topologi fisik, peta subnet & IP, RAM/CPU per container, peran setiap node, kapan terjadi perpindahan set |
| [02-aliran-data-flowchart.md](./02-aliran-data-flowchart.md) | Diagram alur terpadu Minggu 1–6, detail per jenis request (login, baca, tulis, CDN, microservices, sharding, WAL, autoscale) |
| [03-tutorial-ujian-2laptop.md](./03-tutorial-ujian-2laptop.md) | Tutorial step-by-step 4 skenario ujian: failover, pindah server tanpa logout, cek backup, demo 2 laptop |

## Arsitektur Singkat

```
[Klien] → [CDN Edge] → [Nginx LB / Swarm Ingress] → [API ×N]
                                                          │
                                              ┌───────────┴───────────┐
                                              ▼                       ▼
                                         [Redis Cache]      [PostgreSQL Primary]
                                                                      │ WAL
                                                                      ▼
                                                          [PostgreSQL Replica/Backup]
```

## Peran Node

| Node | Laptop | IP | Peran |
|------|--------|-----|-------|
| VM1 | Laptop A | 192.168.1.10 | Swarm Manager (Master) |
| VM2 | Laptop B | 192.168.1.11 | Swarm Worker |
| VM3 | Laptop A (VM kedua) | 192.168.1.12 | Swarm Worker (Cadangan) |

## Perintah Paling Sering Dipakai

```powershell
# Deploy
docker stack deploy -c docker-compose.swarm.yml sehatkini

# Pantau
docker service ps sehatkini_api

# Scale
docker service scale sehatkini_api=10

# Health check
Invoke-RestMethod http://192.168.1.10:3001/health
```
