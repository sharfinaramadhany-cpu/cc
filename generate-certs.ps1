# generate-certs.ps1
# Buat self-signed SSL certificate untuk sehatkini.local
# Jalankan sekali di Laptop A, lalu copy folder certs ke Laptop B
#
# Jalankan: .\generate-certs.ps1

$CERT_DIR_S1 = ".\server1\nginx\certs"
$CERT_DIR_S2 = ".\server2\nginx\certs"

Write-Host "Membuat self-signed certificate untuk sehatkini.local..." -ForegroundColor Cyan

# Buat direktori jika belum ada
New-Item -ItemType Directory -Force -Path $CERT_DIR_S1 | Out-Null
New-Item -ItemType Directory -Force -Path $CERT_DIR_S2 | Out-Null

# Generate certificate pakai openssl dalam Docker
docker run --rm -v "${PWD}/server1/nginx/certs:/certs" alpine:latest sh -c @"
apk add --no-cache openssl > /dev/null 2>&1
openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
  -keyout /certs/sehatkini.key \
  -out /certs/sehatkini.crt \
  -subj '/C=ID/ST=Jakarta/L=Jakarta/O=SehatKini/CN=sehatkini.local' \
  -addext 'subjectAltName=DNS:sehatkini.local,IP:192.168.137.100,IP:192.168.137.10,IP:192.168.137.11'
echo 'Certificate berhasil dibuat'
"@

# Copy ke server2
Copy-Item "$CERT_DIR_S1\sehatkini.crt" "$CERT_DIR_S2\sehatkini.crt" -Force
Copy-Item "$CERT_DIR_S1\sehatkini.key" "$CERT_DIR_S2\sehatkini.key" -Force

Write-Host "Certificate berhasil dibuat di:" -ForegroundColor Green
Write-Host "  $CERT_DIR_S1" -ForegroundColor White
Write-Host "  $CERT_DIR_S2" -ForegroundColor White
Write-Host ""
Write-Host "Tambahkan ke hosts file Windows (jalankan sebagai Administrator):" -ForegroundColor Yellow
Write-Host "  192.168.137.100  sehatkini.local" -ForegroundColor White
