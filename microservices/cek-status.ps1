# Pemantau status pembayaran: jalankan di terminal ketiga saat demo.
# Pakai: .\cek-status.ps1            (Ctrl+C untuk berhenti)
param([string]$Base = "http://localhost:8080", [int]$Interval = 1)
Write-Host "Memantau $Base/api/pembayaran/status" -ForegroundColor Cyan
while ($true) {
  $waktu = Get-Date -Format "HH:mm:ss"
  try {
    $r = Invoke-WebRequest -Uri "$Base/api/pembayaran/status" -UseBasicParsing -TimeoutSec 3
    $mode = $r.Headers["X-Pembayaran"] | Select-Object -First 1
    $warna = if ($mode -eq "up") { "Green" } else { "Yellow" }
    Write-Host "[$waktu] HTTP $($r.StatusCode)  pembayaran=$mode" -ForegroundColor $warna
  } catch {
    $kode = if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { "tidak ada respons" }
    Write-Host "[$waktu] HTTP $kode  <-- ERROR" -ForegroundColor Red
  }
  Start-Sleep -Seconds $Interval
}
