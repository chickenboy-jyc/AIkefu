#!/usr/bin/env node
/**
 * CX01 runner 自测（零依赖，不调模型，不连生产）
 * 覆盖：试点 case 通过、业务断言失败、证据缺失 fail-closed、path 缺失不误判通过、P0 不可豁免。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const runner = path.join(dir, 'cx01-run.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cx01-runner-test-'));
let passed = 0;
let failed = 0;
function check(name, cond, extra = '') {
  if (cond) { passed++; console.log(`PASS  ${name}`); }
  else { failed++; console.log(`FAIL  ${name}${extra ? ' — ' + extra : ''}`); }
}
function run(args) {
  const r = spawnSync(process.execPath, [runner, ...args], { encoding: 'utf8' });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch (e) {}
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, json };
}
function writeJson(name, obj) {
  const p = path.join(tmp, name);
  fs.writeFileSync(p, JSON.stringify(obj, null, 2), 'utf8');
  return p;
}

const base = JSON.parse(fs.readFileSync(path.join(dir, '..', 'pilot', 'REG-R4-P445-001.evidence.json'), 'utf8'));

// 1) 试点 case 通过；门禁状态只来自 registry
const out1 = path.join(tmp, 'report-pilot.json');
const r1 = run(['--case', 'REG-R4-P445-001', '--out', out1]);
check('pilot case exit 0', r1.status === 0, r1.stderr);
check('pilot case 9/9 PASS', r1.json && r1.json.cases_passed === 1 && r1.json.assertions_passed === 9 && r1.json.assertions_failed === 0);
check('runner 输出 registry 的门禁状态', r1.json && r1.json.gate_status === 'GATE_ENABLED' && r1.json.gate_mode === 'GATE_ENABLED');
check('输出报告文件存在且 deployment_decision 为 PASS', fs.existsSync(out1) && JSON.parse(fs.readFileSync(out1, 'utf8')).deployment_decision === 'PASS');

// 2) 业务断言失败：回复出现客服热线 -> exit 1 + FAIL
const bad = JSON.parse(JSON.stringify(base));
bad.evidence.response.reply += '\n客服热线 400-965-6618';
const badPath = writeJson('bad-reply.evidence.json', bad);
const r2 = run(['--case', 'REG-R4-P445-001', '--fixture', badPath]);
check('坏回复 exit 1', r2.status === 1, `status=${r2.status} ${r2.stderr}`);
check('坏回复 case FAIL 且断言失败 >= 2', r2.json && r2.json.cases_failed === 1 && r2.json.assertions_failed >= 2);

// 3) 证据缺失 fail-closed：P383 需要 trace/metrics/ledger/chat_log，仅给 response 必须 pending + exit 3，不能 pass
const onlyResp = writeJson('only-response.evidence.json', {
  schema_version: '0.1.0', case_id: 'REG-R3-P383-001', captured_at: null, source: 'test',
  evidence: { response: { reply: '250-350', products: [] } }
});
const r3 = run(['--case', 'REG-R3-P383-001', '--fixture', onlyResp]);
check('缺证据 exit 3', r3.status === 3, `status=${r3.status} ${r3.stderr}`);
check('缺证据是 BLOCKED_EVIDENCE 不是 PASS', r3.json && r3.json.cases_pending_evidence === 1 && r3.json.cases_passed === 0 && r3.json.cases[0].result === 'BLOCKED_EVIDENCE');
check('缺证据时 gate_infra_status=FAIL', r3.json && r3.json.gate_infra_status === 'FAIL' && r3.json.gate_result === 'BLOCKED_EVIDENCE');
check('缺证据列出缺失源', r3.json && ['trace', 'metrics', 'ledger', 'chat_log'].every(t => r3.json.cases[0].missing.includes(t)));

// 4) 否定断言缺 path 不能因为“没命中”而通过：补全 P383 证据但删掉 products
const fullP383 = writeJson('p383-path-missing.evidence.json', {
  schema_version: '0.1.0', case_id: 'REG-R3-P383-001', captured_at: null, source: 'test',
  evidence: {
    response: { reply: '250-350 转速' },
    trace: { p383_param_hit: true, clear_gate: 'P383', out_of_catalog_leak: 0 },
    metrics: { blank_cards_with_product_lines: 0 },
    ledger: { turn_id: 't1' },
    chat_log: { turn_id: 't1' }
  }
});
const out4 = path.join(tmp, 'report4.json');
const r4 = run(['--case', 'REG-R3-P383-001', '--fixture', fullP383, '--out', out4]);
const full4 = fs.existsSync(out4) ? JSON.parse(fs.readFileSync(out4, 'utf8')) : null;
check('缺 path 的 length_eq 失败而非通过', r4.status === 1 && r4.json && r4.json.cases_failed === 1 && r4.json.assertions_failed >= 1);
check('缺 path 标记为 path_missing', full4 && full4.cases[0].assertions.some(a => a.assertion_id === 'P383-001-A01' && a.reason === 'path_missing'));

// 5) P0 断言不可豁免：豁免文件覆盖 P0 必须直接编译/元检查失败
const waiverPath = writeJson('bad-waiver.json', [{
  case_id: 'REG-R3-P383-001', assertion_id: 'P383-001-A01', approver: 'test',
  expires_at: '2099-01-01T00:00:00.000Z', assertion_hash: 'sha256:any'
}]);
const r5 = run(['--case', 'REG-R3-P383-001', '--waivers', waiverPath]);
check('P0 豁免被拒绝 exit 2', r5.status === 2 && /cannot cover P0/.test(r5.stderr), `status=${r5.status} ${r5.stderr}`);

// 6) 全量 runner：v0 门禁 10 条全部有证据并通过
const r6 = run([]);
check('全量 exit 0', r6.status === 0, r6.stderr);
check('全量 10 executed / 0 pending / 47 PASS', r6.json && r6.json.cases_executed === 10 && r6.json.cases_pending_evidence === 0 && r6.json.assertions_passed === 47 && r6.json.assertions_pending_evidence === 0);
check('全量 gate_mode=GATE_ENABLED / deployment=PASS', r6.json && r6.json.gate_mode === 'GATE_ENABLED' && r6.json.deployment_decision === 'PASS');

console.log(`\nCX01 runner 自测：${passed + failed} 条，PASS ${passed} / FAIL ${failed}`);
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(failed ? 1 : 0);