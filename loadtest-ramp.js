  import http from 'k6/http';
import { sleep, check } from 'k6';

export const options = {
  stages: [
    { duration: '1m', target: 200  }, // naik ke 200 VU
    { duration: '1m', target: 500  }, // naik ke 500 VU
    { duration: '1m', target: 1000 }, // naik ke 1000 VU — sistem mulai kewalahan
    { duration: '2m', target: 1000 }, // tahan 1000 VU — scale out di sini
    { duration: '1m', target: 0    }, // turun
  ],
};

export default function () {
  const res = http.get('http://localhost:3001/health');
  check(res, { 'status 200': (r) => r.status === 200 });
  sleep(0.5);
}
