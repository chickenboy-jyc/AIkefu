// slices/photo.js —— 客服留言照片签名样本（源自生产 src/utils/kf-photo.js，脱敏为纯函数）
//
// 解决的问题：客户拍的照片原来放在公开静态目录，知道 URL 就能看；
// 随机文件名不是权限，只是难猜。
// 样本保留三件事：文件名白名单、HMAC 签名 + 过期、旧地址重签。
// 生产版还会接私有目录、文件头魔数校验和清理脚本；这里只保留可测试的签名核心。

const crypto = require('crypto');

const NAME_RE = /^\d{4}-\d{2}$/;
const FILE_RE = /^[0-9a-f]{32}\.(jpg|jpeg|png|webp|gif)$/i;

function okName(ym, name) {
  return NAME_RE.test(String(ym || '')) && FILE_RE.test(String(name || ''));
}

function makePhotoSigner(secret, now, ttlMs) {
  const key = String(secret || '');
  if (!key) throw new Error('secret required');
  const clock = typeof now === 'function' ? now : () => Date.now();
  const defaultTtl = Number(ttlMs) > 0 ? Number(ttlMs) : 30 * 24 * 3600 * 1000;

  function sign(ym, name, exp) {
    return crypto.createHmac('sha256', key)
      .update(String(ym) + '/' + String(name) + ':' + String(exp))
      .digest('hex').slice(0, 32);
  }

  function verify(ym, name, exp, s) {
    if (!okName(ym, name)) return false;
    const e = Number(exp);
    if (!Number.isFinite(e) || e < clock()) return false;
    const want = sign(ym, name, e);
    const got = String(s || '');
    if (got.length !== want.length) return false;
    return crypto.timingSafeEqual(Buffer.from(want), Buffer.from(got));
  }

  function urlFor(ym, name, ttl) {
    const exp = clock() + (Number(ttl) > 0 ? Number(ttl) : defaultTtl);
    return '/v1/ai/guide/photo/' + ym + '/' + name + '?e=' + exp + '&s=' + sign(ym, name, exp);
  }

  // 旧地址 /uploads/kf-photos/2026-12/<32位hex>.jpg → 新签名地址；不匹配原样返回空串
  function fromLegacy(p) {
    const m = String(p || '').match(/^\/(?:uploads\/kf-photos|v1\/ai\/guide\/photo)\/(\d{4}-\d{2})\/([0-9a-f]{32}\.[a-z]+)(?:\?.*)?$/i);
    if (!m || !okName(m[1], m[2])) return '';
    return urlFor(m[1], m[2]);
  }

  // 正文里出现的旧照片地址全部重签；适配任意 host，避免把生产域名写进样本
  function rewriteText(text) {
    return String(text || '').replace(
      /(?:https?:\/\/[^/\s]+)?\/uploads\/kf-photos\/(\d{4}-\d{2})\/([0-9a-f]{32}\.[a-z]+)/gi,
      (all, ym, name) => fromLegacy('/uploads/kf-photos/' + ym + '/' + name) || all,
    );
  }

  return { okName, sign, verify, urlFor, fromLegacy, rewriteText };
}

module.exports = { okName, makePhotoSigner };
