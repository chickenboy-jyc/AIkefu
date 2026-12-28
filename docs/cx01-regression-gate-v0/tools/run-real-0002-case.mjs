#!/usr/bin/env node
/**
 * CX01 首个试点 case runner：REG-R4-P445-001（real-0002）
 *
 * 只执行该 case 的 response 断言，用于证明「已知真实故障」可以进入
 * 可机判断言 + 可采集最终响应证据的闭环。它不代表 CX01 v0 全量门禁启用。
 *
 * 用法：
 *   node docs/cx01-regression-gate-v0/tools/run-real-0002-case.mjs \
 *     --fixture docs/cx01-regression-gate-v0/pilot/real-0002.fixture.json
 *
 * 可选 live 模式（会消耗模型调用）：
 *   node .../run-real-0002-case.mjs --endpoint http://127.0.0.1:3001/v1/ai/guide
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const registry = JSON.parse(fs.readFileSync(path.join(root, 'CASE-REGISTRY-v0.json'), 'utf8'));
const caseDef = registry.cases.find(c => c.case_id === 'REG-R4-P445-001');
if (!caseDef) {
  console.error('FAIL 找不到 REG-R4-P445-001');
  process.exit(2);
}

function argValue(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : '';
}

function getPath(obj, p) {
  return String(p).split('.').reduce((cur, key) => {
    if (cur === null || cur === undefined) return undefined;
    return cur[key];
  }, obj);
}

function evalAssertion(resp, a) {
  const targetPath = a.op === 'length_eq' && String(a.path).endsWith('.length')
    ? String(a.path).slice(0, -'.length'.length)
    : a.path;
  const actual = getPath(resp, targetPath);
  switch (a.op) {
    case 'eq': return actual === a.value;
    case 'neq': return actual !== a.value;
    case 'contains': return String(actual ?? '').includes(String(a.value));
    case 'not_contains': return !String(actual ?? '').includes(String(a.value));
    case 'length_eq': return Array.isArray(actual) || typeof actual === 'string'
      ? actual.length === Number(a.value) : false;
    case 'exists': return a.value === false ? actual === undefined : actual !== undefined;
    default: return { error: `unsupported op: ${a.op}` };
  }
}

async function captureLive(endpoint) {
  const r = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-kf-platform': 'miaomiao', 'x-test-src': 'eval' },
    body: JSON.stringify(caseDef.turns[0] ? { text: caseDef.turns[0].text, history: [], miss_count: 0 } : {}),
  });
  const j = await r.json();
  const d = (j && j.data) || {};
  return {
    captured_at: new Date().toISOString(),
    source: 'live-capture',
    response: {
      mode: d.mode,
      reply: d.reply,
      products: Array.isArray(d.products) ? d.products : [],
      feedback_card: d.feedback_card || null,
      ai_generated: d.ai_generated,
    },
  };
}

const endpoint = argValue('--endpoint');
const fixturePath = argValue('--fixture') || path.join(root, 'pilot', 'real-0002.fixture.json');
let evidence;
if (endpoint) {
  evidence = await captureLive(endpoint);
} else {
  evidence = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
}
const resp = evidence.response || {};
const results = caseDef.assertions.map(a => {
  const got = evalAssertion(resp, a);
  if (got && typeof got === 'object' && got.error) {
    return { assertion_id: a.assertion_id, op: a.op, path: a.path, pass: false, error: got.error, message: a.message };
  }
  return {
    assertion_id: a.assertion_id,
    op: a.op,
    path: a.path,
    expected: a.value,
    pass: got === true,
    message: a.message,
  };
});
const failed = results.filter(r => !r.pass);
const report = {
  case_id: caseDef.case_id,
  case_status: caseDef.status,
  evidence_source: 'final_http_response',
  evidence_captured_at: evidence.captured_at || null,
  evidence_origin: evidence.source || (endpoint ? 'live' : path.basename(fixturePath)),
  gate_status: registry.status,
  note: '旧版单 case 试点 runner；CX01 v0 门禁已启用（10 case / 47 断言），当前状态见 CASE-REGISTRY-v0.json',
  total: results.length,
  pass: results.length - failed.length,
  fail: failed.length,
  results,
};

console.log(JSON.stringify(report, null, 2));
if (failed.length > 0) process.exit(1);