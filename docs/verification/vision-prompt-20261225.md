# 视觉识别随图提示词优化与等待时间验证记录（V0.9.13，2026-12-25）

## 1. 问题与目标

- 反馈：rdfz 站识别时等待时间长、页面长时间无变化。
- 要求：检查项目是否已有「发送图片时向 AI 附带明确提示词」的逻辑；确认是否覆盖「识别图片中的题目并转为 LaTeX 文本、识别用户提供的题目步骤并整理为分步格式」；补齐/优化提示词并保证发图时自动附带；验证不破坏原有功能，并确认等待时间问题得到针对性处理。
- 真实样本（沿用 2026-12-24 入库夹具，均为随附真实手写照片，非示例图/合成图/工整样本）：
  - `tests/fixtures/vision/real-photo-1.jpg`（1280×1706，176,049 字节）
  - `tests/fixtures/vision/real-photo-2.jpg`（1280×1706，124,304 字节）

## 2. 现状排查（已确认结论）

| 检查项 | 结论 |
| --- | --- |
| 发图时是否已有提示词 | **已有**：`apps/server/src/gateway/live.ts` 的 `liveVision` 通过 `imageMessage()` 发送 `VISION_SYSTEM`（system）+ `VISION_USER`（user 文本块）+ 图片块；`VISION_USER` 原先只写「按此 schema 输出…」，缺少明确任务指令 |
| 网页识别是否都会走该入口 | **是**：单图、多图、复做再识别均走 `/api/recognize`（或复做入口）→ `gateway.call('vision')` → `liveVision`；`MODEL_MODE=platform` 时同一组 messages 经 `completeForRole` → `platformCompletion` 透传 |
| 是否覆盖「题目转为 LaTeX 文本」 | **部分覆盖**：原提示词只要求「题干里的公式用 LaTeX 写进 `stem_latex`」，未要求整道题（含文字与公式）转 LaTeX |
| 是否覆盖「识别学生步骤并整理为分步格式」 | **部分覆盖**：已有 `steps[]` 与每步 `text`/`latex` 字段，但提示词只要求「按行切片原样转写」，未明确「整理为分步格式」与每步公式的 LaTeX 要求 |
| 等待时间相关既有机制 | 单层重试 + 单次 60s + 总预算 120s（V0.9.9 修复，`env.visionTimeoutSec/visionMaxAttempts/visionTotalTimeoutSec`）；前端 `RecognizeView` 已有实时用时、阶段进度、轮询自动更新与 ≥45s 提示；原来 45s 提示写「复杂手写题通常需要 1–2 分钟」，与实测不符 |

## 3. 本次修改

### 3.1 随图自动附带的明确提示词（`apps/server/src/gateway/live.ts`）

`VISION_TASK_PROMPT`（优化自用户给定文案）：

> 请帮我识别图片中的题目并转换为 LaTeX 文本，识别我提供的题目步骤，并整理为分步格式。要求：题干与选项完整转写（stem_text 为纯文本、stem_latex 为整道题的 LaTeX 文本）；学生手写步骤按书写顺序逐条整理进 steps（每条含原始文字 text 与对应公式 latex），不要合并、改写或补全步骤。

- `VISION_USER = VISION_TASK_PROMPT + ' ' + 原 schema 后缀`；`imageMessage()` 把该文本块与图片块放在同一个 user message 中，`liveVision` 每次都发送（含重试与直连/平台两种模式）。
- `VISION_SYSTEM` 强化：
  - `stem_latex` 输出整道题干（含文字与公式）的完整 LaTeX 文本（中文可直接保留或放进 `\text{}`，公式用标准 LaTeX，不带 `$`/`$$`）。
  - 手写步骤识别并整理为分步格式：`steps` 按书写顺序逐条输出（`idx` 从 1 递增），一行通常一步、一行明显包含多个独立步骤时拆条；每条 `text` 为原始文字、`latex` 为该步公式（无公式给空串）。
  - 保留既有约束：保留原始写法、不纠正错误/不补全步骤、划掉内容进 `removed_marks`、不编造步骤、严格 JSON、不嵌套 `steps`。

### 3.2 等待体验（`apps/web/src/pages/RecognizeView.tsx`）

- 小贴士改为「AI 已自动附带识图要求（题目转 LaTeX、手写步骤分步）：通常十几秒，页面会自动进入下一步，无需重复点击。」
- ≥45s 兜底提示由「复杂手写题通常需要 1–2 分钟」改为「模型仍在处理这张照片（通常 10–30 秒，复杂手写可能稍久），请勿关闭页面；超时会自动提示重试并保留照片。」
- 保留实时用时、阶段进度、轮询自动更新；后端 60s/120s 预算相对前端 180s 轮询上限不变。

### 3.3 验证脚本与单测

- `scripts/qa-vision-real.ts`：新增记录 `stem_latex`、`stem_latex_chars`、`steps_latex_count`，用于核对 LaTeX 与分步覆盖。
- 新增 `tests/unit/vision-prompt-v0913.test.ts`（2 条）：
  1. 任务提示词覆盖「识别图片中的题目 / LaTeX 文本 / 题目步骤 / 分步格式」且为 `VISION_USER` 前缀，系统提示词含 `stem_latex`、`LaTeX`、`分步格式`、`latex` 约束。
  2. mock 上游抓取 `liveVision` 实际请求体：`messages[0]` 为 system；`messages[1]` 为 user 且 `content[0]` 文本以 `VISION_TASK_PROMPT` 开头并含 schema，`content[1]` 为 `data:image/jpeg;base64,AAAA` 图片块；请求次数为 1。

## 4. 真实手写图实测（优化后）

运行命令：

```bash
pnpm exec tsx scripts/qa-vision-real.ts --mode=fixed --runs=3 --out=docs/verification/vision-prompt-20261225.json
```

| 指标 | real-photo-1.jpg | real-photo-2.jpg |
| --- | --- | --- |
| 本次耗时（3 次） | 13.65s / 12.39s / 13.11s | 18.54s / 16.13s / 17.30s |
| 本次平均 / 范围 | **13.05s** / 12.39–13.65s | **17.32s** / 16.13–18.54s |
| 2026-12-24 基线平均（旧提示词） | 13.66s | 15.61s |
| 解析成功 / 首尝试成功 | 3/3 / 3/3（`attempt:0`） | 3/3 / 3/3（`attempt:0`） |
| 识别的步骤数 | 8 / 8 / 10 | 10 / 12 / 11 |
| 带 LaTeX 公式的步骤数 | 8 / 8 / 10（全部） | 10 / 12 / 11 中 10 / 11 / 10（仅纯文字定义域步骤无公式） |
| 题干 `stem_latex` 字符数 | 139 / 138 / 142 | 199 / 204 / 190 |
| 划改标记数 | 1 / 1 / 1 | 1 / 0 / 1 |

- 6 次调用共 6 次上游请求（每次日志仅一条 `gateway.complete`、`attempt:0`），**无重试、无超时**；整体 12.39–18.54s，均值 15.18s。
- 与 V0.9.9 基线对比：照片 1 略快；照片 2 因新增整题题干 LaTeX 输出增加约 1.7s，仍在十几秒级，远低于单次 60s 超时与 120s 总预算，未触发重试。
- 识别效果抽检：
  - 照片 1：3 小问题干完整；`stem_latex` 正确包含 `a\neq 1`、`\frac{5}{2}`、`x^2-5x-6>1`；8–10 步覆盖 `a^{-2}=9 \Rightarrow a=1/3`、`m+n=-\log_3 5`、`f(x^2-5x-6)>f(0)`、`(x-6)(x+1)<0`、`x\in(-\infty,-1)\cup(6,+\infty)`；每步均有 LaTeX 公式。
  - 照片 2：题干两问与 `stem_latex` 完整（`\frac{a^x}{a^x+1}`、`g(x)=f(x)-\frac{1}{2}`、`\forall x\in R` 等）；10–12 步覆盖 `a^3=8`、`f(x)`/`g(x)` 化简、奇函数验证、不等式化简与最终 `m` 范围；个别潦草行仍有识别波动（如个别指数/根号笔误），属 low 档视觉模型精度边界，未因提示词修改引入新的解析失败。
- 步骤数较旧基线略少（照片 2：10–12 vs 13–14），因模型按「独立步骤」重新归并了同一行内的推导；主要步骤未丢失，且每步 LaTeX 覆盖率显著提高。

## 5. 回归验证

| 验证项 | 命令 | 结果 |
| --- | --- | --- |
| 类型检查 | `pnpm run typecheck` | 通过 |
| 视觉提示词/预算单测 | `pnpm exec tsx --test tests/unit/vision-prompt-v0913.test.ts tests/unit/vision-effort-v099.test.ts tests/unit/vision-budget-v099.test.ts` | 11/11 通过 |
| 全量单测 | `pnpm run test:unit` | **174/174 通过** |
| 宿主验收 | `pnpm run test:v098` | **46/46 通过** |
| API 网关验收 | `pnpm run test:api:gateway` | **28/28 通过** |
| 构建 | `pnpm run build` | 见提交记录（web 打包 + server tsc + 发布目录） |
| 密钥扫描 | `pnpm run check:secrets` | 通过 |

## 6. 结论与说明

- **已确认**：现有代码原本就会随图发送 system + user 提示词，但缺少明确任务指令；本次已补充并确保每次视觉请求自动附带，覆盖「题目转 LaTeX 文本」与「手写步骤识别并整理为分步格式」，且不改变接口/数据结构/schema 字段名，原有解析与业务链路保持兼容。
- **等待时间**：本次用两张真实手写图 6/6 首次尝试成功，12.4–18.5s 返回，无重试/无超时；等待页保留实时用时、阶段进度与自动轮询，并按实测更新提示文案。提示词本身不改变模型推理机制，若上游模型服务变慢或平台模式默认思考档位过高，仍受 60s 单次 / 120s 总预算保护并返回可重试错误（不会无限等待）。
- **未验证/需平台确认**：`MODEL_MODE=platform` 时平台模型对 `reasoning_effort` 的控制不在本仓库内；需在 rdfz 平台实际部署后用真实账号确认平台模型输出耗时与字段完整性（本仓库单测仅验证 messages 组装与提示词随图发送）。
