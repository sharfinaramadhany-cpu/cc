-- =====================================================================
-- SehatKini - Skema PostgreSQL dengan HASH Sharding (Partitioning)
-- Strategi: HASH partitioning by pasien_id pada tabel besar
--   - konsultasi  → 4 partisi (shard_0 s.d. shard_3)
--   - rekam_medis → 4 partisi (shard_0 s.d. shard_3)
--   - pasien & dokter tetap tabel biasa (master data, kecil)
--
-- Cara pakai:
--   createdb sehatkini
--   psql -d sehatkini -f sehatkini-shard.sql
-- =====================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------- Enum ----------
CREATE TYPE golongan_darah    AS ENUM ('A', 'B', 'AB', 'O');
CREATE TYPE status_dokter     AS ENUM ('Online', 'Sibuk', 'Offline');
CREATE TYPE tipe_konsultasi   AS ENUM ('Chat', 'Video');
CREATE TYPE status_konsultasi AS ENUM ('Terjadwal', 'Berlangsung', 'Selesai', 'Dibatalkan');

-- ---------- Helper updated_at ----------
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- =====================================================================
-- MASTER DATA (tidak di-shard — relatif kecil)
-- =====================================================================

CREATE TABLE pasien (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nama       text NOT NULL,
  nik        char(16) NOT NULL UNIQUE CHECK (nik ~ '^[0-9]{16}$'),
  lahir      date NOT NULL CHECK (lahir <= current_date),
  gol        golongan_darah,
  telp       text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE dokter (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nama       text NOT NULL,
  spes       text NOT NULL,
  status     status_dokter NOT NULL DEFAULT 'Offline',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_pasien_nama   ON pasien (lower(nama));
CREATE INDEX idx_dokter_status ON dokter (status);

CREATE TRIGGER trg_pasien_upd BEFORE UPDATE ON pasien FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_dokter_upd BEFORE UPDATE ON dokter FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- =====================================================================
-- SHARDED TABLE: konsultasi
-- Partisi berdasarkan HASH(pasien_id) → 4 shard
-- =====================================================================

CREATE TABLE konsultasi (
  id          uuid NOT NULL DEFAULT gen_random_uuid(),
  pasien_id   uuid NOT NULL REFERENCES pasien(id) ON DELETE RESTRICT,
  dokter_id   uuid NOT NULL REFERENCES dokter(id) ON DELETE RESTRICT,
  tipe        tipe_konsultasi NOT NULL,
  jadwal      timestamptz NOT NULL,
  status      status_konsultasi NOT NULL DEFAULT 'Terjadwal',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id, pasien_id)          -- pasien_id wajib masuk PK untuk partitioning
) PARTITION BY HASH (pasien_id);

-- 4 shard untuk konsultasi
CREATE TABLE konsultasi_shard_0 PARTITION OF konsultasi
  FOR VALUES WITH (MODULUS 4, REMAINDER 0);

CREATE TABLE konsultasi_shard_1 PARTITION OF konsultasi
  FOR VALUES WITH (MODULUS 4, REMAINDER 1);

CREATE TABLE konsultasi_shard_2 PARTITION OF konsultasi
  FOR VALUES WITH (MODULUS 4, REMAINDER 2);

CREATE TABLE konsultasi_shard_3 PARTITION OF konsultasi
  FOR VALUES WITH (MODULUS 4, REMAINDER 3);

-- Indeks pada tiap shard
CREATE INDEX idx_konsultasi_jadwal  ON konsultasi (jadwal);
CREATE INDEX idx_konsultasi_pasien  ON konsultasi (pasien_id);
CREATE INDEX idx_konsultasi_dokter  ON konsultasi (dokter_id, status);

CREATE TRIGGER trg_konsultasi_upd BEFORE UPDATE ON konsultasi
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- =====================================================================
-- SHARDED TABLE: rekam_medis
-- Partisi berdasarkan HASH(pasien_id) → 4 shard
-- =====================================================================

CREATE TABLE rekam_medis (
  id             uuid NOT NULL DEFAULT gen_random_uuid(),
  pasien_id      uuid NOT NULL REFERENCES pasien(id) ON DELETE RESTRICT,
  konsultasi_id  uuid,                 -- FK ke konsultasi dihapus (cross-partition FK tidak didukung)
  tgl            date NOT NULL DEFAULT current_date,
  diagnosis      text NOT NULL,
  resep          text,
  catatan        text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id, pasien_id)          -- pasien_id wajib masuk PK
) PARTITION BY HASH (pasien_id);

-- 4 shard untuk rekam_medis
CREATE TABLE rekam_medis_shard_0 PARTITION OF rekam_medis
  FOR VALUES WITH (MODULUS 4, REMAINDER 0);

CREATE TABLE rekam_medis_shard_1 PARTITION OF rekam_medis
  FOR VALUES WITH (MODULUS 4, REMAINDER 1);

CREATE TABLE rekam_medis_shard_2 PARTITION OF rekam_medis
  FOR VALUES WITH (MODULUS 4, REMAINDER 2);

CREATE TABLE rekam_medis_shard_3 PARTITION OF rekam_medis
  FOR VALUES WITH (MODULUS 4, REMAINDER 3);

CREATE INDEX idx_rm_pasien_tgl ON rekam_medis (pasien_id, tgl DESC);
CREATE INDEX idx_rm_diagnosis  ON rekam_medis (diagnosis);

CREATE TRIGGER trg_rm_upd BEFORE UPDATE ON rekam_medis
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- =====================================================================
-- AUDIT LOG (tidak di-shard)
-- =====================================================================

CREATE TABLE audit_log (
  id        bigserial PRIMARY KEY,
  tabel     text NOT NULL,
  aksi      text NOT NULL,
  baris_id  uuid,
  pengguna  text NOT NULL DEFAULT current_user,
  data_lama jsonb,
  data_baru jsonb,
  waktu     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_tabel_waktu ON audit_log (tabel, waktu DESC);

CREATE OR REPLACE FUNCTION catat_audit() RETURNS trigger AS $$
BEGIN
  INSERT INTO audit_log (tabel, aksi, baris_id, data_lama, data_baru)
  VALUES (TG_TABLE_NAME, TG_OP,
          COALESCE((CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END), NULL),
          CASE WHEN TG_OP IN ('UPDATE','DELETE') THEN to_jsonb(OLD) END,
          CASE WHEN TG_OP IN ('INSERT','UPDATE') THEN to_jsonb(NEW) END);
  RETURN NULL;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER aud_pasien      AFTER INSERT OR UPDATE OR DELETE ON pasien      FOR EACH ROW EXECUTE FUNCTION catat_audit();
CREATE TRIGGER aud_rekam_medis AFTER INSERT OR UPDATE OR DELETE ON rekam_medis FOR EACH ROW EXECUTE FUNCTION catat_audit();
CREATE TRIGGER aud_konsultasi  AFTER INSERT OR UPDATE OR DELETE ON konsultasi  FOR EACH ROW EXECUTE FUNCTION catat_audit();

-- =====================================================================
-- VIEW (query menembus semua shard secara transparan)
-- =====================================================================

CREATE VIEW v_ringkasan AS
SELECT
  (SELECT count(*) FROM pasien)                                    AS total_pasien,
  (SELECT count(*) FROM dokter WHERE status = 'Online')            AS dokter_online,
  (SELECT count(*) FROM konsultasi WHERE status = 'Berlangsung')   AS konsultasi_aktif,
  (SELECT count(*) FROM rekam_medis)                               AS total_rekam_medis;

CREATE VIEW v_konsultasi_detail AS
SELECT k.id, k.jadwal, k.tipe, k.status,
       p.nama AS pasien, d.nama AS dokter, d.spes
FROM konsultasi k
JOIN pasien  p ON p.id = k.pasien_id
JOIN dokter  d ON d.id = k.dokter_id;

-- View untuk memonitor distribusi data per shard
CREATE VIEW v_shard_stats AS
SELECT 'konsultasi' AS tabel, 'shard_0' AS shard, count(*) AS jumlah_baris FROM konsultasi_shard_0
UNION ALL
SELECT 'konsultasi', 'shard_1', count(*) FROM konsultasi_shard_1
UNION ALL
SELECT 'konsultasi', 'shard_2', count(*) FROM konsultasi_shard_2
UNION ALL
SELECT 'konsultasi', 'shard_3', count(*) FROM konsultasi_shard_3
UNION ALL
SELECT 'rekam_medis', 'shard_0', count(*) FROM rekam_medis_shard_0
UNION ALL
SELECT 'rekam_medis', 'shard_1', count(*) FROM rekam_medis_shard_1
UNION ALL
SELECT 'rekam_medis', 'shard_2', count(*) FROM rekam_medis_shard_2
UNION ALL
SELECT 'rekam_medis', 'shard_3', count(*) FROM rekam_medis_shard_3;

-- =====================================================================
-- PENGGUNA (login)
-- =====================================================================

CREATE TYPE peran AS ENUM ('admin', 'dokter', 'pasien');

CREATE TABLE pengguna (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username      text NOT NULL UNIQUE CHECK (username = lower(username)),
  password_hash text NOT NULL,
  nama          text NOT NULL,
  peran         peran NOT NULL,
  pasien_id     uuid REFERENCES pasien(id) ON DELETE CASCADE,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (peran <> 'pasien' OR pasien_id IS NOT NULL)
);

-- =====================================================================
-- DATA CONTOH
-- =====================================================================

INSERT INTO pasien (id, nama, nik, lahir, gol, telp) VALUES
  ('11111111-1111-1111-1111-111111111111', 'Budi Santoso', '3578010101900001', '1990-01-01', 'O', '081234567890'),
  ('11111111-1111-1111-1111-222222222222', 'Siti Rahayu',  '3578024505850002', '1985-05-05', 'A', '082198765432');

INSERT INTO dokter (id, nama, spes, status) VALUES
  ('22222222-2222-2222-2222-111111111111', 'dr. Anita Wijaya, Sp.PD', 'Penyakit Dalam', 'Online'),
  ('22222222-2222-2222-2222-222222222222', 'dr. Rudi Hartono',        'Dokter Umum',    'Sibuk'),
  ('22222222-2222-2222-2222-333333333333', 'dr. Maya Lestari, Sp.A',  'Anak',           'Offline');

-- Konsultasi otomatis masuk ke shard yang sesuai berdasarkan HASH(pasien_id)
INSERT INTO konsultasi (id, pasien_id, dokter_id, tipe, jadwal, status) VALUES
  ('33333333-3333-3333-3333-111111111111',
   '11111111-1111-1111-1111-111111111111',
   '22222222-2222-2222-2222-111111111111',
   'Video', now() + interval '1 hour', 'Terjadwal'),
  ('33333333-3333-3333-3333-222222222222',
   '11111111-1111-1111-1111-222222222222',
   '22222222-2222-2222-2222-222222222222',
   'Chat', now(), 'Berlangsung');

INSERT INTO rekam_medis (pasien_id, konsultasi_id, tgl, diagnosis, resep, catatan) VALUES
  ('11111111-1111-1111-1111-111111111111',
   '33333333-3333-3333-3333-111111111111',
   current_date,
   'Influenza (J11)', 'Paracetamol 500 mg 3x1, Vitamin C',
   'Istirahat cukup, kontrol bila demam lebih dari 3 hari.');

INSERT INTO pengguna (username, password_hash, nama, peran, pasien_id) VALUES
  ('admin',  crypt('admin123',  gen_salt('bf')), 'Administrator',    'admin',  NULL),
  ('dokter', crypt('dokter123', gen_salt('bf')), 'dr. Anita Wijaya', 'dokter', NULL),
  ('budi',   crypt('pasien123', gen_salt('bf')), 'Budi Santoso',     'pasien', '11111111-1111-1111-1111-111111111111');

COMMIT;

-- =====================================================================
-- CEK DISTRIBUSI SHARD (jalankan setelah seed data)
-- =====================================================================
-- SELECT * FROM v_shard_stats ORDER BY tabel, shard;
--
-- EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM konsultasi
--   WHERE pasien_id = '11111111-1111-1111-1111-111111111111';
-- → Harus terlihat "Seq Scan on konsultasi_shard_X" (partition pruning)
