// k6: 1000 VU "berselancar" di katalog. Jalankan: k6 run loadtest-microservices.js
// Opsi: -e BASE=http://localhost:8080  -e DURASI=3m
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';

const BASE = __ENV.BASE || 'http://localhost:8080';

const respon5xx = new Counter('respon_5xx');                  // HARUS 0
const pembayaranNormal = new Counter('respon_pembayaran_normal');
const pembayaranDegradasi = new Counter('respon_pembayaran_degradasi'); // naik setelah backend dimatikan

export const options = {
  vus: 1000,
  duration: __ENV.DURASI || '3m',
  thresholds: {
    respon_5xx: ['count==0'],
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<2000'],
  },
};

export default function () {
  const halaman = http.get(`${BASE}/`, { tags: { name: 'halaman' } });
  const katalog = http.get(`${BASE}/katalog.json`, { tags: { name: 'katalog' } });
  const status = http.get(`${BASE}/api/pembayaran/status`, { tags: { name: 'status_pembayaran' } });

  for (const r of [halaman, katalog, status]) if (r.status >= 500) respon5xx.add(1);

  check(halaman, { 'halaman 200': (r) => r.status === 200 });
  check(katalog, { 'katalog 200': (r) => r.status === 200 });
  check(status, { 'status 200 (normal ATAU degradasi)': (r) => r.status === 200 });

  if (status.headers['X-Pembayaran'] === 'down') pembayaranDegradasi.add(1);
  else pembayaranNormal.add(1);

  sleep(1 + Math.random());
}
