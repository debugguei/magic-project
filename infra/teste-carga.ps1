# teste de carga: manda varios scans ao mesmo tempo pela API
param(
  [Parameter(Mandatory = $true)][string[]]$Foto,
  [int]$Qtd = 10,
  [string]$Api = "https://grimorio.discloud.dev/api"
)

$ErrorActionPreference = "Stop"
$email = "teste-scan@exemplo.com"
$senha = "teste123"
$fotos = @($Foto | ForEach-Object { (Resolve-Path $_).Path })

# login uma vez (ou cria o usuario de teste)
$cred = @{ email = $email; password = $senha } | ConvertTo-Json
try {
  $token = (Invoke-RestMethod -Method Post -Uri "$Api/auth/login" -ContentType "application/json" -Body $cred).token
} catch { $token = $null }
if (-not $token) {
  $novo = @{ email = $email; password = $senha; username = "Teste Scan" } | ConvertTo-Json
  $token = (Invoke-RestMethod -Method Post -Uri "$Api/auth/register" -ContentType "application/json" -Body $novo).token
}

# o que cada "pessoa" faz: pede, envia a foto, avisa a API e espera o resultado
$bloco = {
  param($i, $foto, $api, $token)
  $h = @{ Authorization = "Bearer $token" }
  $t0 = Get-Date
  try {
    $ticket = Invoke-RestMethod -Method Post -Uri "$api/scans" -Headers $h -ContentType "application/json" -Body '{"contentType":"image/jpeg"}'
    Invoke-RestMethod -Method Put -Uri $ticket.uploadUrl -ContentType "image/jpeg" -InFile $foto | Out-Null
    $r = Invoke-RestMethod -Method Post -Uri "$api/scans/$($ticket.scanId)/uploaded" -Headers $h
    "[$i] enviado, status $($r.status)"
    $ultimo = ""
    for ($n = 0; $n -lt 45; $n++) {
      $s = Invoke-RestMethod -Uri "$api/scans/$($ticket.scanId)" -Headers $h
      if ($s.status -ne $ultimo) { $ultimo = $s.status; "[$i] $ultimo" }
      if ("DONE", "NO_TEXT", "NEEDS_REVIEW", "ERROR" -contains $s.status) { break }
      Start-Sleep -Seconds 2
    }
    $seg = [math]::Round(((Get-Date) - $t0).TotalSeconds, 1)
    "[$i] fim: $ultimo em $seg s"
  } catch {
    "[$i] erro: $($_.Exception.Message)"
  }
}

Write-Host "Disparando $Qtd scans em $Api"
$jobs = 1..$Qtd | ForEach-Object {
  Start-Job -ScriptBlock $bloco -ArgumentList $_, $fotos[($_ - 1) % $fotos.Count], $Api, $token
}
while ($jobs | Where-Object { $_.State -eq "Running" }) {
  $jobs | Receive-Job
  Start-Sleep -Milliseconds 500
}
$jobs | Receive-Job
$jobs | Remove-Job
Write-Host "Terminou"
