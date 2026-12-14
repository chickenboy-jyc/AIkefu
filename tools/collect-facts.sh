#!/usr/bin/env bash
# collect-facts.sh —— 把 docs 里引用的数字，从生产机重新采集出来
#
# 为什么要有它：docs 里的数字以前是手写的，同一处三天错了三次（见 docs/08 第六节）。
# 一个数字只要无法被重跑出来，它就只是文学。CI 用 tools/facts.json 对文档做断言，
# 这个脚本负责让 facts.json 有据可查——谁都能在服务器上跑一遍，逐项对。
#
# 用法（在生产机的 backend/ 目录）：
#     bash tools/collect-facts.sh > tools/facts.json
#
# 依赖：backend 目录结构、可读的 .env（DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME）、
#       node/npm、mysql 客户端。
# 代价：调用 0 次模型接口，不花钱。耗时约 10 秒。
#
# 不采集的项（说明理由，不假装能采）：
#   boundary_rows  —— 边界表的行数，来源是 docs/01 的人工表格，不是代码量
#   fails_lines    —— 失败留痕行数，随时间漂移（日志每天轮转归档），只适合做快照
# 这两项若写进 CI 断言，绿的会变红，红的没有意义。

set -euo pipefail
cd "$(dirname "$0")/.."

[ -f .env ] || { echo "缺少 .env，无法读取数据库" >&2; exit 1; }
set -a; . ./.env; set +a

pick() {  # pick <文本> <标签>  —— 取标签后的第一个数字
  printf '%s' "$1" | sed -n "s/.*$2[^0-9]*\\([0-9][0-9.]*\\).*/\\1/p" | head -1
}

# ---------- 1. 台账：try-catch 站点与覆盖率只有一个真相，就是 ledger ----------
LEDGER="$(npm run -s ledger 2>&1 || true)"
TRY_SITES="$(pick "$LEDGER" '站点')"
TRACED="$(pick "$LEDGER" '留痕')"
COVERAGE="$(pick "$LEDGER" '覆盖率')"

# ---------- 2. 静态行数与调用点 ----------
MAIN_LINES="$(grep -c '' src/routes/ai-guide.js)"      # grep -c '' 计行，末行无换行也算
CATCH_COUNT="$(grep -c 'catch' src/routes/ai-guide.js)"
# 注意：这两项历史上是用不同命令数的 —— lint 数"末行无换行也算一行"，typecheck 数 wc -l。
# 脚本按原口径复刻，否则 facts.json 会对不上，红的没有意义。统一口径要连文档一起改，另开一条。
LINT_LINES="$(grep -c '' scripts/kf-lint.js)"
TYPECHECK_LINES="$(wc -l < scripts/kf-typecheck.js | tr -d ' ')"
TEMP_CALLS="$(grep -c 'temperature:' src/utils/ai-guide.js)"

# temperature 的不同取值个数（含「开了 thinking 时 temperature 不生效」那一处空值）
TEMP_VALUES="$(grep -o 'temperature: *[0-9.]*' src/utils/ai-guide.js \
  | sed 's/temperature: *//' | sort -u | grep -c '')"

# ---------- 3. 自检项数：取最近一次自检日志的合计行，不重跑（重跑会调 40 次模型） ----------
LAST_SC="$(ls -t docs/logs/selfcheck-*.log 2>/dev/null | head -1 || true)"
if [ -n "$LAST_SC" ]; then
  SELFCHECK="$(pick "$(tail -3 "$LAST_SC")" '合计')"
else
  SELFCHECK=""
fi

# ---------- 4. 数据库 ----------
q() { mysql -h"${DB_HOST}" -P"${DB_PORT:-3306}" -u"${DB_USER}" -p"${DB_PASSWORD}" \
        -N -B "${DB_NAME}" -e "$1" 2>/dev/null | tr -d '\r'; }
KB_ROWS="$(q 'SELECT COUNT(*) FROM kefu_kb;')"
CATALOG_ROWS="$(q 'SELECT COUNT(*) FROM mmm920_catalog;')"
SHORT_ANSWER_PCT="$(q 'SELECT ROUND(SUM(CHAR_LENGTH(a)<=4)*100/COUNT(*),1) FROM kefu_kb;')"

# ---------- 5. 输出 ----------
cat <<JSON
{
  "main_lines": ${MAIN_LINES},
  "selfcheck": ${SELFCHECK:-0},
  "try_sites": ${TRY_SITES},
  "traced": ${TRACED},
  "coverage": ${COVERAGE},
  "catch": ${CATCH_COUNT},
  "lint_lines": ${LINT_LINES},
  "typecheck_lines": ${TYPECHECK_LINES},
  "temp_calls": ${TEMP_CALLS},
  "temp_values": ${TEMP_VALUES},
  "kb_rows": ${KB_ROWS},
  "catalog_rows": ${CATALOG_ROWS},
  "short_answer_pct": ${SHORT_ANSWER_PCT},
  "generated_at": "$(date -u +%Y-%m-%d)"
}
JSON