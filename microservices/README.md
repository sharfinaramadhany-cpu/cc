# Minggu 4 - Microservices (Partial Failure Simulation)

```
Pengguna / k6 ──► frontend_katalog (Nginx, :8080) ──internal_net──► backend_pembayaran (Node, :3000)
                  public_net + internal_net                         internal_net saja (tanpa port ke luar)
```

- `frontend_katalog`: halaman katalog + gerbang ke backend. Hidup walau backend mati.
- `backend_pembayaran`: `GET /status`, `POST /bayar`. Hanya bisa dijangkau dari frontend.

## Cara demo (3 terminal, dari folder `microservices`)

**Terminal 1 - jalankan**
```
docker compose up -d --build
docker ps
```
Buka http://localhost:8080 : tombol **Beli** aktif, chip "Pembayaran: normal".

**Terminal 2 - beban 1000 VU**
```
k6 run loadtest-microservices.js
```

**Terminal 3 - pantau, lalu matikan pembayaran (sekitar menit pertama)**
```
.\cek-status.ps1
docker stop backend_pembayaran
```
Yang terlihat: baris berubah dari `pembayaran=up` ke `pembayaran=down`, tetap `HTTP 200`.
Di browser: banner kuning, tombol Beli abu-abu. Untuk memulihkan: `docker start backend_pembayaran`
(kembali normal dalam sekitar 1-6 detik).

## Bukti untuk laporan
- Ringkasan k6: `respon_5xx = 0`, `http_req_failed = 0%`, `respon_pembayaran_degradasi > 0`.
- `curl.exe -i http://localhost:8080/api/pembayaran/status` : `HTTP 200` + `X-Pembayaran: down`.
- `docker ps -a --filter name=backend_pembayaran` : backend `Exited`, `frontend_katalog` tetap `Up`.
- `docker logs frontend_katalog --tail 20` : Nginx mencatat "backend_pembayaran could not be resolved", tetapi klien tetap menerima 200.

## Mengapa tidak ada error 500?
1. **Resolve DNS saat request** (`resolver 127.0.0.11` + variabel di `proxy_pass`): Nginx tidak crash walau backend tidak ada.
2. **Timeout pendek + `error_page ... = @pembayaran_down`**: kegagalan upstream (500/502/503/504) diganti jawaban 200 `{"tersedia":false}`.
3. **Frontend ikut berdegradasi**: JS membaca status tiap 3 detik, lalu mengabu-abukan tombol dan menampilkan banner.
4. Micro-cache 1 detik pada status, agar 1000 pengguna tidak membanjiri backend.

Catatan: `POST /bayar` saat backend mati membalas **503** + pesan ramah (disengaja), bukan 500. Beban k6 hanya menjelajah katalog.
