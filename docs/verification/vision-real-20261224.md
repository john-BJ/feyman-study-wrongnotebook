# 实拍手写图识别耗时与卡住问题：复现、优化与验证记录（2026-12-24）

- 代码基线：`81a38ce`（V0.9.9，含 `de78699` vision low 档修复）
- 运行环境：Windows / Node `v22.23.4` / 本地直连智谱 `glm-5.3-flash`（`.env` 密钥不入库）
- 真实样本：`tests/fixtures/vision/real-photo-1.jpg`、`real-photo-2.jpg`（随附两张微信实拍原图，未裁剪、未压缩，直接作为夹具）
- 结论：**已定位并修复**。同一接口在 `reasoning_effort=low` 下由「112–128s、输出为空、必失败」降至「11–18s、首尝试解析成功」，并消除多层重试造成的“前端 180s 超时后后台仍卡住数分钟”风险；同时补齐 low 档新增的 JSON 畸形修复与重试预算。

---

## 1. 真实样本（禁止用示例图/合成图替代）

| 夹具 | 原图 | 尺寸 | 字节 | SHA-256 |
| --- | --- | --- | --- | --- |
| `real-photo-1.jpg` | 微信图片_20261222190437_75_451.jpg | 1280×1706 | 176049 | `ac1125656f7aa6d24d1f05d4109c35f6a9d34d41d6e52f569dcabb2a8263964a` |
| `real-photo-2.jpg` | 微信图片_20261222190438_76_451.jpg | 1280×1706 | 124304 | `6432f8467dff07bf8bfa2c79e654a759a2a297e18902da7487859cfc4044f579` |

- 两张均为**整页实拍手写卷面**（纸张旋转 90°、含印刷体题干 + 大量手写推导 + 红笔批改），不是站内 `assets/samples` 的演示图；
- 空白/复杂程度：照片 1 含 3 小问（指数函数）+ 7 行左右手写；照片 2 含 2 小问（函数奇偶性与恒成立）+ 12 行以上手写，字迹更密、对模型更难；
- 复现与验证脚本：`scripts/qa-vision-real.ts`（`pnpm run test:vision:real` 默认跑 fixed 档；`--mode=baseline` 复现优化前行为）。

---

## 2. 复现（优化前）

用与 V0.9.8 一致的请求（`max_tokens=8000`，**不传 `reasoning_effort`**，其余提示词/图片不变）请求智谱官方 `/chat/completions`，结果写入 `docs/verification/vision-real-baseline.json`：

| 样本 | 耗时 | HTTP | finish_reason | prompt_tokens | completion_tokens | reasoning_tokens | content | 结果 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| real-photo-1.jpg | **127.1 s** | 200 | `length` | 3333 | 8000 | **8000** | **0 字符** | 失败（`MODEL_EMPTY_OUTPUT`） |
| real-photo-2.jpg | **111.5 s** | 200 | `length` | 3333 | 8000 | **8000** | **0 字符** | 失败（`MODEL_EMPTY_OUTPUT`） |

**根因确认**：
1. `GLM-5.3-Flash` 始终思考；不传 `reasoning_effort` 时默认 `max` 档，复杂实拍整页图把 8000 `max_tokens` 全部消耗在 reasoning 上（`completion_tokens_details.reasoning_tokens=8000`、`finish_reason=length`），`message.content` 为空。
2. 旧调用链重试被放大：`gateway/index.ts` 外层 `withRetry`（最多 3 次）× `model-gateway/router.ts completeChatForRole` 内层 `gatewayMaxRetries`（默认 1，即 2 次），同一 vision 请求最多发出 **6 次**上游调用；配合 `VISION_TIMEOUT_SEC=150`，最坏可挂约 **15 分钟**。
3. 前端 `pollTask` 在 180s 抛出 `POLL_TIMEOUT`（“历史任务未完成，请重新发起处理”），但服务端请求仍在后台继续跑（任务无法及时落 failed），表现为用户侧“识别卡住/长时间无结果”，且会持续占用并发与额度。
4. 降到 low 档后，复杂图仍会偶发 JSON 畸形：本次用真实照片复现到 `{"idx":10,"text">","text":"> 2 - 5/(3+(2^x+2^{1-x}))"...}`（重复键残缺片段，旧 `repairModelJson` 只覆盖 `"text"> 2-…`，未覆盖该变体），且畸形 `MODEL_BAD_OUTPUT` 没有进入同层重试，导致 17s 后直接失败。

---

## 3. 方案对比（适用性 / 风险）

| 方案 | 做法 | 实测/评估 | 风险 | 结论 |
| --- | --- | --- | --- | --- |
| A. 视觉请求显式 `reasoning_effort=low`（保留 high/max 可配） | 智谱直连 vision 请求体带 `reasoning_effort`，默认 `low` | 两张实拍图 111–128s 空输出 → **11–18s 有输出** | low 档偶发 JSON 笔误，需解析兜底 + 重试 | **采用**（`de78699` 已有，本次加固） |
| B. 单层重试 + 单次超时 + 总预算 | 取消 `gateway.call` 对 vision 的外层 `withRetry`；`liveVision` 统一最多 2 次、单次 60s、总 120s，且小于前端 180s | 单元测试确认持续 503 时上游调用 2 次（而非 6 次）；超时测试在预算内抛 `MODEL_TIMEOUT` | 极端慢请求 60s 可能被截断重试一次；可通过 `VISION_TIMEOUT_SEC` 调整 | **采用** |
| C. 增强 `repairModelJson` + `MODEL_BAD_OUTPUT` 同层重试 | 新增重复键残缺片段清理规则；`MODEL_BAD_OUTPUT` 纳入 liveVision 重试白名单 | 真实畸形样本修复后正确解析；6/6 实拍验证全部 parse ok | 规则过宽可能误改合法 JSON（已限定为非法模式，合法 JSON 单测不受影响） | **采用** |
| D. 降采样/压缩图片（长边 1280, JPEG 88） | 减少视觉 token（3333→2137） | 实测 img1 12.9s、img2 **26.6s**；img2 步骤顺序混乱/精度下降（13 步含错位），未获得稳定收益 | 小字/手写细节丢失，识别质量下降；耗时反而波动 | **不采用**（仅保留作弱网可选实验，不进主链路） |
| E. 智谱 `response_format: json_object` | 强制合法 JSON | 实测 img1 15.5s/10 步、img2 13.0s/8 步（均 parse ok），但 img2 漏掉多行手写步骤（原 low 12–14 步） | 结构化约束下步骤完整性下降；不同图延迟不一致 | **不默认采用**（可作为未来“JSON 失败后的第二策略”或按开关启用） |
| F. 限制/关闭思考、降低 `max_tokens` | 缩短 reasoning | GLM-5.3-Flash 不支持 `thinking: disabled`；降 `max_tokens` 会在 reasoning 阶段先截断 → content 仍为空 | 直接导致空输出，不可行 | **拒绝** |
| G. 流式识别/边想边展示进度 | 降低感知等待 | 需要解析流式 reasoning+JSON 并改造任务/前端 SSE；复杂且对总时长无改善 | 改造面大、稳定性风险高 | **暂不实施**（后续体验优化） |
| H. 平台模型路径下调 low | 通过 `platformCompletion` 透传 reasoning_effort | 平台接口签名只接收 `messages/maxTokens/timeoutMs`，服务端无法控制模型思考档位 | 需平台侧支持；否则托管站仍可能慢，但 B 的预算限制可兜底 | **记录为托管侧待确认项** |

---

## 4. 已落地修改

| 文件 | 变更 |
| --- | --- |
| `apps/server/src/env.ts` | `VISION_TIMEOUT_SEC` 默认 `150 → 60`；新增 `VISION_MAX_ATTEMPTS`（默认 2，clamp 1–3）、`VISION_TOTAL_TIMEOUT_SEC`（默认 120） |
| `apps/server/src/gateway/index.ts` | `call('vision')` 去掉外层 `withRetry`，重试/预算统一交由 `liveVision` 单层控制（其他角色保持原样） |
| `apps/server/src/gateway/live.ts` | `liveVision` 实现 2 次尝试 + 单次 60s + 总 120s 预算循环；`model-gateway` 内层固定 `maxRetries:0`、传 `deadlineAt`；超时统一为 `504 MODEL_TIMEOUT`（中文提示 + 可重试建议）；`MODEL_BAD_OUTPUT` 纳入重试；`repairModelJson` 增加重复键残缺片段修复；导出 `VISION_SYSTEM/VISION_USER` 供验证脚本复用 |
| `apps/server/src/modules/model-gateway/router.ts` | `CompleteOptions` 支持 `maxRetries` / `deadlineAt`；每个 target/attempt 使用剩余预算作为有效超时；预算耗尽不再发起新尝试/平台回退 |
| `apps/server/src/model-providers.ts` | 兼容门面透传 `maxRetries` / `deadlineAt` |
| `.env.example` | 补充 `VISION_TIMEOUT_SEC=60`、`VISION_MAX_ATTEMPTS=2`、`VISION_TOTAL_TIMEOUT_SEC=120`、`VISION_REASONING_EFFORT=low` 及说明 |
| `tests/unit/vision-effort-v099.test.ts` | 新增真实畸形输出 `"text">","text":">…` 的修复断言 |
| `tests/unit/vision-budget-v099.test.ts` | 新增 5 条单测：单层重试计数、畸形 JSON 重试、持续失败最多 2 次、`gateway.call` 不叠加外层重试（2 次 vs 6 次）、上游挂起时预算内返回 `MODEL_TIMEOUT` |
| `tests/fixtures/vision/real-photo-{1,2}.jpg` | 两张真实手写图夹具（原图拷贝） |
| `scripts/qa-vision-real.ts` + `package.json` | 真实图验证脚本与 `test:vision:real` 命令；支持 `--mode=baseline/fixed`、`--runs=N`、`--out=...` |
| `docs/verification/vision-real-{baseline,fixed}.json` | 优化前后原始验证记录（本文件为结论摘要） |

> 本地 `.env`（已 gitignore，不入库）同步调整 `VISION_TIMEOUT_SEC=60` 并补 `VISION_MAX_ATTEMPTS=2`、`VISION_TOTAL_TIMEOUT_SEC=120`、`VISION_REASONING_EFFORT=low`。

---

## 5. 优化后实测（fixed 档，真实图片）

运行命令：

```bash
pnpm exec tsx scripts/qa-vision-real.ts --mode=fixed --runs=3 --out=docs/verification/vision-real-fixed.json
```

| 指标 | real-photo-1.jpg | real-photo-2.jpg |
| --- | --- | --- |
| 优化前耗时 / 成功 | 127.1s / 失败（空内容） | 111.5s / 失败（空内容） |
| 优化后耗时（3 次） | 11.05s / 12.03s / 17.89s | 14.86s / 16.44s / 15.51s |
| 平均 / 中位 | **13.66s / 12.03s** | **15.61s / 15.51s** |
| 提速 | 约 **9.3×** | 约 **7.1×** |
| 解析成功 | 3/3 | 3/3 |
| 识别步骤数 | 7 / 8 / 11 | 13 / 13 / 14 |
| 移除（划改）标记 | 1 / 1 / 1 | 1 / 1 / 0 |
| 首尝试成功 | 3/3（日志 `attempt:0`） | 3/3（日志 `attempt:0`） |

- 6 次调用全部只发出一轮上游请求（日志仅 `attempt:0`，无重试、无超时）；单次最短 11.05s，最长 17.89s；
- 最坏预算上限由理论 6×150s=900s 收紧为 120s，且小于前端 180s 轮询超时，服务端能稳定返回可重试错误。

### 识别效果抽检

- **照片 1**：3 个小问题干完整识别（`f(x)=a^x` 过 `(-2,9)`、`f(m)=2`、`f(n)=5/2`、不等式），手写关键步骤均覆盖：
  - `a^{-2}=9, a=1/3`；`(1/3)^m=2`；`(1/3)^n=5/2`；`m=-log_3 2`、`n=-log_3(5/2)`；`f(x²-5x-6)>f(0)`；`x²-5x-6<0`；`(x-6)(x+1)<0`；`x∈(-∞,-1)∪(6,+∞)`。
  - 3 次差异：步骤拆分为 7/8/11 条（模型对行合并策略有波动）；个别上标/对数底数写法有噪声（如 `log_3^2`），与实拍手写/模型 low 档有关，属可接受的手写 OCR 噪声。
- **照片 2**：题干（最大值与最小值之积为 8、`f(x)=a^x/(a^x+1)`、两问）及 13–14 步手写（`a^3=8 → a=2`、`g(-x)`、`g(x)+g(-x)=0`、恒成立不等式化简、最终 `m` 范围）均完整转写；有 1 次把“之积”读成“之和”、个别 `\frac` 转义/结果区间误读，属于真实潦草手写 + 低思考档的精度边界。
- 与优化前（0 字符、必然失败）相比，识别效果从“无输出”恢复为“完整题干 + 全部主要步骤”；与 `response_format=json_object` 对照，后者虽然更快稳定解析，但照片 2 只输出 8 步、明显漏行，因此未采用 JSON 模式主链路。

---

## 6. 验证与回归

| 验证项 | 命令 | 结果 |
| --- | --- | --- |
| 真实手写图（fixed） | `pnpm exec tsx scripts/qa-vision-real.ts --mode=fixed --runs=3 --out=docs/verification/vision-real-fixed.json` | 6/6 成功，11.05–17.89s |
| 真实手写图（baseline） | `pnpm exec tsx scripts/qa-vision-real.ts --mode=baseline --out=docs/verification/vision-real-baseline.json` | 2/2 复现超时前空输出（127.1s / 111.5s） |
| 视觉修复/预算单测 | `pnpm exec tsx --test tests/unit/vision-effort-v099.test.ts tests/unit/vision-budget-v099.test.ts` | 9/9 通过 |
| 全量单测 | `pnpm run test:unit` | **169/169 通过** |
| 类型检查 | `pnpm run typecheck` | 通过 |
| 构建 | `pnpm run build` | 通过（web Vite 打包 + server tsc/tsc-alias + 发布目录 129 个依赖包） |
| 宿主验收 | `pnpm run test:v098` | 46/46 通过（单通道视觉、托管默认、识别链路无回归） |
| API 网关验收 | `pnpm run test:api:gateway` | 28/28 通过（/v1 chat/ocr/asr、限流与鉴权无回归） |

---

## 7. 已知限制与后续建议

1. **托管平台模型路径**：`MODEL_MODE=platform` 时视觉调用走 `platformCompletion(messages, maxTokens, timeoutMs)`，服务端无法传 `reasoning_effort`；本修复的 120s 预算与单层重试仍生效，可避免“卡住数分钟”，但若平台侧默认模型仍用 max 思考档，可能需要平台调整模型思考档位或允许显式参数。
2. **low 档输出非确定性**：3 次运行步骤数/个别字词有波动；对潦草手写/旋转照片仍可能有个别字符误读，属于视觉模型本身精度边界；可后续评估 `high` 档（更慢）或人工确认兜底，不建议牺牲延迟默认切高。
3. **不采用降采样**：1280 长边实测在照片 2 上更慢且步骤错位；若未来弱网优化，需要单独针对小字与复杂版面做裁剪（题目范围确认框选）而不是整图降采样。
4. **可选的后续体验优化**：前端识别等待页显示“大模型识别通常 10–30s，超时会自动重试一次”；或将 `response_format=json_object` 作为解析失败后的第二策略（需额外验证步骤完整性）。
