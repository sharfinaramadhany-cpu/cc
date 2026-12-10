# SehatKini - Portal Telemedicine & Rekam Medis Elektronik

```
SehatKini/
  database/sehatkini.sql   skema PostgreSQL + data contoh + akun login
  api/                     backend Node.js (Express)
  mobile/                  aplikasi Expo / React Native
  docker-compose.yml       database + API sekali jalan
```

## 1. Jalankan database dan API (butuh Docker)
Di terminal VS Code, dari folder `SehatKini`:
```
docker compose up --build
```
Cek di browser: http://localhost:3000/health  -> `{"status":"ok"}`

Tanpa Docker: pasang PostgreSQL, lalu
```
createdb sehatkini
psql -d sehatkini -f database/sehatkini.sql
cd api
copy .env.example .env      (Mac/Linux: cp .env.example .env), lalu isi JWT_SECRET
npm install
npm run dev
```

## 2. Jalankan aplikasi mobile
```
cd mobile
npm install
npx expo install @react-native-async-storage/async-storage react-native-safe-area-context
npx expo install --fix
npx expo start
```
Pindai kode QR dengan aplikasi Expo Go. Perintah `npx expo install` memilih versi yang cocok dengan versi Expo Anda.
Jika Expo Go meminta versi SDK yang berbeda: `npx expo install expo@latest` lalu `npx expo install --fix`.

## 3. Isi alamat server di layar Masuk
- Emulator Android: `http://10.0.2.2:3000` (sudah terisi)
- Simulator iOS: `http://localhost:3000`
- HP asli: `http://IP-KOMPUTER-ANDA:3000` (HP dan komputer satu Wi-Fi, izinkan port 3000 di firewall)

## Akun contoh (GANTI sebelum produksi)
| Peran  | Username | Password   | Akses |
|--------|----------|------------|-------|
| admin  | admin    | admin123   | semua |
| dokter | dokter   | dokter123  | kelola pasien, konsultasi, rekam medis (tanpa hapus) |
| pasien | budi     | pasien123  | lihat data sendiri dan buat janji konsultasi |

Ganti password: `UPDATE pengguna SET password_hash = crypt('passwordBaru', gen_salt('bf')) WHERE username = 'admin';`

## Catatan produksi
- Pasang HTTPS (reverse proxy seperti Nginx atau Caddy) dan jangan buka port database ke internet.
- Isi `DATABASE_REPLICA_URL` bila sudah punya replika. Panduan replikasi ada di akhir `sehatkini.sql`.
- Tab Infra di aplikasi adalah simulasi replikasi dan autoscale untuk peragaan, bukan kontrol server asli.
- Chat dan video call sungguhan belum ada. Rencananya WebSocket untuk chat dan WebRTC (mis. LiveKit) untuk video.
