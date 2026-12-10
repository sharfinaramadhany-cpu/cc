# autoscale.ps1
# Script Auto Scaling otomatis untuk demo SehatKini
# Cara pakai: jalankan di terminal terpisah sebelum load test dimulai

$COMPOSE_FILE = "C:\Users\HP\Downloads\tugas-akhir CC\docker-compose.scale.yml"
$SERVICE      = "api"
$PROJECT_NAME = "tugas-akhircc"
$MIN_REPLICAS = 1
$MAX_REPLICAS = 10
$CPU_HIGH     = 5    # scale UP jika CPU > 5% (mudah trigger untuk demo)
$CPU_LOW      = 2    # scale DOWN jika CPU < 2%
$CHECK_INTERVAL = 5

function Get-CurrentReplicas {
    $count = docker compose -p $PROJECT_NAME -f $COMPOSE_FILE ps $SERVICE --status running -q 2>$null | Measure-Object -Line
    return [int]$count.Lines
}

function Get-AvgCPU {
    $containers = docker compose -p $PROJECT_NAME -f $COMPOSE_FILE ps $SERVICE --status running -q 2>$null
    if (-not $containers) { return 0 }
    
    $cpuValues = @()
    foreach ($id in $containers) {
        $stats = docker stats $id --no-stream --format "{{.CPUPerc}}" 2>$null
        if ($stats) {
            $cpu = [double]($stats -replace '%', '')
            $cpuValues += $cpu
        }
    }
    
    if ($cpuValues.Count -eq 0) { return 0 }
    $avg = ($cpuValues | Measure-Object -Average).Average
    return [math]::Round($avg, 1)
}

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  AUTO SCALER - SehatKini API" -ForegroundColor Cyan
Write-Host "  Scale UP  jika CPU > $CPU_HIGH%" -ForegroundColor Yellow
Write-Host "  Scale DOWN jika CPU < $CPU_LOW%" -ForegroundColor Yellow
Write-Host "  Min: $MIN_REPLICAS | Max: $MAX_REPLICAS replika" -ForegroundColor Yellow
Write-Host "  Cek setiap $CHECK_INTERVAL detik" -ForegroundColor Yellow
Write-Host "  Tekan Ctrl+C untuk berhenti" -ForegroundColor Red
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

while ($true) {
    $current = Get-CurrentReplicas
    $cpu     = Get-AvgCPU
    $time    = Get-Date -Format "HH:mm:ss"

    Write-Host "[$time] Replika: $current | CPU rata-rata: $cpu%" -ForegroundColor White

    if ($cpu -gt $CPU_HIGH -and $current -lt $MAX_REPLICAS) {
        $new = [math]::Min($current + 2, $MAX_REPLICAS)
        Write-Host "  [SCALE UP] CPU tinggi ($cpu% > $CPU_HIGH%) -> Scale UP: $current -> $new replika" -ForegroundColor Green
        docker compose -p $PROJECT_NAME -f $COMPOSE_FILE up -d --scale api=$new 2>$null
    }
    elseif ($cpu -lt $CPU_LOW -and $current -gt $MIN_REPLICAS) {
        $new = [math]::Max($current - 1, $MIN_REPLICAS)
        Write-Host "  [SCALE DOWN] CPU rendah ($cpu% < $CPU_LOW%) -> Scale DOWN: $current -> $new replika" -ForegroundColor Yellow
        docker compose -p $PROJECT_NAME -f $COMPOSE_FILE up -d --scale api=$new 2>$null
    }
    else {
        Write-Host "  [STABIL] Tidak ada perubahan" -ForegroundColor Gray
    }

    Start-Sleep $CHECK_INTERVAL
}
