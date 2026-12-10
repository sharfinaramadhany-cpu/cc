'use strict';
// backend_pembayaran: layanan pembayaran SehatKini (tanpa dependensi, hanya modul bawaan Node).
const http = require('node:http');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT) || 3000;
const MAKS_BODY = 8 * 1024;

// Harga resmi dipegang backend. Harga yang dikirim browser tidak dipercaya.
const HARGA = {
  'umum-chat': 35000, 'umum-video': 60000,
  'pd-chat': 75000,   'pd-video': 120000,
  'anak-chat': 65000, 'anak-video': 110000,
};

let jumlahTransaksi = 0;

function kirim(res, kode, objek) {
  const isi = JSON.stringify(objek);
  res.writeHead(kode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(isi),
  });
  res.end(isi);
}

function bacaBody(req) {
  return new Promise((resolve, reject) => {
    const bagian = [];
    let total = 0, terlalu = false;
    req.on('data', (c) => {
      total += c.length;
      if (total > MAKS_BODY) terlalu = true; else bagian.push(c);
    });
    req.on('end', () => (terlalu
      ? reject(Object.assign(new Error('body terlalu besar'), { kode: 413 }))
      : resolve(Buffer.concat(bagian).toString('utf8'))));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url, 'http://localhost');

    if (req.method === 'GET' && pathname === '/health') return kirim(res, 200, { status: 'ok' });

    if (req.method === 'GET' && pathname === '/status') {
      return kirim(res, 200, { tersedia: true, layanan: 'pembayaran', transaksi: jumlahTransaksi, waktu: new Date().toISOString() });
    }

    if (req.method === 'POST' && pathname === '/bayar') {
      let data;
      try { data = JSON.parse(await bacaBody(req)); }
      catch (e) {
        return e.kode === 413
          ? kirim(res, 413, { berhasil: false, pesan: 'Permintaan terlalu besar.' })
          : kirim(res, 400, { berhasil: false, pesan: 'Format JSON tidak valid.' });
      }
      const produk = data && data.produk_id;
      if (typeof produk !== 'string' || !Object.hasOwn(HARGA, produk)) {
        return kirim(res, 400, { berhasil: false, pesan: 'Produk tidak dikenal.' });
      }
      const jumlah = data.jumlah === undefined ? 1 : data.jumlah;
      if (!Number.isInteger(jumlah) || jumlah < 1 || jumlah > 5) {
        return kirim(res, 400, { berhasil: false, pesan: 'Jumlah harus bilangan bulat 1 sampai 5.' });
      }
      jumlahTransaksi += 1;
      const kode = 'TRX-' + crypto.randomBytes(4).toString('hex').toUpperCase();
      console.log(`[bayar] ${kode} produk=${produk} jumlah=${jumlah}`);
      return kirim(res, 201, {
        berhasil: true, kode, produk_id: produk, jumlah,
        total: HARGA[produk] * jumlah, status: 'LUNAS', waktu: new Date().toISOString(),
      });
    }

    kirim(res, 404, { error: 'Tidak ditemukan.' });
  } catch (err) {
    console.error(err);
    kirim(res, 500, { error: 'Terjadi kesalahan di server.' });
  }
});

// Node sebagai PID 1 mengabaikan SIGTERM secara bawaan, sehingga "docker stop" akan menunggu 10 detik
// lalu memaksa mati. Dengan handler ini, docker stop langsung selesai.
function matikan(sinyal) {
  console.log(`Menerima ${sinyal}, menutup server...`);
  server.close(() => process.exit(0));
  server.closeAllConnections();
  setTimeout(() => process.exit(0), 2000).unref();
}
process.on('SIGTERM', () => matikan('SIGTERM'));
process.on('SIGINT', () => matikan('SIGINT'));

server.listen(PORT, '0.0.0.0', () => console.log(`backend_pembayaran berjalan di port ${PORT}`));
