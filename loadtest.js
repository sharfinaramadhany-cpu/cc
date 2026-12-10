import http from 'k6/http';
import { sleep, check } from 'k6';

export const options = {
  vus: 1000,       // 1000 Virtual Users (brutal load)
  duration: '3m',  // Jalan 3 menit
};

export default function () {
  const res = http.get('http://localhost:3001/health');
  check(res, { 'status 200': (r) => r.status === 200 });
  sleep(0.5);
}
