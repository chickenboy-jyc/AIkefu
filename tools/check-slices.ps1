# check-slices.ps1 —— 公开的代码切片里不许出现这些东西
#
# 切片是唯一进 git 的生产代码，所以它是唯一可能带着凭据/客户信息漏出去的路径。
# 四条禁令，任何一条命中就红：
#   1. 手机号（11 位）、400 号
#   2. IP 地址
#   3. 密钥形态（sk- 前缀、API_KEY/SECRET 赋值）
#   4. 生产域名与门店价格
#
# 允许的：行号标记（L9523 这种）、<backend> 占位路径、菜单标签。

param([switch]$Verbose)

$ErrorActionPreference = 'Stop'
$dir = Join-Path (Split-Path -Parent $PSScriptRoot) 'slices'
if (-not (Test-Path -LiteralPath $dir)) { Write-Host "FAIL 找不到 slices/"; exit 1 }

$rules = @(
  @{ name = '手机号';      re = '\b1[3-9]\d{9}\b' },
  @{ name = '400/800 号';  re = '\b(400|800)[- ]?\d{3}[- ]?\d{4}\b' },
  @{ name = 'IP 地址';     re = '\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b' },
  @{ name = '密钥形态';    re = 'sk-[A-Za-z0-9]{12,}|(API_KEY|SECRET|PASSWORD)\s*[:=]\s*[''"]' },
  @{ name = '生产域名';    re = 'mmm920\.com|mmmclaw\.com' },
  @{ name = '价格数字';    re = '¥\s*\d' }
)

$files = Get-ChildItem -LiteralPath $dir -File | Where-Object { $_.Extension -in @('.js', '.md') }
$fail = @()
$scanned = 0

foreach ($f in $files) {
  $lines = Get-Content -LiteralPath $f.FullName -Encoding utf8
  $scanned++
  for ($i = 0; $i -lt $lines.Count; $i++) {
    foreach ($r in $rules) {
      if ($lines[$i] -match $r.re) {
        $fail += ("{0}:{1} 命中「{2}」" -f $f.Name, ($i + 1), $r.name)
      }
    }
  }
}

if ($Verbose) {
  $files | ForEach-Object { Write-Host ("  扫描 " + $_.Name + "  " + (Get-Content -LiteralPath $_.FullName).Count + " 行") }
}

if ($fail.Count) {
  Write-Host ("切片检查 FAIL：" + $fail.Count + " 处")
  $fail | ForEach-Object { Write-Host ("  - " + $_) }
  exit 1
}
Write-Host ("切片检查 PASS：$scanned 个文件，无手机号/号码/IP/密钥/生产域名/价格")