// slices/wordy.js —— “话术啰嗦”扫描器样本（源自生产 scripts/kf-wordy.js）
//
// 只统计客户可能看到的整句：重复、一句塞多个动作、口癖/多余尾巴。
// 先剥掉块注释和整行注释，避免把注释里的举例误算成对外话术。

const STR_RE = /'([^'\n]{8,160})'|"([^"\n]{8,160})"/g;
const ACTS = ['填在下面的表', '发我', '发一下', '说一句', '说一遍', '联系客服', '打这个电话', '拨打', '回复一句', '回一句'];
const TAILS = ['就行', '就好', '就可以了', '不用再', '哦。', '呢。', '啦。', '放心吧'];

function isVisibleSentence(s) {
  if (!/[\u4e00-\u9fa5]/.test(s)) return false;
  if (/\*\*|\\n|%s|%d|\|\||=>|function|const |require\(/.test(s)) return false;
  if (/^[）)\]}、，。]/.test(s)) return false;
  if (s.length < 10) return false;
  return /[。！？，]/.test(s);
}

function extractFromSource(raw) {
  const src = String(raw || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const out = [];
  let m;
  STR_RE.lastIndex = 0;
  while ((m = STR_RE.exec(src))) {
    const s = (m[1] || m[2] || '').trim();
    if (isVisibleSentence(s)) out.push(s);
  }
  return out;
}

function summarize(strings) {
  const cnt = new Map();
  for (const s of strings) cnt.set(s, (cnt.get(s) || 0) + 1);
  const dups = [...cnt.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]);
  const multi = [...cnt.keys()].filter(s => ACTS.filter(a => s.includes(a)).length >= 2);
  const tail = [...cnt.keys()].filter(s => TAILS.some(t => s.includes(t)));
  return { total: strings.length, unique: cnt.size, dups, multi, tail };
}

module.exports = { isVisibleSentence, extractFromSource, summarize, ACTS, TAILS };
