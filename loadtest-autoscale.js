/**
 * loadtest-autoscale.js — Load test ringan untuk demo autoscaling
 * Target: buat CPU naik tanpa connection pool habis
 */
import http from 'k6/http';
import { check } from 'k6';

const BASE = __ENV.BASE_URL || 'http://localhost:3001';

export const options = {
  stages: [
    { duration: '15s', target: 100  },
    { duration: '15s', target: 500  },
    { duration: '30s', target: 1000 },
    { duration: '15s', target: 0    },
  ],
};

export function setup() {
  const r = http.post(
    `${BASE}/auth/login`,
    JSON.stringify({ username: 'admin', password: 'admin123' }),
    { headers: { 'Content-Type': 'application/json' } }
  );
  return { token: r.json('token') };
}

export default function (data) {
  // Pakai endpoint ringan dulu — cukup untuk naikkan CPU
  const h = { 'Authorization': `Bearer ${data.token}` };
  
  http.get(`${BASE}/health`);
  http.get(`${BASE}/api/pasien`, { headers: h });
  http.get(`${BASE}/api/dokter`, { headers: h });
}
