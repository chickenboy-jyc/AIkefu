// samples/run-tests.mjs —— 公开技术样本自测（零依赖，不调模型，不连数据库）
// 用法：node samples/run-tests.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'slices');
const { okName, makePhotoSigner } = require(path.join(root, 'photo.js'));
const { isVisibleSentence, extractFromSource, summarize } = require(path.join(root, 'wordy.js'));
const HO = require(path.join(root, 'handoff.js'));

let passed = 0;
const failures = [];
function chk(name, fn) {
  try { fn(); passed++; }
  catch (e) { failures.push({ name, msg: e && e.message ? e.message : String(e) }); }
}

const ym = '2026-12';
const name = 'a'.repeat(32) + '.jpg';
const fixedNow = 1767225600000; // 2026-01-01T00:00:00Z
const signer = makePhotoSigner('sample-secret', () => fixedNow, 60 * 1000);

chk('photo 允许合法年月与 32 位 hex 文件名', () => assert.equal(okName(ym, name), true));
chk('photo 拒绝路径穿越/非法文件名', () => {
  assert.equal(okName(ym, '../secret.jpg'), false);
  assert.equal(okName('2026-1', name), false);
  assert.equal(okName(ym, 'not-a-hash.jpg'), false);
});
chk('photo 签名稳定为 32 位 hex', () => {
  const a = signer.sign(ym, name, fixedNow + 1000);
  const b = signer.sign(ym, name, fixedNow + 1000);
  assert.equal(a, b);
  assert.match(a, /^[0-9a-f]{32}$/);
});
chk('photo urlFor 生成可验证的签名 URL', () => {
  const url = signer.urlFor(ym, name);
  const m = url.match(/\?e=(\d+)&s=([0-9a-f]{32})$/);
  assert.ok(m);
  assert.equal(signer.verify(ym, name, m[1], m[2]), true);
});
chk('photo verify 拒绝篡改签名', () => {
  const url = signer.urlFor(ym, name);
  const m = url.match(/\?e=(\d+)&s=([0-9a-f]{32})$/);
  const bad = (m[2][0] === 'a' ? 'b' : 'a') + m[2].slice(1);
  assert.equal(signer.verify(ym, name, m[1], bad), false);
});
chk('photo verify 拒绝过期链接', () => {
  const exp = fixedNow - 1;
  assert.equal(signer.verify(ym, name, exp, signer.sign(ym, name, exp)), false);
});
chk('photo fromLegacy 重签旧地址，非法文件名返回空串', () => {
  const out = signer.fromLegacy('/uploads/kf-photos/' + ym + '/' + name);
  assert.match(out, /^\/v1\/ai\/guide\/photo\//);
  assert.equal(signer.fromLegacy('/uploads/kf-photos/' + ym + '/bad.jpg'), '');
});
chk('photo rewriteText 只重签照片地址，保留其它文字', () => {
  const input = '看图 https://example.invalid/uploads/kf-photos/' + ym + '/' + name + ' 并核对其它链接 https://example.invalid/help';
  const out = signer.rewriteText(input);
  assert.match(out, /\/v1\/ai\/guide\/photo\//);
  assert.ok(out.includes('https://example.invalid/help'));
});

chk('handoff.human 带填表动作与统一收尾', () => {
  const s = HO.human('订单号');
  assert.ok(s.includes('填在下面的表里'));
  assert.ok(s.includes('8:00–22:30'));
  assert.ok(s.includes('答复'));
});
chk('handoff.unknown 不再说“超出权限/客服上线后由专人”', () => {
  const s = HO.unknown();
  assert.ok(s.includes('知识库里还没有收录这条'));
  assert.ok(s.includes('留言'));
  assert.ok(!s.includes('超出我的权限范围'));
  assert.ok(!s.includes('客服上线后由专人'));
});
chk('handoff.brief 不假称转接、不要求重复说明', () => {
  const s = HO.brief();
  assert.ok(s.includes('留言'));
  assert.ok(!s.includes('这就帮'));
  assert.ok(!s.includes('转人工'));
  assert.ok(!s.includes('无需重复说明'));
});

chk('wordy 识别客户可见中文整句', () => {
  assert.equal(isVisibleSentence('老师把订单号填在下面的表里，留言后会在工作时间答复。'), true);
});
chk('wordy 过滤代码碎片/提示词残片', () => {
  assert.equal(isVisibleSentence('这是提示词片段 **加粗** %s，不算整句。'), false);
  assert.equal(isVisibleSentence('这句短。'), false);
});
chk('wordy 只从可执行字符串提取，忽略块注释和整行注释', () => {
  const src = [
    "// '这是注释里的例子句子，不应被计入统计。'",
    "/* '这是块注释里的例子句子，也不应被计入统计。' */",
    "const a = '这是客户看得到的真实句子。';",
  ].join('\n');
  const got = extractFromSource(src);
  assert.deepEqual(got, ['这是客户看得到的真实句子。']);
});
chk('wordy summarize 统计重复、一句多指令、口癖尾巴', () => {
  const s1 = '老师把订单号填在下面的表里发我。';
  const s2 = '老师把订单号填在下面的表里发我就行。';
  const r = summarize([s1, s1, s2]);
  assert.equal(r.total, 3);
  assert.equal(r.unique, 2);
  assert.equal(r.dups.length, 1);
  assert.equal(r.dups[0][1], 2);
  assert.ok(r.multi.includes(s1));
  assert.ok(r.tail.includes(s2));
});

const total = passed + failures.length;
console.log('公开技术样本自测：' + passed + '/' + total + ' PASS');
for (const f of failures) console.log('  FAIL ' + f.name + ' :: ' + f.msg);
if (failures.length) process.exit(1);
