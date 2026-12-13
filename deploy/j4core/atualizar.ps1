<#
 Atualiza o SITRAC no servidor J4 Core (celular com Termux) a partir deste projeto.

 O que faz: compila, monta um pacote de producao (so JavaScript, sem .env), confere a integridade,
 envia por adb, instala numa pasta de espera e SO ENTAO troca ~/sitrac/dist e ~/sitrac/node_modules
 (a versao anterior fica em *.ant e volta sozinha se a nova nao responder). MANTEM ~/sitrac/.env.prod
 (segredos) e reinicia o processo (o watchdog do celular o recria em ate 30 s). Nao mexe no tunel
 nem nos outros sites.

 Uso (celular no cabo ou com adb por Wi-Fi):   .\deploy\j4core\atualizar.ps1
 Primeira instalacao e subdominio: docs/implantacao.md, secao "J4 Core".
#>
$ErrorActionPreference = 'Continue'   # adb e npm escrevem progresso em stderr; as falhas reais sao checadas abaixo
$raiz = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$tmp = Join-Path ([IO.Path]::GetTempPath()) 'sitrac-j4core'
$URL = 'https://sitrac.spaceapps.online/api/saude'

$serials = (& adb devices) | Select-Object -Skip 1 | Where-Object { $_ -match '\sdevice$' } | ForEach-Object { ($_ -split '\s+')[0] }
$serial = ($serials | Where-Object { $_ -match ':\d+$' } | Select-Object -First 1)
if (-not $serial) { $serial = $serials | Select-Object -First 1 }
if (-not $serial) { throw 'Nenhum aparelho no adb. Ligue o cabo ou rode: adb connect <ip>:5555' }
$env:ANDROID_SERIAL = $serial
$env:MSYS_NO_PATHCONV = '1'

function Wait-Saude([int]$Segundos) {
  for ($i = 0; $i -lt ($Segundos / 5); $i++) {
    Start-Sleep -Seconds 5
    try { if ((Invoke-WebRequest -Uri $URL -UseBasicParsing -TimeoutSec 15).StatusCode -eq 200) { return $true } } catch { }
  }
  return $false
}

Push-Location $raiz
try {
  Write-Host '1/5 compilando...'
  npm run build | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'build falhou' }

  Write-Host '2/5 montando o pacote (dependencias de producao, sem mapas, sem .env)...'
  if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp }
  $pkg = Join-Path $tmp 'sitrac'
  New-Item -ItemType Directory -Force $pkg | Out-Null
  Copy-Item -Recurse (Join-Path $raiz 'dist') (Join-Path $pkg 'dist')
  Get-ChildItem (Join-Path $pkg 'dist\server') -Filter *.map | Remove-Item -Force
  Copy-Item (Join-Path $raiz 'package.json'), (Join-Path $raiz 'package-lock.json') $pkg
  Copy-Item (Join-Path $PSScriptRoot 'start.sh') $pkg
  Push-Location $pkg
  npm ci --omit=dev --ignore-scripts --registry=https://registry.npmjs.org/ | Out-Null
  $codigoNpm = $LASTEXITCODE
  Pop-Location
  if ($codigoNpm -ne 0) { throw 'npm ci falhou' }
  if (Get-ChildItem (Join-Path $pkg 'node_modules') -Recurse -Filter *.node -ErrorAction SilentlyContinue) { throw 'ha modulo nativo: nao roda no ARM 32 bits do celular sem recompilar' }
  $tgz = Join-Path $tmp 'sitrac.tgz'
  # O tar.exe do Windows quebra (access violation) em alguns arquivos de exemplo/teste das dependencias: ficam de fora.
  tar --exclude='*/node_modules/.bin' --exclude='*/example' --exclude='*/examples' --exclude='*.map' --exclude='*.md' --exclude='*/test' --exclude='*/tests' -czf $tgz -C $tmp sitrac
  if ($LASTEXITCODE -ne 0) { throw 'tar falhou ao montar o pacote' }
  tar -tzf $tgz > $null 2>&1
  if ($LASTEXITCODE -ne 0) { throw 'o pacote gerado esta corrompido; nada foi enviado' }
  $tamanho = (Get-Item $tgz).Length

  Write-Host '3/5 enviando e conferindo o tamanho no celular...'
  adb push $tgz /data/local/tmp/sitrac.tgz 2>&1 | Out-Null
  $remoto = ((adb shell 'stat -c %s /data/local/tmp/sitrac.tgz') -join '').Trim()
  if ("$remoto" -ne "$tamanho") { throw "envio incompleto ($remoto de $tamanho bytes); nada foi alterado no celular" }

  $sh = @'
T=/data/data/com.termux/files; H=$T/home; export PATH=$T/usr/bin:$PATH
cd $H || exit 1
[ -f sitrac/.env.prod ] || { echo 'ERRO: sem ~/sitrac/.env.prod (primeira instalacao: veja docs/implantacao.md)'; exit 1; }
rm -rf sitrac-novo && mkdir sitrac-novo && tar -xzf /data/local/tmp/sitrac.tgz -C sitrac-novo || { echo 'ERRO ao extrair'; rm -rf sitrac-novo; exit 1; }
[ -f sitrac-novo/sitrac/dist/server/main.js ] && [ -d sitrac-novo/sitrac/node_modules/fastify ] || { echo 'ERRO: pacote incompleto'; rm -rf sitrac-novo; exit 1; }
rm -rf sitrac/dist.ant sitrac/node_modules.ant
mv sitrac/dist sitrac/dist.ant; mv sitrac/node_modules sitrac/node_modules.ant
mv sitrac-novo/sitrac/dist sitrac/dist; mv sitrac-novo/sitrac/node_modules sitrac/node_modules
cp sitrac-novo/sitrac/package.json sitrac-novo/sitrac/package-lock.json sitrac-novo/sitrac/start.sh sitrac/
chmod 755 sitrac/start.sh; rm -rf sitrac-novo
echo instalado
'@
  $f = Join-Path $tmp 'instala.sh'
  [IO.File]::WriteAllText($f, ($sh -replace "`r`n", "`n"))
  adb push $f /data/local/tmp/instala.sh 2>&1 | Out-Null
  $saida = adb shell 'run-as com.termux sh /data/local/tmp/instala.sh' 2>&1
  adb shell 'rm -f /data/local/tmp/sitrac.tgz /data/local/tmp/instala.sh' 2>&1 | Out-Null
  $saida
  if (-not ($saida -match 'instalado')) { throw 'a instalacao no celular nao terminou; a versao anterior continua no lugar' }

  Write-Host '4/5 reiniciando o SITRAC (o watchdog recria em ate 30 s)...'
  adb shell 'run-as com.termux pkill -f sitrac/dist/server/main.js' 2>&1 | Out-Null

  Write-Host '5/5 conferindo...'
  if (Wait-Saude 60) {
    adb shell 'run-as com.termux rm -rf /data/data/com.termux/files/home/sitrac/dist.ant /data/data/com.termux/files/home/sitrac/node_modules.ant' 2>&1 | Out-Null
    "no ar: https://sitrac.spaceapps.online (HTTP 200)"
  } else {
    Write-Warning 'a versao nova nao respondeu em 60 s: voltando para a anterior'
    adb shell 'run-as com.termux sh -c "cd /data/data/com.termux/files/home/sitrac && rm -rf dist node_modules && mv dist.ant dist && mv node_modules.ant node_modules"' 2>&1 | Out-Null
    adb shell 'run-as com.termux pkill -f sitrac/dist/server/main.js' 2>&1 | Out-Null
    if (Wait-Saude 60) { Write-Warning 'versao anterior restaurada e no ar' } else { Write-Warning 'nao respondeu: veja ~/sitrac/logs/sitrac.log e ~/watchdog.log no celular' }
    exit 1
  }
} finally {
  Pop-Location -ErrorAction SilentlyContinue
}
