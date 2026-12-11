# check-doc-numbers.ps1 —— 文档里的数字，对着 facts.json 核一遍
#
# 为什么要有这个：2026-12-11 两次人肉核对，抓出 7 处"文档数字落后于代码"，
# 其中 temperature 那一处连续两天错两次，第二次还是"按记忆写数"。
# 人眼对数字不可靠，所以把数字变成可执行的断言。
#
# 用法：
#   pwsh -File tools/check-doc-numbers.ps1            # 校验
#   pwsh -File tools/check-doc-numbers.ps1 -Verbose   # 打印每条断言
#
# 规则：
#   文档中写 <!--fact:key-->，脚本取该行注释之前的最后一个数字，与 facts.json[key] 比。
#   数字可以带千分位、小数、百分号（32,020 / 125731 / 70.9% 都认）。
#   标记之前没有数字 = 标记放错了，报错。
#   facts.json 里不存在的 key = 报错（防止打错 key 而静默通过）。

param([switch]$Verbose)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$factsPath = Join-Path $PSScriptRoot 'facts.json'

if (-not (Test-Path -LiteralPath $factsPath)) {
    Write-Host "FAIL 找不到 $factsPath" -ForegroundColor Red
    exit 1
}

$facts = Get-Content -LiteralPath $factsPath -Raw -Encoding utf8 | ConvertFrom-Json

$docFiles = @()
$docFiles += Get-ChildItem -LiteralPath (Join-Path $root 'docs') -Filter '*.md' | ForEach-Object { $_.FullName }
$readme = Join-Path $root 'readme.md'
if (Test-Path -LiteralPath $readme) { $docFiles += $readme }

$pattern = '<!--\s*fact:([a-z_]+)\s*-->'
$pass = 0
$fail = 0
$missing = @()

foreach ($file in $docFiles) {
    $lines = Get-Content -LiteralPath $file -Encoding utf8
    $rel = [System.IO.Path]::GetRelativePath($root, $file)
    for ($i = 0; $i -lt $lines.Count; $i++) {
        $line = $lines[$i]
        foreach ($m in [regex]::Matches($line, $pattern)) {
            $key = $m.Groups[1].Value
            $lineNo = $i + 1

            if (-not ($facts.PSObject.Properties.Name -contains $key)) {
                Write-Host "FAIL  $rel`:$lineNo  未知 key '$key'（facts.json 里没有）" -ForegroundColor Red
                $fail++
                continue
            }

            $before = $line.Substring(0, $m.Index)
            $nums = [regex]::Matches($before, '\d[\d,]*(?:\.\d+)?')
            if ($nums.Count -eq 0) {
                Write-Host "FAIL  $rel`:$lineNo  <!--fact:$key--> 前面没有数字，标记放错了" -ForegroundColor Red
                $fail++
                continue
            }

            $raw = $nums[$nums.Count - 1].Value.Replace(',', '')
            $docNum = 0.0
            if (-not [double]::TryParse($raw, [ref]$docNum)) {
                Write-Host "FAIL  $rel`:$lineNo  解析不出数字 '$raw'" -ForegroundColor Red
                $fail++
                continue
            }

            $factNum = [double]$facts.$key
            if ([math]::Abs($docNum - $factNum) -lt 0.0001) {
                if ($Verbose) { Write-Host "PASS  $rel`:$lineNo  $key = $docNum" }
                $pass++
            }
            else {
                Write-Host "FAIL  $rel`:$lineNo  $key：文档写 $docNum，实际 $factNum" -ForegroundColor Red
                $fail++
            }
        }
    }
}

# 反向检查：facts 里有、但文档一处都没标记的 key，只提示不判失败
$marked = @()
foreach ($file in $docFiles) {
    $txt = Get-Content -LiteralPath $file -Raw -Encoding utf8
    foreach ($m in [regex]::Matches($txt, $pattern)) { $marked += $m.Groups[1].Value }
}
foreach ($k in $facts.PSObject.Properties.Name) {
    if ($k -like '_*' -or $k -eq 'generated_at' -or $k -eq 'source') { continue }
    if ($marked -notcontains $k) { $missing += $k }
}

Write-Host ""
Write-Host "断言 $($pass + $fail) 条：PASS $pass / FAIL $fail"
if ($missing.Count -gt 0) {
    Write-Host "提示：facts.json 里这些数字文档一处都没引用（不是错误，只是没被守住）：$($missing -join ', ')"
}

if ($fail -gt 0) { exit 1 }
exit 0