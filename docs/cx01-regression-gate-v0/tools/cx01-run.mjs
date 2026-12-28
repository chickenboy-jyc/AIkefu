#!/usr/bin/env node
/**
 * CX01 回归门禁 runner（v0，通用证据包版）
 *
 * 设计边界：
 * - 只读 registry 与显式 fixture/证据包，不连生产、不改生产；
 * - 证据缺失 = fail-closed（pending_evidence / BLOCKED_EVIDENCE），绝不静默 pass；
 * - 只有 registry.status === "GATE_ENABLED" 才输出 gate_mode=GATE_ENABLED；
 *   v0 registry 当前为 GATE_ENABLED（范围 10 case / 47 断言），runner 只读该状态，不自行翻状态。
 *
 * 用法：
 *   node tools/cx01-run.mjs
 *   node tools/cx01-run.mjs --case REG-R4-P445-001
 *   node tools/cx01-run.mjs --case REG-R4-P445-001 --fixture pilot/REG-R4-P445-001.evidence.json
 *   node tools/cx01-run.mjs --out /tmp/cx01-report.json
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const registryPath = path.join(root, 'CASE-REGISTRY-v0.json');
const allowedTargets = new Set(['response', 'dom', 'ledger', 'trace', 'metrics', 'chat_log', 'task_state']);
const allowedOps = new Set([
  'eq', 'neq', 'in', 'not_in', 'contains', 'not_contains', 'matches', 'not_matches',
  'length_eq', 'length_gte', 'gte', 'lte', 'all_in', 'subset_of', 'no_card_matching',
  'ledger_match', 'counter_lte', 'exists'
]);
const rank = { P0: 3, P1: 2, P2: 1 };

function argValue(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : '';
}

function stableStringify(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']';
  return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stableStringify(v[k])).join(',') + '}';
}
function sha256(s) { return crypto.createHash('sha256').update(s, 'utf8').digest('hex'); }
function isPlainObject(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
function hasEvidence(bundle, target) {
  const v = bundle && bundle.evidence ? bundle.evidence[target] : undefined;
  if (v === undefined || v === null) return false;
  if (Array.isArray(v)) return true;
  if (isPlainObject(v)) return Object.keys(v).length > 0;
  return true;
}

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

function compileRegistry(registry) {
  const errors = [];
  const seenCases = new Set();
  const seenAssertions = new Set();
  for (const c of registry.cases || []) {
    if (seenCases.has(c.case_id)) errors.push(`duplicate case_id: ${c.case_id}`);
    seenCases.add(c.case_id);
    if (!Array.isArray(c.assertions) || c.assertions.length === 0) {
      errors.push(`case has no assertions: ${c.case_id}`);
      continue;
    }
    let maxRank = 0;
    for (const a of c.assertions) {
      const errs = [];
      if (!a.assertion_id) errs.push('missing assertion_id');
      if (seenAssertions.has(a.assertion_id)) errs.push(`duplicate assertion_id: ${a.assertion_id}`);
      seenAssertions.add(a.assertion_id);
      if (!allowedTargets.has(a.target)) errs.push(`invalid target: ${a.target}`);
      if (!allowedOps.has(a.op)) errs.push(`invalid op: ${a.op}`);
      if (!a.path || typeof a.path !== 'string' || !parsePath(a.path)) errs.push(`invalid path: ${a.path}`);
      if (!['P0', 'P1', 'P2'].includes(a.severity)) errs.push(`invalid severity: ${a.severity}`);
      if (a.severity !== 'P2' && a.evidence_required !== true) errs.push('P0/P1 evidence_required must be true');
      if (!a.message) errs.push('missing message');
      if (a.op === 'counter_lte' && !String(a.path).startsWith('counters.')) errs.push('counter_lte path must start with counters.');
      if (a.op === 'no_card_matching') {
        if (!a.match) errs.push('no_card_matching requires match');
        if (!/^(products|cards)$/.test(String(a.path))) errs.push('no_card_matching path must point to products or cards');
      }
      if (a.op === 'ledger_match') {
        const required = ['turn_id', 'dependency_status', 'fallback_mode', 'products_len', 'last_product'];
        for (const f of required) if (!Array.isArray(a.ledger_fields) || !a.ledger_fields.includes(f)) errs.push(`ledger_match missing ${f}`);
        if (!Array.isArray(a.peer_targets) || a.peer_targets.length === 0) errs.push('ledger_match missing peer_targets');
      }
      const classes = p0Patterns(a);
      if (classes.length > 0 && a.severity !== 'P0') errs.push(`P0 pattern matched but severity=${a.severity}: ${classes.join(',')}`);
      if (errs.length) errors.push(`${c.case_id}/${a.assertion_id || '?'}: ${errs.join('; ')}`);
      maxRank = Math.max(maxRank, rank[a.severity] || 0);
    }
    if ((rank[c.severity] || 0) !== maxRank) errors.push(`severity mismatch: ${c.case_id} case=${c.severity}`);
  }
  return errors;
}

function parsePath(p) {
  const parts = [];
  for (const seg of p.split('.')) {
    const m = seg.match(/^([A-Za-z_][A-Za-z0-9_]*)((?:\[(?:\d+|\*)\])*)$/);
    if (!m) return null;
    const brackets = [...m[2].matchAll(/\[(\d+|\*)\]/g)].map(x => x[1]);
    parts.push({ key: m[1], brackets });
  }
  return parts;
}

function resolvePath(rootObj, p) {
  const parts = parsePath(p);
  if (!parts) return { found: false, value: undefined, wildcard: false };
  let current = [rootObj];
  let wildcard = false;
  for (const { key, brackets } of parts) {
    const next = [];
    for (const val of current) {
      if (val === null || val === undefined) return { found: false, value: undefined, wildcard };
      if (typeof val !== 'object' && typeof val !== 'string' && typeof val !== 'number') {
        return { found: false, value: undefined, wildcard };
      }
      if (!(key in Object(val))) return { found: false, value: undefined, wildcard };
      let v = val[key];
      if (v === undefined) return { found: false, value: undefined, wildcard };
      let list = [v];
      for (const b of brackets) {
        if (b === '*') {
          wildcard = true;
          list = list.flatMap(x => (Array.isArray(x) ? x : []));
        } else {
          const idx = Number(b);
          const out = [];
          for (const x of list) {
            if (!Array.isArray(x) || idx >= x.length) return { found: false, value: undefined, wildcard };
            out.push(x[idx]);
          }
          list = out;
        }
      }
      next.push(...list);
    }
    current = next;
  }
  return { found: true, value: wildcard ? current : current[0], wildcard };
}

function equalValue(a, b) {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number') return Number.isNaN(a) && Number.isNaN(b);
  return false;
}
function deepEqual(a, b) { return stableStringify(a) === stableStringify(b); }
function lastProductId(v) {
  if (v === null) return null;
  if (isPlainObject(v) && 'product_id' in v) return v.product_id === null ? null : String(v.product_id);
  if (typeof v === 'string') return v;
  return undefined;
}

function evalLedgerMatch(a, bundle) {
  const ledger = bundle.evidence?.ledger;
  const peers = Array.isArray(a.peer_targets) ? a.peer_targets : [];
  if (!isPlainObject(ledger)) return { ok: false, reason: 'missing_evidence_source', detail: 'ledger 缺失' };
  for (const t of peers) {
    if (!hasEvidence(bundle, t)) return { ok: false, reason: 'missing_evidence_source', detail: `peer 证据缺失: ${t}` };
  }
  const turnId = ledger.turn_id;
  if (typeof turnId !== 'string' || turnId.trim() === '') return { ok: false, reason: 'assertion_failed', detail: 'ledger.turn_id 缺失或为空' };
  for (const t of peers) {
    const peer = bundle.evidence[t];
    if (!isPlainObject(peer) || peer.turn_id !== turnId) {
      return { ok: false, reason: 'assertion_failed', detail: `${t}.turn_id 与 ledger 不一致` };
    }
  }
  for (const t of ['trace', 'metrics']) {
    if (!peers.includes(t)) continue;
    const peer = bundle.evidence[t];
    if (!('dependency_status' in peer)) return { ok: false, reason: 'assertion_failed', detail: `${t}.dependency_status 缺失` };
    if (!deepEqual(ledger.dependency_status, peer.dependency_status)) {
      return { ok: false, reason: 'assertion_failed', detail: `dependency_status 不一致: ledger vs ${t}` };
    }
  }
  if (peers.includes('trace')) {
    const trace = bundle.evidence.trace;
    if (!('fallback_mode' in ledger) || !('fallback_mode' in trace)) return { ok: false, reason: 'assertion_failed', detail: 'fallback_mode 缺失' };
    if (ledger.fallback_mode !== trace.fallback_mode) return { ok: false, reason: 'assertion_failed', detail: 'fallback_mode 不一致' };
  }
  const response = bundle.evidence.response;
  const trace = bundle.evidence.trace;
  if (!isPlainObject(response) || !Array.isArray(response.products)) return { ok: false, reason: 'assertion_failed', detail: 'response.products 缺失' };
  if (!('products_len' in ledger)) return { ok: false, reason: 'assertion_failed', detail: 'ledger.products_len 缺失' };
  if (ledger.products_len !== response.products.length) return { ok: false, reason: 'assertion_failed', detail: 'products_len 与 response 不一致' };
  if (trace && isPlainObject(trace.projection) && 'product_count' in trace.projection && ledger.products_len !== trace.projection.product_count) {
    return { ok: false, reason: 'assertion_failed', detail: 'products_len 与 trace.projection.product_count 不一致' };
  }
  if (!('last_product' in ledger) || !('last_product' in response)) return { ok: false, reason: 'assertion_failed', detail: 'last_product 缺失' };
  if (lastProductId(ledger.last_product) !== lastProductId(response.last_product)) {
    return { ok: false, reason: 'assertion_failed', detail: 'last_product 不一致' };
  }
  return { ok: true, actual: turnId };
}

function evalAssertion(a, bundle) {
  if (!hasEvidence(bundle, a.target)) {
    return { status: 'MISSING_EVIDENCE_SOURCE', reason: 'missing_evidence_source', actual: undefined };
  }
  const targetData = bundle.evidence[a.target];
  if (a.op === 'ledger_match') {
    const r = evalLedgerMatch(a, bundle);
    return r.ok ? { status: 'PASS', actual: r.actual } : { status: 'FAIL', reason: r.reason, actual: null, detail: r.detail };
  }
  const r = resolvePath(targetData, a.path);
  if (!r.found) return { status: 'FAIL', reason: 'path_missing', actual: undefined };
  const actual = r.value;
  let ok = false;
  let detail = '';
  switch (a.op) {
    case 'eq': ok = equalValue(actual, a.value); break;
    case 'neq': ok = !equalValue(actual, a.value); break;
    case 'in': ok = Array.isArray(a.value) && a.value.some(x => equalValue(actual, x)); break;
    case 'not_in': ok = Array.isArray(a.value) && !a.value.some(x => equalValue(actual, x)); break;
    case 'contains':
      if (typeof actual === 'string') ok = actual.includes(String(a.value));
      else if (Array.isArray(actual)) ok = actual.some(x => deepEqual(x, a.value));
      break;
    case 'not_contains':
      if (typeof actual === 'string') ok = !actual.includes(String(a.value));
      else if (Array.isArray(actual)) ok = !actual.some(x => deepEqual(x, a.value));
      break;
    case 'matches':
      try { ok = new RegExp(String(a.value), a.flags || '').test(String(actual)); } catch (e) { detail = 'invalid regex'; }
      break;
    case 'not_matches':
      try { ok = !new RegExp(String(a.value), a.flags || '').test(String(actual)); } catch (e) { detail = 'invalid regex'; }
      break;
    case 'length_eq': {
      const len = typeof actual === 'number' ? actual : (Array.isArray(actual) || typeof actual === 'string' ? actual.length : NaN);
      ok = Number.isFinite(len) && len === Number(a.value);
      break;
    }
    case 'length_gte': {
      const len = typeof actual === 'number' ? actual : (Array.isArray(actual) || typeof actual === 'string' ? actual.length : NaN);
      ok = Number.isFinite(len) && len >= Number(a.value);
      break;
    }
    case 'gte': ok = typeof actual === 'number' && Number.isFinite(actual) && actual >= Number(a.value); break;
    case 'lte': ok = typeof actual === 'number' && Number.isFinite(actual) && actual <= Number(a.value); break;
    case 'all_in':
      ok = Array.isArray(actual) && Array.isArray(a.value) && actual.every(x => a.value.some(y => deepEqual(x, y)));
      break;
    case 'subset_of':
      ok = Array.isArray(actual) && Array.isArray(a.value) && actual.every(x => a.value.some(y => deepEqual(x, y)));
      break;
    case 'no_card_matching': {
      if (!Array.isArray(actual)) { detail = 'not an array'; break; }
      const fields = Array.isArray(a.match?.fields) && a.match.fields.length ? a.match.fields : ['product_id', 'spec_id', 'name'];
      let re = null;
      if (a.match?.name_pattern) {
        try { re = new RegExp(a.match.name_pattern, a.match.flags || ''); } catch (e) { detail = 'invalid regex'; break; }
      }
      let hit = false;
      for (const card of actual) {
        if (!isPlainObject(card)) continue;
        for (const f of fields) {
          if (f === 'name' && re && re.test(String(card.name ?? ''))) { hit = true; break; }
          if (Array.isArray(a.match?.[f]) && a.match[f].some(x => String(x) === String(card[f]))) { hit = true; break; }
        }
        if (hit) break;
      }
      ok = !hit;
      break;
    }
    case 'counter_lte':
      ok = typeof actual === 'number' && Number.isFinite(actual) && actual <= Number(a.value);
      break;
    case 'exists': ok = actual !== undefined; break;
    default: detail = `unsupported op: ${a.op}`; ok = false;
  }
  return ok ? { status: 'PASS', actual } : { status: 'FAIL', reason: 'assertion_failed', actual, detail };
}

function loadWaivers(waiversPath, registry) {
  const map = new Map();
  if (!waiversPath) return map;
  const raw = JSON.parse(fs.readFileSync(waiversPath, 'utf8'));
  const list = Array.isArray(raw) ? raw : (Array.isArray(raw.waivers) ? raw.waivers : []);
  const now = Date.now();
  for (const w of list) {
    const c = (registry.cases || []).find(x => x.case_id === w.case_id);
    const a = c && c.assertions.find(x => x.assertion_id === w.assertion_id);
    if (!a) throw new Error(`waiver references unknown assertion: ${w.case_id}/${w.assertion_id}`);
    if (a.severity === 'P0' || p0Patterns(a).length > 0) throw new Error(`waiver cannot cover P0 assertion: ${w.assertion_id}`);
    if (!w.approver || !w.expires_at || !w.assertion_hash) throw new Error(`waiver missing fields: ${w.assertion_id}`);
    if (new Date(w.expires_at).getTime() <= now) throw new Error(`waiver expired: ${w.assertion_id}`);
    const actualHash = `sha256:${sha256(stableStringify(a))}`;
    if (w.assertion_hash !== actualHash) throw new Error(`waiver assertion_hash mismatch: ${w.assertion_id}`);
    map.set(`${w.case_id}/${w.assertion_id}`, w);
  }
  return map;
}

function loadFixtures(fixturesDirArg, fixtureArg, selectedCases) {
  const bundles = new Map();
  if (fixtureArg) {
    const abs = path.resolve(process.cwd(), fixtureArg);
    const raw = JSON.parse(fs.readFileSync(abs, 'utf8'));
    let bundle;
    if (raw && raw.evidence && raw.case_id) bundle = raw;
    else if (raw && raw.response) {
      bundle = {
        schema_version: '0.1.0',
        case_id: selectedCases[0]?.case_id,
        captured_at: raw.captured_at || null,
        source: raw.source || path.basename(abs),
        artifact_sha: raw.artifact_sha || null,
        evidence: { response: raw.response }
      };
    } else if (raw && raw.evidence) {
      bundle = { ...raw, case_id: raw.case_id || selectedCases[0]?.case_id };
    } else {
      throw new Error(`unsupported fixture format: ${fixtureArg}`);
    }
    if (bundle.case_id) bundles.set(bundle.case_id, bundle);
    return bundles;
  }
  const dirs = fixturesDirArg ? [fixturesDirArg] : ['pilot', 'evidence'];
  for (const rel of dirs) {
    const dir = path.resolve(root, rel);
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith('.json')) continue;
      if (!name.endsWith('.evidence.json') && !/^REG-.+\.json$/.test(name)) continue;
      const raw = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
      if (raw && raw.case_id && raw.evidence) bundles.set(raw.case_id, raw);
    }
  }
  return bundles;
}

const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
const compileErrors = compileRegistry(registry);
if (compileErrors.length) {
  console.error('CX01_COMPILE_FAIL');
  for (const e of compileErrors) console.error(' - ' + e);
  process.exit(2);
}

let selected;
const caseArg = argValue('--case');
if (caseArg) {
  const ids = caseArg.split(',').map(s => s.trim()).filter(Boolean);
  selected = registry.cases.filter(c => ids.includes(c.case_id));
  const missingIds = ids.filter(id => !registry.cases.some(c => c.case_id === id));
  if (missingIds.length) {
    console.error(`unknown case: ${missingIds.join(', ')}`);
    process.exit(2);
  }
} else {
  selected = registry.cases.slice();
}
if (!selected.length) {
  console.error('no cases selected');
  process.exit(2);
}

const fixtureArg = argValue('--fixture');
if (fixtureArg && selected.length > 1) {
  console.error('--fixture requires a single --case');
  process.exit(2);
}
const fixturesDirArg = argValue('--fixtures-dir');
const bundles = loadFixtures(fixturesDirArg, fixtureArg, selected);
let waivers;
try {
  waivers = loadWaivers(argValue('--waivers'), registry);
} catch (e) {
  console.error('WAIVER_FAIL: ' + e.message);
  process.exit(2);
}

const generatedAt = new Date().toISOString();
const caseReports = [];
let assertionsTotal = 0;
let assertionsExecuted = 0;
let assertionsPassed = 0;
let assertionsFailed = 0;
let assertionsWaived = 0;
let assertionsPending = 0;

for (const c of selected) {
  assertionsTotal += c.assertions.length;
  const bundle = bundles.get(c.case_id) || null;
  const required = Array.isArray(c.evidence_requirements) ? c.evidence_requirements : [];
  const missing = bundle ? required.filter(t => !hasEvidence(bundle, t)) : required.slice();
  const base = {
    case_id: c.case_id,
    source: c.source,
    traffic_class: c.traffic_class,
    risk_domain: c.risk_domain,
    primary_layer: c.primary_layer,
    severity: c.severity,
    title: c.title,
    evidence_bundle: bundle ? (bundle.source || null) : null,
    evidence_captured_at: bundle ? (bundle.captured_at || null) : null,
    missing_evidence_sources: missing,
  };
  if (!bundle || missing.length > 0) {
    assertionsPending += c.assertions.length;
    caseReports.push({
      ...base,
      preflight_status: 'pending_evidence',
      result: 'BLOCKED_EVIDENCE',
      blocking_reason: 'evidence_missing',
      assertions: c.assertions.map(a => ({
        assertion_id: a.assertion_id,
        target: a.target,
        path: a.path,
        op: a.op,
        severity: a.severity,
        status: 'PENDING_EVIDENCE',
        reason: 'missing_evidence_source',
      })),
    });
    continue;
  }
  const results = c.assertions.map(a => {
    const key = `${c.case_id}/${a.assertion_id}`;
    const waiver = waivers.get(key);
    const ev = evalAssertion(a, bundle);
    const status = ev.status === 'PASS' ? 'PASS' : (waiver && ev.status === 'FAIL' ? 'WAIVED' : ev.status);
    return {
      assertion_id: a.assertion_id,
      target: a.target,
      path: a.path,
      op: a.op,
      severity: a.severity,
      evidence_required: a.evidence_required,
      expected: a.value ?? null,
      actual: ev.actual ?? null,
      status,
      reason: status === 'PASS' ? null : (status === 'WAIVED' ? 'waived' : ev.reason),
      detail: ev.detail || null,
      message: a.message,
    };
  });
  for (const r of results) {
    assertionsExecuted++;
    if (r.status === 'PASS') assertionsPassed++;
    else if (r.status === 'WAIVED') assertionsWaived++;
    else assertionsFailed++;
  }
  const blockingFailures = results.filter(r => r.status !== 'PASS' && r.status !== 'WAIVED' && r.severity !== 'P2');
  caseReports.push({
    ...base,
    preflight_status: 'READY',
    result: blockingFailures.length === 0 ? 'PASS' : 'FAIL',
    blocking_reason: blockingFailures.length === 0 ? null : 'assertion_failed',
    assertions: results,
  });
}

const casesExecuted = caseReports.filter(c => c.preflight_status === 'READY').length;
const casesPassed = caseReports.filter(c => c.result === 'PASS').length;
const casesFailed = caseReports.filter(c => c.result === 'FAIL').length;
const casesPending = caseReports.filter(c => c.preflight_status === 'pending_evidence').length;
const registryHash = sha256(stableStringify(registry));
const registryFileSha = sha256(fs.readFileSync(registryPath, 'utf8'));
const gateStatus = registry.status || 'SPEC_FROZEN_GATE_PENDING';
const gateMode = gateStatus === 'GATE_ENABLED' ? 'GATE_ENABLED' : 'GATE_NOT_ENABLED';
const gateResult = casesFailed > 0 ? 'FAIL' : (casesPending > 0 ? 'BLOCKED_EVIDENCE' : 'PASS');
const gateInfraStatus = (gateStatus === 'GATE_ENABLED' && casesPending > 0) ? 'FAIL' : 'OK';
const deploymentDecision = gateStatus === 'GATE_ENABLED'
  ? (gateResult === 'PASS' ? 'PASS' : (gateResult === 'FAIL' ? 'BLOCK' : 'BLOCKED_EVIDENCE'))
  : 'NOT_APPLIED';
const report = {
  schema_version: '0.1.0',
  generated_at: generatedAt,
  registry_version: registry.registry_version,
  spec_version: registry.spec_version,
  dsl_version: registry.dsl_version,
  fault_policy_version: registry.fault_policy_version,
  registry_hash: `sha256:${registryHash}`,
  registry_file_sha256: `sha256:${registryFileSha}`,
  artifact_sha: argValue('--artifact-sha') || null,
  gate_status: gateStatus,
  gate_mode: gateMode,
  gate_result: gateResult,
  gate_infra_status: gateInfraStatus,
  deployment_decision: deploymentDecision,
  summary: {
    cases_registry_total: registry.cases.length,
    cases_selected: selected.length,
    cases_executed: casesExecuted,
    cases_passed: casesPassed,
    cases_failed: casesFailed,
    cases_pending_evidence: casesPending,
    assertions_total_selected: assertionsTotal,
    assertions_executed: assertionsExecuted,
    assertions_passed: assertionsPassed,
    assertions_failed: assertionsFailed,
    assertions_waived: assertionsWaived,
    assertions_pending_evidence: assertionsPending,
    evidence_completeness_pct: assertionsTotal === 0 ? 0 : Number(((assertionsExecuted / assertionsTotal) * 100).toFixed(2)),
    gate_infra_status: gateInfraStatus,
  },
  cases: caseReports,
};

const outPath = argValue('--out');
if (outPath) fs.writeFileSync(path.resolve(process.cwd(), outPath), JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({
  gate_status: report.gate_status,
  gate_mode: report.gate_mode,
  gate_result: report.gate_result,
  gate_infra_status: report.gate_infra_status,
  deployment_decision: report.deployment_decision,
  ...report.summary,
  cases: caseReports.map(c => ({ case_id: c.case_id, preflight_status: c.preflight_status, result: c.result, missing: c.missing_evidence_sources })),
}, null, 2));

if (casesFailed > 0) process.exit(1);
if (gateStatus === 'GATE_ENABLED' && casesPending > 0) process.exit(3);
if (caseArg && casesPending > 0) process.exit(3);
process.exit(0);