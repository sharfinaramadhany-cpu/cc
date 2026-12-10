import express from 'express';
import cors from 'cors';
import pg from 'pg';
import crypto from 'node:crypto';
import { createClient } from 'redis';

const { Pool, types } = pg;
types.setTypeParser(1082, (v) => v); // kolom date tetap berupa teks "YYYY-MM-DD" (tanpa geser zona waktu)

const PORT = process.env.PORT || 3000;
const SECRET = process.env.JWT_SECRET;
if (!SECRET) { console.error('JWT_SECRET wajib diisi (lihat .env.example).'); process.exit(1); }

// ---- Sharding info ----
const SHARD_COUNT = parseInt(process.env.SHARD_COUNT || '0', 10);
const SHARDING_ENABLED = SHARD_COUNT > 0;
// Tabel yang dipartisi — query ke tabel ini akan dirutekan ke partisi yang tepat
const SHARDED_TABLES = new Set(['konsultasi', 'rekam_medis']);
if (SHARDING_ENABLED) {
  console.log(`[shard] Sharding AKTIF — ${SHARD_COUNT} partisi per tabel (${[...SHARDED_TABLES].join(', ')})`);
} else {
  console.log('[shard] Sharding TIDAK aktif (jalankan dengan SHARD_COUNT=4 untuk mengaktifkan).');
}

/**
 * Hitung nomor shard dari pasien_id (UUID string).
 * Ambil 4 byte pertama UUID (tanpa tanda '-'), konversi ke integer,
 * lalu modulo jumlah shard — deterministik dan konsisten dengan HASH PostgreSQL
 * untuk keperluan logging/routing manual jika dibutuhkan.
 */
function shardOf(pasienId, shardCount = SHARD_COUNT) {
  if (!pasienId || !shardCount) return null;
  const hex = pasienId.replace(/-/g, '').slice(0, 8);
  return parseInt(hex, 16) % shardCount;
}

/**
 * Nama tabel partisi yang spesifik untuk operasi single-pasien.
 * Digunakan agar query planner langsung ke shard yang tepat tanpa full scan.
 */
function shardTable(table, pasienId) {
  if (!SHARDING_ENABLED || !SHARDED_TABLES.has(table)) return table;
  const shard = shardOf(pasienId);
  return shard !== null ? `${table}_shard_${shard}` : table;
}

// Tulis ke primary; baca daftar dari replika bila tersedia
const primary = new Pool({ connectionString: process.env.DATABASE_URL, max: 20 });
const replica = process.env.DATABASE_REPLICA_URL
  ? new Pool({ connectionString: process.env.DATABASE_REPLICA_URL, max: 20 })
  : primary;

// ---- Redis cache (opsional) ----
// Aktif bila REDIS_URL diisi, nonaktif bila kosong (Tahap 1 bypass cache).
const CACHE_TTL = parseInt(process.env.CACHE_TTL_SEC || '60', 10); // detik
let redis = null;
if (process.env.REDIS_URL) {
  redis = createClient({ url: process.env.REDIS_URL });
  redis.on('error', (e) => console.warn('[redis] error:', e.message));
  await redis.connect();
  console.log('[redis] terhubung ke', process.env.REDIS_URL);
} else {
  console.log('[cache] Redis TIDAK diaktifkan — semua query langsung ke database (Tahap 1).');
}

const cacheGet = async (key) => {
  if (!redis) return null;
  const v = await redis.get(key).catch(() => null);
  return v ? JSON.parse(v) : null;
};
const cacheSet = async (key, data) => {
  if (!redis) return;
  redis.set(key, JSON.stringify(data), { EX: CACHE_TTL }).catch(() => {});
};
const cacheDel = async (pattern) => {
  if (!redis) return;
  const keys = await redis.keys(pattern).catch(() => []);
  if (keys.length) redis.del(keys).catch(() => {});
};

// ---- Token login (JWT HS256, berlaku 12 jam) ----
const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
const mac = (x) => crypto.createHmac('sha256', SECRET).update(x).digest('base64url');
const sign = (p) => { const h = b64({ alg: 'HS256', typ: 'JWT' }), b = b64({ ...p, exp: Math.floor(Date.now() / 1000) + 12 * 3600 }); return `${h}.${b}.${mac(`${h}.${b}`)}`; };
const verify = (t) => {
  try {
    const [h, b, s] = t.split('.'), e = mac(`${h}.${b}`);
    if (s.length !== e.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(e))) return null;
    const p = JSON.parse(Buffer.from(b, 'base64url').toString());
    return p.exp > Date.now() / 1000 ? p : null;
  } catch { return null; }
};

// ---- Tabel dan kolom yang diizinkan (whitelist) ----
const RES = {
  pasien:      { cols: ['nama', 'nik', 'lahir', 'gol', 'telp'], req: ['nama', 'nik', 'lahir'], search: ['nama', 'nik'], order: 'nama' },
  dokter:      { cols: ['nama', 'spes', 'status'], req: ['nama', 'spes'], search: ['nama', 'spes'], order: 'nama' },
  konsultasi:  { cols: ['pasien_id', 'dokter_id', 'tipe', 'jadwal', 'status'], req: ['pasien_id', 'dokter_id', 'tipe', 'jadwal'], search: [], order: 'jadwal DESC' },
  rekam_medis: { cols: ['pasien_id', 'konsultasi_id', 'tgl', 'diagnosis', 'resep', 'catatan'], req: ['pasien_id', 'diagnosis'], search: ['diagnosis'], order: 'tgl DESC' },
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Hak akses: admin = semua; dokter = tanpa hapus dan tanpa ubah data dokter; pasien = baca data sendiri + buat konsultasi
const allowed = (peran, method, r) => {
  if (peran === 'admin') return true;
  if (peran === 'dokter') return method !== 'DELETE' && !(r === 'dokter' && method !== 'GET');
  return method === 'GET' || (method === 'POST' && r === 'konsultasi');
};
const scopeOf = (req) => {
  if (req.user.peran !== 'pasien') return null;
  if (req.params.r === 'dokter') return null;
  return [req.params.r === 'pasien' ? 'id' : 'pasien_id', req.user.pasien_id];
};

const app = express();
app.use(cors());
app.use(express.json({ limit: '100kb' }));

app.get('/health', async (_req, res) => {
  try {
    await primary.query('SELECT 1');
    let cacheStatus = 'disabled';
    if (redis) {
      const ping = await redis.ping().catch(() => 'error');
      cacheStatus = ping === 'PONG' ? 'ok' : 'error';
    }
    res.json({
      status: 'ok',
      replica: replica !== primary,
      cache: cacheStatus,
      sharding: SHARDING_ENABLED ? { enabled: true, shard_count: SHARD_COUNT, sharded_tables: [...SHARDED_TABLES] } : { enabled: false },
    });
  } catch { res.status(503).json({ status: 'db_down' }); }
});

// Endpoint khusus: statistik distribusi data per shard
app.get('/api/shard-stats', async (_req, res, next) => {
  try {
    if (!SHARDING_ENABLED) {
      return res.json({ sharding_enabled: false, message: 'Jalankan dengan SHARD_COUNT=4 untuk mengaktifkan sharding.' });
    }
    const rows = (await replica.query('SELECT * FROM v_shard_stats ORDER BY tabel, shard')).rows;

    // Hitung total dan persentase distribusi per tabel
    const totals = {};
    rows.forEach((r) => { totals[r.tabel] = (totals[r.tabel] || 0) + parseInt(r.jumlah_baris); });
    const stats = rows.map((r) => ({
      ...r,
      jumlah_baris: parseInt(r.jumlah_baris),
      persentase: totals[r.tabel]
        ? ((parseInt(r.jumlah_baris) / totals[r.tabel]) * 100).toFixed(1) + '%'
        : '0%',
    }));

    res.json({ sharding_enabled: true, shard_count: SHARD_COUNT, sharded_tables: [...SHARDED_TABLES], stats });
  } catch (e) { next(e); }
});

// ---- Rate limiter login — menggunakan Redis agar stateless di semua replika ----
// Jika Redis aktif: rate limit tersimpan di Redis (shared antar semua replika API).
// Jika Redis tidak aktif: fallback ke Map in-memory (single instance saja).
// Ini memastikan autoscale tidak berantakan — replika manapun yang menerima
// request login akan membaca counter yang sama dari Redis.
const LOGIN_WINDOW_MS  = 60_000;   // window 1 menit
const LOGIN_MAX_TRIES  = 8;        // maks 8 percobaan per window per IP

const triesLocal = new Map();      // fallback jika Redis tidak aktif

async function getRateLimitCount(ip) {
  if (redis) {
    const key = `ratelimit:login:${ip}`;
    const val = await redis.get(key).catch(() => null);
    return val ? parseInt(val) : 0;
  }
  // Fallback in-memory (tidak sinkron antar replika, hanya untuk dev tanpa Redis)
  const now = Date.now();
  const times = (triesLocal.get(ip) || []).filter((t) => now - t < LOGIN_WINDOW_MS);
  triesLocal.set(ip, times);
  return times.length;
}

async function incrementRateLimitCount(ip) {
  if (redis) {
    const key = `ratelimit:login:${ip}`;
    const count = await redis.incr(key).catch(() => null);
    if (count === 1) await redis.expire(key, Math.ceil(LOGIN_WINDOW_MS / 1000)).catch(() => {});
    return count;
  }
  // Fallback in-memory
  const now = Date.now();
  const times = (triesLocal.get(ip) || []).filter((t) => now - t < LOGIN_WINDOW_MS);
  times.push(now);
  triesLocal.set(ip, times);
  return times.length;
}
app.post('/auth/login', async (req, res, next) => {
  try {
    // Rate limit berbasis Redis: shared antar semua replika (stateless scaling-safe)
    const count = await getRateLimitCount(req.ip);
    if (count >= LOGIN_MAX_TRIES) {
      return res.status(429).json({ error: 'Terlalu banyak percobaan. Coba lagi satu menit lagi.' });
    }
    const { username, password } = req.body || {};
    const r = await primary.query(
      'SELECT id, nama, peran, pasien_id FROM pengguna WHERE username = $1 AND password_hash = crypt($2, password_hash)',
      [String(username || '').toLowerCase().trim(), String(password || '')]);
    const u = r.rows[0];
    if (!u) {
      await incrementRateLimitCount(req.ip);
      return res.status(401).json({ error: 'Username atau password salah.' });
    }
    res.json({
      token: sign({ sub: u.id, peran: u.peran, pasien_id: u.pasien_id, nama: u.nama }),
      user: { nama: u.nama, peran: u.peran, pasien_id: u.pasien_id },
    });
  } catch (e) { next(e); }
});

// Semua /api wajib token
app.use('/api', (req, res, next) => {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  const u = m && verify(m[1]);
  if (!u) return res.status(401).json({ error: 'Sesi tidak valid. Silakan masuk lagi.' });
  req.user = u; next();
});

const staffOnly = (req, res, next) => (req.user.peran === 'pasien' ? res.status(403).json({ error: 'Tidak punya akses.' }) : next());
app.get('/api/ringkasan', staffOnly, async (_req, res, next) => {
  try {
    const key = 'ringkasan';
    const cached = await cacheGet(key);
    if (cached) return res.json({ ...cached, _cache: 'HIT' });
    const data = (await replica.query('SELECT * FROM v_ringkasan')).rows[0];
    await cacheSet(key, data);
    res.json({ ...data, _cache: 'MISS' });
  } catch (e) { next(e); }
});
app.get('/api/konsultasi-detail', staffOnly, async (_req, res, next) => {
  try {
    const key = 'konsultasi-detail';
    const cached = await cacheGet(key);
    if (cached) return res.json(cached);
    const data = (await replica.query('SELECT * FROM v_konsultasi_detail ORDER BY jadwal DESC LIMIT 100')).rows;
    await cacheSet(key, data);
    res.json(data);
  } catch (e) { next(e); }
});

app.use('/api/:r', (req, res, next) => {
  req.cfg = RES[req.params.r];
  if (!req.cfg) return res.status(404).json({ error: 'Resource tidak dikenal.' });
  if (!allowed(req.user.peran, req.method, req.params.r)) return res.status(403).json({ error: 'Anda tidak punya akses untuk tindakan ini.' });
  next();
});
const pick = (cfg, body) => Object.fromEntries(cfg.cols.filter((c) => body?.[c] !== undefined).map((c) => [c, body[c] === '' ? null : body[c]]));
const badId = (req, res) => !UUID.test(req.params.id) && res.status(400).json({ error: 'ID tidak valid.' });

// LIST: ?q=cari&limit=50&offset=0&fresh=1 (fresh = baca dari primary, bypass cache)
app.get('/api/:r', async (req, res, next) => {
  try {
    const { cfg } = req, limit = Math.min(+req.query.limit || 50, 200), offset = +req.query.offset || 0;
    const params = [limit, offset], conds = [];
    if (req.query.q && cfg.search.length) { params.push(`%${req.query.q}%`); conds.push('(' + cfg.search.map((c) => `${c} ILIKE $${params.length}`).join(' OR ') + ')'); }
    const sc = scopeOf(req); if (sc) { params.push(sc[1]); conds.push(`${sc[0]} = $${params.length}`); }
    const where = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
    const pool = req.query.fresh ? primary : replica;

    // Cache hanya untuk request tanpa parameter pencarian dan tanpa fresh
    const canCache = !req.query.q && !req.query.fresh && !sc;
    const cacheKey = `list:${req.params.r}:${limit}:${offset}`;
    if (canCache) {
      const cached = await cacheGet(cacheKey);
      if (cached) return res.set('X-Cache', 'HIT').json(cached);
    }

    const data = (await pool.query(`SELECT * FROM ${req.params.r} ${where} ORDER BY ${cfg.order} LIMIT $1 OFFSET $2`, params)).rows;
    if (canCache) await cacheSet(cacheKey, data);
    res.set('X-Cache', canCache ? 'MISS' : 'BYPASS').json(data);
  } catch (e) { next(e); }
});

app.get('/api/:r/:id', async (req, res, next) => {
  try {
    if (badId(req, res)) return;
    const sc = scopeOf(req), params = [req.params.id];
    if (sc) params.push(sc[1]);

    // Jika resource di-shard dan kita tahu pasien_id, arahkan langsung ke partisi yang tepat
    const pasienId = sc ? sc[1] : null;
    const table = shardTable(req.params.r, pasienId);

    const r = await primary.query(
      `SELECT * FROM ${table} WHERE id = $1 ${sc ? `AND ${sc[0]} = $2` : ''}`,
      params,
    );
    r.rows[0] ? res.json(r.rows[0]) : res.status(404).json({ error: 'Data tidak ditemukan.' });
  } catch (e) { next(e); }
});

app.post('/api/:r', async (req, res, next) => {
  try {
    const d = pick(req.cfg, req.body);
    if (req.user.peran === 'pasien') { d.pasien_id = req.user.pasien_id; delete d.status; }
    const miss = req.cfg.req.find((c) => d[c] == null);
    if (miss) return res.status(400).json({ error: `Kolom "${miss}" wajib diisi.` });

    // Arahkan INSERT langsung ke partisi yang tepat jika ada pasien_id
    const table = shardTable(req.params.r, d.pasien_id);
    if (SHARDING_ENABLED && SHARDED_TABLES.has(req.params.r) && d.pasien_id) {
      console.log(`[shard] INSERT ${req.params.r} → ${table} (pasien_id: ${d.pasien_id}, shard: ${shardOf(d.pasien_id)})`);
    }

    const keys = Object.keys(d);
    const r = await primary.query(
      `INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map((_, i) => '$' + (i + 1)).join(',')}) RETURNING *`,
      keys.map((k) => d[k]),
    );
    await cacheDel(`list:${req.params.r}:*`);
    await cacheDel('ringkasan'); await cacheDel('konsultasi-detail');
    res.status(201).json(r.rows[0]);
  } catch (e) { next(e); }
});

app.put('/api/:r/:id', async (req, res, next) => {
  try {
    if (badId(req, res)) return;
    const d = pick(req.cfg, req.body), keys = Object.keys(d);
    if (!keys.length) return res.status(400).json({ error: 'Tidak ada kolom untuk diubah.' });

    // Untuk tabel ter-shard, cek pasien_id dari body atau scope
    const sc = scopeOf(req);
    const pasienId = d.pasien_id || (sc ? sc[1] : null);
    const table = shardTable(req.params.r, pasienId);

    const whereExtra = sc ? ` AND ${sc[0]} = $${keys.length + 2}` : '';
    const params = [req.params.id, ...keys.map((k) => d[k])];
    if (sc) params.push(sc[1]);

    const r = await primary.query(
      `UPDATE ${table} SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(',')} WHERE id = $1${whereExtra} RETURNING *`,
      params,
    );
    await cacheDel(`list:${req.params.r}:*`);
    await cacheDel('ringkasan'); await cacheDel('konsultasi-detail');
    r.rows[0] ? res.json(r.rows[0]) : res.status(404).json({ error: 'Data tidak ditemukan.' });
  } catch (e) { next(e); }
});

app.delete('/api/:r/:id', async (req, res, next) => {
  try {
    if (badId(req, res)) return;
    // DELETE pada tabel ter-shard: PostgreSQL otomatis meneruskan ke partisi yang tepat
    // melalui tabel induk; eksplisit ke partisi hanya jika pasien_id tersedia di body
    const d = req.body || {};
    const table = shardTable(req.params.r, d.pasien_id);
    const r = await primary.query(`DELETE FROM ${table} WHERE id = $1`, [req.params.id]);
    await cacheDel(`list:${req.params.r}:*`);
    await cacheDel('ringkasan'); await cacheDel('konsultasi-detail');
    r.rowCount ? res.status(204).end() : res.status(404).json({ error: 'Data tidak ditemukan.' });
  } catch (e) { next(e); }
});

app.use((err, _req, res, _next) => {
  const map = { '23505': [409, 'Data sudah ada (NIK harus unik).'], '23503': [409, 'Data masih dipakai data lain atau tidak ditemukan.'], '23514': [400, 'Isi data tidak memenuhi aturan (cek NIK 16 digit dan tanggal).'], '22P02': [400, 'Format data tidak valid.'], '22007': [400, 'Format tanggal tidak valid.'], '22008': [400, 'Format tanggal tidak valid.'] };
  const m = map[err.code];
  if (m) return res.status(m[0]).json({ error: m[1] });
  console.error(err);
  res.status(500).json({ error: 'Terjadi kesalahan di server.' });
});

app.listen(PORT, () => console.log(`SehatKini API berjalan di port ${PORT}`));
