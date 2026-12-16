# samples/ —— 可运行的技术样本

这里放的是**脱敏后可独立运行**的机制代码与自测，不是业务全量。

```bash
node samples/run-tests.mjs
```

当前样本：

| 文件 | 来自生产 | 证明什么 |
|---|---|---|
| `../slices/photo.js` | `src/utils/kf-photo.js` | 私有照片访问：文件名白名单 + HMAC-SHA256 签名 + 过期 + 旧地址重签 |
| `../slices/wordy.js` | `scripts/kf-wordy.js` | 话术质量扫描：只扫可执行字符串、不扫注释；统计重复/一句多指令/口癖尾巴 |
| `../slices/handoff.js` | `src/routes/ai-guide/handoff.js` | 对客口径单点：统一收尾、不假称转接、不重复说一遍 |

故意没做成可运行样本的：

- `fails.js` 会落盘日志并启动心跳，不适合在样本仓库里直接跑；
- `switch.js` 依赖生产部署目录的停机开关文件；
- `handoff.js` 的 `tail()/probe()` 依赖未公开的 `meta.js`，但 `human/unknown/brief` 可以直接断言。

**这不是业务系统。** 主路由、商品库、知识库和真实客户话术不进本仓库，理由见根目录 `readme.md`。
