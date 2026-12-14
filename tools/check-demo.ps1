# check-demo.ps1 —— 校验 demo/index.html 里的回放样本还够用、还没脱敏漏掉
#
# 为什么要有它：demo 是给人看的，最容易变成"贴了就忘"的装饰。
# 一旦样本被改成清一色成功案例、或者漏贴了带价格的原文，这个仓库的可信度就是负的。
# 所以 CI 里对 demo 提四条硬要求：
#   1. 至少 8 条（少于这个数不足以看出一套系统）
#   2. 必须至少各有 1 条 design（主动交人工）和 1 条 issue（已知缺陷）——只放成功案例是失真
#   3. 四字段非空：q / a / route / kind
#   4. 没有价格数字（¥ + 数字）、没有 24 位商品 ObjectId
param([switch]$Verbose)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$file = Join-Path $root 'demo/index.html'
if (-not (Test-Path -LiteralPath $file)) { Write-Host "FAIL 找不到 $file"; exit 1 }

$html = Get-Content -LiteralPath $file -Raw -Encoding utf8
$m = [regex]::Match($html, '<script id="cases" type="application/json">([\s\S]*?)</script>')
if (-not $m.Success) { Write-Host "FAIL demo/index.html 里找不到 <script id=`"cases`"> 数据块"; exit 1 }

try { $cases = $m.Groups[1].Value | ConvertFrom-Json } catch { Write-Host ("FAIL cases JSON 解析失败：" + $_.Exception.Message); exit 1 }

$fail = @()
$n = @($cases).Count
if ($n -lt 8) { $fail += "样本只有 $n 条，要求 ≥8" }

$kinds = @($cases | ForEach-Object { $_.kind })
foreach ($need in @('design','issue')) {
  if (($kinds | Where-Object { $_ -eq $need }).Count -lt 1) { $fail += "缺少 kind=$need 的样本（只放成功案例即为失真）" }
}
$badKind = @($kinds | Where-Object { $_ -notin @('ok','design','issue') } | Select-Object -Unique)
if ($badKind.Count) { $fail += ("kind 取值非法：" + ($badKind -join ',')) }

for ($i = 0; $i -lt $n; $i++) {
  $c = $cases[$i]
  foreach ($f in @('q','a','route','kind')) {
    if ([string]::IsNullOrWhiteSpace([string]$c.$f)) { $fail += ("case #" + ($i+1) + " 字段 $f 为空") }
  }
  $blob = (@($c.q, $c.a, $c.route, $c.note) -join ' ')
  if ($blob -match '¥\s*\d') { $fail += ("case #" + ($i+1) + " 残留价格数字") }
  if ($blob -match '[0-9a-f]{24}') { $fail += ("case #" + ($i+1) + " 残留 24 位商品 ID") }
}

if ($Verbose) { Write-Host ("样本 $n 条；kind 分布：" + (($kinds | Group-Object | ForEach-Object { $_.Name + '=' + $_.Count }) -join ' ')) }

if ($fail.Count) {
  Write-Host ("demo 校验 FAIL：" + $fail.Count + " 处")
  $fail | ForEach-Object { Write-Host ("  - " + $_) }
  exit 1
}
Write-Host ("demo 校验 PASS：$n 条样本，$($fail.Count) 处问题")