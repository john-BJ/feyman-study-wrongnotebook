# 错题本 · 费曼融合

> 拍一张错题照片，走完「识别 → 确认 → 定位 → 诊断 → 复习 → 重讲」的完整闭环。

[![version](https://img.shields.io/badge/version-0.9.15-8a4b2a)](CHANGELOG.md)
[![license](https://img.shields.io/badge/license-MIT-2f6f4e)](LICENSE)
[![node](https://img.shields.io/badge/node-%E2%89%A520-3c6e9f)](package.json)

**当前版本：V0.9.15**（台账职责分离：「详情」=记录档案与历史批改分析，「看解析」=仅标准答案；彻底删除「自由补充」；确认页精简与批改页按钮可点击感修复）

## V0.9.15 更新说明（2026-12-25）

- **台账职责分离（本轮）**：新增独立「看解析」页 `apps/web/src/pages/SolutionView.tsx` 与路由 `#/solution/:id`，仅展示标准答案、方法、标准解题步骤与完整推导（进入即加载，不展示首错步、逐步判定、错因、置信度、标记错步等历史错题分析）；`LedgerView` / `LedgerDetailView` / `ReviewView` 的「看解析」统一改为 `onSolution` → `/solution/:id`，旧 `#/grade/:id` 仅保留给刚批改完成的结果页。`LedgerDetailView`（详情）不再展示「解题骨架 / 标准答案」，改为只读「本次批改分析（历史记录）」并保留题干、知识点、复习/费曼/补做记录与操作区。
- **彻底删除「自由补充」（本轮）**：`GradeView` 移除「自由补充」卡片、输入框、保存按钮及 `note/saving/noteError/saveNote` 逻辑；`api.ts` 删除 `saveNote`；`lib/types.ts` 删除 `student_free_note`；服务端删除 `PATCH /api/gradings/:task_id/note` 与 `getNote/upsertNote`、`NoteRec`、`notes` 表、`notes.journal` 回放，`/api/gradings/:id` 与 `/api/records/:id` 不再返回备注字段；加载旧库时清理遗留 `notes` 字段；`preview-mock.mjs`、`qa-wrong-steps.mjs`、`export-sqlite-to-json.mjs`、`bench-store.ts` 同步清理（基准改用错步标记写入）。
- **验证（本轮）**：新增 `tests/unit/ledger-solution-v0915.test.ts`（5 条）；`scripts/qa-multiupload.ts` 新增详情/看解析/三入口/批改页无自由补充渲染断言；`scripts/qa-v098-host.ts` 新增 note 接口 404 与字段移除断言；`typecheck`（server/web）、`test:unit` **185/185**、`test:v098` **49/49**、`test:api:gateway` **28/28**、`test:multiupload` **98/98**、`verify:rdfz` **16/16**、`build`（页面标题 `V0.9.15`）、`check:secrets` 通过；走查截图 `shots/v0915-ledger-detail.png`、`shots/v0915-solution-view.png`（不入库）。
- **移除确认页冗长操作说明横幅（V0.9.15 初版）**：`ConfirmView.tsx` 删除客户端操作说明横幅（左边原图/右边识别文本、详情引导、确认前不生效），保留步骤卡片、详情编辑、撤销、补录、二次确认、复做与预取提示。
- **官方题源检索未启用提示（排查，未改代码）**：托管环境（`RDFZ_APPLICATION_TOKEN`）未显式 `OFFICIAL_SOLUTION=1` 时默认关闭；或 `OFFICIAL_SOLUTION=0` / `OFFICIAL_PROVIDER=none`。属环境变量/部署配置，非代码缺陷；如需开启设 `OFFICIAL_SOLUTION=1` 并确认容器可出网访问 `cn.bing.com` 与题源站点。
- **版本**：根 / `apps/server` / `apps/web` 的 `package.json` → `0.9.15`；详单见 [CHANGELOG.md](CHANGELOG.md) `[0.9.15]`。

## V0.9.14.2 更新说明（2026-12-25）

- **修复批改页按钮发灰、亮度不足**：`apps/web/src/styles/app.css` 的 `.next-steps` 移除 `opacity: 0.62`（改为 `opacity: 1`），按钮不再被整组降透明度冲淡；次级按钮 `.next-steps .btn:not(.btn-primary):not(:disabled)` 增加清晰描边 `#b9a98b`、深色文字与轻阴影，并补充悬停强调色反馈；`.btn:disabled` 仍保持 `opacity:.5`，禁用/可点击区分明确。
- **量化效果**：主按钮「讲给同学听」恢复强调色 `rgb(153,60,29)`（文字/底色对比度约 6.63:1）；次级按钮文字对比度约 13.77:1、描边相对面板对比度约 2.05:1（旧样式因整组 0.62 透明度导致主/次按钮均发灰，描边对比度约 1.51:1）。
- **自由补充功能评估（仅建议，未改代码）**：`GradeView` 的「自由补充」仅写入个人 `notes` 表（≤500 字、仅本人可见），不参与判分/错因标签/台账统计，也未在台账详情、导出与 PDF 中复用；删除入口或改造成「结构化反思 + AI 摘要与建议错因标签（用户确认、不自动改主标签/统计）」的可行性评估见本轮交付说明。
- **验证**：新增 `tests/unit/grade-actions-style-v09142.test.ts`；`scripts/qa-multiupload.ts` 批改页新增 4 条渲染断言（按钮组 opacity、可点击按钮文字对比度、次级按钮描边对比度、主按钮强调色）；`typecheck`、`test:unit` **180/180**、`test:v098` **46/46**、`test:api:gateway` **28/28**、`test:multiupload` **81/81**、`build`（标题 `V0.9.14.2`）、`verify:rdfz`、`check:secrets` 通过。
- **版本**：根 / `apps/server` / `apps/web` 的 `package.json` → `0.9.14.2`；基线 `c82f2ca`（V0.9.15），版本号按本轮要求标记为 `0.9.14.2`；详单见 [CHANGELOG.md](CHANGELOG.md) `[0.9.14.2]`。

## V0.9.14 更新说明（2026-12-25）

- **批改并行化**：`apps/server/src/grade/service.ts` 的 `gradeConfirmed` 将两个原本串行的 AI 调用——节点级判题 `judgeNodes`（`reason` verify）与逐步审计 `auditStudentSteps`（`step_audit` verify）——改为 `Promise.allSettled` 并行发起；两者只依赖同一份 `nodes/steps/stem`，无先后依赖。各自独立 trace 数组，完成后按固定顺序（judge → audit）并回 `input.trace`，保证 `model_trace` 顺序与输出格式稳定；任一模型失败仍按原有 compare 降级路径兜底，不阻断批改。
- **标答复用（去重）**：`apps/server/src/modules/answer-prefetch.ts` 新增 `awaitModelPrefetch`；`apps/server/src/locate/service.ts` 在官方未命中时，若识别期 `startPrefetch` 已发起的模型解答仍在飞行，则等待并复用同一次 AI 请求结果，不再重复发起完整解题调用（官方命中优先路径不变；题干被人工修正时不等待旧预取，立即按新题干解题）。新增配置 `PREFETCH_MODEL_WAIT_MS`（默认 `20000`）。
- **等待反馈**：`apps/server/src/routes/flow.ts` 批改任务阶段新增「并行执行节点判题与步骤审计」（进度 35%），模型等待期间前端轮询可见阶段推进。
- **验证**：新增 `tests/unit/grade-parallel-v0914.test.ts`（4 条：并行/耗时/输出一致、连续运行格式稳定、4 路并发 + 单路失败降级、预取复用不重复解题）与 `scripts/qa-grade-parallel.ts`（`pnpm run test:grade:parallel`，20 项检查）；受控延迟对照：串行 1771ms → 并行 955ms（1.85×）、标答重复解题 2 次/5.54s → 复用 1 次/3.16s；6 路并发 12 个请求同时在飞全部一致成功；真实模型（DeepSeek-V4.1-Flash）并行冒烟 3.9s 成功（两路 3.88s/3.23s 并发）。记录见 `docs/verification/grade-parallel-20261225.md` 与同名 JSON。
- **版本**：根 / `apps/server` / `apps/web` 的 `package.json` → `0.9.14`；详单见 [CHANGELOG.md](CHANGELOG.md) `[0.9.14]`。

## V0.9.13 更新说明（2026-12-25）

- **随图提示词**：`apps/server/src/gateway/live.ts` 新增 `VISION_TASK_PROMPT`，`liveVision` 每次请求视觉模型时都把它作为 user 消息首个文本块与图片一起发送（同一 message 自动附带）。内容为优化后的明确要求：「请帮我识别图片中的题目并转换为 LaTeX 文本，识别我提供的题目步骤，并整理为分步格式」，并补充题干/选项转写、手写步骤逐条 `text` + `latex`、不合并/不改写/不补全。
- **字段级约束**：`VISION_SYSTEM` 升级为 `stem_latex` 输出整道题（含文字与公式）的完整 LaTeX 文本（不带 `$` 定界符）；手写步骤按书写顺序整理为 `steps[]` 分步格式（一行通常一步，一行多个独立步骤拆条），每步给出原始文字 `text` 与 LaTeX 公式 `latex`。
- **全链路覆盖**：单图识别、多图识别、复做再识别统一走 `/api/recognize` → `call('vision')` → `liveVision`；直连智谱与平台模型（`platformCompletion`）共用同一组 messages，均自动附带提示词。
- **等待体验**：真实手写图 6/6 首次尝试成功（12.4–18.5s，均值约 15.2s），无重试、无超时；识别等待页小贴士与 45 秒提示按实测更新（通常 10–30 秒），保留实时用时与阶段进度。
- **验证**：`tests/unit/vision-prompt-v0913.test.ts` 2 条（提示词覆盖 + 请求体断言）；真实图对照见 `docs/verification/vision-prompt-20261225.md` 与同名 JSON（6/6 成功、步骤与 LaTeX 覆盖统计）；`test:unit` 174/174、`test:v098` 46/46、`test:api:gateway` 28/28、`typecheck`、`build`、`check:secrets` 通过。
- **版本**：根 / `apps/server` / `apps/web` 的 `package.json` → `0.9.13`；详单见 [CHANGELOG.md](CHANGELOG.md) `[0.9.13]`。

## V0.9.12 更新说明（2026-12-24）

- **单图 / 多图上传**：上传页顶部新增「单图上传 / 多图上传」切换。单图模式保持原流程（拍/选 1 张 → 框选题目范围 → 大模型识别 → 确认）；多图模式一次可选 2–9 张（超限提示并拦下），整图原样识别不裁剪，支持相册多选、拖拽多张、拍照 / 页内取景逐张添加；多图进度页逐张展示「上传中 / 识别中 / 完成（识别到 N 道题）/ 失败（跳过继续）」。
- **自动判断是否多题 + 题号圆圈导航**：单图多题与多图上传统一汇总为批次题目列表，按「图片顺序 → 图内阅读顺序」连续编号；题目数 > 1 时页面顶部吸顶显示题号圆圈导航，点击圆圈平滑滚动定位到对应题号卡片并高亮当前题（已确认变绿、直答题虚线边框）。
- **逐题展示 + 逐题确认才录入**：每道题单独一张卡片展示识别结果（题号/题型/来源图/题干/选项/手写步骤或答案解析）；点「确认这道题 →」进入确认页（「第 X 题 / 共 N 题」+ 来源图）→ 批改成功后才记为「已确认 · 已录入错题本」，批改后「返回题目列表」继续处理其余题；未确认的题不产生确认/批改请求，不写入台账。选择题/填空题（无手写步骤）继续直答并标注「不写入错题本」。
- **兼容性**：单图单题解答题流程、范围确认、复做模式、台账/复习/费曼均不变；后端接口无需改动（多图由前端逐张调用既有上传/识别接口）。
- **验证**：`tsc --noEmit`（web / server）、`vite build`、`tests/unit` 162/162、`test:v098` 46/46、`test:redo` 32/32 通过；新增 `scripts/qa-multiupload.ts`（`node node_modules/tsx/dist/cli.mjs scripts/qa-multiupload.ts`）**76/76** 通过（单图多题、多图上传、题号跳转、逐题确认、未确认不录入、单题回归、移动端 390px 溢出检查）。
- **版本**：根 / `apps/server` / `apps/web` 的 `package.json` → `0.9.12`；详单见 [CHANGELOG.md](CHANGELOG.md) `[0.9.12]`。

## V0.9.11 更新说明（2026-12-24）

- **确认页快捷输入与防误触**：详情层两个输入框上方新增快捷符号条（`x²` `xⁿ` `xₙ` `√` `分数` `log` `≤` `≥` `≠` `×` `÷` `⇒` `∴` `π` +「更多符号」折叠），点按钮插入/包裹选区，公式框敲 `^` / `_` 自动补全 `^{}` / `_{}`；步骤编辑撤销栈（按钮 + `Ctrl+Z`/`⌘Z`，连续输入合并为一步）；「确认无误，进入批改」二次确认；批改中可「← 返回确认页修改」；确认页可「← 返回上一步（重拍/重选）」。
- **导出打印适配（方向二）**：无 Chrome 渲染器（rdfz 托管）时归档为可打印 HTML —— 点击导出后在**新标签**打开可打印页并自动弹出打印对话框，目标选「另存为 PDF」即可保存 PDF（点击手势里同步预开占位标签防弹窗拦截；被拦截则回退下载 HTML）。涉及 `lib/pdf.ts`、`lib/api.ts#pdfBlob`、`GradeView`、`LedgerView`、`LedgerDetailView`。
- **异常 A（空识别结果与预取文案）**：`/api/recognize` 对「无题干且无步骤」给出告警并写 `meta.no_question_detected`，空题干不再发起预取；`answer-prefetch` 空题干/官方未启用写 `skipped` + `notice`（不再误记 `miss`）；确认页按 `skipped/miss/disabled` 正确显示文案并给出空结果引导；`canConfirm` 与 `/api/solutions/confirm` 要求有内容（`EMPTY_CONFIRMATION`）；视觉提示词补充反色/黑底截图与「无题目时不编造」说明。
- **异常 B（双路降级分级）**：`dual_retrieval.reason_code` 区分 `hosted_disabled / not_configured / building / cooldown / index_error / embed_error / empty_index / empty_stem`；托管策略性关闭不再每次批改顶部弹黄条（改为「溯源与知识点」折叠区中性说明）；新增托管显式开启逃生阀 `DUAL_HOSTED_ENABLED=1`（默认 0）。
- **版本**：根 / `apps/server` / `apps/web` 的 `package.json` → `0.9.11`；详单见 [CHANGELOG.md](CHANGELOG.md) `[0.9.11]`。

> 本版新增能力：多题识别、AI 步骤切分与逐步判分、知识标签、选择题/填空题直接解析、权威题源与同类题推荐（联网项在托管环境默认关闭）、公式降级与费曼页原题/复做拍照；详见 [CHANGELOG.md](CHANGELOG.md) 的 `[0.6.0]` 条目。

> **这是 rdfz.ai 课件集成仓，同时可通过环境变量切换运行模式**：
> 默认 `AUTH_MODE=local+platform` 保留本地账号首次登录（输入账号 → 首次登录设置密码），
> 也兼容平台注入的宿主学生身份（`sessionUser`）；`AUTH_MODE=platform` 时停用本地账号与自建令牌，
> `/api/auth/{account/check,first-login,login,logout}` 返回 `410 HOST_IDENTITY_REQUIRED`。
> 独立部署版本在 `john-BJ/-` 仓库，两者共用同一份 `IdentityProvider` 契约
> （见 [docs/identity-provider.md](docs/identity-provider.md)）。

面向高中理科错题的 Web 应用。核心不是"给答案"，而是把一道错题拆成可追溯的步骤，定位**第一处偏离标准解的步骤**，再通过间隔复习与费曼式重讲验证是否真的掌握。

## V0.9.9 复做模式改造（2026-12-24）

- **问题**：从「今日复习 / 台账 / 批改页」进入复做后仍复用首次「拍题录入」页面（同一标题、样本区与提示），既不展示原题，也没说明「只需拍这次的作答过程」，学生不知道复做该从哪一步开始；范围确认、识别中、确认页也缺少复做状态反馈。
- **后端（只读）**：新增 `GET /api/gradings/:task_id/redo-context`（`routes/records.ts`）：返回原题照片地址（`/api/images/:image_id`，宿主同源鉴权）、题干（定位题干 → 确认题干 → 子题题干 → 识别题干兜底）、知识点、题型、上次卡在第几步/错因、已复做次数、复习档位与到期日；**不返回**标准解、骨架、答案与推导；不存在或非本人记录统一 `404`。
- **前端**：
  - 新增复做专用入口 `pages/RedoUploadView.tsx`：先展示「原题回顾」卡片（原题照片可点开放大、题干按公式渲染、知识点徽标、上次错步/错因与复做次数），配 4 步引导（看原题 → 在纸上重新写一遍 → 拍下这次作答并上传 → AI 再识别并判题）与只拍这次作答的拍照/相册/拖拽/页内取景入口；上传或识别失败时保留照片，提供「重新识别 / 重新上传并识别 / 重拍换一张」；原题加载失败可点「重试加载原题」，不阻塞上传。
  - `store/useFlow.ts`：`startRedo()` 自动加载 `redoContext`（带 loading/error），新增 `reloadRedoContext()` 与 `resetUpload()`（复做中重拍/换一张保留复做模式、原题上下文与复做基线，不退回普通拍题）；`reset()` 才退出复做。
  - `App.tsx`：`upload` 阶段在复做时渲染 `RedoUploadView`；步骤条切换为「看原题并作答 → AI 再识别 → 确认步骤 → 复做判题」；顶部复做横幅补充「先看原题，再拍下这次的作答过程」。
  - 全链路复做文案：`RangeConfirmView`（复做模式 · 作答范围确认 / 确认范围并重新识别，重选照片保留复做）、`RecognizeView`（AI 重新识别你的复做步骤 / 上传你的复做照片 / 取消重拍）、`ConfirmView`（复做 · 步骤确认 / 确认无误，开始复做判题 / 重拍这次作答）。
  - `styles/theme.css`：新增 `.redo-*` 样式（原题卡片、4 步引导、桌面两栏 / 移动单列、原图放大弹层）。
- **兼容性**：首次拍题、单通道视觉识别、范围确认、强制确认、艾宾浩斯与复做判题逻辑、数据结构均未改动；不新增环境变量、不新增出网请求；旧记录缺原题照片/题干时返回 `notice` 并仍可复做；rdfz 宿主/托管/存档/网关专属层保持。
- **验证**：`pnpm typecheck`、`pnpm build`（页面标题 `V0.9.9`）、`pnpm check:secrets` 通过；新增 `pnpm run test:redo`（`scripts/qa-redo-host.ts`）**32/32**（端到端造批改记录后校验 redo-context 字段、原题照片可访问、不泄露标准解、复做后 `attempt_count/last_overall` 更新、缺失与跨学生越权 404、前端静态约束）；`pnpm run verify:rdfz` **16/16**、`test:v098` 46/46、`test:unit` 159/159、`test:dual` 21/21、`test:profiles` 26/26、`test:pdf` 32/32、`test:bank:host` 26/26、`test:archive` 17/17、`test:templates` 23/23、`test:symbols` 7/8、`test:modes` 5/5、`test:api:gateway` 28/28、`test:identity:host` 13/13、`test:local-auth` 19/19、`test:login:fallback` 12/12、`test:capture:copy` 28/28、`test:similar*` 通过。
- **线上**：需人工在 rdfz.ai 平台用 `pnpm build` 产物重新发布课件后体验复做入口。

## V0.9.9 题库组合筛选（2026-12-24）

- **筛选维度**：`/api/bank/questions` 新增 `grade`（年级）、`book`（册次）、`difficulty`（难度，可多选，如 `1,3`）、`kp`（知识点，多选，重复参数或逗号分隔）；同一维度内为「任一匹配（OR）」，不同维度间为「同时满足（AND）」。保留原 `topic` 与 `limit/offset` 分页，不传新参数时结果与旧版一致。
- **派生字段与兼容**：题库文件不改；服务端按 `chapter` 派生 `grade`（当前 937 题均来自高一讲义，归「高一」）与 `book`（预备知识/第一~三章→必修一，第四/六章→必修二，第七/九章→必修三，第十一章→必修四），题目自带 `grade/book` 时以自带为准；返回题目附带这两个字段，旧卡片渲染不受影响。
- **分面 `facets`**：返回 `grades / books / difficulties / kp_groups`（知识点按当前范围章节分组并带题数）。计算某维度计数时忽略该维度自身选择、保留其他维度筛选，已选条件可继续叠加；知识点只在当前范围出现的章节下展示。`topics` 同步为条件计数（形状不变）。
- **前端 `BankView`**：保留原专题标签行与分页，新增「年级 / 册次 / 难度 / 知识点」筛选区；难度与知识点支持多选，已选知识点以可移除标签展示；知识点面板支持搜索、按章节折叠分组与多选；筛选变化自动回到第 1 页并滚动到列表顶部；显示已启用筛选数与「清空筛选」，空结果提示「没有符合当前筛选条件的题目」并提供清空入口；390px 窄屏无横向溢出。
- **验证**：`pnpm typecheck`、`pnpm build`、`pnpm check:secrets` 通过；`tests/unit/bank-filter.test.ts` 7/7、`pnpm run test:bank:host` 26/26、`pnpm run test:api:gateway` 28/28、`pnpm run test:v098` 46/46、`pnpm run verify:rdfz` 16/16；真实题库 + 构建产物浏览器走查 23/23（筛选渲染、组合筛选、结果同步、知识点多选与搜索、清空复位、空结果提示、移动端无溢出、无控制台错误与 4xx/5xx）。

## V0.9.8 同步说明（2026-12-22）

- **同步来源**：扣子 AI 库 `john-BJ/cuoti-feynman-coze` 由 `V0.9.5`（`2f8f970`）到 `V0.9.7`（`375a8da`）的 4 个提交（`84c396a` 去掉 OCR 通道 + 题目范围确认、`737cc14` 走查文案、`ebd02cd` 多实例错位重试、`375a8da` 识别进度页阶段错位修复）；只同步与网页/课件使用相关的业务改动，保留 rdfz 专属层。
- **网页识别改为单通道视觉大模型（无 OCR 通道）**：`/api/recognize` 只调用 `vision`（平台模型或直连 GLM-5.3-Flash），不再调用 OCR 模型；`channel_ocr` 保留为兼容派生字段（题干来自视觉 `stem_text`、`formulas/layout` 为空），`diff` 恒为 `[]`，`meta.ocr_conf_avg=0 / ocr_fallback=null / ocr_layout='none' / ocr_conf_source='none'`；`gatewayMode().models` 与 `/api/models/health` 不再有 `ocr` 角色；移除 `scripts/verify-ocr.ts` 与 `test:ocr`（原网页 OCR 通道验证脚本）。
- **新增「题目范围确认」**：上传原图（不裁剪、不压缩）后先进入 `RangeConfirmView`，拖动/缩放方框（或键盘方向键）圈出识别范围，点「确认范围并开始识别」后才调用 `/api/recognize`；`POST /api/recognize` 支持可选 `region: {x,y,w,h}`（0–1 归一化，相对按 EXIF 摆正后的整图），缺省/覆盖 ≥98% 视为整图；非法/过小返回 `400 INVALID_REGION`；服务端 `lib/image-crop.ts` 按区域裁出 JPEG(95) 副本送模型（原图不动），并把 bbox 映射回整图坐标；识别记录新增 `region`。前端新增 `RangeConfirmView.tsx`、`lib/recognize-stages.ts`、`lib/transient.ts`，`useFlow` 新增 `ranging` 阶段与 `confirmRange()`。
- **多实例错位瞬时重试**：`pollTask`、识别结果读取、确认、定位、批改、直接答案、台账读回等对 `404`（及 `/api/grade` 的 `CONFIRM_REQUIRED`）做有限次重试（`withInstanceRetry`）；部署仍建议单实例或共享数据卷。
- **识别进度页阶段错位修复**：`stageStatuses()` 以「进度跨过下一阶段门槛」判定完成，进度刚到 18% 时只把「大模型识别题目与手写步骤」标为进行中，不再提前打勾或把「按学生逻辑分步」标成进行中。
- **使用说明与文案**：登录页「一道错题，四步走完」、上传页提示、范围确认页、确认页、批改页闭环说明、设置面板「本轮范围」、图片图例与样本标签全部改为「范围确认 → 大模型识别 → 待核对步骤须确认」，不再出现「双通道 / 印刷体冲突 / 裁定冲突」旧措辞（历史记录仍可正常读取）。
- **rdfz 专属层保留**：`/v1/ocr` 外部 API（模型网关 `ocr` 角色、`cuoti-ocr` 别名、`modules/ocr-text.ts`、API Key `ocr` scope）继续保留且可独立调用，不参与网页识别主流程；`AUTH_MODE=platform` / `MODEL_MODE=platform` / 联网默认关闭 / API Key 关闭 / 存档关闭 / 向量路关闭等托管规则不变；`PlatformRoot`、不注册 Service Worker、平台身份监听、本地账号与多档案、模型网关与数据存档均未改动。
- **验证**：`pnpm typecheck`、`pnpm build`、`pnpm check:secrets` 通过；`pnpm run test:unit` 149/149、`pnpm run test:v098` 46/46、`pnpm run verify:rdfz` 16/16；`test:modes` 5/5、`test:api:gateway` 28/28、`test:dual` 21/21、`test:profiles` 26/26、`test:identity:host` 13/13、`test:local-auth` 19/19、`test:login:fallback` 12/12、`test:capture:copy`（`MODEL_MODE=platform`）28/28；离线预览浏览器走查 25/25（未登录使用说明、平台登录提示、不注册 SW、样本标签、设置说明、上传→框选→确认→识别→回显确认、进度阶段不提前打勾、拖动缩小选框并携带 region、手机视口无溢出）。页面标题与三处 `package.json` 版本为 `0.9.8`。
- **线上**：需在 rdfz.ai 平台用 `pnpm build` 产物重新发布课件并按走查清单复测。

## V0.9.5 同步说明（2026-12-21）

- **同步来源**：主库 `john-BJ/-` `V0.9.5`（实施说明书两项能力）+ 扣子站同源改动；本仓只做逐块移植，保留 §0.1 的 rdfz 宿主/托管/存档层。
- **P0 · V0.7.0 补同步**：`gateway/live.ts` 的 `liveFeynmanProbe` 接入 `wrong_steps` 靶点、`target_step`、`probe_kind='topic'` 分支与相关性硬规则（仍走 rdfz 的 `completeForRole('feynman_probe', …, { signal: reqSignal() })`，未改成 `postChat`）；`sync/main-v0.9.0` 已合入 `main`（`4bbdafb`）。
- **双路检索互校**：新增 `gateway/embed.ts`、`locate/dual.ts`、`locate/dual-index.ts`、`routes/locate.ts`；`locate/service.ts` 由占位替换为 F 路（题库指纹）+ V 路（题干向量）互校，`needs_review` 候选 Top3 供学生裁定 `POST /api/locate/choice`；`/api/meta` 加 `features.dual_retrieval` 与 `dual_status`；`/api/ledger/:id` 返回 `locate.meta`；前端新增 `LocateChoiceCard`、`useFlow` 的 `locating` 阶段、`GradeView` 双路展示行。**rdfz 托管默认关闭向量路**：`isRdfzHosted`/`modelMode=platform` 时 `vector_state='disabled'`、不发任何出网嵌入请求、不启动索引预热，定位显式 `degraded_single`；`DATA_DIR` 只读写索引失败只降级。配置与阈值见 [docs/dual-retrieval.md](docs/dual-retrieval.md)。
- **家长/学生多档案**：`store/db.ts` 加 `profiles` 表（保留 `asr_utterances` 等 rdfz 表）；新增 `profiles.ts`、`owner.ts`、`routes/profiles.ts`；业务路由迁移 `requireOwner(req?)`（`req` 可为空，宿主 AsyncLocalStorage）；`routes/export.ts` 默认导出当前档案、`?all=1` 导出全部档案（含 ASR 字段只按归属过滤）；模型/PDF 配额按账号累计，公共题池不按档案过滤；前端 `App.tsx` 在档案确定后按 `key={activeProfileId}` 渲染、顶栏 `ProfileSwitcher`/`ProfileManager`、`api.ts` 统一注入 `X-Profile-Id`（request/上传 XHR/PDF 下载）、`SettingsPanel` 区分账号与当前档案并支持两种导出。账号层/档案层口径见 [docs/identity-provider.md](docs/identity-provider.md)。
- **影响范围**：旧 `db.json` 与旧定位快照零迁移（旧账号惰性生成默认档案 `owner_id === account_id`）；不带 `X-Profile-Id` 的旧接口行为不变；判题主逻辑、七类错因、强制确认、艾宾浩斯、题库只读、公共题池去标识化共享、`IdentityProvider` 契约均不变；不引入/恢复任何 OCR 模型方向，不给 `ModelRole` 加 embedding 角色，不让嵌入拖红 `live_ready`。
- **验证**：`pnpm typecheck`、`pnpm build`、`pnpm check:secrets` 通过；`pnpm run test:unit`（含新增 `dual-retrieval.test.ts` 12 例）、`pnpm run test:dual` 21/21、`pnpm run test:profiles` 26/26、`pnpm run verify:rdfz` 16/16，以及 `test:pdf` 32/32、`test:bank:host` 26/26、`test:archive` 17/17、`test:api:gateway` 28/28、`test:identity*` / `test:local-auth` / `test:login:fallback` / `test:modes` 全通过；主库独立站回归脚本依赖 JWT/自建服务，宿主版前提不成立（详见 CHANGELOG）；页面标题与三处 `package.json` 版本为 `0.9.5`。
- **线上**：课件需在 rdfz.ai 平台用 `pnpm build` 产物重新发布 `l_za7w8upytsyq`（AI 无法操作平台发布），发布后按《公开站点走查报告与修复任务清单-20261221》A 站 6 条复测。

## V0.9.4 同步说明（2026-12-21）

- **同步来源**：主库 `john-BJ/-` `V0.9.4`（公开站点走查修复）。
- **同步内容**：
  - 逐步判定防误判（`lib/math-direction.ts`、`steps/audit.ts`、`modules/judge.ts`、`grade/service.ts`）：只有同一组对象方向真的写反才判「符号错误」，其余交给等价/模型核验；`AUDIT_PROMPT` 明确漏解/推理链断裂/概念误用的判词口径。
  - 模型公式定界符清洗（`lib/math-delims.ts`、`gateway/live.ts`、`steps/normalize.ts`、`grade/service.ts`、前端 `lib/mixed.ts` / `components/Tex.tsx`）：`$…$` / `$$…$$` / `\(…\)` / `\[…\]` 在入库与渲染前剥离，兼容旧记录。
  - 带手写步骤的选择/填空题不再直接出答案（`modules/direct-answer.ts`、`routes/flow.ts`、`store/useFlow.ts`、`pages/MultiResultView.tsx`），改走回显确认 → 逐步判分 → 错因/费曼。
  - 次生错误去重、按步号升序并排除首错步（`collectSecondaryErrors`）；OCR 版面/置信度技术告警改为服务端 debug 日志；清理用户界面「接口桩 / 下一迭代 / 联调 / model_solution / 本机未装 Chrome/Edge」等文案；新增 `GET /api/pdf-capability`，导出按钮、提示与下载文件类型保持一致。
  - 保留 rdfz 宿主适配（`getUploadDir`、`await startTask`、宿主身份注入、模型网关、`/v1`、托管环境联网默认关闭等），不改接口字段与数据结构。
- **验证**：`pnpm run test:unit` 117/117；`pnpm run test:symbols` 7/8（通过线 ≥6）；`pnpm run test:pdf`（宿主）32/32；`pnpm run test:templates` 23/23；server typecheck、web `tsc --noEmit`、`pnpm run build`、`pnpm run verify:rdfz`（16/16）、`check:secrets` 通过；页面标题显示 `V0.9.4`。
- **版本说明**：本仓版本号由 `0.6.0` 统一到 `0.9.4`，与主库及扣子站保持同一版本标记。

## V0.6.0 同步说明（2026-12-20）

- **同步来源**：主库 `john-BJ/-` `main @ 18822b5`（V0.9.2，含 V0.7.0–V0.9.2 五轮迭代）。
- **同步内容**：
  - 服务端新增 `modules/official`（权威题源）、`modules/similar`（联网/题库类似题 + `routes/similar.ts`）、`modules/steps`（逻辑分步与三档逐步判分）、`modules/knowledge`（知识标签）、`modules/direct-answer.ts`（选择题/填空直答）、`modules/agent.ts`、`modules/websearch.ts`、`modules/feynman/{pool,relevance}.ts`；`gateway` 角色扩至 12 个（新增角色与 `reason` 共用 DeepSeek 目标链，无直连时回退宿主平台模型）；`store/db.ts` 新增 5 张表与方法并保持 rdfz 请求快照合并写回；`flow / review / ledger / records / feynman / meta / grade / locate` 路由与服务同步主库版本。
  - 前端整体采用主库 V0.9.2（多题结果页、AI 步骤、公式降级、费曼原题与复做拍照、原图直传），**保留 rdfz 平台外壳**（`PlatformRoot`、不注册 Service Worker、登录页本地账号 + 平台学生身份双通道、设置面板 API 密钥区块与 `unauthenticated` 状态）；不启用主库的协议勾选门槛（由宿主负责）。
  - 测试与工具：引入主库 13 个单测文件（`pnpm run test:unit`，108 用例）、`qa-similar* / qa-templates / qa-symbol-set / qa-multi / qa-wrong-steps` 等脚本；CI 增加 `test:unit / test:templates / test:symbols`。
- **托管环境约束（保持不变并扩展）**：检测到 `RDFZ_APPLICATION_TOKEN` 时，除原有的 `modelMode=platform`、`authMode=platform`、`archiveMode=false`、`apiKeysEnabled=false` 外，新增联网能力 `OFFICIAL_SOLUTION` 与 `SIMILAR_ONLINE` **默认关闭**（不发起外网请求，功能自动降级），如需开启请在环境变量显式置 `1`。自托管（无该令牌）默认开启。
- **保留的 rdfz 专属能力**：宿主身份注入、模型网关（熔断/重试/探活缓存/用量审计）、本地账号、数据存档与 ASR 落档、`/v1` 外部 API 与 API Key、健康探活修复（64 token / 共享探活 / 未登录分类）。

## V0.5.8 同步说明（2026-12-19）

- **同步来源**：`john-BJ/feynman-study-wrongnotebook-main` 仓库 `main` 分支（提交 `802864a`），本仓库代码树与该仓库保持一致。
- **同步内容**：v0.5.0 体验重构（拍题录入一次确认自动识别、智能框选与照片质检、统一识别进度页、全站视觉刷新）与 2026-12-18 宿主接入更新（`store/db.ts` 请求快照合并写回、`AGENTS.md` 接入说明、`LoginView.tsx` 等）。
- **新增文件**：`apps/web/src/components/Icons.tsx`、`apps/web/src/styles/theme.css`、`scripts/preview-mock.mjs`、`docs/analysis/` 与 `docs/optimization/` 下 3 篇文档、`docs/screenshots/v05-*.png` 12 张截图。
- **版本标记**：`package.json`、`apps/server/package.json`、`apps/web/package.json` 由 `0.5.0` 更新为 `0.5.8`；同时清理了根 `package.json` 中重复的 `preview:mock` 脚本键。
- 完整变更清单见 [CHANGELOG.md](CHANGELOG.md) 的 `[0.5.8]` 条目。

## v0.5 体验升级（2026-12-16）

- **拍题录入**：选图 → 自动智能框选 + 照片质检 → 点「识别这道题」→ 自动上传并识别 → 回显确认。取消识别前的二次点击与中间预览卡；失败保留照片，一键重试。
- **视觉刷新**：暖纸墨色设计变量重定、统一圆角/阴影/焦点态；桌面胶囊导航 + 手机底部标签栏；首页改为「拍照录入 / 从相册选择」双入口拍题卡与紧凑样本区。
- **文档**：[现状分析](docs/analysis/2026-12-16-app-analysis.md) · [拍题录入流程优化说明](docs/optimization/2026-12-16-capture-flow-optimization.md) · [v0.5.0 修改总结](docs/optimization/2026-12-16-v0.5.0-changes.md)
- **离线预览**：`pnpm --filter @cuoti/web build && pnpm run preview:mock` → <http://127.0.0.1:8790>（无需宿主与模型密钥；`PREVIEW_DELAY_MS=3000` 可观察识别进度页）。

## 项目简介

传统错题本的问题在于"抄了不看、看了不懂、懂了不牢"。本项目把一次错题处理拆成四个阶段：

1. **拍照上传与范围确认**：原图直传（不裁剪、不压缩）并去重入库；上传后在「题目范围确认」页框选要识别的题目区域（框外内容不送模型）。
2. **大模型单通道识别**：一个视觉大模型同时判定题目数量与切分、题干/选项/公式、手写步骤与涂改（没有手写就返回空步骤）；不再有 OCR 通道。
3. **强制确认**：识别结果必须经学生逐条确认才进入下游，服务端不存在"置信度高就跳过"的分支。
4. **定位与诊断**：在题库中定位题目与知识点；命中则给出标准解与首错步，未命中则显式标注"模型独立解答"。

在此之上补齐了 **⑤ 艾宾浩斯复习**、**⑥ 费曼两轮重讲**、**⑮ 错题台账**，形成可回访的学习闭环。

## 使用场景

| 场景 | 用法 |
|---|---|
| 日常错题整理 | 手机拍一张错题，完成识别与确认，自动进入复习队列 |
| 考前复盘 | 台账按错因/掌握态筛选，优先处理「待加强」与逾期题 |
| 口头检验 | 在批改页点「讲给同学听」，用两轮费曼重讲验证是否真懂 |
| 错因统计 | 按七类错因查看分布，定位高频失误类型（如公式误用、跳步） |
| 私有化部署 | 构建独立后台包，放到校内服务器/子目录，模型密钥只留在服务端 |

适合高中理科（当前题库聚焦数学的指数/对数）单题深度处理；不适合整卷扫描、题库管理后台等批量场景。

## 设计约束

- **不确定即标注**：低置信、未检索到、无法判定都是合法输出；证据不足时给依据、不下结论。
- **不编造**：无判据的节点标 `no_rubric`；题库未命中时标 `provenance`，不伪装成官方解析。
- **错因单一**：主标签固定七选一（概念误用 / 条件遗漏 / 公式误用 / 符号错误 / 跳步 / 计算失误 / 审题偏差）；不提供自由文本备注，避免自由文本流入统计。
- **公式保真**：统一输出 LaTeX，交 KaTeX 渲染；坏公式降级为源码 + 提示，不使页面崩溃。
- **密钥只存服务端**：默认/未配置直连时经 BFF 调用宿主 `runtimeServices.chatCompletion`（免填 Key）；可选的直连模型与 API Key 也只从服务端环境变量/哈希存储读取，前端不直连模型，统一经网关调用。

## 功能

| 阶段 | 能力 | 说明 |
|---|---|---|
| ① 拍照 | 相册/相机/页内取景上传、拖拽；**单图 / 多图上传** | 单张 ≤12MB；V0.9.2 起**原图直传**（不再前端框选裁剪/压缩，服务端按 EXIF 摆正并保留原始分辨率）；V0.9.12 起可切换「多图上传」一次选 2–9 张整图逐张识别 |
| ①b 范围确认 | 上传后框选题目识别区域 | 拖动/缩放方框或键盘方向键调整；框外其他题目/草稿不送模型；`POST /api/recognize` 携带归一化 `region`（缺省=整图），服务端裁剪副本送模型、原图不动；非法/过小区域 `400 INVALID_REGION`（多图上传为整图识别，不框选） |
| ①c 多题结果 | 题号圆圈导航 + 逐题确认 | V0.9.12：单图多题与多图上传按「图片顺序 → 图内阅读顺序」统一编号；题目 >1 时顶部吸顶题号圆圈，点击跳转定位并高亮当前题；每题独立卡片展示识别结果，点「确认这道题」→ 确认页（第 X 题 / 共 N 题）→ 批改成功后才录入错题本，未确认不写入台账；直答题只给答案解析并标注「不写入错题本」 |
| 页内取景（B） | 触屏小屏可选通道 | `getUserMedia` + canvas 抓帧；能力不可用则隐藏；离开页面释放视频流 |
| 设备适配 | 一套代码三档布局 | 断点 768/1024 + pointer + 触控点；手机底部操作条、44px 触控目标 |
| ② 识别 | 视觉大模型单通道 + **多题识别** | 单个视觉大模型一次识别题干/选项/公式/手写步骤与涂改，并支持一图多题切分（题型/选项/各题步骤）；**无 OCR 模型/OCR 通道**；输出做围栏剥离与截断修复；旧记录 `channel_ocr/diff` 兼容读取 |
| ②b 确认 | 强制回显确认 | 服务端三重校验（`CONFIRM_REQUIRED` / `CONFLICT_UNRESOLVED` / `STALE_CONFIRM`）；单通道新记录无强制冲突，低置信/不可辨认步骤标记为待核对，须确认才生效 |
| ③ 定位 | 题库检索 + 未命中自解 | 命中给知识点与标准解；未命中标注"模型独立解答"并可继续 |
| ④ 批改 | 答案 / 方法 / 3–7 步骨架 / 首错步 / 主标签 | 完整推导默认收起，确认后解锁；同批生成费曼追问（AI 优先、模板兜底，原文不下发）；**AI 步骤逻辑分步 + 逐步判分（rule/verify/compare 三档）+ 错步标记**；选择题/填空题走**直接解析**（不输出步骤）；**知识标签**（受控词表）与**权威题源**官方解答预取（托管环境默认关闭联网）；批改页**同类题推荐**（题库 + 联网补充，联网项托管默认关闭） |
| ⑤ 复习 | 艾宾浩斯 1/2/4/7/15/30 | 做错重置；复做进入先展示原题（照片/题干/知识点/上次错步，标准解隐藏），只要求拍这次的作答 → 范围确认 → AI 重识别 → 核对确认；节点级 `rule / verify / compare` 三档判题 |
| ⑥ 费曼 | 固定 2 轮：讲解 → 同点重讲 | 页内新增**原题展示**与**复做过程拍照上传**（照片仅存档对照，不参与评分）；追问优先取首次批改定向探针并支持题目级探针池与错步靶点；模板只填槽、术语闸门、四维评分；仅第 2 轮 `effective_verdict` 回写掌握态 |
| 题库 | 数据文件 + 导入/回滚 | `BANK_FILE` 存放（当前 937 题），预检/提交/回滚全程可审计；`/api/admin/bank/*` 用 `ADMIN_TOKEN` 鉴权；`/api/bank/questions` 支持年级/册次/难度/知识点组合筛选与 `facets` 分面（V0.9.9） |
| 复制错题 | 同题新作答 | 题干带出、只补步骤、沿用本题标准解；不新增台账卡片与复习计划 |
| 数据导出 | 带走自己的记录 | `GET /api/export`，只导本人数据；图片仍按宿主身份鉴权，导出不含追问原文与密钥 |
| ⑦ PDF 归档 | 单题导出 / 勾选合订 | 服务端渲染 A4 归档：封面 + 错因与掌握态统计 + 逐题（原图缩略、学生步骤、首错步高亮、标准骨架、完整推导、答案、判定依据、讲解结论、复习记录）+ 免责声明；公式转 MathML，不依赖 KaTeX 字体；同内容按 `content_hash` 复用，不重复渲染；无渲染器时降级为可打印 HTML |
| ⑮ 台账 | 三态 + 七类错因筛选 | 已掌握 / 待加强 / 未判定；支持复习、检验、详情联动、补做记录 |
| 语音 | 录音转写 | `MediaRecorder` ≤60s → ASR → 回填可编辑文本 |
| 身份 | 宿主注入 / 本地账号（`AUTH_MODE`） | `local+platform` 默认保留本地账号；`platform` 仅认宿主学生身份；数据按 `owner_id` 与数据作用域隔离 |
| PWA | 应用外壳缓存 | Service Worker 只缓存静态外壳，`/api` 一律绕过 |

**尚未实现**：⑭ 整卷批量导入、F1 跨端同步（协议依赖 `questions` 表与可吊销 refresh，见「已知限制」）。

## 与独立站的能力对齐（P0–P3）

按《A → B 能力迁移方案》分四批移植，每批一个独立 commit，可单独 `git revert`。

| 批次 | 内容 | 状态 |
|---|---|---|
| P0 | `buildApp()` 与启动解耦；`scripts/lib/host-context.ts`（`asStudent` 造宿主上下文 + 数据作用域） | ✅ 已完成 |
| P1 | 题库数据化（`BANK_FILE`）、批量导入/回滚、`/api/admin/bank/*`、937 题入库 | ✅ 已完成 |
| P2 | 拍摄框选（`CropStep` + `cropToPrepared`）、服务端 `normalizeForVision`、视觉 JSON 加固、费曼追问预生成 | ✅ 已完成 |
| P3 | 数据导出（`/api/export`）、复制错题（`/api/records/:id/copy` + `/api/copies/:id/submit`） | ✅ 已完成 |
| P4 | PDF 归档：`modules/pdf/{math,model,template,render}` + `routes/pdf.ts`；批改页 / 台账详情 / 台账合订三处入口 | ✅ 已完成（v0.4.4） |
| P5 | 主库 V0.7–V0.9.2 同步：权威题源、联网类似题、步骤切分与逐步判分、知识标签、直答、多题识别、公式降级、费曼页改造、原图直传（联网项托管默认关闭） | ✅ 已完成（v0.6.0） |

**明确不迁移**（与宿主身份模型冲突）：

| 能力 | 原因 |
|---|---|
| 图片 HMAC 签名 | 宿主每请求鉴权，签名链接会变成可绕过的身份凭证；本仓库 `signImagePath` 保持返回 `/api/images/:id` |
| 自建模型网关/密钥 | **默认不启用**：模型选择、超时、重试默认由宿主 `platformCompletion()` 决定，本仓库不持有任何模型密钥；仅在自托管且显式配置 `DIRECT_MODELS`/`MODEL_MODE` 与服务端密钥时启用可选直连网关（`/v1` 独立入口亦仅在直连配置下可用） |
| 未命中联网取证 / 自解自检 | 已随主库同步能力，但**托管环境默认关闭**（`OFFICIAL_SOLUTION` / `SIMILAR_ONLINE` 未显式开启时不发起外网请求）；自托管可按需开启 |
| 用户协议勾选 | 账号与合规由宿主负责，本仓库只保留 `docs/legal/terms-v1.md` 备查 |

> 双仓同步约定：每批迁移后更新本表与 [docs/identity-provider.md](docs/identity-provider.md) 的「已对齐能力」清单，避免业务漂移。

## v0.4 平台接入改造

| 项 | 变化 |
|---|---|
| 存储 | JSON 文件（`data/db.json`）：全量内存 + 追加日志 + 临时文件原子改名；判题回写、复习重置等多记录操作单批次落盘 |
| 依赖 | 移除 `better-sqlite3` 原生模块；运行时依赖全部为纯 JS 或官方预编译（sharp） |
| 构建 | `pnpm run build` 一次产出前端静态目录与独立后台包 `build/server/`；后台由 tsc 编译，源码树外 `node` 可启动 |
| 包管理 | npm workspaces → pnpm workspaces；CI 使用 `pnpm install --frozen-lockfile` |
| 配置 | `PORT` 默认 8790；`HOSTNAME` 作为 `HOST` 别名（仅可绑定地址生效）；`BASE_PATH` 联动页面、API、静态资源与 PWA |
| 迁移 | `scripts/export-sqlite-to-json.mjs` 只读导出旧库，原 `app.db` 保留 |

## v0.3 迭代内容（F2 / F3）

| 项 | 状态 | 落地 |
|---|---|---|
| F2 智能自适应 | 已实现 | `features/responsive/useLayoutTier.ts` + `styles/breakpoints.css`；断点/pointer/触控点判定，手机底部操作条、44px 触控目标 |
| F3 页内取景（B 通道） | 已实现（单张） | `features/capture/CameraCapture.tsx`；仅触屏小屏显示，能力不可用自动隐藏，卸载/切后台释放视频流，3 分钟上限 |
| F1 跨端同步 | 未实现 | 依赖 `questions` 表与可吊销 refresh；本轮不修改认证模型，避免半套同步破坏判题快照 |

F3 的多页连续拍摄需要 ⑭ 批量导入承载；在 ⑭ 落地前，取景队列只使用所选一张，其余不落库。

## 界面

| 确认页（桌面） | 批改页（桌面） |
|---|---|
| ![确认页](docs/screenshots/confirm-desktop.png) | ![批改页](docs/screenshots/grade-desktop.png) |

| 台账（桌面） | 费曼重讲（桌面） |
|---|---|
| ![台账](docs/screenshots/ledger-desktop.png) | ![费曼](docs/screenshots/feynman-desktop.png) |

<p align="center">
  <img src="docs/screenshots/confirm-mobile.png" width="260" alt="确认页移动端" />
  <img src="docs/screenshots/ledger-mobile.png" width="260" alt="台账移动端" />
</p>

## 技术栈

| 层 | 选型 |
|---|---|
| 前端 | React 18 + Vite 5 + TypeScript，KaTeX 渲染公式 |
| 后端 | Fastify 4（BFF + 静态托管），TypeScript |
| 存储 | JSON 文件（全量内存 + 临时文件原子改名），图片落本地目录 |
| 模型 | 硅基流动（仅 DeepSeek-V4.1-Flash / XingChenASR-V3.2-Ultra，`/v1/ocr` 外部 API 走 DeepSeek-V4.1-Flash，兜底智谱 GLM）+ 智谱（仅官方平台 GLM-5.3-Flash，网页题目识别单通道；禁止经硅基流动调用 GLM / OCR / 向量模型） |
| 判题 | SymPy 符号等价判定（可选依赖），失败降级 LLM |
| 测试 | tsx 脚本 + puppeteer-core（复用系统 Edge/Chrome） |

## 快速开始

**环境要求**：Node.js ≥ 20；可选 Python 3 + SymPy（用于答案等价判定）。

```bash
git clone git@github.com:john-BJ/-.git cuoti-feynman
cd cuoti-feynman
pnpm install --frozen-lockfile                 # 严格按锁文件安装
cp .env.example .env   # 不填密钥则自动进入演示模式
pnpm run dev            # 前端 5173 + BFF 8790
```

打开 <http://localhost:5173>，使用演示账号：

```
demo@cuoti.local / demo1234
```

生产模式（单进程同时托管 API 与前端）：

```bash
pnpm run build
pnpm start              # http://127.0.0.1:8790
```

### 独立后台包

一次 `pnpm run build` 产出：

- `apps/web/dist`：前端静态产物
- `build/server/`：独立后台（`dist/` + 运行时 `package.json` + `public/`，含样本与全部静态资源）

```bash
cd build/server
pnpm install --prod
node dist/index.js        # 只读运行时依赖，不依赖源码树
```

子目录部署：构建与启动使用同一个 `BASE_PATH`，Nginx 参考 `nginx/routes.conf`。

```bash
# Linux / macOS
BASE_PATH=/v4 pnpm run build && BASE_PATH=/v4 pnpm start

# Windows PowerShell
$env:BASE_PATH='v4'; pnpm run build; pnpm start

# Git Bash 不要写前导斜杠（会被转成 Windows 路径）
BASE_PATH=v4 pnpm run build && BASE_PATH=v4 pnpm start
```

### SQLite → JSON 导出（一次性）

```bash
node scripts/export-sqlite-to-json.mjs --db data/app.db --out data/db.json
```

只读源库，不改动 `app.db`；已存在目标需加 `--force`。工具不随独立包发布。

### 接入真实模型

- **宿主平台模型（默认，免填 Key）**：未配置直连密钥时，模型调用统一经宿主 `runtimeServices.chatCompletion`（平台默认 DeepSeek-V4.1-Flash，支持文本与传图）；页面先完成学生登录（或宿主注入身份）后再点「设置 → 模型连接 → 测试连接」，未登录会显示“未登录”而不是误报模型失败。探活发送一次简短 `ping`（最多 64 token），不包含题目内容。
- **可选直连模型**：仅在自托管或平台拒绝外网、且你拥有密钥时，才在服务端 `.env` 配置 `ZHIPU_KEY_GLM`（网页识别视觉单通道）与 `SILICONFLOW_KEY_DEEPSEEK`（文本/推理；ASR 另需 `SILICONFLOW_KEY_ASR`；`/v1/ocr` 外部 API 走 `MODEL_DEEPSEEK`（兜底智谱 GLM），不再需要 `SILICONFLOW_KEY_OCR`，该旧变量已移除、不要再配置），并设置 `MODEL_MODE=auto` 或 `direct`；密钥永不下发浏览器或客户端。
- 重启服务后在「设置 → 模型连接」点一次测试，确认各通道状态；`MODEL_MODE=auto` 下直连失败/未配置时在课件上下文回退宿主平台模型，`platform` 只走宿主模型。
- 未配置任何模型且无宿主上下文时，上传演示样本仅走本地/Mock 演示链路；真实图片会明确提示模型未配置。

### SymPy（可选）

```bash
python -m pip install sympy antlr4-python3-runtime==4.11
```

未安装时等价判定自动降级为 LLM，不影响主流程。

## 使用说明

1. **上传与范围确认**：点「拍照」或拖入图片，上传后进入「题目范围确认」页，拖动方框/四角圆点（或键盘方向键）圈出要识别的题目范围，点「确认范围并开始识别」；可勾选"本题来自真题/考试原卷"，勾选后仅作为来源标记，图片与文本仍会发送至第三方模型处理。
2. **识别与确认**：等待大模型单通道识别完成（大模型识别题目与手写步骤 → 按学生逻辑分步 → 官方解答检索 → 整理确认页），逐条核对题干与手写步骤；低置信/不可辨认步骤须确认后才能进入下一步。
3. **定位与批改**：确认后自动检索题库；查看首错步、错因标签与完整推导。
4. **复习**：批改完成即进入艾宾浩斯队列（次日首次复习）；在「今日复习」、台账或批改页点「复做」进入复做模式：先展示原题（照片、题干、知识点、上次错步，标准解隐藏），对照原题在纸上重做后只拍这次的作答过程上传 → 范围确认 → AI 重识别 → 逐条确认 → 按节点判题；失败保留照片可一键重试。
5. **费曼**：在批改页点「讲给同学听」，两轮后给出掌握判定并回写台账。
6. **台账**：按错因、掌握态筛选，查看统计与单题详情。

## 目录结构

> 仓库没有独立旧站：`apps/web` 即当前主应用。迭代说明 §3.1 的 `/v4/` 入口以 `nginx/routes.conf` 的路径前缀 + `src/features/` 分层落地，不复制旧组件（避免双维护）。

```text
.
├── apps/
│   ├── server/                 # Fastify BFF
│   │   ├── public/samples/     # 8 张演示样本（标注真值）
│   │   └── src/
│   │       ├── bank/           # 题库、知识脉络、样本定义
│   │       ├── gateway/        # 模型网关（mock / live、重试、脱敏、探活）
│   │       ├── grade/          # 批改与步骤对齐
│   │       ├── locate/         # 题目定位与未命中自解
│   │       ├── merge/          # 双通道互校（历史记录兼容保留）
│   │       ├── modules/        # 等价判定、判题、费曼、OCR 适配（仅 /v1/ocr 外部 API）
│   │       ├── routes/         # auth / flow / records / review / feynman / ledger / asr / models / meta
│   │       └── store/          # JSON 存储访问层（保持原同步接口）
│   └── web/                    # React SPA
│       ├── public/             # favicon、manifest、Service Worker
│       └── src/
│           ├── components/     # 图像框选、步骤卡、设置面板等
│           ├── features/       # 本轮迭代：capture（页内取景）/ responsive（布局分档）
│           ├── pages/          # 登录 / 上传 / 识别 / 确认 / 批改 / 台账 / 复习 / 费曼
│           ├── store/          # 流程状态机
│           └── styles/         # 设计变量、页面样式、断点规范
├── build/server/               # 构建产物（gitignore）：独立后台包
├── docs/                       # 设计与验证文档 + 截图
├── nginx/routes.conf           # / 与 /v4/ 灰度分流、/api 反代
├── scripts/                    # 样本生成、端到端与 UI 走查、数据导出等
├── .env.example
├── .github/workflows/ci.yml
├── CHANGELOG.md
├── CONTRIBUTING.md
├── LICENSE
├── package.json                # pnpm workspaces 根
├── pnpm-workspace.yaml
└── pnpm-lock.yaml
```

## 接入 rdfz.ai（构建与运行）

本仓是 rdfz.ai 课件应用（shared 模式）：身份、数据作用域与模型均由宿主注入，仓库不自建登录、不直连供应商。接入只涉及**构建产物布局与启动配置**，业务路由、页面与数据格式不变。

### 产物布局

`pnpm run build` 产出 `build/server/dist`，该目录自包含，平台整体复制即可：

| 内容 | 说明 |
|---|---|
| `index.js` | 服务入口，调用 `runtime.startLessonApplication(handler)` |
| `rdfz-runtime/server.cjs` | 平台提供的宿主 SDK（本仓不含实现，仅随包分发） |
| `node_modules/` | 只复制已安装的生产依赖：不跑 install、不重新解析版本、不改 lockfile；真实包名 + 同槽位相对链接，保证 sharp 能找到相邻的 `@img/*` 与 libvips |
| `assets/bank/questions.json` | 随包题库；宿主运行时默认读它 |
| `package.json` | 入口包元信息（`type: module`） |

前端 `apps/web/dist`（含 `samples/`）由平台复制到 `public/`，入口目录复制到 `server/`。

### 宿主运行所需环境变量

| 变量 | 说明 |
|---|---|
| `PORT` | 宿主下发的监听端口（只绑 `127.0.0.1`） |
| `RDFZ_LESSON_ID` | 课件 ID；对外前缀为 `/lesson-app/<id>/` |
| `RDFZ_APPLICATION_TOKEN` | 宿主与应用的共享令牌；缺失时应用拒绝启动，所有请求须带 `x-rdfz-application-token` |
| `RDFZ_OPUS_ROOT` | 课件资源根 |
| `RDFZ_SCHOOL_DATA_ROOT` | 学校数据根；学生数据落在其下 |
| `RDFZ_APPLICATION_HEALTH_PATH` | 健康检查相对路径（如 `/api/health`），宿主拼接前缀后探测 |

### 本地验证接入

```bash
pnpm run build
pnpm run verify:rdfz
```

`verify:rdfz` 检查发布目录结构、从产物中加载 `sharp` 与 SDK，再用临时 `RDFZ_*` 环境启动应用并断言：健康检查 200、缺少令牌 403、前缀外路径 404。全部通过即说明发布包可被宿主托管。

> Windows 的 Git Bash 会把 `/api/health` 这类值改写成盘符路径；验证脚本用 `child_process` 直接传 env，绕开该问题。

## 运行模式（未发布）

| 变量 | 默认 | 说明 |
|---|---|---|
| `AUTH_MODE` | `local+platform` | `local+platform`：本地账号优先，兼容宿主学生身份；`platform`：仅认宿主 `context.student`，本地账号写接口返回 `410 HOST_IDENTITY_REQUIRED` |
| `MODEL_MODE` | `auto` | `auto`：有直连配置走直连，否则/失败且处于课件上下文时回退宿主平台模型；`direct`：只走直连；`platform`：只走宿主模型（旧 `DIRECT_MODELS=0` 等价于 `platform`） |
| `DIRECT_MODELS` | `1` | 旧兼容开关；仅当 `MODEL_MODE` 未设置时生效，`0` 等价 `platform` |

- **宿主平台模型默认免 Key**：默认 `MODEL_MODE=auto` 且未配置直连密钥时，调用宿主 `runtimeServices.chatCompletion`（默认路由到平台 DeepSeek-V4.1-Flash，支持文本与传图），不需要用户填写硅基流动/智谱 Key。
- **本地账号**：默认 `AUTH_MODE=local+platform` 时，登录页输入账号先调用 `POST /api/auth/account/check`；可用则 `POST /api/auth/first-login` 设置密码并登录，已存在则 `POST /api/auth/login`。账号 2–32 位（中文/字母/数字/`_ . @ -`），密码 6–72 位，scrypt 加盐存储；`POST /api/auth/logout` 递增令牌版本使旧令牌失效，`GET /api/auth/me` 返回当前身份与 `auth: local|host`。账号和用户数据落在本地数据目录（`LOCAL_DATA_ROOT` 或 `data/local`，有 `RDFZ_SCHOOL_DATA_ROOT` 时为 `<school>/lesson-local/<lessonId>`），每个本地账号独立 `<root>/users/<user_id>`。
- **平台身份**：`AUTH_MODE=platform` 下停用本地账号接口，仅使用宿主注入的学生身份与 `dataScope.dataRoot`，与独立站按 `IdentityProvider` 契约保持一致。
- **联网能力开关（v0.6.0）**：`OFFICIAL_SOLUTION`（权威题源检索/抽取）与 `SIMILAR_ONLINE`（类似题联网补充）未显式设置时，检测到 `RDFZ_APPLICATION_TOKEN` 的托管环境默认关闭，自托管默认开启；`SEARCH_PROVIDER` 默认 `none`。

### 模型连接自检与修复

`GET /api/models/health` 返回 `{ mode, live_ready, providers, checked_at }`，设置面板「测试连接」会展示四个主通道（印刷体识别、手写识别、解题与核验、费曼评分）以及可选的语音转写通道：

- 未配置直连模型时，四个主通道共用一次宿主平台模型探活（`maxTokens=64`，避免默认思考模式把 1 token 预算耗尽导致空内容；不再发送 1 token 的探活消息）。
- 探活错误分类：`401/403` / `UNAUTHORIZED` 显示为 `status: "unauthenticated"`（“未登录”，需先在页面完成学生登录）；模型空内容或请求异常显示为 `status: "failed"` 并给出对应原因，不再把未登录误报为“模型请求失败”。
- `live_ready` 仅要求已启用的通道正常；未配置的 ASR 显示 `unconfigured` 不阻断主流程就绪，已配置但失败仍视为未就绪。
- **识别通道说明（V0.9.8）**：网页识别只调用单个视觉大模型（平台多模态模型或直连 GLM-5.3-Flash），一次完成题目切分、题干/选项/公式与手写步骤识别；不再有 OCR 模型/OCR 通道（`gatewayMode().models` 与 `/api/models/health` 无 `ocr`）。rdfz 专属的 `/v1/ocr` 外部 API 仍保留但不在网页主流程中，且只走硅基流动 DeepSeek-V4.1-Flash（兜底智谱 GLM，不再调用 PaddleOCR-VL）；平台拒绝外网时也不会直连硅基流动/智谱官方接口。

## 数据存档（未发布）

| 变量 | 默认 | 说明 |
|---|---|---|
| `ARCHIVE_MODE` | `1` | 关闭时存档/审计为空操作 |
| `ARCHIVE_ROOT` | 有学校数据根：`<school>/lesson-archive/<lessonId>`；否则 `data/archive` | 账号快照、用户数据快照、ASR 音频与转写、模型调用审计、清单的根目录，不可是静态资源目录 |
| `ASR_ARCHIVE` | `1` | `/api/asr` 与 `/v1/audio/transcriptions` 是否归档音频/转写 |
| `ASR_ARCHIVE_KEEP_DAYS` | `180` | ASR 归档保留天数；`0` 表示永久 |

- **语音转写落档**：`POST /api/asr` 支持 multipart 字段 `purpose`（`feynman`/`standalone`）、`session_id`、`round_id`、`store=0`（单次不归档）；响应新增 `utterance_id` 与 `archived`，同时把转写记录写入 `asr_utterances`，音频保存在 `<dataRoot>/audio/` 与归档 Blob。`POST /api/feynman/:session_id/answer` 可传 `utterance_id` 关联语音回合（`audio_ref`）。
- **导出**：`GET /api/export` 版本升为 `2`，新增 `asr` 转写记录（不含原始音频文件）；`GET /api/archive/summary`、`GET /api/archive/export` 返回本人归档概览/清单；`POST /api/archive/claim` 需同时具备本地账号会话与平台学生上下文，只记录认领映射，不自动合并业务数据。
- **命令行**：`pnpm run archive:snapshot`（账号与用户数据快照 + SHA-256 清单）、`pnpm run archive:prune [-- --dry-run]`（按保留期清理过期 ASR 记录与无引用 Blob）。归档不写入明文密码、JWT、会话令牌或上游密钥。

## 模型 API（`/v1`，未发布）

除课件业务接口外，仓库提供可选的外部模型 API（默认仅在配置直连模型时可用）：

- **创建 API Key**：登录后在网页右上角「设置 → API 密钥」创建（名称、scope、有效期），或 `POST /api/keys`（需本地账号会话令牌或宿主身份）；明文只在创建时返回一次，服务端仅保存 `sha256(pepper + key)` 与前缀，遗失只能吊销重建。`GET /api/keys` 列出、`DELETE /api/keys/:key_id` 吊销。
- **启动独立入口**：`pnpm run start:api`（等价 `pnpm --filter @cuoti/server api`），默认监听 `127.0.0.1:8788`，只暴露 `/api/keys` 与 `/v1/*`，不加载宿主 SDK；对外请通过 Nginx/Caddy 提供 HTTPS。也可随课件应用挂载（`/v1/*`）。
- **接口**：`GET /v1/models`、`POST /v1/chat/completions`（OpenAI 兼容，支持文本/视觉、`stream: true` SSE）、`POST /v1/ocr`、`POST /v1/audio/transcriptions`、`GET /v1/usage?days=N`。逻辑别名包括 `cuoti-chat`、`cuoti-vision`、`cuoti-ocr`、`cuoti-asr`；请求使用 `Authorization: Bearer ck_live_...` 或 `x-api-key`，响应带 `x-request-id`。
- **限制**：`/v1` 始终走直连模型，不回退宿主平台；`MODEL_MODE=platform` 时无直连目标会返回 `503 MODEL_NOT_CONFIGURED`。限流/配额与熔断为单进程实现，多实例部署需改共享存储；完整字段、curl 示例、错误码与复用说明见 [`docs/api-gateway.md`](docs/api-gateway.md)。

## 环境变量

| 变量 | 默认 | 说明 |
|---|---|---|
| `PORT` / `HOST` | `8790` / `127.0.0.1` | 服务监听地址 |
| `HOSTNAME` | 空 | `HOST` 的别名；仅当值为可绑定地址（`0.0.0.0` 等）时优先，容器默认主机名不参与 |
| `BASE_PATH` | `/` | 部署基址；同时驱动 Vite base、API 前缀、静态资源与 PWA scope |
| `DATA_DIR` | `data` | JSON 数据库、上传原图、任务快照 |
| `JWT_SECRET` | 空 | 生产必须设置 |
| `PROVIDER_MODE` | `auto` | `auto` / `mock` / `live` |
| `LLM_TIMEOUT_SEC` | `120` | 文本/视觉模型超时 |
| `OCR_TIMEOUT_SEC` | `150` | 仅 rdfz 专属 `/v1/ocr` 外部 API 超时（网页识别 V0.9.8 起为视觉单通道，无 OCR 通道） |
| `MODEL_OCR` / `SILICONFLOW_KEY_OCR` / `MODEL_OCR_FALLBACK` | 已移除 | 禁止经硅基流动调用 PaddleOCR-VL 等非白名单模型；`/v1/ocr` 改走 `MODEL_DEEPSEEK`（DeepSeek-V4.1-Flash，兜底智谱 `MODEL_GLM`） |
| `MODEL_GLM` | `GLM-5.3-Flash` | 手写识别模型 |
| `MODEL_DEEPSEEK` | `deepseek-ai/DeepSeek-V4.1-Flash` | 批改/推理模型 |
| `MODEL_ASR` | `XingChenAGI/XingChenASR-V3.2-Ultra` | 语音转写 |
| `MODEL_EXAM_POLICY` | `block` | 真题不送生成式模型 |
| `FEYNMAN_TEMPLATE_VERSION` | `feynman-tpl-2.0.0` | 与问句一起落库 |
| `BANK_FILE` | `assets/bank/questions.json` | 题库数据文件（公共资产，随代码入库，不按学生分作用域）；缺失时降级为 8 道内置演示题 |
| `PDF_RENDERER` | `chrome` | `chrome`=用本机 Chrome/Edge 出真 PDF；`html`=只产可打印 HTML |
| `PDF_CHROME_PATH` | 空 | 显式指定浏览器可执行文件；空则按 Edge/Chrome 常见路径探测 |
| `PDF_FONT_FAMILY` | 微软雅黑 / 苹方 / Noto | 归档正文字体族 |
| `PDF_TIMEOUT_SEC` | `30` | 单次渲染超时 |
| `PDF_MAX_ITEMS` | `50` | 单份合订最多题数 |
| `PDF_QUOTA_PER_HOUR` | `10` | 每人每小时生成次数上限 |
| `PDF_INCLUDE_IMAGES` | `1` | 是否内嵌学生原图缩略图（`0` 关闭） |
| `ADMIN_TOKEN` | 空 | `/api/admin/bank/*` 的调用令牌；未配置时该组接口返回 503 |
| `BANK_IMPORT_DIR` | `data/bank/inbox` | 题库导入的路径白名单，导入文件必须在此目录内 |
| `BANK_BACKUP_DIR` | `data/bank/backups` | 导入前自动备份的落点 |
| `BACKUP_KEEP` | `10` | 备份保留份数 |
| `MAX_IMPORT_MB` / `MAX_IMPORT_COUNT` | `50` / `5000` | 单次导入的体积与题数上限 |
| `BASE_PATH` | `/v4` | 课件挂载基址；驱动前端 base 与题图 URL 前缀 |
| `LOG_LEVEL` | `info` | 日志级别 |
| `RDFZ_LESSON_ID` / `RDFZ_APPLICATION_TOKEN` | 由宿主注入 | 课件 ID 与共享令牌；缺失时应用不启动 |
| `RDFZ_OPUS_ROOT` / `RDFZ_SCHOOL_DATA_ROOT` | 由宿主注入 | 课件资源根与学校数据根 |
| `RDFZ_APPLICATION_HEALTH_PATH` | `/api/health` | 健康检查相对路径（平台拼前缀后探测） |
| `AUTH_MODE` | `local+platform` | 身份模式；`platform` 仅认宿主学生身份（详见「运行模式」） |
| `MODEL_MODE` | `auto` | 模型模式；`auto` / `direct` / `platform`（旧 `DIRECT_MODELS=0` 等价 `platform`） |
| `AUTH_SECRET` | 空 | 本地账号 JWT 签名密钥；留空时生成并落盘到 `<LOCAL_DATA_ROOT>/auth-secret` |
| `LOCAL_DATA_ROOT` | `data/local`（有学校数据根时为 `<school>/lesson-local/<lessonId>`） | 本地账号与用户独立数据根目录 |
| `ARCHIVE_MODE` | `1` | 数据存档总开关；`0` 关闭 |
| `ARCHIVE_ROOT` | `data/archive`（有学校数据根时为 `<school>/lesson-archive/<lessonId>`） | 存档根目录 |
| `ASR_ARCHIVE` | `1` | ASR 音频与转写是否落档 |
| `ASR_ARCHIVE_KEEP_DAYS` | `180` | ASR 归档保留天数；`0` 永久 |
| `API_HOST` / `API_PORT` | `127.0.0.1` / `8788` | 独立模型 API 入口监听地址 |
| `API_KEY_PEPPER` | 空 | API Key 哈希 pepper；留空用 `AUTH_SECRET` 兜底 |
| `GATEWAY_HEALTH_CACHE_MS` | `60000` | 直连通道探活结果缓存时长 |
| `PREFETCH_MODEL_WAIT_MS` | `20000` | 定位/批改阶段等待识别期在飞的模型解答的最长毫秒数（复用同一请求，避免重复解题；超时才自行解题） |
| `GATEWAY_MAX_RETRIES` | `1` | 网关单目标失败后的重试次数 |
| `GATEWAY_BREAKER_THRESHOLD` / `GATEWAY_BREAKER_COOLDOWN_MS` | `5` / `30000` | 连续失败熔断阈值与冷却时长 |

配置示例（本地演示模式，不调用模型）：

```dotenv
PORT=8790
HOST=127.0.0.1
DATA_DIR=data
BASE_PATH=/
PROVIDER_MODE=mock
JWT_SECRET=dev-only-change-me
```

接入真实模型时至少补 `ZHIPU_KEY_GLM`（网页识别视觉单通道）与 `SILICONFLOW_KEY_DEEPSEEK`（文本/推理）；ASR 另补 `SILICONFLOW_KEY_ASR`；`/v1/ocr` 外部 API 走 `MODEL_DEEPSEEK`（兜底智谱 GLM），不再需要 `SILICONFLOW_KEY_OCR`（已移除）；子目录部署再加 `BASE_PATH=/v4`。

完整模板见 [`.env.example`](.env.example)。密钥只从服务端读取，`pnpm run check:secrets` 会扫描构建产物。

## 测试与校验

```bash
pnpm run typecheck      # TypeScript
pnpm run build          # 服务端类型检查 + 前端构建
pnpm run check:secrets  # 扫描构建产物中的密钥与上游域名

pnpm run test:e2e       # ①→④ 主链路，8 条样本（需先启动服务）
pnpm run test:users     # 多用户隔离
pnpm run test:ui        # 1440 / 375 两档 UI 走查
pnpm run test:errors    # 异常态
pnpm run test:v4        # 台账 + 费曼两轮
pnpm run test:fixes     # 缺陷回归（BUG-01…BUG-25，37 条断言）
pnpm run test:review    # 复习到期与幂等（自启隔离实例）
pnpm run test:full      # 8 条样本 ①→⑥ 全流程
pnpm run test:bench     # 5000 条数据下的写入基准

# 宿主模式（无登录）：直接注入 lessonRequests 上下文 + 数据作用域
pnpm run test:identity:host    # 身份契约在宿主下的 13 条断言
pnpm run test:bank:host        # 题库加载、列表、组合筛选与分面、状态（26 条）
pnpm run test:bank:import      # 导入预检/提交/回滚（9 条）
pnpm run test:capture:copy     # 原图直传、追问预生成、导出、复制错题、交叉隔离（28 条）
pnpm run test:v098             # V0.9.8 宿主验收：托管规则、单通道识别、范围确认、确认与批改（46 条）
pnpm run test:redo             # V0.9.9 复做模式：原题上下文/权限/不泄露标准解 + 前端引导静态约束（32 条）
pnpm run test:pdf              # PDF 归档：内容/合规/自包含/幂等/合订/越权/降级/配额（32 条）

# 接入自检（需先 pnpm build）
pnpm run verify:rdfz            # 发布布局、sharp/SDK 加载、启动与健康检查

# 本地账号 / 模式切换 / 模型网关 / 存档 / 外部 API
pnpm run test:local-auth        # 本地账号首次登录、密码登录、隔离与登出失效（19 条）
pnpm run test:login:fallback    # 登录页回退与宿主身份探测（12 条）
pnpm run test:modes             # AUTH_MODE / MODEL_MODE 切换与平台探活修复
pnpm run test:api:gateway       # /v1 对话/OCR/ASR/密钥/限流/配额（28 条）
pnpm run test:archive           # ASR 落档、账号/用户快照、导出与归档清理（17 条；结束清理 .qa 沙箱）

# v0.6.0 同步自主库的测试
pnpm run test:unit              # 纯函数单测（159 例：公式降级、步骤切分、标签、相似题、多题、模型路由、范围裁剪、实例重试、识别阶段等）
pnpm run test:templates         # 费曼追问模板与槽位预算（23 条）
pnpm run test:symbols           # 符号方向验证集（8 条）
pnpm run test:multi             # 多题识别链路          pnpm run test:wrong-steps  # 错步标记
pnpm run test:similar           # 类似题推荐（题库）    pnpm run test:similar-online  # 类似题联网补充（需配置检索/联网可用）
```

CI（GitHub Actions）在每次 push / PR 时执行 `pnpm install --frozen-lockfile → typecheck → build → test:unit → test:templates → test:symbols → check:secrets`；需要模型密钥或外网的用例不在 CI 中运行。

## v0.4.1 缺陷修复

按《错题本 V4 缺陷修复需求单》修复 25 条缺陷，逐条说明见 [CHANGELOG](CHANGELOG.md#041---2026-12-06)。要点：

- 判题：比较符方向严格比对 + 结论一致性校验（BUG-01）；掌握态以 `review_states` 为唯一来源、支持单轮（BUG-02）；复做串题 409（BUG-03）；复习未到期 409 + 同确认幂等（BUG-04/05）。
- 存储：写入合并 + 原子改名 + `db.json.bak` + 失败退避 503 + 进程锁；备注改追加日志，接口返回即耐久（BUG-06）。
- 安全：图片 5 分钟 HMAC 签名（不再用 `?token=`）、`token_version` 吊销与 refresh 轮换、登录/注册限流、CORS 白名单与 CSP（BUG-09/10/11/20/21）。
- 上传：`sharp` 重编码 JPEG、拒绝 SVG/HEIC、超限 413、样本哈希校验（BUG-07/08/19）。
- 体验：台账详情页 + 只读批改、hash 路由与刷新复原、PWA 图标与版本化缓存、错误态与空态分离、分页加载（BUG-12/13/14/16/17/18/22/24/25）。

## 已知限制

1. **识别精度（V0.9.8 起单通道）**：网页识别由单个视觉大模型完成（无 OCR 通道/双通道互校）；上下标、手写涂改与旋转仍需在回显确认页人工核对，低置信/不可辨认步骤标记为「待核对」。历史 OCR 排查见 [OCR 通道超时排查](docs/ocr-channel-timeout-analysis.md) 与 [OCR 模型替换验证](docs/ocr-replacement-verification.md)（历史文档）。
2. **题库规模**：内置 8 道演示题，用于跑通闭环，不是完整题库。
3. **学习档案上限与隔离**：同一账号最多 5 个未归档档案（可归档后恢复）；默认档案不可归档；不同档案的错题、复习、费曼、PDF 与图片互相隔离；公共题池仍全站共享去标识化；配额（模型/PDF）按账号累计，不因切换档案重置。
4. **托管向量通道**：rdfz.ai 托管环境（`RDFZ_APPLICATION_TOKEN` 存在）默认关闭向量路，`dual_status.vector_state='disabled'`，定位降级为文本相似度单路；需显式配置嵌入密钥且有直连能力才启用。
5. **未实现**：⑭ 整卷批量导入、F1 跨端同步。
4b. **PDF 依赖本机浏览器**：`PDF_RENDERER=chrome` 时需要 Chrome/Edge；找不到时降级为可打印 HTML（`status=html_only`），界面会明示。产物落在各学生数据作用域的 `<dataRoot>/pdf/` 下，归档不含追问原文与模型密钥。
5. **F1 未落地的原因**：同步协议需要 `questions.row_version/updated_at` 作为下行变更源，而题库是代码常量；设备远程登出需要可吊销的 refresh，当前是无状态 JWT。两者都会改动认证与题库模型，超出本轮「不改主逻辑」的边界。
6. **连拍只取一张**：F3 的页内取景可连拍并选一张继续，多页批量提交要等 ⑭ 落地；未选中的帧只留在内存，不落库。
7. **样本覆盖**：自动化验证基于合成图，真实拍照的倾斜、阴影、折痕尚未纳入回归。
8. **整库快照仍在主线程**：5000 条 / 7.7MB 下快照约 21–33ms，写盘期间事件循环最大延迟 21ms；如需更低抖动可拆 worker（未做）。
9. **翻页造数**：`limit/offset/has_more` 已验证，502 条 × 26 页的端到端造数未执行。
10. **模型网关/限流为单实例实现**：`/v1` 的每分钟请求/ token 滑动窗口与熔断状态在进程内，多实例部署需改共享存储（如 Redis）；每日 token 依赖归档审计文件，`ARCHIVE_MODE=0` 时跨重启不保留历史统计。
11. **宿主模型与识别通道**：宿主多模态模型可直接读图完成题干/选项/公式/手写识别（单通道），不再有专业 OCR 的 bbox/逐块置信度；默认平台模型开启思考时需给足 `maxTokens`（健康探活已使用 64）。
12. **存档需主动运维**：ASR 归档会占用磁盘，按 `ASR_ARCHIVE_KEEP_DAYS` 定期执行 `pnpm run archive:prune`（先用 `--dry-run` 预览）；`ARCHIVE_ROOT` 不得指向静态资源目录。
13. **联网能力托管默认关闭**：`OFFICIAL_SOLUTION` / `SIMILAR_ONLINE` 在检测到 `RDFZ_APPLICATION_TOKEN` 时默认关闭（不发起外网请求，功能自动降级），需在环境变量显式置 `1` 才有权威题源与联网类似题；同步自 V0.9.2 的「原图直传」不再做前端框选裁剪与压缩，V0.9.8 起的范围确认只在服务端裁剪识别副本（原图仍完整保留），大图上传流量与模型视觉 token 消耗高于旧版。

## 文档

- [费曼追问模板](docs/feynman-templates.md)：T0–T5 模板、槽位与术语闸门
- [题库数据规范](docs/question-bank-data-spec.md)：字段、枚举、命名与批量生成校验规则
- [OCR 通道超时排查](docs/ocr-channel-timeout-analysis.md)：PaddleOCR-VL 时延取证（历史文档；V0.9.8 起网页识别已移除 OCR 通道）
- [OCR 模型替换验证](docs/ocr-replacement-verification.md)：准确率、性能、风险（历史文档）
- [模型 API（/v1）与运行模式](docs/api-gateway.md)：密钥创建、curl 示例、错误码与配额
- [模型网关与数据存档实施清单](docs/模型网关与数据存档-实施清单.md)：文件级设计与验收记录
- [变更记录](CHANGELOG.md)

## 贡献

欢迎提交 Issue 与 PR。开发约定、提交规范与自检清单见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可证

[MIT](LICENSE) © 2026 错题本 · 费曼融合 contributors
