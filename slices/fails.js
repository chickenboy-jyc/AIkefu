// ai-guide/fails.js —— 失败可见性单点
//
// 解决的问题：主文件里 400+ 处 catch，其中近一半是「只有一句注释」，
// 出错时既不报错、也不留痕。表现为：客户看到的是降级回复（没商品、没表单、
// 直接转人工），日志里只有 200，事后无法回答「这条为什么答成这样」。
//
// 三条设计约束：
//   1. note() 绝不抛异常。它自己包在 try 里，宁可什么都不记，也不能因为记日志
//      把一次可恢复的失败变成 500。
//   2. 计数永远累加，落盘限流。同一 tag 60 秒只写一行 jsonl，避免热循环打爆磁盘；
//      但次数照数，所以「偶发一次」和「每分钟一次」能区分开。
//   3. 不接管进程崩溃。不加 uncaughtException / unhandledRejection 处理器 ——
//      那会让本该被 pm2 重启的崩溃变成静默活着。crash 语义保持原样。
//
// 产物：
//   logs/ai-guide-fails.jsonl         明细（限流后）
//   logs/ai-guide-fails-state.json    计数快照（每 5 秒最多一次，无失败时也有内容）
//
// 用法：
//   const F = require('./ai-guide/fails');
//   catch (e) { F.note('L9523 _specDirectAnswer', e); }
//
// 判读：
//   state.json 里 total=0 是「有证据的零」，不是「没人看」。

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..'); // backend/
const LOG_DIR = path.join(ROOT, 'logs');
const DETAIL = path.join(LOG_DIR, 'ai-guide-fails.jsonl');
const STATE = path.join(LOG_DIR, 'ai-guide-fails-state.json');

const TAGS = new Map(); // tag -> { n, lastAt, msg, wroteAt }
let _total = 0;
let _lines = [];
let _flushTimer = null;
let _lastState = 0;

function _ensureDir() {
    try {
        if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });
    } catch (e) { /* 连目录都建不了，就只留内存计数 */ }
}

function _msgOf(e) {
    try {
        if (!e) return '';
        if (typeof e === 'string') return e.slice(0, 300);
        return String(e.message || e.stack || e).slice(0, 300);
    } catch (x) { return '(unprintable)'; }
}

function _flush() {
    _flushTimer = null;
    try {
        _ensureDir();
        if (_lines.length) {
            fs.appendFileSync(DETAIL, _lines.join(''), 'utf8');
            _lines = [];
        }
        const now = Date.now();
        if (now - _lastState < 5000) return;
        _lastState = now;
        const tags = {};
        let n = 0;
        for (const [k, v] of TAGS) {
            if (!v.n) continue;
            tags[k] = { n: v.n, msg: v.msg, last: new Date(v.lastAt).toISOString() };
            n++;
        }
        fs.writeFileSync(STATE, JSON.stringify({
            at: new Date(now).toISOString(),
            pid: process.pid,
            total: _total,
            tagCount: n,
            tags
        }, null, 1), 'utf8');
    } catch (e) { /* 落盘失败不影响业务 */ }
}

function _schedule() {
    if (_flushTimer) return;
    try {
        _flushTimer = setTimeout(_flush, 500);
        if (_flushTimer.unref) _flushTimer.unref();
    } catch (e) { _flushTimer = null; }
}

/**
 * 记录一次被吃掉的异常。
 * @param {string} tag  站点标识，建议 'L<行号> <函数名>'
 * @param {*} e         捕获到的异常
 * @param {string} [ctx] 可选的短上下文（问句、分支名），不要塞长文本
 */
function note(tag, e, ctx) {
    try {
        const k = String(tag || 'unknown');
        let rec = TAGS.get(k);
        if (!rec) { rec = { n: 0, lastAt: 0, msg: '', wroteAt: 0 }; TAGS.set(k, rec); }
        rec.n++;
        _total++;
        rec.lastAt = Date.now();
        rec.msg = _msgOf(e);
        const now = Date.now();
        if (now - rec.wroteAt < 60000) { _schedule(); return; } // 计数累加，明细限流
        rec.wroteAt = now;
        _lines.push(JSON.stringify({
            t: new Date(now).toISOString(),
            tag: k,
            n: rec.n,
            msg: rec.msg,
            ctx: ctx ? String(ctx).replace(/\s+/g, ' ').slice(0, 120) : undefined
        }) + '\n');
        _schedule();
    } catch (x) { /* 永不影响业务 */ }
}

function snapshot() {
    const tags = {};
    for (const [k, v] of TAGS) tags[k] = { n: v.n, msg: v.msg, last: new Date(v.lastAt).toISOString() };
    return { at: new Date().toISOString(), pid: process.pid, total: _total, tagCount: TAGS.size, tags };
}

// 心跳：进程起来就落一次 state（total=0 也算有内容），之后每 5 分钟一次。
// 没有心跳的话，「没有失败」和「没人记录」在磁盘上看不出区别。
_lastState = 0;
_flush();
try {
    const _hb = setInterval(_flush, 300000);
    if (_hb.unref) _hb.unref();
} catch (e) { /* ignore */ }

module.exports = { note, snapshot, DETAIL, STATE };