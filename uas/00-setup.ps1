# ================================================================
# 00-setup.ps1  — Jalankan SEKALI di KEDUA laptop sebelum demo
# Jalankan sebagai Administrator
# ================================================================

Write-Host "=== Setup Firewall ===" -ForegroundColor Cyan

# Buka semua port yang diperlukan
$ports = @(8080, 8081, 5433, 6379, 3001)
foreach ($p in $ports) {
    netsh advfirewall firewall add rule name="SK-UAS-$p" `
        protocol=TCP dir=in localport=$p action=allow 2>$null
}
# Izinkan ping
netsh advfirewall firewall add rule name="SK-UAS-Ping" `
    protocol=ICMPv4 dir=in action=allow 2>$null

Write-Host "Firewall OK" -ForegroundColor Green

# Tampilkan IP Wi-Fi
Write-Host "`n=== IP Laptop Ini ===" -ForegroundColor Cyan
$ip = (Get-NetIPAddress -AddressFamily IPv4 |
       Where-Object { $_.IPAddress -notlike "127.*" -and
                      $_.IPAddress -notlike "172.*" -and
                      $_.IPAddress -notlike "169.*" } |
       Select-Object -First 1).IPAddress
Write-Host "IP: $ip" -ForegroundColor Yellow
Write-Host "Catat IP ini — masukkan ke pc2.yml di baris x-pc1-ip jika ini Laptop A`n"

# Pull images
Write-Host "=== Pull Docker Images ===" -ForegroundColor Cyan
docker pull nginx:1.27-alpine
docker pull postgres:16
docker pull redis:7-alpine
docker pull node:20-alpine

Write-Host "`n=== Setup Selesai ===" -ForegroundColor Green
