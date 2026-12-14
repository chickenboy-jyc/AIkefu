// src/routes/ai-guide/switch.js
//
// 【职责】AI 客服的**总开关**。上线灰度、线上出事时用。
//
// 为什么是文件而不是环境变量：
//   环境变量改完要 pm2 restart，restart 那几秒里客户请求全断，等于连人工通道一起停；
//   文件是 existsSync，谁都不用重启，删了立刻恢复。
//
// 用法：
//   关  ：cd <backend> && touch .kf_ai_off
//   开  ：rm -f .kf_ai_off
//   生效：≤3 秒（这里做了 3 秒缓存，避免每个请求都碰盘）
//
// 关掉后的行为：不改前端、不报错，直接回「要人工客服处理 + 填表」并挂表单卡，
//   等价于把所有流量转给真人，日志里 degraded=off 可统计。

const fs = require('fs');
const path = require('path');

// backend/.kf_ai_off（本文件在 backend/src/routes/ai-guide/ 下，上四级）
const FILE = path.join(__dirname, '..', '..', '..', '.kf_ai_off');

let _cached = false;
let _ts = 0;

function off() {
  const now = Date.now();
  if (now - _ts < 3000) return _cached;
  _ts = now;
  try { _cached = fs.existsSync(FILE); } catch (e) { _cached = false; }
  return _cached;
}

// 给脚本/自检用：不走缓存
function offNow() {
  try { return fs.existsSync(FILE); } catch (e) { return false; }
}

module.exports = { off, offNow, FILE };
