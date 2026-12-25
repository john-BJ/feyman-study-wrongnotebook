# 批改 + 标准答案（标答）生成：并行优化排查与验证记录（V0.9.14，2026-12-25）

- 代码基线：`095f7d3`（V0.9.13）
- 运行环境：Windows / Node `v22.23.4`；受控对照使用本机假上游（可配置各角色延迟与失败注入，不出网）；真实模型冒烟使用 `.env` 中硅基流动 `deepseek-ai/DeepSeek-V4.1-Flash`（密钥不入库）
- 验收脚本：`scripts/qa-grade-parallel.ts`（`pnpm run test:grade:parallel`，20 项检查）
- 原始数据：`docs/verification/grade-parallel-20261225.json`

---

## 1. 问题排查：为什么“批改并生成标准答案（标答）”又慢又卡

用户点击「确认无误，进入批改」后的实际链路：

1. `POST /api/locate` → `ensureLocate()` → `awaitPrefetch(taskId, 1500ms)` → `locateQuestion()`：定位题库 / 官方题源（`official`）/ 模型独立解答（`solveWithAgent` → `reason`），生成标准解（标答）；
2. `POST /api/grade` → `startTask('grade')` → `gradeConfirmed()`：
   - `judgeNodes()`：节点级判题（规则 → `reason` verify 模型调用）；
   - `auditStudentSteps()`：逐步审计（规则 → `step_audit` verify 模型调用）；
   - 汇总 `error_localization` / `secondary_errors` / `overall`；
3. `ensureProbes()`：生成费曼追问（`feynman_probe`，依赖批改结果）。

### 已确认根因（代码审查 + 实测）

| # | 根因 | 证据 |
| --- | --- | --- |
| 1 | **批改内两次独立 AI 调用被串行等待** | `gradeConfirmed` 先 `await judgeNodes(...)`，再在 `auditStudentSteps(...)` 处 `await`。两者只依赖同一份 `nodes / steps / stem`，互不依赖。受控延迟（judge 900ms / audit 700ms）实测串行总耗时 1771ms（≈ 两者之和）。高延迟模型下等于白白多等一次完整 LLM 往返（真实 DeepSeek 两路 3.88s + 3.23s，串行约 7.1s）。 |
| 2 | **标答生成重复发起一次完整解题 AI 请求** | 识别期 `startPrefetch` 已并行启动「官方题源检索 + 模型独立解答」；但 `ensureLocate` 仅 `awaitPrefetch(1500ms)`，超时后 `prefetchedModel()` 在模型解答仍在飞时返回 `null`，`locateQuestion()` 随即 `searchEvidence → solveWithAgent` 重新发一次 `reason` 解题请求。受控延迟（解题 2200ms、prefetch 等待 1500ms）实测旧行为发出 **2 次**解题请求、耗时 **5535ms**；官方未命中（rdfz 托管默认关闭官方检索）时几乎每次都走这条路径。 |
| 3 | **等待期间阶段文案长期停滞** | 批改任务仅写「读取确认结果」（25%）后就等 `gradeConfirmed` 两次模型调用，直到结束才写「生成批改报告」（80%）；前端 550ms 轮询期间看不到阶段变化。 |
| — | 附带排查但**不是**瓶颈/不适合并行 | ① 官方检索与模型解题：识别期 `startPrefetch` 已经用 `Promise.allSettled` 并行，官方命中优先语义正确，无需在 locate 里再做投机并发；② `solveWithAgent` 自检修订轮依赖首轮结果，不能并行；③ `ensureProbes` 依赖批改结论，且既定口径要求「任务成功时追问已落盘」，保持批改后生成；④ `judgeNodes` / `auditStudentSteps` 已各自把全部待判项合并成一次批量请求，拆成多请求只会放大 token 与 JSON 格式风险、增加限流概率。 |

---

## 2. 方案对比（评估）

| 方案 | 做法 | 适用性 / 收益 | 风险 / 代价 | 结论 |
| --- | --- | --- | --- | --- |
| A. 批改内 judge ∥ audit 并行 | `Promise.allSettled([judgeTask, auditTask])`，独立 trace 后按固定顺序合并 | 直接消除一次独立 LLM 往返；实测 1771→955ms（1.85×，受控延迟）；真实 3.9s vs 串行 ~7.1s | 共享 `trace` 顺序与错误隔离需注意；两者内部已有 compare 降级，已用独立 trace + 固定顺序合并兜底 | **采用** |
| B. 标答复用在飞预取模型 | `Row` 暴露 `modelTask`；`awaitModelPrefetch` 等待识别期已发起的 `reason` 解题结果；题干被改写时不等 | 少发一次完整解题请求（省 token/额度）；受控 2 次/5535ms → 1 次/3155ms（省 2380ms）；真实模型越慢收益越大 | 最多等待 `PREFETCH_MODEL_WAIT_MS`（默认 20s）；超时仍回退自行解题；题干变更（hash 不一致）立即不等待 | **采用** |
| C. locate 内 official 抽取 ∥ 模型解题 speculative 并发 | 官方未命中前就同时发模型解题 | 仅覆盖无预取路径（多题/直接 locate）；托管环境官方本已即时关闭，无收益 | 官方命中时浪费一次解题 token；且需等官方优先返回，会拖慢官方命中；与 prefetch 功能重复 | 不采用 |
| D. 单批多节点/多步骤拆成多次 AI 请求 | 每个节点/步骤各发一个请求并 `Promise.all` | 理论上可并行，但当前已批量一次核验 | 成倍 token、JSON 结构/条目对齐易漏、触发 rate limit；收益不确定 | 不采用 |
| E. 批改后追问改为后台生成 | 先返回批改结果，再异步生成 probes | 可再省一次 `feynman_probe` 等待 | 破坏「任务成功时追问已落盘」一致性口径，费曼会话/台账回归风险高 | 不采用（保持现状） |

---

## 3. 已落地修改

| 文件 | 变更 |
| --- | --- |
| `apps/server/src/grade/service.ts` | `gradeConfirmed` 并行启动 `judgeNodes`（`reason`）与 `auditStudentSteps`（`step_audit`）；各自 `judgeTrace` / `auditTrace`，`Promise.allSettled` 后按 judge → audit 顺序并入 `input.trace`；异常按原语义抛出，内部模型失败仍各自降级 compare；`judgements` / `error_localization` / `confidence` / `overall` 计算逻辑与字段完全不变 |
| `apps/server/src/modules/answer-prefetch.ts` | `Row` 新增 `modelTask`；新增导出 `awaitModelPrefetch(taskId, stem, waitMs)`：复用同一次在飞模型解答，题干不匹配或已有缓存时立即返回；超时返回 null |
| `apps/server/src/locate/service.ts` | 官方未命中后、进入 `searchEvidence → solveWithAgent` 前，若识别期预取仍在飞，先 `awaitModelPrefetch(..., env.official.prefetchModelWaitMs)` 复用；官方命中路径不等待模型解答 |
| `apps/server/src/env.ts`、`.env.example` | 新增 `PREFETCH_MODEL_WAIT_MS`（默认 `20000`）及说明 |
| `apps/server/src/routes/flow.ts` | 批改任务在 `gradeConfirmed` 前写阶段「并行执行节点判题与步骤审计」（35%），等待期间前端可见阶段变化 |
| `tests/unit/grade-parallel-v0914.test.ts` | 新增 4 条单测（见第 5 节） |
| `scripts/qa-grade-parallel.ts`、`package.json` | 新增 `pnpm run test:grade:parallel` 综合验收脚本（20 项断言）与 `docs/verification/grade-parallel-20261225.json` |

---

## 4. 验收结果（受控假上游，确定性延迟）

命令：`pnpm run test:grade:parallel`（judge 900ms / audit 700ms / 解题 2200ms / prefetchWait 1500ms；`GATEWAY_MAX_RETRIES=0`、`STEP_AUDIT_AI=1`、`OFFICIAL_SOLUTION=0`）

### 4.1 批改：串行基线 vs 并行

| 指标 | 串行对照（judge → audit） | 优化后（并行） | 改善 |
| --- | --- | --- | --- |
| 总耗时 | 1771ms | **955ms** | **1.85×**（省 816ms） |
| 在飞模型请求峰值 | 1 | **2** | judge 与 audit 重叠（overlap=1） |
| 模型调用次数 | judge 1 + audit 1 | judge 1 + audit 1 | 无额外调用 |
| 批改结论 | `partial` / 首错步 2 / `计算失误` | 同左 | 完全一致 |
| `model_trace` 顺序 | `reason,step_audit` | `reason,step_audit` | 固定顺序 |
| 连续 3 次耗时 / 输出 | — | 954ms / 922ms / 987ms，输出逐字段相同 | 稳定 |

### 4.2 并发稳定性与失败隔离

- **6 路并发批改**（6 × 2 = **12 个模型请求同时在飞**）：总耗时 1121ms，全部成功，6 份结果与基准逐字段一致（`all_results_identical=true`），无串扰。
- **audit 模型 401**：批改不中断，`step_judgement` 两条均降级 `compare`，`node_judgement`（judge verify）仍正常。
- **judge 模型 401**：批改不中断，`node_judgement` 回退文本比对 `compare`（evidence「模型核验失败…」），`step_judgement` 仍为 `verify` 档。

### 4.3 标答生成：重复解题消除

| 指标 | 旧行为（模拟：预取在飞但 locate 不等待，重新解题） | 优化后（复用预取模型解答） | 改善 |
| --- | --- | --- | --- |
| 解题 AI 请求次数 | 2（prefetch + locate 重复） | **1** | 少 1 次完整解题请求 |
| 端到端耗时（含 prefetch 1.5s 等待） | 5535ms | **3155ms** | 省 **2380ms**（约 43%） |
| 标答正确性 | `x=2, y=3`，2 节点 | 同左（`source.type=model_solution`） | 一致 |
| 题干被人工修改 | — | 立即返回 null（1ms），不等待旧预取、按新题干另行解题 | 不被旧题面污染 |

### 4.4 真实模型冒烟（硅基流动 `deepseek-ai/DeepSeek-V4.1-Flash`，2026-12-25）

用真实题干/两步手写输入直接调用 `gradeConfirmed`（不注入假上游）：

- `reason`（节点级 verify）耗时 **3877ms**，`step_audit`（逐步审计）耗时 **3227ms**，两路同时在飞，整体 **3900ms**（串行需约 7100ms）；
- 两路均首发成功、无重试；`overall=correct`，`node_judgement` 2 个节点均 `correct/verify`，`step_judgement` 2 步均 `correct/verify`，`model_trace` 顺序 `reason → step_audit`；
- 说明真实上游支持本仓库并发发送这两路独立请求，输出格式未受影响。

---

## 5. 回归验证

| 验证项 | 命令 | 结果 |
| --- | --- | --- |
| 类型检查 | `pnpm run typecheck` | 通过 |
| 全量单测（含新增 4 条） | `pnpm run test:unit` | **178/178 通过** |
| 并行验收脚本 | `pnpm run test:grade:parallel` | 20/20 断言通过 |
| 宿主验收 | `pnpm run test:v098` | **46/46 通过**（含端到端批改） |
| 宿主追问/复制/导出验收 | `DIRECT_MODELS=0 pnpm run test:capture:copy` | **28/28 通过**（该脚本按平台模型桩设计；本地 `.env` 直连真实模型时「追问降级模板」用例会得到 ai 探针，属既有环境差异，与本次改动无关） |
| API 网关验收 | `pnpm run test:api:gateway` | **28/28 通过** |
| 运行模式验收 | `pnpm run test:modes` | **5/5 通过** |
| 构建 | `pnpm run build` | 通过（页面标题 `V0.9.14`） |
| 密钥扫描 | `pnpm run check:secrets` | 通过 |
| rdfz 接入验证 | `pnpm run verify:rdfz` | 通过 |

---

## 6. 边界与后续建议

- `PREFETCH_MODEL_WAIT_MS=20000` 为等待在飞预取的硬上限；超时仍回退自行解题，避免预取卡死导致无限等待。若线上观察预取常超 20s，可按模型 P95 耗时调大该值（仍受 `LLM_TIMEOUT_SEC` 约束）。
- `MODEL_MODE=platform`（rdfz 托管）下两路并发经 `platformCompletion` 透传同一宿主模型服务；实际并发额度/排队由平台决定，失败时仍沿用 compare 降级，不阻断批改。
- 多题/多图批次中未启动预取的子题（`startPrefetch` 仅在单题识别时启动）仍走「官方 → 模型解题」顺序路径（官方优先，托管下官方即时关闭）；如需进一步压缩，可后续为每题面增加独立预取（需同步扩展 prefetch 状态接口与缓存键）。
- 真实模型冒烟为便签记录（临时脚本已删除、不依赖真实密钥入库）；常规 CI 回归使用确定性假上游脚本 `test:grade:parallel`。
