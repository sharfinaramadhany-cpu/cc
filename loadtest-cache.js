/**
 * loadtest-cache.js — Demo Caching Minggu 5
 *
 * Tahap 1 (bypass cache): 1000 VU query DB terus-menerus tanpa jeda.
 *   DB dibatasi 0.15 core → CPU DB akan saturasi 100%.
 * Tahap 2 (cache aktif): semua read dari Redis RAM → DB idle 0-2%.
 *
 * Pantau di terminal lain: docker stats
 */

import http from 'k6/http';
import { check } from 'k6';

const BASE = __ENV.BASE_URL || 'http://localhost:3001';

export const options = {
  stages: [
    { duration: '10s', target: 300  },
    { duration: '10s', target: 1000 },
    { duration: '70s', target: 1000 },
    { duration: '10s', target: 0    },
  ],
  thresholds: {
    'http_req_failed': ['rate<0.10'],
  },
};

export function setup() {
  const r = http.post(
    `${BASE}/auth/login`,
    JSON.stringify({ username: 'admin', password: 'admin123' }),
    { headers: { 'Content-Type': 'application/json' } }
  );
  if (r.status !== 200) {
    console.error('Login gagal:', r.status, r.body);
    return { token: '' };
  }
  return { token: r.json('token') };
}

export default function (data) {
  if (!data.token) return;

  const h = {
    'Authorization': `Bearer ${data.token}`,
    'Content-Type': 'application/json',
  };

  // 5 request serentak tanpa sleep — DB harus proses semuanya
  const responses = http.batch([
    ['GET', `${BASE}/api/pasien?limit=200`,      null, { headers: h }],
    ['GET', `${BASE}/api/dokter?limit=200`,      null, { headers: h }],
    ['GET', `${BASE}/api/konsultasi?limit=200`,  null, { headers: h }],
    ['GET', `${BASE}/api/rekam_medis?limit=200`, null, { headers: h }],
    ['GET', `${BASE}/api/ringkasan`,             null, { headers: h }],
  ]);

  for (const res of responses) {
    check(res, { 'status 200': (r) => r.status === 200 });
  }
  // Tidak ada sleep() — iterasi langsung ulang
}
