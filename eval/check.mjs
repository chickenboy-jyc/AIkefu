// eval/check.mjs —— 脱敏真实会话评测集：离线校验 / 在线回放（零依赖）
//
// 用法：
//   node eval/check.mjs
//   node eval/check.mjs --live --endpoint=http://127.0.0.1:3001/v1/ai/guide --limit=10
//   node eval/check.mjs --live --out=eval/report.json
//
// 说明：
//   - 离线模式不调模型、不连数据库，只校验数据集结构、脱敏与断言（适合 CI）。
//   - 在线模式把每题重新打给目标接口，按 checks 断言最终展示文本；默认串行 + 间隔，
//     使用独立测试设备和 x-test-src: eval，不会混进 src='real' 统计。
//   - known_issue 是真实日志里的历史故障样本：离线必须能复现故障（断言失败），
//     在线则期望已修复（断言通过）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const casesPath = path.join(__dirname, 'cases.jsonl');
const raw = fs.readFileSync(casesPath, 'utf8').trim();
if (!raw) { console.error('eval/cases.jsonl 为空'); process.exit(1); }
const cases = raw.split(/\r?\n/).filter(Boolean).map((l, i) => {
  try { return JSON.parse(l); } catch (e) { console.error(`第 ${i + 1} 行 JSON 解析失败：${e.message}`); process.exit(1); }
});

const args = process.argv.slice(2);
function arg(name, def) {
  const hit = args.find(a => a === name || a.startsWith(name + '='));
  if (!hit) return def;
  if (hit === name) return 'true';
  return hit.slice(name.length + 1);
}
const LIVE = args.includes('--live');
const ENDPOINT = arg('--endpoint', 'http://127.0.0.1:3001/v1/ai/guide');
const LIMIT = Math.max(0, Number(arg('--limit', '0')) || 0);
const DELAY_MS = Math.max(0, Number(arg('--delay', '900')) || 0);
const OUT = arg('--out', '');

const PII_PATTERNS = [
  [/1[3-9]\d{9}/, '11 位手机号'],
  [/¥\s*\d/, '价格数字'],
  [/\b\d{12,}\b/, '12 位以上长数字'],
  [/\b\d{4}\s+\d{4}\s+\d{4}\s+\d{4}\b/, '银行卡形态数字'],
  [/[0-9a-f]{24}/, '24 位 ObjectId'],
];

function validateDataset() {
  const errors = [];
  if (!Array.isArray(cases) || cases.length < 50 || cases.length > 100) {
    errors.push(`样本数 ${cases.length}，要求 50–100`);
  }
  const ids = new Set();
  const qs = new Set();
  for (const c of cases) {
    const id = c && c.id;
    if (!id || !c.q || !c.recorded_reply || !c.recorded || !c.checks) errors.push(`${id || '(无 id)'} 缺少必需字段`);
    if (ids.has(id)) errors.push(`${id} 重复 id`);
    ids.add(id);
    const qn = String(c.q || '').replace(/\s+/g, '');
    const qKey = qn + '|' + c.status;
    if (qs.has(qKey)) errors.push(`${id} 同状态重复问题：${String(c.q).slice(0, 20)}`);
    qs.add(qKey);
    if (!['baseline', 'known_issue'].includes(c.status)) errors.push(`${id} status 非法：${c.status}`);
    const blob = String(c.q || '') + '\n' + String(c.recorded_reply || '');
    for (const [re, label] of PII_PATTERNS) {
      if (re.test(blob)) errors.push(`${id} 残留${label}`);
    }
    if (!c.recorded || !['chat', 'navigate', 'handoff', 'answer'].includes(c.recorded.mode)) {
      errors.push(`${id} recorded.mode 非法`);
    }
  }
  return errors;
}

function evalChecks(c, reply, meta) {
  const failures = [];
  const ck = c.checks || {};
  for (const s of ck.must_include || []) {
    if (!String(reply).includes(s)) failures.push(`缺少「${s}」`);
  }
  for (const s of ck.must_not_include || []) {
    if (String(reply).includes(s)) failures.push(`不应出现「${s}」`);
  }
  if (ck.expect_mode && meta && meta.mode && meta.mode !== ck.expect_mode) {
    failures.push(`mode 期望 ${ck.expect_mode}，实际 ${meta.mode}`);
  }
  if (typeof ck.expect_feedback_card === 'boolean' && meta && typeof meta.feedback_card === 'boolean'
      && meta.feedback_card !== ck.expect_feedback_card) {
    failures.push(`feedback_card 期望 ${ck.expect_feedback_card}，实际 ${meta.feedback_card}`);
  }
  return failures;
}

function describeDataset() {
  const modes = {}, branches = {}, gens = {}, dates = {}, statuses = {};
  for (const c of cases) {
    modes[c.recorded.mode] = (modes[c.recorded.mode] || 0) + 1;
    branches[c.recorded.branch] = (branches[c.recorded.branch] || 0) + 1;
    gens[c.recorded.ai_generated] = (gens[c.recorded.ai_generated] || 0) + 1;
    dates[c.source_date] = (dates[c.source_date] || 0) + 1;
    statuses[c.status] = (statuses[c.status] || 0) + 1;
  }
  return { modes, branches, gens, dates, statuses };
}

const datasetErrors = validateDataset();
if (datasetErrors.length) {
  console.error(`数据集校验 FAIL：${datasetErrors.length} 处`);
  for (const e of datasetErrors) console.error('  - ' + e);
  process.exit(1);
}

if (!LIVE) {
  let baselinePass = 0;
  let knownConfirmed = 0;
  const bad = [];
  for (const c of cases) {
    const failures = evalChecks(c, c.recorded_reply, { mode: c.recorded.mode });
    if (c.status === 'known_issue') {
      // 历史故障样本：离线只核对 recorded_reply 仍能复现当时的问题
      if (failures.length) knownConfirmed++;
      else bad.push(`${c.id} known_issue 但 recorded_reply 已满足断言（历史样本失去对照意义）`);
    } else {
      if (!failures.length) baselinePass++;
      else bad.push(`${c.id} baseline 断言不通过：${failures.join('；')}`);
    }
  }
  const d = describeDataset();
  console.log(`评测集离线校验 PASS：${cases.length} 条（baseline ${d.statuses.baseline || 0} / known_issue ${d.statuses.known_issue || 0}）`);
  console.log(`  baseline 符合断言：${baselinePass}/${d.statuses.baseline || 0}`);
  console.log(`  known_issue 复现历史故障：${knownConfirmed}/${d.statuses.known_issue || 0}`);
  console.log(`  mode: ${Object.entries(d.modes).map(([k, v]) => k + '=' + v).join(' ')}`);
  console.log(`  branch: ${Object.entries(d.branches).map(([k, v]) => k + '=' + v).join(' ')}`);
  console.log(`  ai_generated: ${Object.entries(d.gens).map(([k, v]) => k + '=' + v).join(' ')}`);
  console.log(`  date: ${Object.entries(d.dates).sort().map(([k, v]) => k + '=' + v).join(' ')}`);
  console.log('  脱敏检查：PASS（无手机号 / 价格 / 长数字 / ObjectId）');
  if (bad.length) {
    console.error(`发现 ${bad.length} 处问题：`);
    for (const b of bad) console.error('  - ' + b);
    process.exit(1);
  }
  process.exit(0);
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const liveCases = cases.filter(c => (c.checks && c.checks.standalone !== false) && (!LIMIT || true)).slice(0, LIMIT || cases.length);
const results = [];
for (let i = 0; i < liveCases.length; i++) {
  const c = liveCases[i];
  const device = `eval-${c.id}-${Date.now()}-${i}`;
  let response = null;
  let error = '';
  try {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-kf-device': device,
        'x-kf-platform': arg('--platform', 'miaomiao'),
        'x-test-src': 'eval',
      },
      body: JSON.stringify({ text: c.q, history: Array.isArray(c.history) ? c.history : [], miss_count: 0 }),
    });
    response = await res.json();
  } catch (e) {
    error = (e && e.message) || String(e);
  }
  const data = (response && response.data) || {};
  const reply = String(data.reply || '');
  const failures = error ? [`请求失败：${error}`] : evalChecks(c, reply, { mode: data.mode, feedback_card: !!data.feedback_card });
  const result = {
    id: c.id, status: c.status, q: c.q,
    mode: data.mode || '', ai_generated: Number(data.ai_generated) || 0,
    feedback_card: !!data.feedback_card,
    product_count: Array.isArray(data.products) ? data.products.length : 0,
    ok: failures.length === 0,
    failures,
    reply: reply.slice(0, 400),
  };
  results.push(result);
  console.log(`${result.ok ? 'PASS' : 'FAIL'} ${c.id} [${c.status}] ${c.q.slice(0, 26)}${failures.length ? ' :: ' + failures.join('；') : ''}`);
  if (i < liveCases.length - 1 && DELAY_MS) await sleep(DELAY_MS);
}
const passed = results.filter(r => r.ok).length;
const failed = results.length - passed;
const confirmedFixed = results.filter(r => r.status === 'known_issue' && r.ok).length;
const knownTotal = results.filter(r => r.status === 'known_issue').length;
console.log(`实时评测：${passed}/${results.length} PASS，${failed} FAIL；known_issue 已修复 ${confirmedFixed}/${knownTotal}`);
if (OUT) {
  fs.writeFileSync(OUT, JSON.stringify({
    generated_at: new Date().toISOString(),
    endpoint: ENDPOINT,
    total: results.length,
    passed,
    failed,
    known_issue_fixed: `${confirmedFixed}/${knownTotal}`,
    results,
  }, null, 2));
  console.log(`报告已写入 ${OUT}`);
}
process.exit(failed ? 1 : 0);