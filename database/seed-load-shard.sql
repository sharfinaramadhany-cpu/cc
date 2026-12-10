-- =====================================================================
-- Seed data besar untuk demo load test + sharding (Minggu 6)
-- Data konsultasi & rekam_medis otomatis tersebar ke 4 shard
-- berdasarkan HASH(pasien_id)
-- =====================================================================

-- 100 dokter tambahan
INSERT INTO dokter (nama, spes, status)
SELECT
  'dr. Demo ' || i,
  (ARRAY['Umum','Penyakit Dalam','Anak','Kandungan','Bedah','Jantung','Saraf','Kulit','Mata','THT'])[1 + (i % 10)],
  (ARRAY['Online','Sibuk','Offline'])[1 + (i % 3)]::status_dokter
FROM generate_series(1, 100) AS i;

-- 5000 pasien tambahan
INSERT INTO pasien (nama, nik, lahir, gol, telp)
SELECT
  'Pasien Demo ' || i,
  lpad((3578010000000000 + i)::text, 16, '0'),
  (date '1970-01-01' + (i % 18000) * interval '1 day')::date,
  (ARRAY['A','B','AB','O'])[1 + (i % 4)]::golongan_darah,
  '08' || lpad(i::text, 9, '0')
FROM generate_series(1, 5000) AS i;

-- 10000 konsultasi — akan tersebar otomatis ke shard_0 s.d. shard_3
WITH
  pid AS (SELECT id, row_number() OVER (ORDER BY created_at) AS rn FROM pasien),
  did AS (SELECT id, row_number() OVER (ORDER BY created_at) AS rn FROM dokter)
INSERT INTO konsultasi (pasien_id, dokter_id, tipe, jadwal, status)
SELECT
  p.id,
  d.id,
  (ARRAY['Chat','Video'])[1 + (i % 2)]::tipe_konsultasi,
  now() - (i % 365) * interval '1 day',
  (ARRAY['Terjadwal','Berlangsung','Selesai','Dibatalkan'])[1 + (i % 4)]::status_konsultasi
FROM generate_series(1, 10000) AS i
JOIN pid p ON p.rn = 1 + (i % (SELECT count(*) FROM pid))
JOIN did d ON d.rn = 1 + (i % (SELECT count(*) FROM did));

-- 8000 rekam medis — akan tersebar otomatis ke shard_0 s.d. shard_3
WITH pid AS (SELECT id, row_number() OVER (ORDER BY created_at) AS rn FROM pasien)
INSERT INTO rekam_medis (pasien_id, tgl, diagnosis, resep, catatan)
SELECT
  p.id,
  (current_date - (i % 730) * interval '1 day')::date,
  (ARRAY[
    'Influenza (J11)', 'Hipertensi (I10)', 'Diabetes Tipe 2 (E11)',
    'ISPA (J06)', 'Gastritis (K29)', 'Dermatitis (L30)',
    'Migrain (G43)', 'Anemia (D64)', 'Asma (J45)', 'Bronkitis (J20)'
  ])[1 + (i % 10)],
  'Obat demo ' || i,
  'Catatan klinis nomor ' || i
FROM generate_series(1, 8000) AS i
JOIN pid p ON p.rn = 1 + (i % (SELECT count(*) FROM pid));

-- =====================================================================
-- Verifikasi distribusi shard setelah seed
-- =====================================================================
SELECT * FROM v_shard_stats ORDER BY tabel, shard;
