/**
 * Load test untuk demo sharding (Minggu 6)
 * Menguji:
 *   1. Query per-pasien → partition pruning (hanya scan 1 shard)
 *   2. Query agregat (all-shard scan via tabel induk)
 *   3. Distribusi beban tulis ke shard yang berbeda
 *
 * Jalankan:
 *   node loadtest-shard.js
 *
 * Pastikan server shard sudah berjalan:
 *   docker compose -f docker-compose.shard.yml up -d
 */

import http from 'http';

const BASE_URL   = process.env.BASE_URL   || 'http://localhost:3002';
const DURATION   = parseInt(process.env.DURATION  || '30', 10);  // detik
const CONCURRENCY = parseInt(process.env.CONCURRENCY || '1000', 10);  // default 1000 VU

// Dua pasien_id yang sudah di-seed — shard berbeda berdasarkan HASH
const PASIEN_IDS = [
  '11111111-1111-1111-1111-111111111111',   // shard tertentu
  '11111111-1111-1111-1111-222222222222',   // shard lain
];

let token = null;

// ---- Helper ----
function req(method, path, body) {
  return new Promise((resolve) => {
    const payload = body ? JSON.stringify(body) : null;
    const opts = {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
      },
    };
    const url = new URL(BASE_URL + path);
    const r = http.request({ ...opts, hostname: url.hostname, port: url.port, path: url.pathname }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: data }));
    });
    r.on('error', () => resolve({ status: 0 }));
    if (payload) r.write(payload);
    r.end();
  });
}

async function login() {
  const r = await req('POST', '/auth/login', { username: 'admin', password: 'admin123' });
  if (r.status === 200) {
    token = JSON.parse(r.body).token;
    console.log('[auth] Login berhasil.');
  } else {
    console.error('[auth] Login gagal:', r.status, r.body);
    process.exit(1);
  }
}

// ---- Skenario ----
const scenarios = [
  // Skenario 1: query per pasien → partition pruning (sangat cepat)
  {
    name: 'konsultasi per pasien (partition pruning)',
    run: () => {
      const pid = PASIEN_IDS[Math.floor(Math.random() * PASIEN_IDS.length)];
      return req('GET', `/api/konsultasi?q=${pid}&limit=10`);
    },
  },
  // Skenario 2: rekam medis per pasien
  {
    name: 'rekam_medis per pasien (partition pruning)',
    run: () => {
      const pid = PASIEN_IDS[Math.floor(Math.random() * PASIEN_IDS.length)];
      return req('GET', `/api/rekam_medis?q=${pid}&limit=10`);
    },
  },
  // Skenario 3: list semua konsultasi (all-shard scan via tabel induk)
  {
    name: 'list konsultasi semua shard',
    run: () => req('GET', '/api/konsultasi?limit=50'),
  },
  // Skenario 4: ringkasan agregat
  {
    name: 'ringkasan (agregat semua shard)',
    run: () => req('GET', '/api/ringkasan'),
  },
  // Skenario 5: cek distribusi shard
  {
    name: 'shard stats',
    run: () => req('GET', '/api/shard-stats'),
  },
];

// ---- Runner ----
async function runWorker(stats, end) {
  while (Date.now() < end) {
    const sc = scenarios[Math.floor(Math.random() * scenarios.length)];
    const t0 = Date.now();
    const r  = await sc.run();
    const ms = Date.now() - t0;
    if (!stats[sc.name]) stats[sc.name] = { ok: 0, err: 0, totalMs: 0, min: Infinity, max: 0 };
    const s = stats[sc.name];
    if (r.status >= 200 && r.status < 300) { s.ok++; } else { s.err++; }
    s.totalMs += ms;
    if (ms < s.min) s.min = ms;
    if (ms > s.max) s.max = ms;
  }
}

async function main() {
  console.log(`\nSehatKini Shard Load Test`);
  console.log(`Target  : ${BASE_URL}`);
  console.log(`Durasi  : ${DURATION}s | Concurrency: ${CONCURRENCY}`);
  console.log('─'.repeat(60));

  await login();

  // Tampilkan distribusi shard sebelum test
  const statsBefore = await req('GET', '/api/shard-stats');
  if (statsBefore.status === 200) {
    const data = JSON.parse(statsBefore.body);
    if (data.stats) {
      console.log('\nDistribusi shard sebelum test:');
      data.stats.forEach((s) => console.log(`  ${s.tabel}.${s.shard}: ${s.jumlah_baris} baris (${s.persentase})`));
    }
  }

  console.log('\nMemulai load test...\n');
  const stats = {};
  const endTime = Date.now() + DURATION * 1000;
  await Promise.all(Array.from({ length: CONCURRENCY }, () => runWorker(stats, endTime)));

  console.log('\n' + '═'.repeat(60));
  console.log('HASIL LOAD TEST SHARDING');
  console.log('═'.repeat(60));
  for (const [name, s] of Object.entries(stats)) {
    const total = s.ok + s.err;
    const avg   = total ? (s.totalMs / total).toFixed(1) : '-';
    console.log(`\n📊 ${name}`);
    console.log(`   ✅ OK: ${s.ok}  ❌ Error: ${s.err}  Total: ${total}`);
    console.log(`   ⏱  Avg: ${avg}ms | Min: ${s.min}ms | Max: ${s.max}ms`);
  }
  console.log('\n' + '═'.repeat(60));
}

main().catch(console.error);
