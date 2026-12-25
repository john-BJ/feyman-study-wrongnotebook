# 变更记录

本项目遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [0.9.15] - 2026-12-25

基线 `0.9.14`（含 `0.9.14.2` 批改页按钮可点击感修复）。本版包含：① 台账「详情」与「看解析」职责分离：详情=记录档案与历史批改分析，看解析=仅标准答案（独立 `#/solution/:id`）；② 彻底删除「自由补充」前后端、存储、类型与脚本残留；③ 确认页移除面向用户的冗长操作说明横幅；官方题源检索未启用提示经排查为托管环境配置（未改代码）；④ 批改页按钮组去除整组降透明度（见 `0.9.14.2` 记录）。

### 台账职责分离（`apps/web`）

- 新增 `pages/SolutionView.tsx` 与路由 `#/solution/:id`（`lib/router.ts`、`App.tsx`）：仅展示标准答案、方法、标准解题步骤（`AiSolutionSteps readOnly`，不传 `wrongSteps/nodeJudgements/origSteps`）与完整推导（`GET /api/gradings/:task_id/derivation`，进入即加载）；不展示首错步、逐步判定、错因标签、置信度、标记错步等历史错题分析。
- `LedgerView` / `LedgerDetailView` / `ReviewView` 的「看解析」统一改为 `onSolution` → `/solution/:id`；旧 `#/grade/:id` 仅保留给刚完成批改的结果页与直达链接，流程不变；`solution` 路由高亮台账 tab。
- `LedgerDetailView` 移除「解题骨架 / 标准答案」区块，新增只读「本次批改分析（历史记录，仅供回顾）」：总体结果、首错因、首错步、置信度、你写的/应该做的、判定依据、次生错误、逐步判定与手动标记错步；题干、知识点、来源、复习/费曼/补做记录与操作区保留。

### 彻底删除「自由补充」

- 前端：`GradeView.tsx` 删除「自由补充」卡片、输入框、保存按钮与 `note/saving/noteError/saveNote` 状态逻辑；`lib/api.ts` 删除 `saveNote`；`lib/types.ts` 删除 `student_free_note`。
- 后端：`routes/flow.ts` 删除 `PATCH /api/gradings/:task_id/note`，`GET /api/gradings/:task_id` 不再读取/返回备注；`routes/records.ts` 不再读取/返回备注；`store/db.ts` 删除 `NoteRec`、`notes` 表键、`notes.journal` 回放、`getNote/upsertNote`，加载旧库时清理遗留 `notes` 字段。
- 残留清理：`preview-mock.mjs`、`qa-wrong-steps.mjs`、`export-sqlite-to-json.mjs`、`bench-store.ts`（基准改用错步标记写入）同步去除 notes/备注逻辑。

### 确认页精简与提示排查（V0.9.15 初版）

- `ConfirmView.tsx` 删除客户端操作说明横幅（左边原图/右边识别文本、详情引导、确认前不生效），保留步骤卡片、详情编辑、撤销、补录、二次确认、复做与预取提示。
- 官方题源未启用提示排查结论不变：托管环境（`RDFZ_APPLICATION_TOKEN`）且未显式 `OFFICIAL_SOLUTION=1` 时默认关闭，`OFFICIAL_SOLUTION=0` 或 `OFFICIAL_PROVIDER=none` 也会关闭，属环境变量/部署配置，非代码缺陷；本版未改该逻辑。

### 验证

- 新增 `tests/unit/ledger-solution-v0915.test.ts`（5 条：路由与旧 grade 保留、三入口收敛、SolutionView 仅标准答案、LedgerDetailView 职责、自由补充残留清理）；`test:unit` **185/185**。
- `scripts/qa-multiupload.ts` 新增渲染断言（批改页无自由补充；详情含历史批改分析且无标准答案/解题骨架；看解析仅标准答案且无历史分析/错误卡片；列表/详情/今日复习三入口均进入 `#/solution/:id`）；`test:multiupload` **98/98** 通过；走查截图 `shots/v0915-ledger-detail.png`、`shots/v0915-solution-view.png`（不入库）。
- `scripts/qa-v098-host.ts` 新增 3 条断言（`PATCH /api/gradings/:id/note` → 404、批改结果/记录详情不含 `student_free_note`）；`test:v098` **49/49**。
- 回归：`pnpm run typecheck`（server/web）、`pnpm run test:unit`、`pnpm run test:v098`、`pnpm run test:api:gateway` **28/28**、`pnpm run test:multiupload`、`pnpm run verify:rdfz` **16/16**、`pnpm run build`（页面标题 `V0.9.15`）、`pnpm run check:secrets` 通过。
- **版本**：根 / `apps/server` / `apps/web` 的 `package.json` → `0.9.15`；Git 标签 `V0.9.15` 更新至本版提交（原 `V0.9.15` 标记的确认页精简改动已包含在本版）。

## [0.9.14.2] - 2026-12-25

基线 `c82f2ca`（V0.9.15；版本号按本轮发布要求标记为 `0.9.14.2`）。修复批改页「接下来做什么」按钮组发灰、亮度不足、容易被误认为禁用的问题；「自由补充」仅完成可行性与建议评估，未改代码。

### 按钮可点击感修复（`apps/web/src/styles/app.css`）

- `.next-steps`：移除 `opacity: 0.62`（改为显式 `opacity: 1`）。旧值把内部 4 个按钮整体冲淡：主按钮变浅棕，次级按钮文字与描边发灰，视觉上接近禁用态。
- `.next-steps .btn:not(.btn-primary):not(:disabled)`：新增清晰描边 `#b9a98b`、深色文字 `var(--ink)`、轻阴影 `0 1px 2px rgba(44,44,42,.08)`；`:hover` 使用 `--accent-2` 描边、`--accent` 文字与 `#fff8ee` 背景，明确可点击反馈。
- `.btn:disabled` 仍保持 `opacity:.5`，禁用语义不受影响；仅修改样式，未改 `GradeView.tsx` 结构、事件、接口或数据。
- 量化对照：主按钮文字/底色对比度 6.63:1；次级按钮文字/底色 13.77:1、描边/面板 2.05:1（旧样式因整组 0.62 透明度整体发灰，描边/面板约 1.51:1）。

### 自由补充功能评估（仅建议，未改代码）

- 现状：`GradeView.tsx` 的「自由补充」经 `PATCH /api/gradings/:task_id/note` 存入个人 `notes` 表（≤500 字、仅 owner 可见），不参与判分/错因标签/台账统计，也未在台账详情、导出与 PDF 中复用，当前实际价值偏低。
- 建议：短期若无复用计划，先隐藏/移除 UI 入口（接口与旧数据保留，低风险、无迁移）；若要强化价值，建议改为「结构化自我反思 + AI 生成反思摘要与建议错因标签（限定七类 `ERROR_LABELS`）」，由用户确认后作为辅助标签，不自动覆盖 `primary_label` 与统计；需补 AI 处理告知、异步/失败降级与成本控制。详细评估见本轮交付说明。

### 验证

- 新增 `tests/unit/grade-actions-style-v09142.test.ts`（静态断言 `.next-steps` 不再含 0.62 透明度、次级按钮描边/悬停样式、禁用仍弱化、按钮与文案仍在）。
- `scripts/qa-multiupload.ts` 批改页新增 4 条渲染断言（按钮组 `opacity=1`、可点击按钮满亮度且文字对比度 ≥4.5、次级按钮描边对比度 ≥1.8、主按钮保持强调色）；`test:multiupload` **81/81** 通过；截图 `shots/v0910-C1-single-solution-grade.png`（走查产物，不入库）。
- 回归：`pnpm run typecheck`、`pnpm run test:unit` **180/180**、`pnpm run test:v098` **46/46**、`pnpm run test:api:gateway` **28/28**、`pnpm run test:multiupload` **81/81**、`pnpm run build`（页面标题 `V0.9.14.2`）、`pnpm run verify:rdfz` **16/16**、`pnpm run check:secrets` 通过。
- **版本**：根 / `apps/server` / `apps/web` 的 `package.json` → `0.9.14.2`；Git 标签 `V0.9.14.2`。

## [0.9.14] - 2026-12-25

基线 `0.9.13`。针对「批改并生成标准答案（标答）」响应卡顿、耗时过长：排查确认两处串行/重复 AI 调用是主因 —— ① `gradeConfirmed` 先 `judgeNodes`（`reason` verify）再 `auditStudentSteps`（`step_audit` verify），两次独立 AI 请求串行等待；② 识别期 `startPrefetch` 已并行发起官方检索 + 模型解题，但定位阶段只等 `OFFICIAL_PREFETCH_WAIT_MS`（默认 1.5s），若模型解答仍在飞会再次发起一次完整 `solveWithAgent`，重复消耗一次解题 AI 请求并拉长等待。本版将独立任务并行/复用，保持结果与输出格式不变。

### 批改：节点判题 ∥ 逐步审计（`apps/server/src/grade/service.ts`）

- `gradeConfirmed` 改用 `Promise.allSettled([judgeTask, auditTask])` 并行发起两个独立 AI 调用：`judgeNodes`（role `reason`，按 pass_criteria 核验）与 `auditStudentSteps`（role `step_audit`，逐步判分）；两者只依赖同一份 `nodes / steps / stem`，无先后依赖。
- 两路各写独立 `judgeTrace` / `auditTrace`，全部完成后再按固定顺序（judge → audit）`push` 回 `input.trace`：`meta.model_trace` 顺序与字段保持与原串行口径一致。失败隔离沿用原逻辑：`judgeNodes` / `auditStudentSteps` 内部各自捕获模型错误回退 `compare`，并行不改变降级路径。
- 批改任务阶段：`routes/flow.ts` 在 `gradeConfirmed` 前写入 `ctx.setStage('并行执行节点判题与步骤审计', 35)`，前端轮询可见阶段推进。

### 标答生成：复用识别期在飞模型解答（`apps/server/src/modules/answer-prefetch.ts`、`apps/server/src/locate/service.ts`、`apps/server/src/env.ts`）

- `answer-prefetch.ts`：`Row` 保存 `modelTask` 完成信号；新增导出 `awaitModelPrefetch(taskId, stem, waitMs)`，等待识别期已启动的模型解答（不重复发 AI 请求）；题干缓存键不一致（人工修改题干）立即返回 null。
- `locate/service.ts`：官方未命中后、发起新解题前，若存在预取且模型解答尚未返回，先 `awaitModelPrefetch(..., env.official.prefetchModelWaitMs)` 复用；官方命中优先路径不变（不等待模型解答，不拖慢官方结果）。若预取失败/超时/题干变更，仍按原路径 `searchEvidence → solveWithAgent` 自行解题。
- `env.ts` / `.env.example` / `README`：新增 `PREFETCH_MODEL_WAIT_MS`（默认 `20000`）。
- 评估后不采用的方案：`official` 抽取与模型解题在 locate 内 speculative 并发（识别期 `startPrefetch` 已并行；locate 内再并发会拖慢官方命中或浪费 token）；`solveWithAgent` 自检修订轮（依赖首轮结果，不能并行）；`ensureProbes`（依赖批改结果，且任务成功口径要求追问已落盘，保持批改后生成）；单批多节点/多步骤拆成多次请求（当前一次批量核验已覆盖，拆分会放大 token 与格式风险）。

### 验证

- 新增 `tests/unit/grade-parallel-v0914.test.ts`（4 条）：并行/耗时/输出一致；连续运行格式稳定；4 路并发 + judge/audit 单路 401 降级不阻断；`awaitModelPrefetch` 复用不重复解题与题干不匹配立即返回。
- 新增 `scripts/qa-grade-parallel.ts`（`pnpm run test:grade:parallel`，20 项检查）：受控延迟（judge 900ms / audit 700ms）下串行基线 `1771ms` → 并行 `955ms`（**1.85×**，省 `816ms`）；多轮输出一致（954/922/987ms）；6 路并发 12 个模型请求同时在飞全部成功且结果一致；judge/audit 单路失败降级不阻断；标答旧行为 2 次解题/5.54s → 复用 1 次/3.16s（省 2.38s，少 1 次完整解题请求）。记录：`docs/verification/grade-parallel-20261225.md`、`docs/verification/grade-parallel-20261225.json`。
- 真实模型冒烟（2026-12-25，硅基流动 `deepseek-ai/DeepSeek-V4.1-Flash`）：`gradeConfirmed` 两路并行成功，judge 3.88s / audit 3.23s 同时在飞，总耗时 3.9s（串行约 7.1s），`overall=correct`、节点与步骤判定均为 `verify` 档，`model_trace` 顺序 `reason → step_audit`。
- 回归：`pnpm run typecheck`、`pnpm run test:unit` **178/178**、`pnpm run test:v098` **46/46**、`pnpm run test:api:gateway` **28/28**、`pnpm run build`（标题 `V0.9.14`）、`pnpm run check:secrets`、`pnpm run verify:rdfz` 通过。
- **版本**：根 / `apps/server` / `apps/web` 的 `package.json` → `0.9.14`；Git 标签 `V0.9.14`。

## [0.9.13] - 2026-12-25

基线 `0.9.12`。针对 rdfz 站「等待时间长、页面长时间无变化」的反馈，梳理视觉识别请求链路：每条视觉请求本来就会发送 `VISION_SYSTEM` + `VISION_USER`，但缺少明确的自然语言任务指令，`stem_latex` 只要求写公式、步骤只要求按行转写；本版在发送图片时自动附带明确的优化提示词，并补齐题干 LaTeX 与手写步骤分步整理约束。

### 随图提示词自动附带（`apps/server/src/gateway/live.ts`）

- 新增 `VISION_TASK_PROMPT`（导出供验证脚本与单测复用）：优化后的明确要求 ——「请帮我识别图片中的题目并转换为 LaTeX 文本，识别我提供的题目步骤，并整理为分步格式。要求：题干与选项完整转写（`stem_text` 为纯文本、`stem_latex` 为整道题的 LaTeX 文本）；学生手写步骤按书写顺序逐条整理进 `steps`（每条含原始文字 `text` 与对应公式 `latex`），不要合并、改写或补全步骤。」
- `VISION_USER` 改为以 `VISION_TASK_PROMPT` 开头 + 既有输出 schema 后缀；`liveVision` 的 `imageMessage()` 把该文本块与 `image` 图片块放在**同一个 user message** 中发给模型，每次请求（含重试）自动附带。
- `VISION_SYSTEM` 同步升级：`stem_text` 纯文本原样抄写；`stem_latex` 输出整道题干（含文字与公式）的完整 LaTeX（中文可直接保留或放进 `\text{}`，公式用标准 LaTeX，不带 `$`/`$$`）；手写步骤识别并整理为分步格式 —— `steps` 按书写顺序逐条输出（`idx` 从 1 递增），一行通常一步、一行内明显包含多个独立步骤时拆成多条，每条的 `text` 为原始文字、`latex` 为该步公式；保留「不合并/不改写/不补全」「划掉内容进 `removed_marks`」等原有约束。

### 全链路覆盖

- 网页识别的单图、多图、复做再识别均走 `/api/recognize` → `gateway.call('vision')` → `liveVision`，无绕过路径；平台模型模式经 `completeForRole` → `platformCompletion(messages, …)` 透传同一组 messages；直连智谱/硅基流动经 `chatOnce` → `toOpenAiMessages` 保留文本 + 图片块。

### 等待体验与验证记录

- `apps/web/src/pages/RecognizeView.tsx`：小贴士说明「AI 已自动附带识图要求（题目转 LaTeX、手写步骤分步）」；45 秒兜底提示由「复杂手写题通常需要 1–2 分钟」改为按实测的「通常 10–30 秒，复杂手写可能稍久」，保留实时用时、阶段进度与轮询自动更新。
- 新增 `tests/unit/vision-prompt-v0913.test.ts`（2 条）：提示词关键词/前缀/系统约束断言；`liveVision` 请求体断言（system 提示词、user 文本块以 `VISION_TASK_PROMPT` 开头并含 schema、同一 message 携带 `data:image/jpeg;base64,…` 图片块）。
- `scripts/qa-vision-real.ts` 增补记录 `stem_latex` 与 `steps_latex_count`；用两张真实手写图重跑 `docs/verification/vision-prompt-20261225.json`：**6/6 首次尝试成功**（`attempt:0`，无重试/无超时），耗时 `real-photo-1` 13.65/12.39/13.11s（均值 13.05s）、`real-photo-2` 18.54/16.13/17.30s（均值 17.32s）；步骤 8/8/10 与 10/12/11 条，LaTeX 公式覆盖 8/8、8/8、10/10 与 10/10、11/12、10/11（仅纯文字定义域步骤无公式，符合预期）；题干全部输出完整 `stem_latex`。
- 与 2026-12-24 基线（13.66s / 15.61s，6/6 成功）相比：照片 1 略快、照片 2 因输出完整题干 LaTeX 增加约 1.7s，整体 12.4–18.5s，仍远低于单次 60s 超时与 120s 总预算；无新增重试或超时。
- 回归：`pnpm run typecheck`、`pnpm run build`（页面标题 `V0.9.13`）、`pnpm run check:secrets`、`pnpm run test:unit` **174/174**、`pnpm run test:v098` **46/46**、`pnpm run test:api:gateway` **28/28** 通过；详细记录见 `docs/verification/vision-prompt-20261225.md`。
- **版本**：根 / `apps/server` / `apps/web` 的 `package.json` → `0.9.13`；Git 标签 `V0.9.13`。

## [0.9.12] - 2026-12-24

基线 `0.9.11`。错题上传支持**单图 / 多图两种模式**；上传后自动识别图片内含几道题，识别到多题时页面顶部提供**题号圆圈导航**（参考小猿搜题，点圆圈跳转并定位到对应题号）；每道题单独展示识别结果，**逐题确认后才录入错题本**，未确认的题目不会写入台账。

### 上传：单图 / 多图两种模式（`pages/UploadView.tsx`、`pages/BatchRecognizeView.tsx`）

- 上传页顶部新增「单图上传 / 多图上传」切换：**单图模式**保持原流程（拍/选 1 张 → 框选题目范围 → 大模型识别 → 确认）；**多图模式**一次可选 2–9 张（`MAX_BATCH_IMAGES = 9`，超限直接提示并拦下），整图原样识别（不裁剪、不压缩），支持相册多选（`<input type="file" multiple>`）、拖拽多张、拍照 / 页内取景逐张添加。
- 多图识别进度页 `pages/BatchRecognizeView.tsx`：逐张展示「等待中 / 上传中 N% / 识别中 · 阶段 / 完成 · 识别到 N 道题 / 失败（跳过并继续）」与总进度条；有图片失败时跳过继续，全部失败则回到上传页并保留错误提示（可重选）。

### 多题汇总与题号圆圈导航（`pages/MultiResultView.tsx`、`styles/app.css`）

- 单图多题（识别结果 `questions[] > 1`，或单题直答）与多图上传统一汇总为批次题目列表：按「图片顺序 → 图内阅读顺序」连续编号，并记录来源图片序号。
- 题目数 > 1 时，页面顶部**吸顶**展示题号圆圈导航：点击圆圈平滑滚动定位到对应题目卡片（`scroll-margin-top` 避开吸顶条；滚到页底时高亮最后一道题），滚动时自动高亮当前题；已确认的题号变绿，直答题为虚线边框。
- 每道题单独一张卡片展示识别结果：题号 / 题型 / 来源图（多图时）/ 题干 / 选项 / 手写步骤（不可辨认标「待核对」）/ 答案解析，工程字段收进「详情」折叠区。
- 选择题 / 填空题（无手写步骤）继续走直答：自动生成答案与解析并标注「不写入错题本」；带手写步骤的题仍走确认 → 判分。

### 逐题确认才录入错题本（`store/useFlow.ts`、`pages/ConfirmView.tsx`、`pages/GradeView.tsx`、`App.tsx`）

- `useFlow` 新增 `batch / batchRun / batchConfirmed / activeBatchKey` 状态与 `pickFiles()`、`runBatchPipeline()`、`enterBatchQuestion()`；`finishGrade` 只在当前批次题批改成功时记为已确认（`batchConfirmed[key] = grade.task_id`）；`requestDirectAnswer` 改按 `${taskId}:${subId}` 缓存，避免多图批次里不同图的 `sub_id` 互相覆盖。
- 卡片「确认这道题 →」进入确认页（页头显示「第 X 题 / 共 N 题」与来源图，可「← 返回题目列表」）；批改完成后留在批改台内联展示结果（`!state.activeBatchKey` 守卫，不跳 `/grade/:id`），底部「返回题目列表」回到批次列表继续处理其余题目。
- 未点确认的题目不会产生任何确认 / 批改请求，不写入错题本台账；已确认题卡片显示「已确认 · 已录入错题本（批改号）」。
- 单图单题解答题流程不变（直接进入确认页，批改后仍把 `task_id` 写进 URL）。

### 本地预览与验证

- `scripts/preview-mock.mjs`：每次上传 / 识别分配独立 `image_id` / `task_id`；`PREVIEW_PLAN="3,2"` 指定每张图识别出的题目数，`PREVIEW_TASK_POLLS=N` 模拟任务运行中（运行中只返回 `task_id`，终态才带 `task`）；补齐 `/api/direct-answers`、`/api/recognitions/:id/knowledge-tags`、`/api/pdf-capability`，批改成功后向台账追加对应题目行。
- 新增 `scripts/qa-multiupload.ts`（本机 Edge/Chrome 无头 + `puppeteer.connect`）：**76/76** 通过 —— 单图多题（3 题：圆圈导航 3 个、点 3 跳转并高亮、逐题确认第 1/3 题、第 2 题直答不写入、台账只多 2 条且不含未确认题）、多图上传（2 张 → 进度页 → 6 题汇总、来源图标注、只确认第 4 题 → 已确认 1/4、其余题保持待确认）、单图单题回归、移动端 390px 无横向溢出、全流程无页面报错。
- 回归：`tsc --noEmit`（web / server）、`vite build`、`tests/unit` 162/162、`test:v098` 46/46、`test:redo` 32/32 通过。
- **版本**：根 / `apps/server` / `apps/web` 的 `package.json` → `0.9.12`。
## [0.9.11] - 2026-12-24

基线 `0.9.9`。本版包含：确认页快捷输入与防误触、导出可打印页一键「另存为 PDF」、以及《rdfz 站点异常排查报告-20261224》的异常 A / 异常 B 修复；三处 `package.json` 版本统一为 `0.9.11`（补齐 V0.9.9 遗漏的版本号）。

### 确认页快捷输入与防误触

- **LaTeX / 步骤文字快捷符号**（`components/StepCard.tsx`、`styles/app.css`）：详情层「这一步写了什么」与「公式（LaTeX）」两个输入框上方新增快捷符号条 —— 常用 `x²`、`xⁿ`、`xₙ`、`√`、`分数`、`log`、`≤`、`≥`、`≠`、`×`、`÷`、`⇒`、`∴`、`π` + 「更多符号」折叠（`± ≈ ⇔ ∵ ∠ △ ⊥ ∥ ∈ ⊆ ∪ ∩ ∅ ∞ α β θ sin cos tan ln`）；点按钮在光标处插入，选中文字则包进片段（如选中 `0.3` 点 `xⁿ` → `^{0.3}`）；公式输入框直接敲 `^` / `_` 自动补全 `^{}` / `_{}` 并把光标放进花括号（`useEffect` 等重渲染后定位光标）。
- **撤销栈**（`store/useFlow.ts`、`pages/ConfirmView.tsx`）：步骤编辑前存快照（最多 30 步，同一字段 1.5s 内连续输入合并为一步）；确认页顶部「↶ 撤销上一步：第 N 步 xx」按钮与 `Ctrl+Z` / `⌘Z` 均可撤销（改文字/改公式/上移/下移/拆分/合并/划掉/恢复/冲突裁定/删除/补充一步）。
- **防误触与回退**：「确认无误，进入批改」改为二次确认（「返回再检查」/「确认提交，开始批改」，桌面与手机底栏同步）；批改中进度页新增「← 返回确认页修改」（`flow.cancelGrading()`，作废在途回执、保留已编辑步骤）；确认页新增「← 返回上一步（重拍/重选）」（先弹确认）。

### 导出：可打印 HTML 在新标签打开并自动打印 → 另存为 PDF

- `lib/api.ts` 新增 `pdfBlob()`（`pdfDownload()` 复用）；`lib/pdf.ts`：产物为 `html_only` 时不再只下载 `.html` —— 把归档 HTML 写入新标签页（`<title>` 改成归档名，另存为默认文件名即「错题归档-xxxx.pdf」），并自动触发 `window.print()`，在打印对话框选「另存为 PDF」即可得到 PDF；调用方在点击手势里同步预开 `about:blank` 占位标签（`PdfExportOptions.printWindow`）避免异步后被弹窗拦截，拦截时回退下载 HTML 文件。
- `pages/GradeView.tsx`、`LedgerDetailView.tsx`、`LedgerView.tsx`：按钮文案改为「导出 PDF（打印另存）」/「合订 PDF（打印另存）」，提示区分「已打开打印窗口 / 被拦截改为下载 / 真 PDF 已下载」。

### 异常 A：空识别结果与预取文案（报告 6.1）

- `routes/flow.ts` `/api/recognize`：题干为空且无任何手写步骤时判定 `noQuestion`，`meta.warnings` 增加「未从图片中识别到题干或手写步骤…」并写入 `meta.no_question_detected=true`；单题预取改为仅在有题干时 `startPrefetch`。
- `modules/answer-prefetch.ts`：空题干 `official` 快照写 `state:'skipped'` + `notice:'题干为空，未发起权威题源检索'`（不再为 null）；官方检索配置关闭（`hit.enabled===false`）时记为 `skipped` 并保留 `notice`，不再误记 `miss`。
- `pages/ConfirmView.tsx`：预取 Banner 处理 `status:'skipped'` / `query_stem` 为空 / `official.state:'skipped'` 并展示 `notice`；新增空结果提示条（「重新上传照片」+ 手工补录引导）。
- 类型：`RecognizeResult.meta.no_question_detected?: boolean`（服务端与前端 `types.ts`）。
- 确认校验：`store/useFlow.ts` `canConfirm` 要求至少 1 个「计入且 text/latex 非空」的步骤；`POST /api/solutions/confirm` 增加 `EMPTY_CONFIRMATION`（题干与有效步骤都为空时 400）。
- `gateway/live.ts` `VISION_SYSTEM` 补充：黑底白字/反色截图按实际文字阅读；没有题目/手写内容时输出 `stem_text:""` + `steps:[]`，不编造。

### 异常 B：双路检索降级分级（报告 6.2）

- `locate/dual-index.ts`：`DualSearchResult` 新增 `code`（`hosted_disabled` / `not_configured` / `building` / `index_error` / `cooldown` / `embed_error` / `empty_index`）；`locate/dual.ts` 的 `decideDual` 接收 `vectorUnavailableCode` 并回写 `reason_code`；`locate/service.ts` 把 `reason_code` 写入 `dual_retrieval`（服务端/前端 `types.ts` 补可选字段）。
- `pages/GradeView.tsx`：`degraded_single` 且 `reason_code==='hosted_disabled'` 时不再顶部弹黄色告警，改为「溯源与知识点」折叠区中性说明（徽标 `info`）；其他运行时原因（构建中/冷却/嵌入失败/索引错误）仍保留顶部 warn。
- `env.ts`：托管模式新增显式逃生阀 `DUAL_HOSTED_ENABLED=1`（默认 0 保持关闭）；`.env.example`、`docs/dual-retrieval.md` 同步。

### 验证

- `pnpm typecheck`、`pnpm build`（页面标题 `错题本 · 费曼融合 V0.9.11`）、`pnpm check:secrets` 通过。
- 新增 `tests/unit/v0911-fixes.test.ts`（空题干预取 skipped + notice、配置关闭记 skipped 非 miss、`decideDual` reason_code 透传等）；回归 `test:unit`、`test:dual`、`test:v098`、`test:pdf`、`verify:rdfz` 等通过。
- 线上：rdfz 站更新到本版后逐项验证导出打印、确认页空结果/预取文案、批改页双路提示。

## [0.9.9] - 2026-12-24

基线 `0.9.8`（`149763d`）。改造 rdfz 站「复做模式」：解决复做入口缺少引导、与初次录入过于相似导致用户不知如何操作的问题；进入复做后先展示原题，只要求拍下这次的作答过程，再由 AI 重新识别并按节点判题。

### 实拍手写图识别耗时/卡住专项加固（补充）

- **真实样本复现（不使用示例图/合成图）**：`tests/fixtures/vision/real-photo-1.jpg`（1280×1706，手写 7 行）与 `real-photo-2.jpg`（1280×1706，手写 12 行以上，旋转实拍）。
  - 优化前（不传 `reasoning_effort`，复现 V0.9.8）：两张图分别 **127.1s / 111.5s**，`completion_tokens=8000` 且 `reasoning_tokens=8000`、`finish_reason=length`、`content` 为空 → `MODEL_EMPTY_OUTPUT`；
  - 叠加旧调用链 `gateway.call` 外层 `withRetry`（3 次）× `model-gateway` 内层 `gatewayMaxRetries`（2 次）= 最多 6 次 × 150s，前端 `pollTask` 180s 先报超时但服务端仍卡后台数分钟；
  - low 档下真实照片 2 复现畸形 JSON `{"idx":10,"text">","text":"> …}`（旧 `repairModelJson` 未覆盖），解析失败且 `MODEL_BAD_OUTPUT` 无同层重试。
- **代码修复**：
  - `apps/server/src/env.ts`：`VISION_TIMEOUT_SEC` 默认 `150 → 60`；新增 `VISION_MAX_ATTEMPTS=2`、`VISION_TOTAL_TIMEOUT_SEC=120`（总预算小于前端 180s 轮询上限）；
  - `apps/server/src/gateway/index.ts`：`call('vision')` 移除外层 `withRetry`，重试统一由 `liveVision` 单层控制；
  - `apps/server/src/gateway/live.ts`：`liveVision` 单层预算循环（最多 2 次、单次 60s、总 120s、内层 `maxRetries:0` + `deadlineAt`）；`MODEL_BAD_OUTPUT` 纳入同层重试；超时返回 `504 MODEL_TIMEOUT`；`repairModelJson` 新增重复键残缺片段修复；导出 `VISION_SYSTEM/VISION_USER` 供真实图脚本复用；
  - `apps/server/src/modules/model-gateway/router.ts` + `apps/server/src/model-providers.ts`：`CompleteOptions` 支持 `maxRetries` / `deadlineAt`，每个 target/attempt 使用剩余预算，预算耗尽不再发起新请求/平台回退；
  - `.env.example`：补充 `VISION_TIMEOUT_SEC=60`、`VISION_MAX_ATTEMPTS=2`、`VISION_TOTAL_TIMEOUT_SEC=120`、`VISION_REASONING_EFFORT=low` 及说明。
- **验证记录**：`docs/verification/vision-real-20261224.md`、`docs/verification/vision-real-baseline.json`、`docs/verification/vision-real-fixed.json`；脚本 `scripts/qa-vision-real.ts`（`pnpm run test:vision:real`）。
  - 优化后 3 次/图：照片 1 `11.05s / 12.03s / 17.89s`（均 13.66s，约 **9.3×**），照片 2 `14.86s / 16.44s / 15.51s`（均 15.61s，约 **7.1×**）；**6/6 解析成功且均为首次上游尝试成功**，识别出完整题干与 7–11 / 13–14 条手写步骤；
  - 对比实验已记录并淘汰：整图降采样至 1280 长边（照片 2 反慢至 26.6s 且步骤错位）、`response_format=json_object`（照片 2 仅 8 步、漏行）、关闭思考/降 `max_tokens`（GLM-5.3-Flash 不可关闭且会截断）。
- **测试**：新增 `tests/unit/vision-budget-v099.test.ts`（5 条：单层重试计数、畸形 JSON 重试、持续失败最多 2 次、`gateway.call` 不再 3×2=6 次、挂起时预算内 `MODEL_TIMEOUT`）+ 扩展 `tests/unit/vision-effort-v099.test.ts`（真实畸形片段修复）；`pnpm exec tsx --test tests/unit/vision-effort-v099.test.ts tests/unit/vision-budget-v099.test.ts` **9/9**、`pnpm run test:unit` **169/169**、`pnpm run typecheck`、`pnpm run build`、`pnpm run test:v098` **46/46**、`pnpm run test:api:gateway` **28/28** 全部通过。
- **限制**：`MODEL_MODE=platform` 时走宿主 `platformCompletion`，服务端无法透传 `reasoning_effort`；120s 预算与单层重试仍生效，但平台默认思考档位需平台侧/发布配置确认。

### 问题与根因

- 原先 `startRedo()` 只把 `redoOf` 设为原批改 id 并把 `phase` 置回 `upload`；`App.tsx` 在 `upload` 阶段无条件渲染首次录入用的 `UploadView`（同一标题「拍下这道错题，剩下的交给它」、同样的样本区与拍题提示）。
- 复做入口没有展示原题（照片/题干/知识点/上次错步），也没有告知「不用再拍原题、只拍这次的作答过程」；范围确认、识别中、回显确认页也沿用首次批改的文案，学生容易误以为要重新录题或不知当前步骤。

### 后端：只读复做引导上下文

- `apps/server/src/routes/records.ts` 新增 `GET /api/gradings/:task_id/redo-context`（`requireOwner`，只读）：
  - 返回 `grade_task_id / stem / knowledge_points / question_type / original_image_url / source_type / last_label / first_error_step / last_overall / attempt_count / review_count / review_stage / due_at / notice`。
  - 题干优先级：定位题干（`locate.stem`）→ 确认题干（`sol.stem`）→ 子题题干（对应 `sub_id`）→ 识别题干（`channel_ocr.stem` 兼容派生）兜底；原题照片用 `signImagePath(rec.image_id…)` 生成宿主同源地址（仅当图片属于当前 owner）；知识点回退顺序 `locate → 确认 → 批改`；上次错步/错因取 `grading.wrong_steps / error_localization`；复做次数取 `listAttempts`、复习档位与到期日取 `review_schedules`。
  - **不返回**标准解、骨架、答案与推导正文，避免复做前看到解法；不存在或非本人批改记录统一 `404`；旧记录缺图/缺题干时返回 `null/''` 与 `notice`，不报错。

### 前端：复做专属入口与全链路提示

- 新增 `apps/web/src/pages/RedoUploadView.tsx`（仅复做模式渲染）：
  - 页头「复做模式 · 第 N 次复做」+「先看原题，再把这次的过程做给 AI 看」；4 步引导卡（1 看原题 → 2 在纸上重新写一遍 → 3 拍下这次作答并上传 → 4 AI 再识别 → 确认 → 判题）。
  - 左侧「原题回顾」卡片：加载态 / 失败可点「重试加载原题」；原题照片（可点开 Modal 放大，加载失败降级提示）、题干（`RichText` 公式渲染）、知识点徽标、上次卡在第几步/上次错因/已复做次数/首次复做、计划复习日期；标准解隐藏说明。
  - 右侧「你的复做」：拍照上传（`capture="environment"`）/ 从相册选择 / 桌面拖拽 / 页内取景，全部只传本次作答（`pickFile(f, false)`，不再置真题标记）；流程提示条「框选作答范围 → AI 重新识别你的步骤 → 逐条确认 → 按节点判题」与 3 条拍摄要点。
  - 失败恢复：上传/识别失败保留本次照片与已上传结果，恢复卡提供「重新识别 / 重新上传并识别 / 重拍换一张」，并显示错误标题/详情/提示；另有「退出复做，回到普通拍题」。
- `apps/web/src/store/useFlow.ts`：`FlowState` 新增 `redoContext`（`RedoContextLoad`：`loading/data/error`）；`startRedo()` 重置时带 loading 态并调用 `loadRedoContext()`（`withInstanceRetry`）；新增 `reloadRedoContext()`（原题加载失败重试）与 `resetUpload()`（复做中重拍/换一张时保留 `redoOf/redoContext/redoBaseline/wrongSteps`，不退回普通拍题）；`reset()` 仍整体退出复做；同步导出新方法。
- `apps/web/src/lib/types.ts`：新增 `RedoContext` 接口；`apps/web/src/lib/api.ts`：新增 `redoContext(gradeTaskId)`。
- `apps/web/src/App.tsx`：`phase === 'upload'` 时按 `state.redoOf ? <RedoUploadView/> : <UploadView/>` 渲染；复做步骤条 `REDO_STEPS = ['看原题并作答', 'AI 再识别', '确认步骤', '复做判题']`；顶部复做横幅补充「先看原题，再拍下你这次的作答过程」。
- 复做全链路文案：`RangeConfirmView.tsx`（「复做模式 · 作答范围确认」「框出你这次作答的识别范围」「确认范围并重新识别」「重拍 / 换一张」，重选照片走 `resetUpload` 保留复做状态）；`RecognizeView.tsx`（「复做 · AI 再识别中」「AI 重新识别你的复做步骤」「上传你的复做照片」，取消走 `resetUpload`）；`ConfirmView.tsx`（「复做 · 步骤确认」「核对 AI 重新识别出的复做步骤」，复做说明 Banner，「确认无误，开始复做判题」/「重拍这次作答」）。
- `apps/web/src/styles/theme.css`：新增 `.redo-*` 样式（引导卡、原题卡、放大提示、历史徽标区、流程提示条；≥960px 4 列引导、≥1024px 两栏、≤560px 单列与降低原图高度）。

### 影响范围与兼容性

- 仅涉及复做入口与其流程文案/引导；首次拍题录入、单通道视觉识别、题目范围确认、强制确认、批改、艾宾浩斯调度与判题、费曼、PDF/导出、多档案/双路检索均未改动。
- 不新增环境变量或数据表；不新增出网请求（redo-context 只读本地数据与图片归属）；旧记录无原图/题干时仍可上传复做过程。
- rdfz 宿主身份、托管默认关闭联网/向量路、存档、`/v1` 外部 API 等专属层保持不变。

### 测试与验证

- 新增 `scripts/qa-redo-host.ts`（`pnpm run test:redo`）**32/32**：宿主模式端到端造一条批改记录（上传 → 识别 → 确认 → 批改）后校验 redo-context（题干、`/api/images/:id`、知识点、复习信息、无标准解字段、无 notice）；原题照片地址可访问且为图片；插入一次 attempt 后 `attempt_count=1`、`last_overall` 更新；缺失与非本人记录 404；前端复做入口/引导/重试/全链路文案静态约束。
- `pnpm typecheck`、`pnpm build`（页面标题 `错题本 · 费曼融合 V0.9.9`）、`pnpm check:secrets` 通过。
- 回归：`verify:rdfz` 16/16、`test:v098` 46/46、`test:unit` 159/159（含本版 `bank-filter` / `vision-effort-v099` 单测）、`test:dual` 21/21、`test:profiles` 26/26、`test:pdf` 32/32、`test:bank:host` 26/26、`test:archive` 17/17、`test:templates` 23/23、`test:symbols` 7/8（通过线 ≥6）、`test:modes` 5/5、`test:api:gateway` 28/28、`test:identity:host` 13/13、`test:local-auth` 19/19、`test:login:fallback` 12/12、`test:capture:copy`（`MODEL_MODE=platform`）28/28、`test:similar` / `test:similar-online` 通过。
- 版本号：根 `package.json`、`apps/server/package.json`、`apps/web/package.json` → `0.9.9`；`README.md` 徽章/当前版本/新增「V0.9.9 复做模式改造」节/使用说明/测试命令同步更新；`pnpm-lock.yaml` 不记录根版本，无需变更。
- **线上**：需人工在 rdfz.ai 平台用 `pnpm build` 产物重新发布课件后体验复做入口。

### 新增：题库组合筛选（年级 / 册次 / 难度 / 知识点）

- **接口（`apps/server/src/bank/query.ts` + `apps/server/src/bank/taxonomy.ts`）**：`GET /api/bank/questions` 新增 `grade`、`book`、`difficulty`（多选，`1,3` 或重复参数）、`kp` / `knowledge_point`（多选，重复参数或逗号分隔，最多各 50 项）；同维度 OR、跨维度 AND；非法难度值忽略；保留 `topic` 与 `limit/offset` 分页，不传 `limit` 返回全量。
- **派生字段**：`bank/loader.ts` 的 `normalizeQuestion` 按 `chapter` 派生 `grade` / `book`（不写回 `questions.json`，题目自带字段优先），`Question` 类型（服务端与前端）补充可选 `grade/book`。
- **分面 `facets`**：响应新增 `facets.grades / books / difficulties / kp_groups`；各维度计数忽略自身选择、保留其他筛选；知识点按当前筛选范围内出现的最靠前章节分组并带题数；`topics` 改为已应用其他筛选后的条件计数（形状不变）。
- **前端（`apps/web/src/pages/BankView.tsx` + `lib/api.ts` + `styles/app.css`）**：新增年级、册次、难度（多选）、知识点（多选 + 可搜索章节折叠面板）筛选区；已选知识点标签可单个移除；显示已启用筛选数与「清空筛选」；筛选变化回到第 1 页并滚动到列表顶部；空结果显示「没有符合当前筛选条件的题目」与清空按钮；新增 `.bank-filter-* / .kp-* / .bank-empty` 样式与 640px 移动端适配。
- **测试**：新增 `tests/unit/bank-filter.test.ts`（7 条）；`scripts/qa-bank-host.ts` 由 14 条扩到 26 条（真实 937 题上的年级/册次/难度多选/知识点多选/跨维度/空结果/facets/清空复位）；`README.md` 补充 V0.9.9 题库筛选说明。
- **验证**：`pnpm typecheck`、`pnpm build`、`pnpm check:secrets` 通过；`tests/unit/bank-filter.test.ts` 7/7、`pnpm run test:bank:host` 26/26、`pnpm run test:api:gateway` 28/28、`pnpm run test:v098` 46/46、`pnpm run verify:rdfz` 16/16；真实题库 + 构建产物浏览器走查 23/23。

## [0.9.8] - 2026-12-22

基线 `0.9.5`（`f99f096`）。同步扣子 AI 库 `john-BJ/cuoti-feynman-coze` `V0.9.5 → V0.9.7`（`2f8f970..375a8da`，含 4 个提交：`84c396a`、`737cc14`、`ebd02cd`、`375a8da`）中与网页/课件使用相关的全部业务改动，版本号统一为 `0.9.8`；rdfz 宿主身份、课件运行时、模型网关、`/v1/ocr` 外部 API、数据存档与托管默认关闭出网等专属层保持不变。

### 网页识别去掉 OCR 通道：改为单通道视觉大模型

- **识别链路**：`apps/server/src/routes/flow.ts` 的 `/api/recognize` 不再并行调用 `ocr` + `vision`，只调用 `call('vision')`（平台多模态模型或直连 GLM-5.3-Flash）；视觉失败即识别失败。`channel_ocr` 保留为兼容派生字段（`stem` 取视觉 `stem_text`、`formulas=[]`、`layout.regions=[]`），`diff` 恒为 `[]`，`meta.ocr_conf_avg=0 / ocr_fallback=null / ocr_layout='none' / ocr_conf_source='none'`；删除印刷体/空白图/双通道冲突等告警与「双通道冲突尚未裁定」文案（改为「待核对项尚未裁定」）。
- **网关与健康检查**：`apps/server/src/gateway/index.ts` 删除 `call('ocr')` 分支与 `liveOcr/liveOcrFallback` 引用；`gatewayMode().models` 与 `healthCheck()` 不再出现 `ocr` 角色（题目识别仅 `vision`，标签改为「题目识别（视觉大模型）」）；`gateway/live.ts` 删除 `liveOcr / liveOcrFallback / structuredOcrOrNull / assertNotBlank`，`VISION_SYSTEM / VISION_USER` 改为单模型全包提示词（判断方向/切题/题干与公式/选项/学生手写/涂改，「没有手写就返回空 steps，不编造」）；`gateway/mock.ts` 删除 `mockOcr`，`mockVision` 补 `stem_text / questions` 成为单通道唯一来源；`bank/samples.ts` 移除 `ocr_overrides`，样本标题/标签去掉「双通道冲突/切片冲突/字符冲突」措辞（保留 `status='conflict'` 表示低置信待核对）。
- **rdfz 专属保留**：模型网关 `ModelRole` 仍含 `ocr`/`ocr_fallback`、`cuoti-ocr` 别名、API Key `ocr` scope、`routes/v1/ocr.ts` 与 `modules/ocr-text.ts`（加注「仅 `/v1/ocr` 外部 API 使用」）；`env.ocrTimeoutSec` / `MODEL_OCR` 等保留给该外部 API，不参与网页主流程。`/api/models/health` 主通道变为 vision / reason / feynman + 可选 asr（不再要求配置 OCR 才能 `live_ready`）。
- **脚本/测试**：删除 `scripts/verify-ocr.ts` 与 `package.json` 的 `test:ocr`（网页 OCR 通道验证）；`scripts/e2e.ts` / `e2e-live.ts` / `fake-upstream.ts` / `qa-mode-switch.ts` 改为单通道口径（保留 fake-upstream 的 OCR 桩仅服务 `/v1/ocr`）。

### 新增：题目范围确认（上传后框选范围再识别）

- **接口**：`POST /api/recognize` 接受可选 `region: {x,y,w,h}`（0–1 归一化，相对按 EXIF 摆正后的整图）。缺省或覆盖 ≥98% → 整图（`region.source='full'`）；过小（<0.05）/非有限/非法 → `400 INVALID_REGION`；指定区域时新增 `apps/server/src/lib/image-crop.ts`（`normalizeRegion()` + `cropForRecognition()`：`sharp().rotate()` 摆正 → `extract()` 裁剪 → JPEG 95）送出识别副本，原图不动；`createBBoxRemapper()` 把副本 bbox 映射回整图像素坐标。识别结果新增 `region` 字段并随记录落库。
- **前端**：新增 `apps/web/src/pages/RangeConfirmView.tsx`（原图等比展示 + 半透明遮罩 + 选框：拖动移动、四角手柄缩放（Pointer Events 兼容触屏）、图上拉出新框、键盘方向键/Shift+方向键微调；「已选区域：宽 x% × 高 y%」、「整张图」重置、「确认范围并开始识别」/「重新选图」/「取消，返回重选」、图片加载失败错误态）；`useFlow.ts` 新增 `ranging` 阶段、`range` 状态与 `confirmRange()`：上传成功后停在范围确认页，确认后才调 `/api/recognize`；样本试看按整图直接识别；`retryPipeline()` 沿用已确认范围；`App.tsx` 渲染新阶段并把 `ranging` 计入忙碌态与第 0 步（流程忙碌期间仍禁止切换学习档案）；`lib/types.ts` 新增 `CropRect / RecognitionRegion` 与 `RecognizeResult.region?`；`lib/api.ts` 的 `recognize()` 支持 `region` 参数；`styles/app.css` 追加 `.range-*` 样式（含移动端通栏按钮与加大手柄）。
- **服务端类型**：`apps/server/src/types.ts` 新增 `RecognitionRegion`，`RecognizeResult.region?`；`channel_ocr / diff / meta.ocr_*` 标注为兼容历史字段。

### 修复：识别进度页阶段错位 + 多实例错位瞬时重试

- **阶段错位（扣子库 V0.9.7）**：新增 `apps/web/src/lib/recognize-stages.ts` 的 `stageStatuses(stages, { uploaded, progress, succeeded })`：阶段完成 ⇔ 进度跨过**下一阶段**门槛（18 → 72 → 82 → 95），任意进度恰好一项 `active` 且已完成项都在其前；`RecognizeView.tsx` 改用该函数并补 `data-status`，阶段清单改为「大模型识别题目与手写步骤 → 按学生逻辑分步 → 官方解答检索（后台）→ 整理确认页」，修复进度刚到 18% 就提前打勾并把「按学生逻辑分步」标成进行中的问题。
- **多实例错位重试**：新增 `apps/web/src/lib/transient.ts`（`isInstanceMiss` / `withInstanceRetry`），`api.ts` 的 `pollTask`（`tries: 8, gapMs: 600`）与 `useFlow.ts` 的识别结果读取、确认、定位、`/api/grade`（`codes: ['CONFIRM_REQUIRED']`）、批改结果读取、直接答案解析、复做/台账读回等接入有限次瞬时重试。

### 使用说明与文案（网页使用规则）

- 登录页「一道错题，四步走完」改为「① 拍照上传与范围确认（原图直传，拖动方框圈出要识别的题目区域，确认后才开始识别）→ ② 大模型识别（是否有手写也由模型判断）→ ②b 回显确认（待核对步骤须确认）→ ③④ 定位与批改」。
- `UploadView`、`ConfirmView`、`GradeView`、`ImageStage`、`SettingsPanel`（「本轮范围」）、`RecognizeView`（阶段、徽标、贴士）与 `App.tsx` 页脚文案同步为「范围确认 → 大模型识别 → 待核对」；离线预览 `scripts/preview-mock.mjs` 同步单通道数据、样本标签、模型健康角色，补充 `/api/profiles`、`/api/keys` 预览桩与 `PREVIEW_LOGGED_OUT=1` 未登录预览模式（用于验证平台学生登录提示与使用说明）。

### 文档

- 更新 `README.md`（版本徽章/当前版本、新增「V0.9.8 同步说明」、项目简介/功能表/使用说明/环境变量/测试命令/已知限制）、`CHANGELOG.md`、`AGENTS.md`（平台模型与识别通道说明）、`.env.example`（OCR 变量注记仅 `/v1/ocr`）、`docs/ocr-channel-timeout-analysis.md` 与 `docs/ocr-replacement-verification.md`（历史文档注记）。
- 版本号：根 `package.json`、`apps/server/package.json`、`apps/web/package.json` → `0.9.8`；页面标题自动变为 `错题本 · 费曼融合 V0.9.8`（`pnpm-lock.yaml` 不记录根版本，无需变更）。

### 测试与验证

- 新增 `tests/unit/ocr-single-channel-v098.test.ts`（单通道主流程/范围归一化/bbox 映射/无手写直答/`/v1/ocr` 保留/旧文案扫描）、`tests/unit/instance-retry-v098.test.ts`、`tests/unit/recognize-stages-v098.test.ts`；`pnpm run test:unit` **149/149**。
- 新增 `scripts/qa-v098-host.ts`（`pnpm run test:v098`）**46/46**：托管规则（`auth_mode=platform`、API Key/存档/联网/向量路关闭、本地账号登录 410）、健康检查无 `ocr`、上传原图直传、非法 region 400、无 region 整图单通道识别、带 region 裁剪副本+bbox 映射、单通道确认与批改、前端使用规则静态断言（不注册 SW、`PlatformRoot`、登录页不自动弹窗、使用说明已更新）。
- `pnpm run build`、`pnpm run check:secrets`、`pnpm run verify:rdfz` **16/16**；`test:modes` 5/5、`test:api:gateway` 28/28（`/v1/ocr` 外部 API 仍通过）、`test:dual` 21/21、`test:profiles` 26/26、`test:identity:host` 13/13、`test:local-auth` 19/19、`test:login:fallback` 12/12、`test:capture:copy`（`MODEL_MODE=platform`）28/28。
- 离线预览浏览器走查（puppeteer-core + Edge）**25/25**：未登录页使用说明、平台登录提示、不注册 SW、样本标签、设置「本轮范围」、上传→范围确认（未确认不发起识别）→拖动右下角手柄缩小选框→确认后请求携带 `region`→识别进度页阶段状态→回显确认；桌面与手机视口无横向溢出、无控制台/404 错误。

### 兼容性与发布

- 不删除/不改名 `RecognizeResult` 既有字段：旧记录（含 `channel_ocr / diff / meta.ocr_*`）台账、批改页、确认页照常读取；新记录 `diff` 恒为 `[]`，确认页不再出现强制冲突裁定。
- `POST /api/uploads` 不变（原图直传、样本绑定、去重）；`region` 为可选参数，不传时行为与 `0.9.5` 一致（整图识别）。不新增必填环境变量；旧 `db.json`、旧定位快照零迁移。
- **线上**：需人工在 rdfz.ai 平台用 `pnpm build` 产物重新发布课件并按公开站点走查清单复测。

## [0.9.5] - 2026-12-21

基线 `0.9.4`（`4bbdafb`）。按《错题本三站同步核对-20261221》修改指令，完成 P0「补齐 V0.7.0 未同步项」与 P1「双路检索互校 + 家长/学生多档案」；三处 `package.json` 与页面标题统一为 `0.9.5`，与 `john-BJ/-`、`cuoti-feynman-coze` 同版标记。全程逐块移植，保留 rdfz 宿主身份、课件运行时、数据存档、`/v1`、`MODEL_MODE=platform` 托管默认等专属层。

### P0 · V0.7.0 补同步（Q1-03）

- `apps/server/src/gateway/live.ts` 的 `liveFeynmanProbe` 补 `wrong_steps` 靶点、`target_step`、`probe_kind='topic'` 分支与 `relevanceRule` 相关性硬规则；删除旧的写死 `PROBE_SYSTEM`；保留 rdfz 的 `completeForRole('feynman_probe', …, { signal: reqSignal() })` 调用方式，未改 `postChat`、未动其他 `live*` 函数、未引入任何 OCR 模型方向。
- `sync/main-v0.9.0`（`8acd677`）已在 `main`；V0.7.0 的 `wrong_steps / normalizeNodes / 对照核对 / Tex 降级` 等行为不变。

### 新增：双路检索互校（rdfz 托管适配）

- `env.ts` 与 `.env.example` 新增 `DUAL_RETRIEVAL / EMBEDDING_* / VECTOR_* / DUAL_INDEX_FILE`（全部有默认值）；`isRdfzHosted || modelMode==='platform'` → `env.dual.hostedDisabled = true`，**默认关闭向量路**（`vector_state='disabled'`、不发任何出网嵌入请求、不启动索引预热）。
- 新增 `gateway/embed.ts`（OpenAI 兼容 `/embeddings`，批 ≤64、超时 15s、重试 ≤2、日志脱敏）、`locate/dual.ts`（候选稳定排序、`F_PASS/V_PASS/agree`、判定矩阵）、`locate/dual-index.ts`（`env.dataDir/index/dual-retrieval.json`、Float32 base64 条目、摘要对账、单飞锁 + 30s 冷却、写盘失败只降级）、`routes/locate.ts`（`POST /api/locate/choice` 人工裁定）。
- `locate/service.ts` 替换占位：精确命中不调用嵌入；非精确走两路互校，`dual_confirmed` 复用题库解、`needs_review` 候选 Top3 + 「双路检索未达成一致」notice、`miss`、向量不可用 `degraded_single`（`vector_score` 全 `null`）。`routes/meta.ts` 加 `features.dual_retrieval` 与 `dual_status`；`routes/ledger.ts` 追加 `locate.meta`；`types.ts` / `web/lib/types.ts` 新字段全部可选。
- 前端新增 `LocateChoiceCard.tsx`；`useFlow.ts` 增加 `locating` 阶段与候选选择/跳过；`GradeView.tsx` 展示定位方式、双路徽标/中文原因/两路分数/决策标签与降级说明；`lib/api.ts` 增加 `locateChoice`。
- 新增 `tests/unit/dual-retrieval.test.ts`（12 例）、`scripts/qa-dual-host.ts`（`pnpm run test:dual`，21 项：托管默认断言 + 判定矩阵 + 接口不 500）、`docs/dual-retrieval.md` 的 rdfz 托管差异段落。

### 新增：家长/学生多档案（rdfz 宿主适配）

- `store/db.ts` 新增 `LearnerProfileRec`、`profiles` 表（保留 `asr_utterances` 等 rdfz 表）与档案方法；新增 `profiles.ts`（名称 1–20 字、未归档不重名、上限 5、归档软删可恢复、默认不可归档）、`owner.ts`（`requireAccount(req?)` / `requireOwner(req?)`，`req` 可为空；`X-Profile-Id` 无 → 默认档案惰性补建，有 → 归属校验否则统一 404 `PROFILE_NOT_FOUND`）、`routes/profiles.ts`（GET/POST/PATCH/DELETE）。
- `app.ts` 注册 `locateRoutes` / `profileRoutes`，`index.ts` 后台 `warmDualIndex()`（托管默认直接 disabled）；`routes/auth.ts` 的 `/api/auth/me` 追加 `profiles / default_profile_id`（无数据作用域时回退空值，不改变既有形状）；业务路由迁移 `requireOwner`，`models/keys/archive` 等账号/宿主能力保持账号级；`routes/flow.ts` 保留 `await startTask(...)` 并捕获 owner。
- `routes/export.ts` 默认只导当前档案（带 `profile`），`?all=1` 导出账号全部档案（含已归档，rdfz ASR 字段只按归属过滤、不改结构）；模型/PDF 配额按 `account_id`；公共题池 `user_questions.owner_id` 写账号 id 且不按档案过滤；PDF 封面/内容指纹使用档案名。
- 前端：`lib/api.ts` 注入 `X-Profile-Id`（`request()`、上传 XHR、PDF 下载）并提供 `profiles*` / `exportAll`；`App.tsx` 在档案确定后按 `key={activeProfileId}` 渲染业务页并挂 `ProfileSwitcher` / `ProfileManager`（进行中流程禁切、切换重置并跳 `/flow`）；`SettingsPanel.tsx` 区分「当前账号」与「当前学习档案」并支持「导出当前档案 / 全部档案」；`styles/app.css` 补齐档案/候选卡片样式。
- 新增 `scripts/qa-profiles-host.ts`（`pnpm run test:profiles`，26 项：默认档案零迁移、CRUD/校验/上限、越权 404、归档恢复、导出、业务隔离）；`docs/identity-provider.md` 增「账号层与档案层（rdfz 适配）」。

### 影响范围与兼容性

- **零迁移**：旧 `db.json`（无 `profiles`）与旧定位快照（缺 `decision/channels`）正常打开；旧账号/不带 `X-Profile-Id` 的旧接口行为不变；宿主默认档案 owner = 宿主 student `user_id`。
- **红线不动**：强制确认与三重校验、七类错因、判分主逻辑、`effective_verdict` 回写、艾宾浩斯调度、题库只读、公共题池去标识化共享、`IdentityProvider` 契约、`scripts/qa-identity.ts` 原样通过；不给 `ModelRole/ALL_ROLES` 加 embedding 角色、不拖红 `live_ready`；嵌入只发题干纯文本。
- **托管差异**：只读文件系统写索引失败只降级；不新增必填 env；`apiKeysEnabled=false` 时不接受/保存密钥；`PlatformRoot.tsx`、`lib/identity.ts` 的宿主身份监听逻辑未改；未搬主库物理题库/法务页。
- **线上发布**：需人工在 rdfz.ai 平台用 `pnpm build` 产物重新发布课件 `l_za7w8upytsyq` 并按走查报告 A 站 6 条复测；本仓完成到 `pnpm build && pnpm run verify:rdfz`。

### 验证

- `pnpm typecheck`、`pnpm build`、`pnpm check:secrets` 通过；`pnpm run test:dual` 21/21、`pnpm run test:profiles` 26/26、`pnpm run test:unit`（含新增 12 例）、`pnpm run verify:rdfz` 16/16 通过。
- 既有宿主回归通过：`test:pdf` 32/32、`test:bank:host` 12/12、`test:archive` 17/17、`test:api:gateway` 28/28、`test:templates` 23/23、`test:symbols` 7/8（通过线 ≥6）、`test:similar`、`test:similar-online`、`test:identity` 6/6、`test:identity:host` 13/13、`test:local-auth` 19/19、`test:login:fallback` 12/12、`test:modes` 5/5（platform_model 用例补 `withRepository` 数据域以匹配 V0.9.5 `requireOwner`）、`test:capture:copy` 28/28（清空直连模型密钥后；默认环境存在直连配置时「模型不可用降级模板」断言前提不成立，其余 27 条通过）。
- 主库独立站脚本在 rdfz 宿主版前提不成立（V0.9.4 基线同样）：`test:wrong-steps` / `test:multi` / `test:fixes` / `test:review` / `test:full` / `test:e2e` / `test:users` / `test:errors` 依赖 JWT 登录或 `DATA_DIR` 自建服务（本仓 `index.ts` 走课件运行时、无自建登录），V0.7.0 行为由 `test:unit`（含 `answer-steps`）与宿主 QA 覆盖；`test:ui` 需浏览器与服务，本次未跑。

## [0.9.4] - 2026-12-21

同步主库 `john-BJ/-` V0.9.4 的公开站点走查修复；版本号由 `0.6.0` 统一为 `0.9.4`。不改接口字段与数据结构，旧记录兼容。

### 修改内容

- **逐步判定防误判**：`modules/steps/audit.ts`、`modules/judge.ts`、`grade/service.ts` 删除「比较符序列不同即判 `wrong/符号错误` 并跳过核验」的早退规则；新增 `lib/math-direction.ts` 的 `isReversedComparison()`，仅在「同一组对象、比较方向真的写反」时判符号错误，其余交给字符串/SymPy 等价或模型按判据核验，模型不可用时返回 `partial`；`AUDIT_PROMPT` 补充判词口径。
- **模型公式 `$` 定界符**：新增 `lib/math-delims.ts` 的 `stripMathDelims()`；`gateway/live.ts` 解析解题/直答结果时清洗 `answer`、`nodes[].formula`、`derivation[].latex`，`steps/normalize.ts` 与 `gradeConfirmed` 入库前兜底清洗；前端 `lib/mixed.ts` + `components/Tex.tsx` 渲染前剥离，兼容旧记录。
- **带手写步骤的填空题**：`modules/direct-answer.ts` 新增 `shouldDirectAnswer()`，`routes/flow.ts` 识别分流与确认校验同步调整；`/api/direct-answers` 对带步骤题目返回 400 `NOT_DIRECT_TYPE`；前端 `isDirectQuestion()` 同步。
- **次生错误**：`grade/service.ts` 新增 `collectSecondaryErrors()`，只保留首错步之后的步、兜底不再用 `i+1` 猜步号、同一步去重（优先带标签）并升序。
- **文案与告警**：确认页不再展示 OCR 版面/置位置信度技术告警（改为服务端 debug 日志）；`locate/service.ts` 与台账详情清理「接口桩 / 下一迭代 / 联调 / model_solution」；新增 `GET /api/pdf-capability`，批改页/台账详情/台账合订按钮与提示按能力显示「导出 PDF」或「导出可打印页（HTML）」，不再暴露「本机未装 Chrome/Edge」。
- **测试**：引入 `tests/unit/step-audit-v094.test.ts`（9 例）。

### 验证

- `pnpm run test:unit`：117/117；`pnpm run test:symbols`：7/8（通过线 ≥6）；`pnpm run test:pdf`（宿主）：32/32；`pnpm run test:templates`：23/23。
- server typecheck、web `tsc --noEmit`、`pnpm run build`、`pnpm run verify:rdfz`（16/16）、`pnpm run check:secrets` 全部通过；构建产物与页面标题为 `错题本 · 费曼融合 V0.9.4`。

## [0.6.0] - 2026-12-20

本版合并两部分内容：① 会前已完成并随 PR #4 合入的 rdfz 增强（本地账号、模型网关与 `/v1`、数据存档、探活修复、托管默认配置）；② 同步主库 `john-BJ/-` **V0.7.0 – V0.9.2**（`18822b5`）的业务能力与前端体验。托管环境（检测到 `RDFZ_APPLICATION_TOKEN`）的所有默认收缩与“联网能力默认关闭”策略保持不变。

### 修复：模型连接自检（平台探活）

- **探活预算**：`apps/server/src/gateway/index.ts` 的 `healthCheck()` 调用宿主 `platformCompletion` 时 `maxTokens` 由 `1` 改为 `64`。宿主模型默认开启思考，1 token 会被思考 token 耗尽导致 `content` 为空（`MODEL_EMPTY_OUTPUT`），此前会把正常可用的平台模型误报为失败。
- **并发共享探活**：未配置直连的四个主通道共享同一个探活 Promise，只发一次请求，修复并发下部分通道提前读到未完成的 `platformError` 而误报连通的问题。
- **错误分类**：`401/403`、`UNAUTHORIZED` 等未登录/无学生身份错误单独标记为 `status: "unauthenticated"` 并提示先完成学生登录；模型空内容/请求异常仍为 `failed` 并给出对应说明，不再统一吞成“宿主模型请求失败”。
- **就绪判定与前端**：`live_ready` 不再被未配置的可选 ASR 通道拖红（`unconfigured` 不阻断）；设置面板区分“未登录/连接失败/未配置”，探活说明更新为“最多 64 token 的简短消息”。
- **OCR 说明**：补充宿主多模态模型可直接读图转写题干和公式、但不返回 bbox/逐块置信度，会产生降级提示而不影响主流程。

### 新增：本地账号与身份模式

- 新增 `apps/server/src/local-auth.ts`：首次登录（`POST /api/auth/first-login`）原子占位账号并设置密码（scrypt 加盐），已存在账号走 `POST /api/auth/login`；`POST /api/auth/account/check` 检测账号状态，`POST /api/auth/logout` 递增 `token_version` 吊销旧令牌，`GET /api/auth/me` 返回身份与来源。
- 账号 2–32 位（中文/字母/数字/`_ . @ -`），密码 6–72 位；本地账号数据与账号存储隔离在 `<LOCAL_DATA_ROOT>/users/<user_id>`，兼容宿主 `sessionUser()`；`AUTH_MODE=platform` 时停用本地账号并返回 `410 HOST_IDENTITY_REQUIRED`（对齐平台接入 PR）。
- 登录页改为账号输入与首次登录/密码登录流程，设置面板新增 API 密钥管理、模型连接测试与本地数据导出。

### 新增：统一模型网关与外部 API（`/v1`）

- 将 `model-providers.ts` 重构为兼容门面，新增 `apps/server/src/modules/model-gateway/`（别名/角色/目标链注册表、OpenAI 兼容与硅基 ASR 适配器、重试、熔断、探活缓存与用量审计），支持 `MODEL_MODE=auto|direct|platform`（旧 `DIRECT_MODELS=0` 等价 `platform`）；默认/未配置直连时走宿主 `runtimeServices.chatCompletion`，可选直连也不把密钥下发客户端。
- 新增 API Key 管理：`apps/server/src/api-keys.ts` 与 `routes/keys.ts`，`GET/POST /api/keys`、`DELETE /api/keys/:key_id`；明文只在创建时返回一次，服务端只保存哈希与前缀；支持 scope（`chat`/`ocr`/`asr`/`usage:read`）、模型白名单、有效期、rpm/tpm/daily token 配额。
- 新增 OpenAI 兼容 `/v1` 路由（`/v1/models`、`/v1/chat/completions` 含 SSE 流式、`/v1/ocr`、`/v1/audio/transcriptions`、`/v1/usage`）和独立入口 `apps/server/src/api-server.ts`（`pnpm run start:api`，默认 `127.0.0.1:8788`，仅暴露密钥与 `/v1`）；使用说明、curl 示例与错误码见 `docs/api-gateway.md`。

### 新增：数据存档与 ASR 落档

- 新增 `apps/server/src/modules/archive/`（内容寻址 Blob、事件/审计追加、账号与用户快照、SHA-256 清单、归档路径校验）与 `routes/archive.ts`（`/api/archive/summary`、`/api/archive/export`、`/api/archive/claim`）；`ARCHIVE_MODE=1`、`ARCHIVE_ROOT` 默认按学校数据根或 `data/archive`。
- `asr_utterances` 新表与 `FeynmanRoundRec.audio_ref`：`POST /api/asr` 支持 `purpose`/`session_id`/`round_id`/`store=0`，响应新增 `utterance_id`、`archived`，音频与转写存档到本地与归档 Blob；`POST /api/feynman/:session_id/answer` 可携带 `utterance_id` 关联语音回合。
- `GET /api/export` 升级为 `version: 2` 并导出本人 ASR 转写记录（不含原始音频）；新增 `scripts/archive-snapshot.ts`、`scripts/archive-prune.ts`（`pnpm run archive:snapshot` / `pnpm run archive:prune -- --dry-run`）。

### 测试与验证

- 新增/扩展验收：`test:local-auth`（19）、`test:login:fallback`（12）、`test:archive`（17）、`test:api:gateway`（28）、`test:modes`（模式切换与平台探活：64 token、共享一次探活、未登录/空输出分类）；README 补充运行模式、本地账号、数据存档、`/v1` 与环境变量说明。


### 同步主库 V0.7.0 – V0.9.2（2026-12-20）

> 来源：`john-BJ/-` `main @ 18822b5`（V0.9.2）。两库历史不相交，按功能清单手工移植；rdfz 宿主身份层、模型网关架构、本地账号、存档与 `/v1` 保留未动。

#### 服务端：新增业务模块（主库独有 → 移植）

- **权威题源**：`modules/official/{index,search,extract,http,sites}.ts` —— 按优先级域名白名单检索并抽取官方答案/步骤，权威来源命中时不回落普通站点；识别期/确认期/批改期预取（`modules/answer-prefetch.ts`、`GET /api/answers/:task_id/prefetch`）。
- **联网类似题**：`modules/similar/{service,retrieve,online,websearch-lite}.ts` + `routes/similar.ts`（`GET /api/gradings/:id/similar`、`POST /api/gradings/:id/similar/refresh`）—— 题库内按知识标签检索 + 高置信不足时联网补充（答案逐字核验、白名单限定）；结果按 `similar_recommendations` 缓存。
- **学生步骤切分与逐步判分**：`modules/steps/{segment,audit,normalize}.ts`、`modules/wrong-steps.ts` —— 模型/规则逻辑分步（`segment`）、逐步三档判分 `rule / verify / compare`（`step_audit`）、错步标记 `PATCH /api/gradings/:id/wrong-steps`。
- **知识标签**：`modules/knowledge/{tagging,prefetch}.ts` —— 受控词表（`assets/bank/knowledge-tags.json`）打标，识别期后台预取（`GET /api/recognitions/:id/knowledge-tags`）。
- **选择题/填空题直接解析**：`modules/direct-answer.ts`（`POST /api/direct-answers`，不输出步骤骨架）。
- **解题自检与检索底座**：`modules/agent.ts`、`modules/websearch.ts`、`modules/feynman/{pool,relevance}.ts`（题目级追问探针池、追问相关性与质量闸门）。
- **多题识别**：`gateway/live.ts` 视觉通道解析升级为 `questions[]`（题型/选项/各题步骤/bbox），旧 `steps` 结构自动包装为单题。

#### 服务端：网关扩容（rdfz 架构内扩展）

- `modules/model-gateway/types.ts` 的 `ModelRole` 新增 `official / segment / step_audit / direct / tagging / similar_online`；`registry.ts` 中这些角色与 `reason` 共用 DeepSeek 目标链（无直连时走宿主平台模型回退）。
- `gateway/live.ts` 新增 `liveJson`（提示词 + 结构化输入 → JSON）、`liveDirectAnswer`（直答解析）、`parseVisionOutput`（多题解析）；`liveReason` 升级支持 `total_steps / stage / summary / pass_criteria / misconceptions / mutation_candidates` 与联网材料 `evidence`、修订反馈 `retryNote`；新增 `normalizeModelError`（超时/中止/网络异常中文归一化）。
- `gateway/index.ts`：`call()` 支持 6 个新角色；`gatewayMode()` 输出新角色模型；`healthCheck()` 复用 `reason` 探活结果补全新角色状态（不再因新增角色重复探活），保留 64 token / 共享探活 / `unauthenticated` 分类。

#### 服务端：存储层（快照架构兼容）

- `store/db.ts` 接口与表扩展：`GradingRec` 增加 `knowledge_points / sub_id / question_type / grading_mode / wrong_steps`；`FeynmanRoundRec` 同时支持主库 `image_id` 与 rdfz `audio_ref`；新增表 `question_solutions / user_questions / feynman_probe_pool / similar_recommendations / direct_answers`（并入 rdfz 快照表清单与主键校验）。
- 新增方法：`setWrongSteps`、`upsertQuestionSolution/getQuestionSolution`、`insertUserQuestion/findUserQuestionByStemHash/listUserQuestions/bumpUserQuestionHit`、`insertPoolProbe/listPoolProbes/listPoolProbesByTask/hasPoolProbes`、`getSimilarRec/upsertSimilarRec`、`insertDirectAnswer/getDirectAnswer`；`insertGrading / getGrading / findGradingByConfirm` 升级为主库口径。
- 保留 rdfz 增量：请求快照合并写回（`withRepository`）、`asr_utterances` 表与语音归档、本地账号用户存储。

#### 服务端：路由与服务升级（主库版本 + 回填 rdfz 钩子）

- `routes/flow.ts`：多题识别/选题、识别期预取与知识标签、优先定位阈值、直答分流、错步标记、费曼照片；上传按 rdfz 数据作用域（`getUploadDir()`）落盘；**V0.9.2 起原图直传**（移除服务端裁剪/压缩预处理，保留 EXIF 摆正与原始分辨率）。
- `routes/review.ts / ledger.ts / records.ts / feynman.ts / meta.ts`：同步主库版本；`meta.features` 新增 `official / similar_online / similar_questions: true / asr`。
- `modules/feynman/{service,probe,templates}.ts`、`grade/service.ts`、`locate/service.ts`、`gateway/mock.ts`、`types.ts`：同步主库版本；费曼同时支持 `image_id`（复做照片）与 `utterance_id`（语音转写关联，`audio_ref`）；模板槽位预算按剩余字数分配。
- `tasks.ts`：保留 rdfz 请求内 await 执行，吸收主库超时/中止错误归一化（`TIMEOUT` 中文提示）。
- **联网能力托管默认关闭**：`env.ts` 新增 `official`、`similar`、`steps`、`search`、`locateMargin/locateHighScore`、`reasonSelfCheck` 配置；`OFFICIAL_SOLUTION`、`SIMILAR_ONLINE` 未显式设置时，检测到 `RDFZ_APPLICATION_TOKEN` 即默认关闭（避免托管容器外网限制与只读问题），自托管环境默认开启。

#### 前端（整体采用主库 V0.9.2，回填 rdfz 分支）

- 新增页面/组件：`pages/MultiResultView.tsx`（多题结果）、`components/AiSolutionSteps.tsx`、`lib/mixed.ts`（`humanizeLatex` 公式降级）、`lib/solution.ts`；移除 `components/CropStep.tsx`、`pages/RecordsView.tsx`（主库已废弃）。
- 页面/组件/样式整体更新为主库 V0.9.2：批改页步骤卡与错因/直答视图、台账与详情、复习、费曼页（原题展示 + 复做过程拍照上传）、识识/确认/上传流程、`styles/{tokens,app,theme}.css`、`vite.config.ts`（标题版本号自动注入）、`index.html`。
- `lib/api.ts`：保留 rdfz 宿主身份感知的请求封装（`lessonUrl` / 身份代次中断 / 平台登录），补齐主库新接口（`prefetch / knowledgeTags / similar / refreshSimilar / directAnswer / setWrongSteps / asr`、`feynmanAnswer` 支持 `image_id`、`confirm` 支持 `stem/redo_of/sub_id/knowledge_points`、`upload` 兼容 `cropped`）。
- 回填 rdfz 专属：`PlatformRoot` 挂载与 `main.tsx` 不注册 Service Worker；`LoginView` 保持本地账号 + 平台学生身份双通道与 PR #4 的托管限制；`SettingsPanel` 合并主库布局并保留「API 密钥」区块（受 `features.api_keys` 开关控制）、`unauthenticated` 状态与 rdfz 健康检查说明；`App.tsx` 传入 `authMode / apiKeysEnabled`，不启用主库的协议门槛（`TermsGate`，由宿主负责合规）。

#### 测试与工具

- 引入主库 13 个单测文件 → `pnpm run test:unit`（适配 rdfz 架构后 108 用例全绿；`account-feynman` 去除主库账户名规则部分、`model-routing` 按 rdfz 网关目标链重写）。
- 新增脚本：`build-bank-file.mjs`、`build-tag-dict.mjs`、`check-formulas.ts`、`qa-multi.mjs`、`qa-similar.ts`、`qa-similar-online.ts`、`qa-templates.ts`、`qa-symbol-set.ts`、`qa-wrong-steps.mjs`、`shot-bank.ts`；`qa-capture-copy-host.ts` 适配 V0.9.2 原图直传响应。
- CI 新增 `test:unit`、`test:templates`、`test:symbols` 步骤；新增 `assets/bank/knowledge-tags.json`、`assets/qa-symbol-set/cases.json`。

## [0.5.8] - 2026-12-19

上游同步版：将来源仓库 `john-BJ/feynman-study-wrongnotebook-main`（`main` 分支，提交 `802864a`）全量同步至本仓库，代码树与来源仓库保持一致；本版在来源版本 `0.5.0` 基础上将版本号标记为 **V0.5.8**。

### 代码同步（来源 → 本仓库）

- **v0.5.0 体验重构（2026-12-16）**：同步「拍题录入一次确认自动识别 + 全站视觉刷新」的全部改动，详见下方 `[0.5.0]` 条目。涉及 `apps/web/src/App.tsx`、`components/CropStep.tsx`、`lib/image.ts`、`pages/{Upload,Recognize,Confirm,Grade,Login}View.tsx`、`store/useFlow.ts`、`styles/{tokens.css,theme.css}`、`components/Icons.tsx` 等前端文件。
- **宿主接入更新（2026-12-18，来源提交 `ea64855`）**：同步来源仓库的「接入 rdfz.ai 互动网页」改动——`apps/server/src/store/db.ts` 的请求快照合并写回逻辑（`withRepository` 在 SDK 短写锁内读取快照与合并落盘，业务处理、图片处理、PDF 渲染与模型调用均在锁外；主键无效/重复返回 `503 STORAGE_CORRUPT`，同一记录并发修改返回 `409 STORAGE_CONFLICT`）、`apps/server/src/index.ts` 说明调整、`AGENTS.md` 接入说明、`apps/web/src/pages/LoginView.tsx`；`rdfz-runtime/server.cjs` 与来源仓库一致。
- **以来源为准覆盖**：此前本仓库 PR #3「接入 rdfz.ai 互动网页」对 `App.tsx`、`LoginView.tsx`、`db.ts`、`AGENTS.md` 的改动被来源仓库的对应版本取代，以保证与来源仓库代码一致。
- **其他文件差异**：`LICENSE` 版权人同步为 `john-BJ`；`README.md` 同步来源仓库最新内容（新增「v0.5 体验升级」一节）。

### 新增文档与工具（随来源仓库同步）

- 文档：`docs/analysis/2026-12-16-app-analysis.md`（现状分析）、`docs/optimization/2026-12-16-capture-flow-optimization.md`（拍题录入流程优化说明）、`docs/optimization/2026-12-16-v0.5.0-changes.md`（v0.5.0 修改总结）。
- 截图：`docs/screenshots/v05-desktop-*.png`（7 张）、`docs/screenshots/v05-mobile-*.png`（5 张）。
- 脚本：`scripts/preview-mock.mjs`（`pnpm run preview:mock` 离线预览服务，Mock 全部业务接口）。

### 版本标记与文档更新（本仓库）

- 版本号 `0.5.0` → `0.5.8`：`package.json`、`apps/server/package.json`、`apps/web/package.json`。
- `README.md`：版本徽章更新为 `version-0.5.8`，「当前版本」更新为 **V0.5.8**，并新增「V0.5.8 同步说明」一节记录本次同步范围与变更摘要。
- `package.json`：清理来源仓库中重复出现的 `preview:mock` 脚本键（保留一条有效定义）。
- 本条目 `CHANGELOG.md`。

## [0.5.0] - 2026-12-16

体验重构：**拍题录入收敛为「拍 → 确认」两次决策** + 全站视觉系统刷新。仅改前端界面与交互，服务端接口、数据格式、身份与权限契约零改动。

### 拍题录入流程优化

- **一次确认，自动跑完上传与识别**：框选页主按钮改为「识别这道题」，确认后自动进入「上传 → 双通道识别 → 整理确认清单」的连续进度页并直达回显确认页；不再需要先经过识别前预览卡、再点一次「开始双通道识别」。
- **智能框选与照片质检**：选图后在本地按「边框亮度 vs 纸张亮区」自动圈出纸张范围（深色桌面/阴影场景实测准确，支持 0°/90°/180°/270° 坐标换算），并给出清晰度 / 亮度 / 对比度 / 分辨率四项体检与可读建议；阈值按白纸扫描件校准，不误报。
- **可撤销的温和增强**：偏暗、发灰的照片在裁切输出时做 0.5%–99.5% 直方图拉伸 + 轻度 gamma；高亮扫描件保持原样，避免拉出噪点。
- **框选页内「重拍 / 换一张」**：无需退回首页；手机端把「原图 → 工具栏 → 主按钮 → 质检/贴士」重排为一列，主操作始终在拇指区。
- **统一识别进度页**：扫描动画 + 四阶段清单（上传优化 / 题干公式 / 手写步骤 / 生成确认）+ 百分比 + 用时 + 轮播提示 + 取消返回；修复「上传字节发完但服务端仍在处理」时被误判为上传完成的问题。
- **失败不丢照片**：上传或识别失败回到首页展示恢复卡片（缩略图 + 原因 + 建议），一键「重新上传并识别 / 重新识别」；已上传成功时只重跑识别，不重复上传。
- **流水线代次守卫**：取消、重置、切换复做都会使旧请求结果失效，避免慢响应覆盖新状态。
- **确认页**：进页不再自动滚动（修复手机端直接跳到冲突步）；新增未裁定冲突提醒条与「去裁定」定位；候选长公式强制换行不溢出；移除常驻吸底操作条，避免遮挡内容；手机端操作条固定在底部标签栏上方。
- **其他**：批改页「接下来做什么」里的「导出 PDF」接到真实导出、移除置灰的「推荐同类题」占位按钮并改为说明。

### 视觉设计与交互

- **设计变量升级**（`tokens.css`）：重定纸/墨/赭石色阶，提高正文对比度与层次；统一圆角、阴影、缓动与焦点环。
- **新增主题层**（`styles/theme.css`）：在既有 `app.css` 之后统一重写顶栏、按钮、徽章、提示条、卡片、表单、步骤条、台账、详情、弹窗等；旧样式保留作基础，不破坏既有类名与测试选择器。
- **顶栏与导航**：桌面端胶囊标签带线性图标；**手机端改为底部四项标签栏**，顶栏只留品牌与头像，解决 390px 下顶部导航拥挤。
- **首页**：新增大标题引导区、双入口拍题卡（拍照录入 / 从相册选择）、拖拽提示、三条拍题要点；真题标记改为开关胶囊并补充隐私说明；演示样本改为 4 列紧凑卡片（手机横滑）。
- **图标**：新增零依赖线性 SVG 图标集（`components/Icons.tsx`），替换关键位置的 emoji/符号。
- **无障碍**：按钮与输入补充语义与 `aria-*`，图标按钮 44px 触控热区，焦点可见，尊重 `prefers-reduced-motion`。

### 工具与验证

- 新增 `scripts/preview-mock.mjs`（`pnpm run preview:mock`）：不依赖宿主与模型密钥的离线预览服务，托管 `apps/web/dist` 并 Mock 全部业务接口，便于 UI 走查与截图；`PREVIEW_DELAY_MS` 可模拟慢网络查看进度页。
- 验证：`pnpm --filter @cuoti/web build`（tsc + vite）、`pnpm --filter @cuoti/server typecheck`、`pnpm run test:capture:copy`（30/30 通过）；Playwright 在 1440×900 与 390×844 两档走通「选图 → 框选 → 自动识别 → 确认 → 批改 → 台账 → 复习」，无控制台错误、无横向溢出；合成桌面实拍图验证智能框选输出 53% × 66%。
- 文档：`docs/analysis/2026-12-16-app-analysis.md`（现状分析）、`docs/optimization/2026-12-16-capture-flow-optimization.md`（流程优化说明）、`docs/optimization/2026-12-16-v0.5.0-changes.md`（修改总结）。

## [0.4.5] - 2026-12-14

接入改造：让本仓可被 rdfz.ai 宿主托管，同时不改动任何业务行为。

### 修复：本地构建不可用

- `scripts/build-release.mjs` 不再调用 `pnpm deploy --prod`（Windows 上固定 0xC0000409 崩溃，风险 R3），改为只复制已安装的生产依赖：不跑 install、不重新解析版本、不改 lockfile。
  - 每个真实包独占 `node_modules/packages/pN/node_modules/<包名>` 槽位，依赖以相对链接建在同槽位，sharp 的 `@img/*` 与 libvips 仍然相邻；
  - Windows 使用 junction（不需要开发者模式或管理员权限）；
  - 手工递归复制替代 `fs.cpSync`：本机 Node 22 上，对“目标目录尚不存在”的 `cpSync` 会直接终止进程且没有 JS 异常，导致打包尾段静默失败。
- 新增 `scripts/clean-build.mjs`：构建前删除上次的 `build/server/dist/node_modules`。该目录（约 45MB、含链接）会让 `tsc-alias` 在 Windows 上以 0xC0000409 崩溃，表现为 `pnpm build` 在 server 阶段莫名失败。
- 根 `build` 脚本固定为 `clean-build → web build → server build → build-release`。

### 修复：源码态读不到宿主 SDK

- `apps/server/src/host.ts` 兼容两种布局：优先入口同目录的 `rdfz-runtime/server.cjs`（发布包），回退仓库根目录（源码与测试），缺失时给出可读错误。此前源码态任何触碰运行时（如宿主写锁）的脚本都会 `MODULE_NOT_FOUND`。

### 变更：题库随发布包分发

- `apps/server/src/env.ts` 的题库默认位置改为“打包位置优先”（`<入口目录>/assets/bank/questions.json`），否则回退仓库 `assets/bank`；`BANK_FILE` 仍可显式覆盖。发布包因此自包含，宿主不必外置题库。

### 新增：接入自检

- `scripts/verify-rdfz.mjs`（`pnpm run verify:rdfz`，15 条断言）：发布目录结构、从产物加载 sharp 与 SDK、以临时 `RDFZ_*` 环境启动应用，断言健康检查 200、缺少令牌 403、前缀外路径 404。
- 通过 `child_process` 直接传 env，避开 Git Bash 把 `/api/health` 改写成盘符路径的问题。

### 影响范围

- 只涉及构建/发布与启动路径；业务路由、接口契约、页面、数据格式、身份与权限均未改动。
- 未修改 `rdfz-runtime/server.cjs`（平台 SDK），未引入新依赖，lockfile 无变更。
- 验证：`verify:rdfz` 15/15、`test:pdf` 32、`test:capture:copy` 30、`test:bank:host` 12、`test:bank:import` 9、`test:identity` 6、`test:identity:host` 13、`qa-locate`（`bank_size 945`）、`typecheck` / `web tsc` / `check:secrets` 全绿；`pnpm build` 在 Windows 本地成功产出可托管目录。

## [0.4.4] - 2026-12-13

与独立站 `v0.4.4` 的能力同步版：**新增 PDF 归档**，实现与独立站同源同语义，其余能力保持不变。

### 新增：PDF 归档

- **服务端**：新增 `apps/server/src/modules/pdf/`
  - `math.ts`：LaTeX → **MathML**（`katex` 的 `output:'mathml'`），不依赖 KaTeX 字体文件，无头浏览器里公式不走样；katex 不可用时降级等宽原文。
  - `model.ts`：把批改记录装配成纯数据（封面信息、错因与掌握态统计、逐题步骤/骨架/推导/讲解结论/复习记录），原图缩略图压到 900px 内嵌。
  - `template.ts`：自包含 A4 HTML（内联 CSS/MathML/data URI 图片，无外部资源），只用块级元素与表格保证打印一致。
  - `render.ts`：动态 `import('puppeteer-core')` + 本机浏览器打印；找不到浏览器/超时/报错一律降级为可打印 HTML（`status=html_only`），不抛 500；`content_hash` 剔除 `generatedAt` 后计算，同内容复用同一 `pdf_id`。
- **接口**：新增 `routes/pdf.ts`，注册 `POST /api/pdf/single`、`POST /api/pdf/bundle`、`GET /api/pdf/:id`（下载）、`GET /api/pdf/:id/meta`、`POST /api/pdf/:id/retry`、`DELETE /api/pdf/:id`（软删）。下载按宿主身份重新鉴权，URL 不携带凭证；每人每小时 `PDF_QUOTA_PER_HOUR`（默认 10）次，同一学生的生成请求串行化。
- **前端**：批改页「导出本页 PDF」、台账详情「导出 PDF」、台账勾选「合订 PDF（N 题）」/未勾选时「按筛选导出 PDF」；下载走 `fetch` 取 blob（宿主身份下 `<a href>` 不带同源凭证）。设置面板与本轮范围说明同步为已开放。
- **数据作用域**：产物按学生隔离，落在 `<dataRoot>/pdf/`（新增 `getPdfDir()`）；`findPdfByHash` 同时认 `ok` 与 `html_only`，降级模式下重复点击也不反复重渲染。
- **依赖**：`katex` 正式声明进 `apps/server`（此前只在 web，pnpm 不做跨包提升，CI 干净环境会解析失败），锁文件同步 +3 行。

### 能力开关与文档

- `meta.features.pdf_archive` 由 `false` 改为 `true`。
- README：版本与功能表更新（新增 ⑦ PDF 归档行）、能力对齐表补 P4、环境变量补 `PDF_*`、测试命令补 `test:pdf`、已知限制补「PDF 依赖本机浏览器 + 降级说明」。
- `docs/identity-provider.md` 的「已对齐能力清单」补 PDF 一行。

### 测试

- 新增 `scripts/qa-pdf-host.ts`（`pnpm run test:pdf`，32 条断言）：内容模型、HTML 内容、合规（不含追问原文）、自包含、HTTP 单题导出与下载、幂等、合订与筛选、越权、软删除、降级、配额、产物按作用域落盘。
- 回归：`test:pdf` 32/32、`test:capture:copy` 30/30、`test:bank:host` 12/12、`test:bank:import` 9/9、`test:identity` 6/6、`test:identity:host` 13/13、`qa-locate`（`bank_size 945`）、`typecheck` / `web tsc` / 双端 build / `check:secrets` 全绿。

### 与独立站的差异

- **不迁移**：`websearch.ts` / `agent.ts`（宿主不出网、不持密钥，题库未命中只给模型自解）；`TermsGate`（合规由宿主负责）。
- **渲染器**：与独立站一致采用动态 import，不写进 `apps/server` 依赖；宿主环境没装浏览器时自动降级，功能可用只是少了服务端排版。
- **版本标记**：本仓独立打 `v0.4.4`，与独立站 `v0.4.4` 同号但各自建 tag，代码不同源。

## [0.4.3] - 2026-12-12

与独立站 `v0.4.3` 的能力同步版：按《A → B 能力迁移方案》完成 P2（拍摄、视觉、费曼）与 P3（导出、复制），题库（P1）已在上一版落地。

### 新增

- **拍摄框选（P2）**：`components/CropStep.tsx`；选图后先框选再上传——拖动方框、四角缩放、左/右/180° 旋转、全选；画布高度限制 58vh，手机与桌面都不遮挡按钮。`lib/image.ts` 增加 `loadOriginal` / `rotatedSize` / `cropToPrepared`（裁切 + 旋转 + 降采样 + 重算 phash 与清晰度）。上传表单新增 `cropped` 字段。
- **服务端确定性预处理（P2）**：新增 `lib/normalize.ts::normalizeForVision`——只做 EXIF 摆正 → 裁背景 → 居中补 2% 白边 → 长边 1600，**不做角度猜测**（投影法在真实照片上误判率高，摆正交给拍摄页）。上传响应回 `cropped` / `auto_trimmed` / `normalize_ms` 便于排查。
- **费曼追问预生成（P2）**：新增 `modules/feynman/probe.ts`；首次批改落库时同批生成追问写入 `feynman_probes`（`source=ai`），模型不可用或输出不合格时退回模板（`source=template`），失败不影响批改。网关新增 `feynman_probe` 角色，走宿主 `platformCompletion`。
- **数据导出（P3）**：新增 `routes/export.ts`，`GET /api/export` 只导出本人数据（批改、补做、复习、讲解），说明文案声明不含追问原文与模型密钥；设置面板增加「导出我的数据」。
- **复制错题（P3）**：`POST /api/records/:task_id/copy` 带出题干与标准解，`POST /api/copies/:copy_id/submit` 只收步骤并沿用本题标准解判题；`source=copy` 的记录不新增台账卡片、不新建复习计划，只在详情页「补做记录」里出现；复制记录再复制返回 `400 COPY_OF_COPY`。新增 `CopyView` 与 `#/copy/:id` 路由。

### 变更

- **视觉通道 JSON 加固**：`parseJsonObject` 改为「围栏剥离 → 首个 `{` 切片 → 截断括号补齐」三级尝试，宿主模型输出被 `max_tokens` 截断时不再整单失败；手写识别提示词补齐「按文字实际方向阅读」「禁止在 steps 里嵌套 steps」。
- **追问原文不下发**：费曼会话与台账详情返回的 `q_text` 一律置空，前端改为固定要求文案（「本轮要求」）；追问原文只在服务端作为评分依据与台账留痕。
- `GradingRec` 增加 `source` / `copied_from`；`ConfirmedSolution` 增加 `stem` / `redo_of` / `source`（可选，向后兼容旧数据）。
- **测试基建**：`scripts/lib/host-context.ts` 的 `inject` 在无 body 时不再声明 `content-type: application/json`（否则 Fastify 以「空 JSON body」400 拒绝）。

### 测试

- 新增 `scripts/qa-capture-copy-host.ts`（`pnpm run test:capture:copy`，30 条断言）：上传留痕与预处理、追问降级模板、导出字段、复制判题、复制记录不可再复制、跨 studentId 交叉隔离。

### 验收

`typecheck` / `web tsc` / `check:secrets` / `qa-bank-host 12` / `qa-bank-import-host 9` / `qa-identity 6` / `qa-identity-host 13` / `qa-locate`（`bank_size 945`）/ `qa-capture-copy-host 30` 全绿；`web build` 与 `server build` 通过（Windows 下不跑 `pnpm deploy`，见风险 R3）。

## [0.4.1-rdfz.1] - 2026-12-12

首个独立发布的 rdfz 集成版，由原仓库 PR #4（V0.4.1 基线）拆出，独立成仓便于按宿主需求演进。

### 重构

- **抽出身份契约 `IdentityProvider`**（`apps/server/src/identity.ts`），与独立站共用同一份接口：
  - `HostIdentityProvider`（`identity/host.ts`）：从课件上下文 `context.student` 映射 `user_id`，不按邮箱/姓名认领旧数据；
  - `requireUser()` 改为经 provider 解析，解析失败统一 `401`；无请求上下文时返回 `null` 而不是抛异常。
- `host.ts` 的宿主 SDK 改为**惰性加载**：模块被 import 不再立即读取 `rdfz-runtime/server.cjs`，测试与 CLI 可直接运行。

### 修复

- CI 类型检查失败（`apps/server/src/index.ts`）：`HTTPMethods` 联合类型不匹配、`app.inject` 返回值被解析成链式交叉类型；改为按 light-my-request 实际结构断言 `statusCode/rawPayload`。

### 测试

- 新增 `scripts/qa-identity.ts`（通用契约，6 条断言）：注册、可替换；宿主模式自动跳过 JWT 组。
- 新增 `scripts/qa-identity-host.ts`（宿主专属，13 条断言）：正常学生、访客命名空间、缺 student/dataScope/studentId、`requireUser` 401。
- 依赖邮箱登录的 9 个用例（`e2e`/`e2e-users`/`qa-fixes` 等）加入**宿主模式守卫**：检测到 `/api/auth/login` 返回 410 时打印原因并跳过，退出码 0。
- 测试默认端口统一为 `8790`，与文档一致。

## [0.4.1] - 2026-12-06

按《错题本 V4 缺陷修复需求单》修复 25 条缺陷（P0 3 条、P1 13 条、P2 9 条）。

### 判题与掌握态（P0）

- **BUG-01** 比较符归一化后严格比对（`> < ≥ ≤ ≠ =`），方向不一致直接判 `wrong`；新增“结论一致性”校验：标准答案与学生结论都投影到变量关系（`b>a>1>c` 与 `b>a>c` 视为同一结论），方向不符时不得判 `correct`。
- **BUG-02** 掌握态以 `review_states` 为唯一数据源，支持单轮会话（`rounds_planned=1`）；台账/详情/筛选复用同一 `stateOf`。
- **BUG-03** 复做串题防护改为校验「批改记录的 `confirm_id` 是否本次提交」，不一致返回 `409 CONFIRM_MISMATCH`。

### 数据一致性（P1）

- **BUG-04** 未到期返回 `409 NOT_DUE`；同一 `confirm_id` 重复提交返回上次结果，不新增 attempt、不推进 stage。
- **BUG-05** `POST /api/grade` 以 `confirm_id` 幂等，重复调用返回同一 `task_id`。
- **BUG-06** 存储写入合并：内存变更 → `setImmediate` 合并落盘；快照前备份 `db.json.bak`；失败指数退避并返回 `503 STORAGE_BUSY`；备注改追加日志（`notes.journal`）保证接口返回即耐久；任务进度仅内存更新；`DATA_DIR` 进程锁；退出前 flush。
- **BUG-07** 服务端按 `content-length` + 流式截断双重校验，超限 `413 FILE_TOO_LARGE`；前端原图 >12MB 直接提示。
- **BUG-08** 上传一律 `sharp` 解码并重编码 JPEG（长边 1800，q88）；仅接受 JPEG/PNG/WebP，SVG/HEIC `415`；回显固定 `image/jpeg` + `nosniff`。
- **BUG-09** 取消 `?token=` 通用凭证；图片改用 5 分钟 HMAC 签名地址（绑定 image_id + user），过期/篡改 `403`。
- **BUG-10** 新增 `token_version` 与 `POST /api/auth/logout`；refresh 轮换（旧 refresh 立即失效）；access 缩短至 30 分钟；生产环境缺 `JWT_SECRET` 拒绝启动。
- **BUG-11** 登录 5 次/分 + 20 次/时 + 10 次失败锁 15 分钟，超限 `429` 带 `Retry-After`；注册 3 次/时（`REGISTER_RATE_PER_HOUR` 可配），响应体对已注册/未注册完全一致。
- **BUG-12** 台账 `days` 缺省 0（不限），统计与分组基于全量，新增 `total_all/total_filtered`。
- **BUG-15** 移除真题 451 分支（`MODEL_EXAM_POLICY` 默认 `allow`），文案改为“仍会发送至第三方模型”。
- **BUG-19** `sample_id` 白名单 + 样本文件 sha256 校验；样本走原图直传，避免客户端重编码导致绑定失效。

### 列表、路由与体验（P2）

- **BUG-13** 新增台账详情页（`#/ledger/:id`）与只读批改页（`#/grade/:id`）；删除未挂载的 `RecordsView`。
- **BUG-14** 补齐 192/512/maskable 图标；SW 导航 network-first、哈希资源 cache-first、缓存名带构建版本、离线回退随 scope；更新后提示刷新。
- **BUG-16** 台账/复习/记录统一 `limit`（默认 20，≤50）+ `offset` + `has_more`，前端“加载更多”。
- **BUG-17** hash 路由（`#/flow`、`#/ledger/:id`、`#/grade/:id`、`#/review`、`#/feynman/:id`、`#/bank`）；批改完成写 URL，刷新可复原；确认页有未提交编辑时切换视图/关闭页面会二次确认。
- **BUG-18** 费曼页先查 `by-grade`，有会话直接展示结论，只有“再检验一次”才新建。
- **BUG-20** CORS 改 `CORS_ORIGINS` 白名单；补 CSP（含 `font-src data:`）、`X-Frame-Options`、`Referrer-Policy`、`nosniff`，HTTPS 下加 HSTS。
- **BUG-21** 凭据错误返回 `401 BAD_CREDENTIALS`。
- **BUG-22** 解锁失败与“确实为空”分开，失败可重试；备注保存失败保留输入并提示。
- **BUG-23** 缺失静态资源与未知非根路径返回 404；非法 `subject` 返回 `400 UNKNOWN_SUBJECT`。
- **BUG-24** 台账行内不再重复徽章；操作按钮横排换行。
- **BUG-25** 文案/版本/能力开关对齐：五通道、JSON 存储、`review_scheduling` 与 `feynman_followup` 置真。

### 测试

- 新增 `scripts/qa-fixes.ts`（37 条断言）、`qa-review.ts`（到期与幂等，自启隔离实例）、`qa-state.ts`（掌握态规则）、`qa-full-loop.ts`（8 样本 ①→⑥）、`bench-store.ts`（5000 条写入基准）。
- `e2e-users.ts` 适配注册受理态契约；`qa-ui.ts` 适配台账详情与只读批改页。

### 已知缺口

- 5000 条 / 7.7MB 下，备注接口 P95 11.9ms、20 并发 92.6ms、写盘期间事件循环最大延迟 21ms；整库快照仍在主线程（后台任务），未拆 worker。
- 502 条记录的 26 页翻页未做端到端造数验证，只验证了 `limit/offset/has_more` 语义。
- 断网下的解锁失败提示、iOS Safari / Android Chrome / 微信内真机 PWA 安装未在真机验证。

## [0.4.0] - 2026-12-05

### 变更

- 存储层由 SQLite 改为 JSON 文件：全量内存 + 临时文件原子改名；多记录写操作单批次落盘，保持原有同步接口不变。
- 移除 `better-sqlite3` 及建表 SQL，运行时依赖全部为纯 JS 或官方预编译二进制。
- 构建改为 `tsc + tsc-alias`：一次 `pnpm run build` 产出前端静态目录与独立后台包 `build/server/`，可在源码树外 `node dist/index.js` 启动。
- 包管理迁移到 pnpm workspaces；CI 改为 `pnpm install --frozen-lockfile`。
- 新增 `BASE_PATH` 部署基址，联动 Vite base、Fastify 前缀、前端 API、静态资源、manifest 与 Service Worker。
- `PORT` 默认 8790；`HOSTNAME` 作为 `HOST` 别名（仅显式可绑定地址生效）。
- 新增 `scripts/export-sqlite-to-json.mjs`，只读导出旧库，支持一次迁移。

### 校验

- `typecheck`、`build`、`check:secrets`、`test:e2e`、`test:users`、`test:errors`、`test:v4`、`test:ui` 全部通过。
- 独立后台包在 `/v4` 基址下验证：health、页面、assets、manifest、样本图均 200。

## [0.3.0] - 2026-11-29

### 新增

- F2 智能自适应：`useLayoutTier`（断点 + pointer + 触控点 + 性能分档）、`styles/breakpoints.css`（44px 触控、手机底部操作条）。
- F3 页内取景（B 通道）：`getUserMedia` 取景、canvas 抓帧、手电开关、3 分钟上限、离开页面释放视频流；仅触屏小屏显示，失败自动隐藏。
- `nginx/routes.conf`：`/` 与 `/v4/` 灰度分流、`/api` 反代。

### 未完成

- F1 跨端同步：缺少 `questions.row_version/updated_at` 变更源，且 refresh 为无状态 JWT、无法按设备吊销；需先改认证与题库模型，本轮不冒险落地。

### 校验

- `npm run build`、`npm run check:secrets` 通过。
- 375 / 1440 两档：无横向溢出；375 显示页内取景入口，1440 隐藏。

## [0.2.0] - 2026-11-29

### 新增

- ⑤ 艾宾浩斯复习：1/2/4/7/15/30 调度、做错重置、今日清单、原地复做。
- 节点级判题：`pass_criteria` 前置，`rule / verify / compare` 三档降级，记录 `judge_mode`，无判据标 `no_rubric`。
- ⑥ 费曼两轮：模板只填槽、听众视角、术语闸门、四维评分、`effective_verdict` 回写。
- ⑮ 错题台账：三态、七类错因筛选、统计条、复习/检验/详情联动。
- 语音作答：`MediaRecorder` 录音 ≤60s → ASR → 回填可编辑文本。
- SymPy 等价判定，失败降级 LLM。
- 模型五通道探活；OCR 输出适配层；空白图与退化输出拦截。
- PWA 应用外壳缓存（`/api` 不缓存）。

### 变更

- 印刷体通道由 PaddleOCR-VL-1.5 替换为 DeepSeek-OCR（首响应从 50–91s 降至 0.3–1.0s）。
- 上传增加图片内容校验，拒绝"文本改名 .png"。

### 修复

- 识别结果退化（重复 `}`）时不再进入下游，自动切换视觉兜底。
- 空白图片不再触发模型编造题干。

### 文档

- 新增 `docs/ocr-replacement-verification.md`、`CONTRIBUTING.md`、`CHANGELOG.md`。
- README 重写为仓库首页，补充截图、目录结构、使用说明与已知限制。

## [0.1.0] - 2026-11-27

### 新增

- ① 拍照上传、② 双通道识别、②b 强制确认、③ 题库定位、④ 首次批改。
- 多用户邮箱登录与数据隔离；SQLite（WAL）存储。
- 8 条标注演示样本与题库/知识脉络。
