-- =====================================================================
-- SehatKini - Skema PostgreSQL (versi 13 atau lebih baru)
-- Cara pakai:
--   createdb sehatkini
--   psql -d sehatkini -f sehatkini.sql
-- =====================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- untuk gen_random_uuid()

-- ---------- Tipe enum (sama dengan pilihan di aplikasi) ----------
CREATE TYPE golongan_darah   AS ENUM ('A', 'B', 'AB', 'O');
CREATE TYPE status_dokter    AS ENUM ('Online', 'Sibuk', 'Offline');
CREATE TYPE tipe_konsultasi  AS ENUM ('Chat', 'Video');
CREATE TYPE status_konsultasi AS ENUM ('Terjadwal', 'Berlangsung', 'Selesai', 'Dibatalkan');

-- ---------- Fungsi pembantu: isi updated_at otomatis ----------
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- ---------- Pasien ----------
CREATE TABLE pasien (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nama        text NOT NULL,
  nik         char(16) NOT NULL UNIQUE CHECK (nik ~ '^[0-9]{16}$'),
  lahir       date NOT NULL CHECK (lahir <= current_date),
  gol         golongan_darah,
  telp        text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------- Dokter ----------
CREATE TABLE dokter (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nama        text NOT NULL,
  spes        text NOT NULL,
  status      status_dokter NOT NULL DEFAULT 'Offline',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------- Konsultasi (chat / video) ----------
CREATE TABLE konsultasi (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pasien_id   uuid NOT NULL REFERENCES pasien(id) ON DELETE RESTRICT,
  dokter_id   uuid NOT NULL REFERENCES dokter(id) ON DELETE RESTRICT,
  tipe        tipe_konsultasi NOT NULL,
  jadwal      timestamptz NOT NULL,
  status      status_konsultasi NOT NULL DEFAULT 'Terjadwal',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------- Rekam medis elektronik ----------
CREATE TABLE rekam_medis (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pasien_id     uuid NOT NULL REFERENCES pasien(id) ON DELETE RESTRICT,
  konsultasi_id uuid REFERENCES konsultasi(id) ON DELETE SET NULL,
  tgl           date NOT NULL DEFAULT current_date,
  diagnosis     text NOT NULL,
  resep         text,
  catatan       text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- ---------- Indeks untuk query yang sering dipakai ----------
CREATE INDEX idx_pasien_nama        ON pasien (lower(nama));
CREATE INDEX idx_dokter_status      ON dokter (status);
CREATE INDEX idx_konsultasi_jadwal  ON konsultasi (jadwal);
CREATE INDEX idx_konsultasi_pasien  ON konsultasi (pasien_id);
CREATE INDEX idx_konsultasi_dokter  ON konsultasi (dokter_id, status);
CREATE INDEX idx_rm_pasien_tgl      ON rekam_medis (pasien_id, tgl DESC);

-- ---------- Trigger updated_at ----------
CREATE TRIGGER trg_pasien_upd      BEFORE UPDATE ON pasien      FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_dokter_upd      BEFORE UPDATE ON dokter      FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_konsultasi_upd  BEFORE UPDATE ON konsultasi  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_rm_upd          BEFORE UPDATE ON rekam_medis FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------- Audit log (siapa mengubah data medis) ----------
CREATE TABLE audit_log (
  id          bigserial PRIMARY KEY,
  tabel       text NOT NULL,
  aksi        text NOT NULL,            -- INSERT / UPDATE / DELETE
  baris_id    uuid,
  pengguna    text NOT NULL DEFAULT current_user,
  data_lama   jsonb,
  data_baru   jsonb,
  waktu       timestamptz NOT NULL DEFAULT now()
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

-- ---------- View ringkasan untuk layar Beranda aplikasi ----------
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
JOIN pasien p ON p.id = k.pasien_id
JOIN dokter d ON d.id = k.dokter_id;

-- ---------- Data contoh ----------
INSERT INTO pasien (id, nama, nik, lahir, gol, telp) VALUES
  ('11111111-1111-1111-1111-111111111111', 'Budi Santoso', '3578010101900001', '1990-01-01', 'O', '081234567890'),
  ('11111111-1111-1111-1111-222222222222', 'Siti Rahayu',  '3578024505850002', '1985-05-05', 'A', '082198765432');

INSERT INTO dokter (id, nama, spes, status) VALUES
  ('22222222-2222-2222-2222-111111111111', 'dr. Anita Wijaya, Sp.PD', 'Penyakit Dalam', 'Online'),
  ('22222222-2222-2222-2222-222222222222', 'dr. Rudi Hartono',        'Dokter Umum',    'Sibuk'),
  ('22222222-2222-2222-2222-333333333333', 'dr. Maya Lestari, Sp.A',  'Anak',           'Offline');

INSERT INTO konsultasi (id, pasien_id, dokter_id, tipe, jadwal, status) VALUES
  ('33333333-3333-3333-3333-111111111111', '11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-111111111111', 'Video', now() + interval '1 hour', 'Terjadwal'),
  ('33333333-3333-3333-3333-222222222222', '11111111-1111-1111-1111-222222222222', '22222222-2222-2222-2222-222222222222', 'Chat',  now(),                      'Berlangsung');

INSERT INTO rekam_medis (pasien_id, konsultasi_id, tgl, diagnosis, resep, catatan) VALUES
  ('11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-111111111111', current_date,
   'Influenza (J11)', 'Paracetamol 500 mg 3x1, Vitamin C',
   'Istirahat cukup, kontrol bila demam lebih dari 3 hari.');

-- ---------- Pengguna aplikasi (login) ----------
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

-- AKUN CONTOH: WAJIB diganti passwordnya sebelum dipakai sungguhan
INSERT INTO pengguna (username, password_hash, nama, peran, pasien_id) VALUES
  ('admin',  crypt('admin123',  gen_salt('bf')), 'Administrator',        'admin',  NULL),
  ('dokter', crypt('dokter123', gen_salt('bf')), 'dr. Anita Wijaya',     'dokter', NULL),
  ('budi',   crypt('pasien123', gen_salt('bf')), 'Budi Santoso',         'pasien', '11111111-1111-1111-1111-111111111111');

COMMIT;

-- =====================================================================
-- REPLIKASI (ketersediaan data pasien) - jalankan di server, bukan di sini
-- =====================================================================
-- 1) Di PRIMARY, postgresql.conf:
--      wal_level = replica
--      max_wal_senders = 10
--      synchronous_commit = on
--      synchronous_standby_names = 'ANY 1 (replika1, replika2)'
-- 2) Di PRIMARY, buat user replikasi:
--      CREATE ROLE replikator WITH REPLICATION LOGIN PASSWORD 'ganti_password_kuat';
--    lalu izinkan di pg_hba.conf:
--      host replication replikator 10.0.0.0/24 scram-sha-256
-- 3) Di tiap REPLIKA, salin data dari primary:
--      pg_basebackup -h IP_PRIMARY -U replikator -D /var/lib/postgresql/data -R -P
--    (opsi -R otomatis membuat standby.signal dan primary_conninfo)
-- 4) Cek status di PRIMARY:
--      SELECT client_addr, state, sync_state FROM pg_stat_replication;
-- 5) Failover otomatis: gunakan Patroni atau layanan terkelola
--    (mis. Cloud SQL / RDS dengan Multi-AZ).
