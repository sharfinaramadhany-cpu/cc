/**
 * Load Test CDN SehatKini — Minggu 6
 *
 * Mensimulasikan pengguna aplikasi SehatKini (pasien & dokter) yang
 * membuka halaman aplikasi dan memuat aset statis:
 *   - Foto profil 3 dokter   (~150 KB × 3)
 *   - Banner halaman beranda (~500 KB × 1)
 *   - Ikon aplikasi          (~20  KB × 1)
 *
 * TAHAP 1 — Langsung ke Origin (tanpa CDN):
 *   node loadtest-cdn.js
 *   (BASE_URL default: http://localhost:8081)
 *
 * TAHAP 2 — Melalui Edge CDN:
 *   BASE_URL=http://localhost:8080 node loadtest-cdn.js
 *
 * Yang dibuktikan:
 *   Tahap 1: semua request menekan origin → lambat (bandwidth dibatasi)
 *   Tahap 2: 1 request pertama MISS → origin; selanjutnya HIT dari RAM
 */

import http from 'http';

const BASE_URL    = process.env.BASE_URL    || 'http://localhost:8081';
const CONCURRENCY = parseInt(process.env.CONCURRENCY || '1000');  // default 1000 VU
const DURATION    = parseInt(process.env.DURATION    || '30');  // detik

// Aset statis NYATA yang dipakai aplikasi SehatKini
// (sama seperti yang diminta browser saat buka halaman daftar dokter / konsultasi)
const ASET = [
  '/media/foto/dr-anita-wijaya.jpg',    // foto profil dr. Anita Wijaya, Sp.PD
  '/media/foto/dr-rudi-hartono.jpg',     // foto profil dr. Rudi Hartono
  '/media/foto/dr-maya-lestari.jpg',     // foto profil dr. Maya Lestari, Sp.A
  '/media/banner/beranda.jpg',           // banner halaman beranda SehatKini
  '/media/icon/sehatkini-logo.png',      // ikon aplikasi
];

// Statistik per aset
const stats = {};
ASET.forEach((a) => { stats[a] = { hit: 0, miss: 0, ok: 0, err: 0, totalMs: 0, min: Infinity, max: 0 }; });

function req(path) {
  return new Promise((resolve) => {
    const url = new URL(BASE_URL + path);
    const t0 = Date.now();
    const r = http.request({ hostname: url.hostname, port: url.port || 80, path: url.pathname, method: 'GET' }, (res) => {
      const cacheStatus = res.headers['x-cache-status'] || '';
      const servedBy    = res.headers['x-served-by']    || '';
      res.resume();
      res.on('end', () => {
        resolve({ status: res.statusCode, cache: cacheStatus, servedBy, ms: Date.now() - t0 });
      });
    });
    r.on('error', () => resolve({ status: 0, cache: '', servedBy: '', ms: Date.now() - t0 }));
    r.end();
  });
}

async function worker(endTime) {
  while (Date.now() < endTime) {
    // Simulasi pengguna membuka halaman: muat semua aset sekaligus
    const promises = ASET.map((a) => req(a));
    const results  = await Promise.all(promises);
    results.forEach((r, i) => {
      const s = stats[ASET[i]];
      if (r.status === 200) { s.ok++; } else { s.err++; }
      if (r.cache === 'HIT')  { s.hit++;  }
      if (r.cache === 'MISS') { s.miss++; }
      s.totalMs += r.ms;
      if (r.ms < s.min) s.min = r.ms;
      if (r.ms > s.max) s.max = r.ms;
    });
  }
}

async function main() {
  const mode = BASE_URL.includes('8080') ? 'TAHAP 2 — Edge CDN' : 'TAHAP 1 — Origin Langsung';

  console.log('');
  console.log('═'.repeat(62));
  console.log(`  SehatKini CDN Load Test — ${mode}`);
  console.log('═'.repeat(62));
  console.log(`  Target      : ${BASE_URL}`);
  console.log(`  Concurrency : ${CONCURRENCY} worker`);
  console.log(`  Durasi      : ${DURATION} detik`);
  console.log(`  Aset        : ${ASET.length} aset per iterasi (foto dokter, banner, ikon)`);
  console.log('─'.repeat(62));

  const endTime = Date.now() + DURATION * 1000;
  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker(endTime)));

  console.log('');
  console.log('HASIL:');
  console.log('─'.repeat(62));

  let totalOk = 0, totalErr = 0, totalHit = 0, totalMiss = 0;
  for (const [path, s] of Object.entries(stats)) {
    const total  = s.ok + s.err;
    const avg    = total ? (s.totalMs / total).toFixed(0) : '-';
    const hitPct = total ? ((s.hit / total) * 100).toFixed(1) : '0.0';
    const nama   = path.split('/').pop();
    console.log(`\n  📄 ${nama}`);
    console.log(`     OK: ${s.ok}  Err: ${s.err}  |  HIT: ${s.hit} (${hitPct}%)  MISS: ${s.miss}`);
    console.log(`     Avg: ${avg}ms  Min: ${s.min}ms  Max: ${s.max}ms`);
    totalOk   += s.ok;   totalErr  += s.err;
    totalHit  += s.hit;  totalMiss += s.miss;
  }

  const totalReq  = totalOk + totalErr;
  const hitRatePct = totalReq ? ((totalHit / totalReq) * 100).toFixed(1) : '0.0';
  console.log('');
  console.log('─'.repeat(62));
  console.log(`  TOTAL  Request: ${totalReq}  |  OK: ${totalOk}  Err: ${totalErr}`);
  console.log(`  Cache  HIT: ${totalHit} (${hitRatePct}%)  |  MISS: ${totalMiss}`);
  console.log('═'.repeat(62));

  if (BASE_URL.includes('8080')) {
    console.log('');
    console.log('  ✅ TAHAP 2 selesai. Bandingkan dengan Tahap 1:');
    console.log('     node cdn-edge/loadtest-cdn.js  (tanpa BASE_URL)');
  } else {
    console.log('');
    console.log('  ➡  Lanjut ke Tahap 2 (CDN):');
    console.log('     BASE_URL=http://localhost:8080 node cdn-edge/loadtest-cdn.js');
  }
  console.log('');
}

main().catch(console.error);
