FROM nginx:1.27-alpine

# =====================================================================
# Origin Server SehatKini CDN
# Menyimpan aset statis NYATA yang dipakai aplikasi SehatKini:
#   /media/foto/        → foto profil dokter (simulasi JPEG ~150 KB)
#   /media/banner/      → banner halaman beranda (~500 KB)
#   /media/icon/        → ikon aplikasi (.png ~20 KB)
#
# Bandwidth sengaja dibatasi di nginx.conf (512 KB/s per koneksi)
# untuk mensimulasikan origin server yang jauh / uplink terbatas.
# =====================================================================

RUN mkdir -p \
      /usr/share/nginx/html/media/foto \
      /usr/share/nginx/html/media/banner \
      /usr/share/nginx/html/media/icon

# Foto profil dokter (masing-masing ~150 KB — ukuran realistis JPEG dokter)
RUN for NAMA in anita-wijaya rudi-hartono maya-lestari; do \
      head -c 153600 /dev/urandom > /usr/share/nginx/html/media/foto/dr-${NAMA}.jpg; \
    done

# Banner halaman beranda (~500 KB)
RUN head -c 512000 /dev/urandom > /usr/share/nginx/html/media/banner/beranda.jpg

# Ikon aplikasi (~20 KB)
RUN head -c 20480  /dev/urandom > /usr/share/nginx/html/media/icon/sehatkini-logo.png

# Halaman index sederhana sebagai health check
RUN echo '{"status":"origin_ok","aset":["foto/dr-anita-wijaya.jpg","foto/dr-rudi-hartono.jpg","foto/dr-maya-lestari.jpg","banner/beranda.jpg","icon/sehatkini-logo.png"]}' \
      > /usr/share/nginx/html/index.json

COPY nginx.conf /etc/nginx/nginx.conf
