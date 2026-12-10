#!/bin/bash
# =====================================================================
# Script inisialisasi PostgreSQL PRIMARY untuk replikasi streaming
# Dijalankan otomatis saat container db-primary pertama kali start
# =====================================================================
set -e

# Buat user replikasi
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
  -- User khusus replikasi (hanya boleh replikasi, tidak bisa login ke DB biasa)
  CREATE ROLE replikator WITH REPLICATION LOGIN PASSWORD 'replikasi_rahasia';
  GRANT CONNECT ON DATABASE $POSTGRES_DB TO replikator;
EOSQL

echo "✅ User replikator berhasil dibuat."
