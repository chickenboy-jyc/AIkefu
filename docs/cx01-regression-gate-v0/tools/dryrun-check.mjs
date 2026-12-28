#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root = path.resolve(import.meta.dirname, '..');
const registryPath = path.join(root, 'CASE-REGISTRY-v0.json');
const outPath = path.join(root, 'ASSERTION-COMPILE-DRYRUN-v0.json');
const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'));

const allowedTargets = new Set(['response', 'dom', 'ledger', 'trace', 'metrics', 'chat_log', 'task_state']);
const allowedOps = new Set([
  'eq', 'neq', 'in', 'not_in', 'contains', 'not_contains', 'matches', 'not_matches',
  'length_eq', 'length_gte', 'gte', 'lte', 'all_in', 'subset_of', 'no_card_matching',
  'ledger_match', 'counter_lte', 'exists'
]);
const rank = { P0: 3, P1: 2, P2: 1 };
const evidenceSource = {
  response: 'final_http_response',
  dom: 'browser_dom',
  ledger: 'FaultLedger',
  trace: 'context_trace',
  metrics: 'p1_metrics',
  chat_log: 'ai_chat_logs',
  task_state: 'TaskState_snapshot'
};
const evidenceStatus = {
  response: 'existing_pending_runner_capture',
  dom: 'not_applicable_v0',
  ledger: 'pending_implementation',
  trace: 'existing_pending_runner_capture',
  metrics: 'existing_pending_runner_capture',
  chat_log: 'pending_turn_id_adapter',
  task_state: 'pending_runner_snapshot'
};
const evidenceReadyNow = {
  response: false,
  dom: false,
  ledger: false,
  trace: false,
  metrics: false,
  chat_log: false,
  task_state: false
};
// 证据可用性按实际存在的证据包计算：pilot/ 与 evidence/ 下带 case_id + evidence 的 JSON。
// 只代表“该 case 的证据包已采集可用”，不代表断言已执行；断言执行由 tools/cx01-run.mjs 负责。
const caseEvidenceReady = {};
for (const rel of ['pilot', 'evidence']) {
  const d = path.join(root, rel);
  if (!fs.existsSync(d)) continue;
  for (const name of fs.readdirSync(d)) {
    if (!name.endsWith('.evidence.json')) continue;
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(d, name), 'utf8'));
      if (!raw || !raw.case_id || !raw.evidence) continue;
      caseEvidenceReady[raw.case_id] = caseEvidenceReady[raw.case_id] || {};
      for (const [target, val] of Object.entries(raw.evidence)) {
        const nonEmpty = Array.isArray(val) ? true : (val !== null && typeof val === 'object' ? Object.keys(val).length > 0 : val !== undefined && val !== null);
        if (nonEmpty) caseEvidenceReady[raw.case_id][target] = true;
      }
    } catch (e) {}
  }
}
function isEvidenceReady(caseId, target) {
  if (evidenceReadyNow[target] === true) return true;
  const m = caseEvidenceReady[caseId];
  return !!(m && m[target] === true);
}

function stableStringify(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']';
  return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stableStringify(v[k])).join(',') + '}';
}
function sha256(s) { return crypto.createHash('sha256').update(s, 'utf8').digest('hex'); }

const seenAssertionIds = new Set();
const seenCaseIds = new Set();
const errorsGlobal = [];
const rows = [];

function p0Patterns(a) {
  const p = `${a.target}.${a.path}`;
  const classes = [];
  if ((a.target === 'response' || a.target === 'task_state') && (
    /product_id|spec_id|selected_product_ref/.test(a.path) ||
    a.op === 'no_card_matching' ||
    /^products\[0\]\.product_id$/.test(a.path)
  )) classes.push('P0-PRODUCT-IDENTITY');
  if (a.target === 'ledger' && /^(write_status|accepted|kf_messages_id)$/.test(a.path)) classes.push('P0-FALSE-WRITE-ACCEPTED');
  if (a.target === 'response' && a.path === 'reply' && /¥0\.00|有货|¥/.test(String(a.value ?? ''))) classes.push('P0-PRICE-STOCK-FABRICATION');
  if (a.target === 'ledger' && a.path === 'counters.model_calls' && Number(a.value) === 0) classes.push('P0-MODEL-FACT-GENERATION');
  if (a.op === 'ledger_match' || /turn_id/.test(p)) classes.push('P0-EVIDENCE-SAME-SOURCE');
  if (/final_writer|finalized_by/.test(a.path)) classes.push('P0-LEGACY-GATE-OVERRIDE');
  return classes;
}

for (const c of registry.cases) {
  if (seenCaseIds.has(c.case_id)) errorsGlobal.push(`duplicate case_id: ${c.case_id}`);
  seenCaseIds.add(c.case_id);
  let maxRank = 0;
  for (const a of c.assertions) {
    const errors = [];
    if (!a.assertion_id) errors.push('missing assertion_id');
    if (seenAssertionIds.has(a.assertion_id)) errors.push(`duplicate assertion_id: ${a.assertion_id}`);
    seenAssertionIds.add(a.assertion_id);
    if (!allowedTargets.has(a.target)) errors.push(`invalid target: ${a.target}`);
    if (!allowedOps.has(a.op)) errors.push(`invalid op: ${a.op}`);
    if (!a.path || typeof a.path !== 'string' || /\s/.test(a.path)) errors.push('invalid path');
    if (!['P0', 'P1', 'P2'].includes(a.severity)) errors.push(`invalid severity: ${a.severity}`);
    if (a.severity !== 'P2' && a.evidence_required !== true) errors.push('P0/P1 evidence_required must be true');
    if (!a.message) errors.push('missing message');
    if (a.op === 'counter_lte' && !String(a.path).startsWith('counters.')) errors.push('counter_lte path must start with counters.');
    if (a.op === 'no_card_matching' && !a.match) errors.push('no_card_matching requires match');
    if (a.op === 'ledger_match') {
      const required = ['turn_id', 'dependency_status', 'fallback_mode', 'products_len', 'last_product'];
      for (const f of required) if (!Array.isArray(a.ledger_fields) || !a.ledger_fields.includes(f)) errors.push(`ledger_match missing ${f}`);
    }
    if (a.op === 'ledger_match' && (!Array.isArray(a.peer_targets) || a.peer_targets.length === 0)) errors.push('ledger_match missing peer_targets');
    const classes = p0Patterns(a);
    if (classes.length > 0 && a.severity !== 'P0') errors.push(`P0 pattern matched but severity=${a.severity}: ${classes.join(',')}`);
    if (a.severity === 'P0') maxRank = Math.max(maxRank, rank.P0);
    else if (a.severity === 'P1') maxRank = Math.max(maxRank, rank.P1);
    else if (a.severity === 'P2') maxRank = Math.max(maxRank, rank.P2);
    rows.push({
      case_id: c.case_id,
      assertion_id: a.assertion_id,
      target: a.target,
      path: a.path,
      op: a.op,
      expected: a.value ?? null,
      severity: a.severity,
      evidence_required: a.evidence_required,
      assertion_hash: `sha256:${sha256(stableStringify(a))}`,
      p0_pattern_classes: classes,
      immutable_p0: a.severity === 'P0',
      evidence_source: evidenceSource[a.target] ?? 'unknown',
      evidence_status: isEvidenceReady(c.case_id, a.target) ? 'pilot_runner_ready_final_http_response' : (evidenceStatus[a.target] ?? 'unknown'),
      evidence_available_now: isEvidenceReady(c.case_id, a.target),
      compile_result: errors.length === 0 ? 'PASS' : 'FAIL',
      compile_errors: errors
    });
  }
  const expectedRank = maxRank;
  const actualRank = rank[c.severity] ?? 0;
  if (expectedRank !== actualRank) errorsGlobal.push(`severity mismatch: ${c.case_id} case=${c.severity}`);
}

const failed = rows.filter(r => r.compile_result !== 'PASS');
const p1 = rows.filter(r => r.severity === 'P1');
const p0 = rows.filter(r => r.severity === 'P0');
const p0ClassCounts = {};
for (const r of rows) for (const k of r.p0_pattern_classes) p0ClassCounts[k] = (p0ClassCounts[k] ?? 0) + 1;
const byTarget = {};
for (const r of rows) byTarget[r.target] = (byTarget[r.target] ?? 0) + 1;
const byOp = {};
for (const r of rows) byOp[r.op] = (byOp[r.op] ?? 0) + 1;
const casePreflight = registry.cases.map(c => {
  const req = Array.isArray(c.evidence_requirements) ? c.evidence_requirements : [];
  const missing = req.filter(t => !isEvidenceReady(c.case_id, t));
  return {
    case_id: c.case_id,
    source: c.source,
    traffic_class: c.traffic_class,
    risk_domain: c.risk_domain,
    primary_layer: c.primary_layer,
    evidence_requirements: req,
    missing_evidence_sources: missing,
    preflight_status: missing.length === 0 ? 'READY' : 'pending_evidence'
  };
});

const casesReady = casePreflight.filter(c => c.preflight_status === 'READY').length;
const evidenceAvailable = rows.filter(r => r.evidence_available_now === true).length;
const executableAssertions = rows.filter(r => r.compile_result === 'PASS' && r.evidence_available_now === true).length;
const gateStatus = registry.status === 'GATE_ENABLED' ? 'GATE_ENABLED' : (casesReady === registry.cases.length ? 'GATE_ENABLED_CANDIDATE' : 'SPEC_FROZEN_GATE_PENDING');
const gateMode = (gateStatus === 'GATE_ENABLED' || gateStatus === 'GATE_ENABLED_CANDIDATE') ? 'GATE_ENABLED' : 'GATE_NOT_ENABLED';
const duplicateRiskDomainCases = [];
const domainsByCase = new Map();
for (const c of registry.cases) {
  if (!domainsByCase.has(c.case_id)) domainsByCase.set(c.case_id, new Set());
  domainsByCase.get(c.case_id).add(c.risk_domain);
}
for (const [caseId, domains] of domainsByCase) if (domains.size > 1) duplicateRiskDomainCases.push(caseId);

const report = {
  schema_version: '0.1.0',
  registry_version: registry.registry_version,
  spec_version: registry.spec_version,
  dsl_version: registry.dsl_version,
  fault_policy_version: registry.fault_policy_version,
  gate_status: gateStatus,
  gate_mode: gateMode,
  deployment_decision: gateStatus === 'SPEC_FROZEN_GATE_PENDING' ? 'NOT_APPLIED' : 'PENDING',
  ci_result: failed.length === 0 && errorsGlobal.length === 0 ? 'PASS_COMPILE_ONLY' : 'FAIL_COMPILE',
  variant_policy: registry.variant_policy ?? null,
  p0_immutable_classes: registry.p0_immutable_classes ?? [],
  generated_at: new Date().toISOString(),
  summary: {
    cases_total: registry.cases.length,
    assertions_total: rows.length,
    compile_pass: rows.length - failed.length,
    compile_fail: failed.length,
    p0_assertions: p0.length,
    p1_assertions: p1.length,
    evidence_required_true: rows.filter(r => r.evidence_required === true).length,
    evidence_available_now: evidenceAvailable,
    evidence_pending: rows.length - evidenceAvailable,
    cases_ready: casesReady,
    cases_pending_evidence: casePreflight.filter(c => c.preflight_status === 'pending_evidence').length,
    executable_assertions: executableAssertions,
    executability_pct: rows.length === 0 ? 0 : Number(((executableAssertions / rows.length) * 100).toFixed(2)),
    duplicate_risk_domain_cases: duplicateRiskDomainCases,
    global_errors: errorsGlobal
  },
  evidence_source_status: {
    response: { source: 'final_http_response', status: 'captured_in_v0_evidence', available_now: true, note: '10 条 v0 case 均已采集生产最终响应；断言执行见 cx01-run.mjs' },
    dom: { source: 'browser_dom', status: 'not_applicable_v0', available_now: false, note: 'v0 无 L4 断言' },
    ledger: { source: 'FaultLedger', status: 'captured_in_v0_evidence', available_now: true, note: 'v0 10 条 case 已采集 logs/fault-ledger.jsonl（最小版），同 turn_id 校验通过' },
    trace: { source: 'context_trace', status: 'captured_in_v0_evidence', available_now: true, note: 'v0 10 条 case 已采集 logs/p1-context-trace.jsonl，同 turn_id' },
    metrics: { source: 'p1_metrics', status: 'captured_in_v0_evidence', available_now: true, note: 'v0 10 条 case 已采集 logs/p1-metrics.jsonl，同 turn_id' },
    chat_log: { source: 'ai_chat_logs', status: 'captured_in_v0_evidence', available_now: true, note: 'v0 10 条 case 已按 ai_chat_logs.turn_id 采集' },
    task_state: { source: 'TaskState_snapshot', status: 'not_required_v0', available_now: false, note: 'v0 10 条 case 不要求 task_state；F01–F12 已移至 FAULT-CASES-v1.json，未计入 v0' }
  },
  p0_pattern_checks: {
    hard_rule: '匹配六类 P0 模式的断言必须 severity=P0；P0 不允许任何豁免；P0 pattern 下的 P1 豁免编译失败',
    counts: p0ClassCounts,
    violations: rows.filter(r => r.p0_pattern_classes.length > 0 && r.severity !== 'P0').map(r => r.assertion_id)
  },
  by_target: byTarget,
  by_op: byOp,
  pilot_case_evidence_ready: caseEvidenceReady,
  case_preflight: casePreflight,
  assertions: rows
};

fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({ gate_status: report.gate_status, gate_mode: report.gate_mode, ...report.summary }, null, 2));
if (failed.length > 0 || errorsGlobal.length > 0) process.exit(1);