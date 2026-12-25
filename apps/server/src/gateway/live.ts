import { ApiError } from '../lib/errors'
import { env } from '../env'
import { stripMathDelims } from '../lib/math-delims'
import { logger } from '../lib/logger'
import { lessonRequests, type ModelMessage } from '../host'
import { completeForRole } from '../model-providers'
import { ERROR_LABELS, SOLUTION_STAGES } from '../types'
import type { ChatRole } from '../modules/model-gateway'
import { normalizeStage, normalizeSummary } from '../modules/steps/normalize'
import type { ErrorLabel, QuestionType, RemovedMark, SolutionNode, SubQuestion, VisionStep } from '../types'
import type { VisionOutput } from './mock'

const reqSignal = () => lessonRequests.getStore()?.request.signal
const JSON_ONLY = '只输出一个 JSON 对象，不要输出解释、不要使用 Markdown 代码块。'

/**
 * 模型异常归一化（同步自主库 V0.9.1）：超时/中止/网络/解析异常统一为可展示的中文 ApiError，
 * 不把英文调试串裸露给用户；已有 ApiError 原样透传。
 */
export function normalizeModelError(e: unknown, timeoutMs?: number): ApiError {
  if (e instanceof ApiError) return e
  const name = e instanceof Error ? e.name : ''
  const aborted = name === 'AbortError' || name === 'TimeoutError'
  if (aborted) {
    const secs = timeoutMs ? Math.round(timeoutMs / 1000) : null
    return new ApiError(
      504,
      'MODEL_TIMEOUT',
      secs ? `模型响应超时（${secs} 秒）` : '模型响应超时',
      '模型处理较慢或网络拥塞，请点「重新识别」重试；若反复超时，可换一张更清晰、题面更集中的照片',
    )
  }
  const msg = e instanceof Error ? e.message : ''
  if (/fetch failed|network|ECONN|ENOTFOUND|ETIMEDOUT|socket/i.test(msg) || e instanceof TypeError) {
    return new ApiError(502, 'MODEL_NETWORK', '模型服务连接失败', '请检查服务器网络后重试')
  }
  if (e instanceof SyntaxError) {
    return new ApiError(502, 'MODEL_BAD_RESPONSE', '模型返回内容无法解析', '上游返回了异常响应，请重试')
  }
  if (msg) logger.warn({ detail: msg.slice(0, 200) }, 'model call failed (unclassified)')
  return new ApiError(502, 'MODEL_CALL_FAILED', '模型调用失败', '请稍后重试；若持续失败，请检查模型配置与服务器日志')
}

type ImageInput = { imageBase64: string; mime: string; timeoutMs: number }
function imageMessage(input: ImageInput, text: string): ModelMessage {
  return { role: 'user', content: [{ type: 'text', text }, { type: 'image', image: { data: input.imageBase64, mimeType: input.mime } }] }
}
/** 截断修复：补齐未闭合的字符串与括号，仅用于"输出被 max_tokens 截断"这一类情况 */
function balanceJson(src: string): string {
  let out = src
  let inStr = false
  let esc = false
  const stack: string[] = []
  for (const ch of out) {
    if (inStr) {
      if (esc) esc = false
      else if (ch === '\\') esc = true
      else if (ch === '"') inStr = false
      continue
    }
    if (ch === '"') inStr = true
    else if (ch === '{' || ch === '[') stack.push(ch)
    else if (ch === '}' || ch === ']') stack.pop()
  }
  if (inStr) out += '"'
  while (stack.length) out += stack.pop() === '{' ? '}' : ']'
  return out
}

/**
 * 常见畸形修复（V0.9.9，GLM-5.3-Flash low 档实测约 3/4 次命中同一类笔误）：
 * 当手写步骤文本以 `>` 开头时，模型会把 `"text": "> 2-…"` 写成 `"text"> 2-…"`（键名后的英文冒号+引号被吞掉）。
 * 这里把 `"key"> …` 还原成 `"key": "> …`（原本合法的 JSON 键名后必有冒号，不会命中该模式）。
 * 另修掉对象/数组末尾的多余逗号。只在严格 JSON.parse 失败后作为兜底候选，不改变合法输出的解析结果。
 */
export function repairModelJson(src: string): string {
  return src
    // 先移除 low 档另一类实测笔误：`"text">","text":"> 2-…`（重复键，前一个键缺冒号+引号）。
    // 该模式本身不是合法 JSON，删掉损坏的重复键片段后由后面正确的那对 `"key": "…"` 接管。
    .replace(/"([A-Za-z_][A-Za-z0-9_]*)"\s*>\s*"\s*,\s*(?=")/g, '')
    // 只吃「键名 + 可选空白 + >」这部分，> 后面的内容（含 > 后紧跟的空格与文本）原样留给字符串值
    .replace(/"([A-Za-z_][A-Za-z0-9_]*)"\s*>(?!")/g, (_m, key: string) => `"${key}": ">`)
    .replace(/,\s*([}\]])/g, '$1')
}

/**
 * 宿主模型的输出格式不稳定（围栏、前后缀说明、被 max_tokens 截断、low 档的 `"text">` 笔误），
 * 这里依次尝试：纯 JSON 片段 → 畸形修复 → 从首个 { 起做截断修复 → 整段截断修复。
 */
function parseJsonObject(text: string): any {
  const raw = String(text ?? '')
    .replace(/^\s*```(?:json)?/i, '')
    .replace(/```\s*$/i, '')
    .trim()
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  const slice = start >= 0 && end > start ? raw.slice(start, end + 1) : ''
  const balanced = start >= 0 ? balanceJson(raw.slice(start)) : ''
  const candidates = [
    slice,
    repairModelJson(slice),
    balanced,
    repairModelJson(balanced),
    balanceJson(raw),
    repairModelJson(balanceJson(raw)),
  ].filter(Boolean)
  for (const candidate of candidates) {
    try { return JSON.parse(candidate) } catch { /* 试下一个 */ }
  }
  throw new ApiError(502, 'MODEL_BAD_OUTPUT', '模型输出 JSON 解析失败')
}
function num(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : fallback
}
function bboxOf(value: unknown): [number, number, number, number] | null {
  if (!Array.isArray(value) || value.length < 4) return null
  return [num(value[0], 0), num(value[1], 0), num(value[2], 0), num(value[3], 0)]
}
const QUESTION_TYPES: QuestionType[] = ['single_choice', 'multi_choice', 'fill_blank', 'solution', 'true_false', 'unknown']

function parseSteps(input: unknown): VisionStep[] {
  if (!Array.isArray(input)) return []
  return input.slice(0, 80).map((s: any, i: number) => {
    const readable = s?.readable !== false
    const conf = num(s?.conf, readable ? 0.75 : 0.3)
    return {
      idx: i + 1,
      text: String(s?.text ?? ''),
      latex: typeof s?.latex === 'string' && s.latex.trim() ? s.latex : null,
      bbox: bboxOf(s?.bbox),
      readable,
      conf,
      status: !readable ? 'unreadable' : conf < 0.6 ? 'conflict' : 'verified',
    }
  })
}

function parseRemovedMarks(input: unknown): RemovedMark[] {
  if (!Array.isArray(input)) return []
  return input
    .map((r: any, i: number) => {
      const bbox = bboxOf(r?.bbox)
      return bbox ? { idx: Number(r?.idx ?? i + 1), reason: String(r?.reason ?? 'crossed_out'), text: String(r?.text ?? ''), bbox } : null
    })
    .filter(Boolean) as RemovedMark[]
}

function parseOptions(input: unknown): { key: string; text: string }[] {
  if (!Array.isArray(input)) return []
  const out: { key: string; text: string }[] = []
  input.slice(0, 8).forEach((o: any, i: number) => {
    if (typeof o === 'string') {
      const text = o.trim()
      if (text) out.push({ key: String.fromCharCode(65 + i), text })
      return
    }
    const key = String(o?.key ?? String.fromCharCode(65 + i)).trim().toUpperCase().slice(0, 2)
    const text = String(o?.text ?? '').trim()
    if (key && text) out.push({ key, text: text.slice(0, 1000) })
  })
  return out
}

function normalizeQuestionType(v: unknown, options: { key: string; text: string }[]): QuestionType {
  const t = String(v ?? '').trim() as QuestionType
  if (!QUESTION_TYPES.includes(t)) return 'unknown'
  if ((t === 'single_choice' || t === 'multi_choice') && options.length < 2) return 'unknown'
  return t
}

/** 手写/题目识别：统一解析 questions[]（旧结构自动包装为单题，主库 V0.7+ 多题识别） */
export function parseVisionOutput(content: string): VisionOutput {
  const raw = parseJsonObject(content)
  const rawQuestions = Array.isArray(raw?.questions) ? raw.questions : null
  if (!rawQuestions && !Array.isArray(raw?.steps)) {
    throw new ApiError(502, 'MODEL_BAD_OUTPUT', '手写识别输出缺少 questions / steps 数组')
  }
  let questions: SubQuestion[] = []
  if (rawQuestions && rawQuestions.length) {
    questions = rawQuestions
      .slice(0, 20)
      .map((q: any, i: number) => {
        const options = parseOptions(q?.options)
        const qt = normalizeQuestionType(q?.question_type, options)
        return {
          sub_id: `q${i + 1}`,
          idx: i + 1,
          bbox: bboxOf(q?.bbox),
          stem_text: String(q?.stem_text ?? '').trim().slice(0, 2000),
          stem_latex: typeof q?.stem_latex === 'string' && q.stem_latex.trim() ? q.stem_latex.trim().slice(0, 2000) : null,
          question_type: qt,
          options: options.length ? options : undefined,
          steps: parseSteps(q?.steps),
          removed_marks: parseRemovedMarks(q?.removed_marks),
        } as SubQuestion
      })
      .filter((q: SubQuestion) => Boolean(q.stem_text || q.steps.length))
  }
  const topSteps = parseSteps(raw?.steps)
  const topRemoved = parseRemovedMarks(raw?.removed_marks)
  const topStem = typeof raw?.stem_text === 'string' && raw.stem_text.trim() ? raw.stem_text.trim().slice(0, 2000) : null
  if (!questions.length) {
    questions = [{ sub_id: 'q1', idx: 1, bbox: null, stem_text: topStem ?? '', question_type: 'unknown', steps: topSteps, removed_marks: topRemoved }]
  }
  const single = questions.length === 1
  return {
    steps: single ? questions[0].steps : topSteps,
    removed_marks: single ? questions[0].removed_marks : topRemoved,
    stem_text: single ? questions[0].stem_text || topStem : topStem,
    questions,
  }
}

/**
 * 题目识别（单通道视觉大模型，V0.9.8 同步自扣子库 V0.9.6：网页识别不再有 OCR 模型/OCR 通道）：
 * 「图里有没有手写、有几道题、怎么切分、题干/选项/公式/步骤怎么写」全部由本模型判定。
 * 注：rdfz 专属的 `/v1/ocr` 外部 API 仍独立使用 `modules/ocr-text.ts` 与模型网关 `ocr` 角色，不经过本函数。
 */
export const VISION_SYSTEM =
  '你是题目照片识别引擎：一次完成整张图片的全部识别（印刷体题干 + 选项 + 公式 + 学生手写步骤），图片之外没有别的识别通道。' +
  '图片可能整体被旋转（0/90/180/270 度），请按文字实际方向阅读，不要按画面方向。' +
  '黑底白字、反色、深色模式截图也按文字的实际方向与内容阅读（不要因为它们不像试卷就忽略）。' +
  '第一步先判断图片里有几道题，按从上到下、从左到右编号；每道题单独输出一个对象，不同题的手写步骤不得合并。' +
  '每道题：bbox 是题目区域 [x,y,w,h]（整图像素坐标）；stem_text 原样抄写该题的印刷体题干（纯文本，没有就给空串）；' +
  '题干与选项需转换为 LaTeX 文本：stem_latex 放整道题干（含文字与公式）的完整 LaTeX 表示（中文可直接保留或放进 ' +
  '\\text{}，公式用标准 LaTeX 命令，不要加 $ 或 $$ 定界符；没有题干就给空串）；' +
  'question_type 取 single_choice/multi_choice/fill_blank/solution/true_false，判断不了用 unknown；' +
  '选择题 options 给 2-8 个选项（key 为 A/B/C/D…，text 为选项内容）；' +
  '是否有学生手写由你判断：识别学生手写的解题步骤并整理为分步格式 —— steps 按书写顺序逐条输出（idx 从 1 递增），' +
  '一行通常一步，一行内明显包含多个独立步骤时拆成多条；每条 text 为该步的原始文字转写，latex 为该步对应的 LaTeX 公式' +
  '（没有公式就给空串）；没有手写就给空数组，不要编造步骤；' +
  'steps 不要预先替学生合并或改写逻辑；被划掉/涂改的内容放进该题的 removed_marks，不要混入 steps。' +
  '保留原始写法，不要纠正错误、不要补全步骤。单题也输出长度为 1 的 questions 数组。' +
  '图片中没有任何题目或手写内容时（如标题图、表情包、纯背景），仍输出长度为 1 的 questions：stem_text 给空串、steps 给空数组，不要编造。' +
  'JSON 语法必须严格合法：每个键名后紧跟英文冒号，每个字符串值（含以 > < = 等符号开头的手写文本）都必须用英文双引号完整包裹。' +
  '只输出一个 JSON 对象，禁止在 steps 里再嵌套 steps。' + JSON_ONLY

/**
 * 发送图片时自动附带的明确任务提示词（V0.9.13）：
 * 每条视觉请求（拍题识别 / 复做再识别 / 多图识别）都经 liveVision 把它放在 user 文本块首位，与图片同一个 message 发给模型；
 * 明确要求「题目识别 + 转 LaTeX 文本 + 手写步骤识别 + 整理为分步格式」，字段级约束由 VISION_SYSTEM 与下方 schema 兜底。
 */
export const VISION_TASK_PROMPT =
  '请帮我识别图片中的题目并转换为 LaTeX 文本，识别我提供的题目步骤，并整理为分步格式。' +
  '要求：题干与选项完整转写（stem_text 为纯文本、stem_latex 为整道题的 LaTeX 文本）；' +
  '学生手写步骤按书写顺序逐条整理进 steps（每条含原始文字 text 与对应公式 latex），不要合并、改写或补全步骤。'

export const VISION_USER =
  `${VISION_TASK_PROMPT} ` +
  '按此 schema 输出：{"questions":[{"idx":1,"bbox":[x,y,w,h],"stem_text":"","stem_latex":"","question_type":"solution",' +
  '"options":[{"key":"A","text":""}],"steps":[{"idx":1,"text":"","latex":"","bbox":[x,y,w,h],"readable":true,"conf":0.8,' +
  '"status":"verified"}],"removed_marks":[{"idx":1,"reason":"crossed_out","text":"","bbox":[x,y,w,h]}]}]}。' +
  '公式用 LaTeX；看不清的步骤 readable=false、conf<0.4；没有选项/手写/涂改就给空数组。'

const VISION_RETRYABLE = new Set([
  'MODEL_UPSTREAM_BUSY',
  'MODEL_UPSTREAM_ERROR',
  'MODEL_UPSTREAM_TIMEOUT',
  'MODEL_EMPTY_OUTPUT',
  'MODEL_BAD_OUTPUT',
  'MODEL_BAD_RESPONSE',
  'MODEL_TIMEOUT',
])

function visionRetryable(error: unknown): boolean {
  return error instanceof ApiError && VISION_RETRYABLE.has(error.code)
}

function sleepVision(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer)
      reject(new ApiError(499, 'CANCELLED', '请求已取消'))
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    if (signal?.aborted) onAbort()
    else signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export interface VisionCallInput {
  imageBase64: string
  mime: string
  timeoutMs?: number
  maxAttempts?: number
  totalBudgetMs?: number
}

/**
 * 题目识别（单层重试 + 总预算）：
 * - 每次请求由 completeForRole 传 maxRetries:0，禁止 model-gateway 内部再重试（避免 3×2 层放大）；
 * - 最多 VISION_MAX_ATTEMPTS（默认 2）次尝试，单次 ≤ VISION_TIMEOUT_SEC（默认 60s），总耗时 ≤ VISION_TOTAL_TIMEOUT_SEC（默认 120s）；
 * - 预算始终小于前端 pollTask 的 180s，超时/空输出/畸形 JSON 都能在页面上落为可重试失败，不再后台卡住数分钟。
 */
export async function liveVision(input: VisionCallInput): Promise<VisionOutput> {
  const started = Date.now()
  const maxAttempts = Math.max(1, Math.min(3, Math.floor(input.maxAttempts ?? env.visionMaxAttempts)))
  const perAttemptTimeoutMs = Math.max(1, input.timeoutMs ?? env.visionTimeoutSec * 1000)
  const totalBudgetMs = Math.max(1, input.totalBudgetMs ?? env.visionTotalTimeoutSec * 1000)
  const deadline = started + totalBudgetMs
  const signal = () => reqSignal()
  let lastError: unknown
  let attempts = 0

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const leftTotal = deadline - Date.now()
    if (leftTotal <= 0) break
    const attemptDeadline = Math.min(deadline, Date.now() + perAttemptTimeoutMs)
    const attemptTimeoutMs = Math.max(1, attemptDeadline - Date.now())
    attempts = attempt + 1
    try {
      const content = await completeForRole(
        'vision',
        [
          { role: 'system', content: VISION_SYSTEM },
          imageMessage({ imageBase64: input.imageBase64, mime: input.mime, timeoutMs: attemptTimeoutMs }, VISION_USER),
        ],
        8000,
        attemptTimeoutMs,
        { signal: signal(), maxRetries: 0, deadlineAt: attemptDeadline },
      )
      return parseVisionOutput(content)
    } catch (error) {
      lastError = error
      const code = error instanceof ApiError ? error.code : error instanceof Error ? error.name : 'UNKNOWN'
      logger.warn(
        { role: 'vision', attempt: attempt + 1, maxAttempts, ms: Date.now() - started, code },
        'vision attempt failed',
      )
      if (signal()?.aborted) throw new ApiError(499, 'CANCELLED', '请求已取消')
      if (attempt + 1 >= maxAttempts || !visionRetryable(error)) break
      const left = deadline - Date.now()
      if (left <= 0) break
      await sleepVision(Math.min(500, left), signal())
    }
  }

  const elapsed = Date.now() - started
  const timeoutLike =
    (lastError instanceof ApiError && (lastError.code === 'MODEL_UPSTREAM_TIMEOUT' || lastError.code === 'MODEL_TIMEOUT')) ||
    Date.now() >= deadline ||
    elapsed >= totalBudgetMs
  if (timeoutLike) {
    throw new ApiError(
      504,
      'MODEL_TIMEOUT',
      `题目识别超时（已尝试 ${Math.max(1, attempts)} 次，共 ${Math.max(1, Math.round(elapsed / 1000))} 秒）`,
      '已自动重试仍未完成；请点「重新识别」，或裁剪题目范围/换一张更清晰的照片',
    )
  }
  if (lastError instanceof ApiError) throw lastError
  throw new ApiError(502, 'MODEL_BAD_OUTPUT', '题目识别失败，请重试', '模型返回内容异常，请重新识别或更换照片')
}

export interface ReasonOutput {
  solution: { method: string; nodes: SolutionNode[]; answer: string; total_steps: number }
  derivation: { text: string; latex: string | null }[]
  knowledge_points: string[]
  confidence: number | null
  basis: string
}

export function parseReasonOutput(content: string): ReasonOutput {
  const raw = parseJsonObject(content)
  const rawNodes = Array.isArray(raw?.nodes) ? raw.nodes : null
  if (!rawNodes || rawNodes.length < 1) {
    throw new ApiError(502, 'MODEL_BAD_OUTPUT', '解题输出缺少 nodes')
  }
  if (rawNodes.length > 12) {
    throw new ApiError(502, 'MODEL_BAD_OUTPUT', '解题输出 nodes 过多（最多 12 个）')
  }
  const totalRaw = raw?.total_steps
  const totalSteps =
    typeof totalRaw === 'number' ? totalRaw : totalRaw == null || totalRaw === '' ? NaN : Number(totalRaw)
  if (totalRaw === undefined || totalRaw === null || totalRaw === '' || !Number.isInteger(totalSteps)) {
    throw new ApiError(502, 'MODEL_BAD_OUTPUT', '解题输出缺少整数 total_steps')
  }
  if (totalSteps !== rawNodes.length) {
    throw new ApiError(
      502,
      'MODEL_BAD_OUTPUT',
      `total_steps（${totalSteps}）与 nodes 长度（${rawNodes.length}）不一致`,
    )
  }
  const nodes: SolutionNode[] = rawNodes.map((n: any, i: number) => {
    const out: SolutionNode = {
      node_id: String(n?.node_id ?? `n${i + 1}`),
      goal: String(n?.goal ?? ''),
      formula: stripMathDelims(String(n?.formula ?? '')),
      depends_on: Array.isArray(n?.depends_on) ? n.depends_on.map(String) : [],
      common_errors: Array.isArray(n?.common_errors)
        ? n.common_errors.filter((x: string) => (ERROR_LABELS as string[]).includes(x)).slice(0, 2)
        : [],
      pass_criteria: typeof n?.pass_criteria === 'string' && n.pass_criteria.trim() ? n.pass_criteria.trim() : undefined,
      misconceptions: Array.isArray(n?.misconceptions)
        ? n.misconceptions
            .map((m: any, j: number) => ({ id: String(m?.id ?? `m${j + 1}`), claim: String(m?.claim ?? '') }))
            .filter((m: { claim: string }) => m.claim)
            .slice(0, 2)
        : undefined,
      mutation_candidates: Array.isArray(n?.mutation_candidates)
        ? n.mutation_candidates
            .map((m: any) => ({ op: String(m?.op ?? ''), from: String(m?.from ?? ''), to: String(m?.to ?? '') }))
            .filter((m: { from: string; to: string }) => m.from && m.to)
            .slice(0, 1)
        : undefined,
      stage: normalizeStage(n?.stage),
      summary: normalizeSummary(n?.summary),
    }
    if (!out.summary) delete out.summary
    return out
  })
  nodes.forEach((n) => {
    if (!n.common_errors.length) n.common_errors = ['跳步'] as ErrorLabel[]
  })
  return {
    solution: {
      method: String(raw?.method ?? '模型独立解答'),
      nodes,
      answer: stripMathDelims(String(raw?.answer ?? '')),
      total_steps: totalSteps,
    },
    derivation: Array.isArray(raw?.derivation)
      ? raw.derivation.map((d: any) => ({
          text: String(d?.text ?? ''),
          latex: typeof d?.latex === 'string' ? stripMathDelims(d.latex) || null : null,
        }))
      : [],
    knowledge_points: Array.isArray(raw?.knowledge_points)
      ? raw.knowledge_points.map((k: any) => String(k ?? '')).filter(Boolean).slice(0, 6)
      : [],
    confidence: Number.isFinite(Number(raw?.confidence)) ? Number(raw.confidence) : null,
    basis: String(raw?.basis ?? ''),
  }
}

export async function liveReason(input: {
  stemText: string
  timeoutMs: number
  evidence?: string
  retryNote?: string
}): Promise<ReasonOutput> {
  const evidence = String(input.evidence ?? '').trim()
  const baseRetry = String(input.retryNote ?? '').trim()
  let retry = baseRetry
  let lastErr: unknown
  // 缺 total_steps 或与 nodes 长度不一致：按 MODEL_BAD_OUTPUT 拒绝并重试一次
  for (let attempt = 0; attempt < 2; attempt++) {
    const content = await completeForRole('reason', [
      {
        role: 'system',
        content:
          '你是高中数学解题助手。只根据题目已知条件作答；证据不足时把 confidence 设为 0.3 并在 basis 说明缺什么，禁止编造条件。' +
          '输出必须先声明整数 total_steps（总步数），且 nodes 数组长度必须严格等于 total_steps。' +
          '每个节点给出 stage（只能取：' +
          SOLUTION_STAGES.join('/') +
          '）和 summary（一句白话概括，不超过 30 字）。' +
          (evidence ? '\n用户会给出联网检索材料：只把它当作线索，必须自己验算，材料与题目冲突时以题目为准。' : '') +
          (retry ? '\n这是修订轮：上一次的结论与推导不自洽或输出结构不合格，请重新审题、逐步核对。' : '') +
          JSON_ONLY,
      },
      {
        role: 'user',
        content:
          `题目：${input.stemText}\n` +
          (evidence ? `\n联网检索材料（可能不准确，仅供线索）：\n${evidence}\n` : '') +
          (retry ? `\n修订要求：${retry}\n` : '') +
          '\n按此 schema 输出：{"total_steps":3,"method":"","answer":"LaTeX","knowledge_points":[""],"nodes":[{"node_id":"n1","goal":"",' +
          '"summary":"一句白话概括（≤30字）","stage":"审题","formula":"LaTeX","depends_on":[],"common_errors":["概念误用"],"pass_criteria":"",' +
          '"misconceptions":[{"id":"m1","claim":""}],"mutation_candidates":[{"op":"","from":"","to":""}]}],' +
          '"derivation":[{"text":"","latex":""}],"confidence":0.8,"basis":""}。' +
          'nodes 3-7 个，且 nodes 长度必须等于 total_steps；stage 只能取：' +
          SOLUTION_STAGES.join('、') +
          '；summary 是不超过 30 字的白话概括；pass_criteria 写"写对什么算过这一步"（可为空字符串）；' +
          'misconceptions 给 1-2 条本题常见错法；mutation_candidates 给 1 条可替换的条件；' +
          'common_errors 只能取：' +
          ERROR_LABELS.join('、') +
          '。',
      },
    ], 4000, input.timeoutMs, { signal: reqSignal() })
    try {
      return parseReasonOutput(content)
    } catch (e) {
      if (attempt === 0 && e instanceof ApiError && e.code === 'MODEL_BAD_OUTPUT') {
        lastErr = e
        retry = [
          baseRetry,
          `上一次输出不合格（${e.message}）。请重新按 schema 输出：先声明整数 total_steps，nodes 长度必须严格等于 total_steps，并为每一步给出 stage 与 summary。`,
        ]
          .filter(Boolean)
          .join('\n')
        continue
      }
      throw e
    }
  }
  throw lastErr instanceof ApiError ? lastErr : new ApiError(502, 'MODEL_BAD_OUTPUT', '模型解题输出不合格')
}

/** 选择题/填空题：直接输出答案 + 解析（不输出 nodes/steps）。解析是解释性文字，不是分步解题过程。 */
export async function liveDirectAnswer(input: {
  stemText: string
  questionType: string
  options: { key: string; text: string }[]
  referenceAnswer?: string
  timeoutMs: number
}): Promise<{
  answer: string
  analysis: string
  knowledge_points: string[]
  confidence: number | null
  basis: string
}> {
  const optionsText = input.options?.length ? input.options.map((o) => `${o.key}. ${o.text}`).join('\n') : '（无选项）'
  const ref = String(input.referenceAnswer ?? '').trim()
  const content = await completeForRole('direct', [
    {
      role: 'system',
      content:
        '你是高中数学答案与解析助手。只根据题目已知条件作答，禁止编造条件。' +
        '输出 JSON：{"answer":"","analysis":"","knowledge_points":[""],"confidence":0.9,"basis":""}。' +
        'answer 是最终答案（选择题只给选项字母，填空题给要填的内容，判断题给对/错）；' +
        'analysis 是简明解析（说明为什么选/为什么填，2-5 句），不要输出分步解题过程，不要输出 nodes/steps。' +
        (ref ? '参考答案已给出，answer 必须与参考答案一致，analysis 围绕参考答案说明理由。' : '') +
        JSON_ONLY,
    },
    {
      role: 'user',
      content:
        `题型：${input.questionType}\n题目：${input.stemText}\n选项：\n${optionsText}\n` +
        (ref ? `参考答案：${ref}\n` : '') +
        '请按 schema 输出 JSON。',
    },
  ], 1500, input.timeoutMs, { signal: reqSignal() })
  const raw = parseJsonObject(content)
  const answer = stripMathDelims(String(raw?.answer ?? ''))
  const analysis = String(raw?.analysis ?? '').trim()
  if (!answer && !analysis) throw new ApiError(502, 'MODEL_BAD_OUTPUT', '直接答案解析输出为空')
  return {
    answer,
    analysis,
    knowledge_points: Array.isArray(raw?.knowledge_points)
      ? raw.knowledge_points.map((k: any) => String(k ?? '')).filter(Boolean).slice(0,6)
      : [],
    confidence: Number.isFinite(Number(raw?.confidence)) ? Number(raw.confidence) : null,
    basis: String(raw?.basis ?? ''),
  }
}

/**
 * 通用「提示词 + 结构化输入 → JSON」通道（官方解答抽取、逻辑分步复核、逐步判分、知识标签、联网补充）。
 * 统一经 rdfz 模型网关：有直连走直连，无直连（MODEL_MODE=platform）走宿主平台模型。
 */
export async function liveJson(role: ChatRole, input: { prompt: string; payload: string; timeoutMs: number }): Promise<any> {
  const content = await completeForRole(role, [
    { role: 'system', content: `${input.prompt}\n${JSON_ONLY}` },
    { role: 'user', content: input.payload },
  ], 4000, input.timeoutMs, { signal: reqSignal() })
  return parseJsonObject(content)
}

export async function liveFeynman(input: { prompt: string; payload: string; timeoutMs: number }): Promise<any> {
  return parseJsonObject(await completeForRole('feynman', [
    { role: 'system', content: input.prompt }, { role: 'user', content: input.payload },
  ], 2000, input.timeoutMs, { signal: reqSignal() }))
}

/**
 * 费曼追问生成：首次批改时生成，存入 feynman_probes，默认不对用户展示原文。
 * 只接收结构化上下文，不传图片、不传账号信息。
 */
export async function liveFeynmanProbe(input: { payload: string; timeoutMs: number }): Promise<{
  probes: { probe_text: string; target_error: string; key_idea: string; difficulty: number; probe_type: string; target_step?: number }[]
}> {
  // T2（v0.6.7）+ Q1（V0.7.0）：读 payload 里的 probe_kind 与 wrong_steps
  let topicMode = false
  let wrongStepsCount = 0
  try {
    const parsed = JSON.parse(input.payload)
    topicMode = parsed?.probe_kind === 'topic'
    wrongStepsCount = Array.isArray(parsed?.wrong_steps) ? parsed.wrong_steps.length : 0
  } catch {
    topicMode = false
  }
  const wrongHint =
    wrongStepsCount > 0
      ? '学生在批改页标记了做错的步骤（见 payload.wrong_steps，含步骤目标、公式与学生写法）。' +
        '必须优先以这些被标步骤作为追问靶点：直击被标步骤的错误点与关键思路，每条给出 target_step（被标步骤序号）。'
      : ''
  const relevanceRule =
    '相关性硬规则：每条追问必须落在本题上下文里——引用题干/步骤目标/公式/学生写法/错因中的具体内容（至少一处本题原词或公式片段），' +
    '让学生只能围绕这道题这一步作答；禁止空泛套话（如"这一步为什么这么做""你是怎么想的""能讲讲思路吗"），' +
    '禁止引入上下文没有的知识点、条件或另一道题；禁止脱离本次错因、关键思路与难点另起话题。'
  const systemPrompt = topicMode
    ? '你在为高中数学题设计"题目级"讲解检验追问：学生还没作答，先按这道题的知识点预设 2–3 个最容易出错的点。' +
      '每条 ≤60 字、第一人称、口语化，禁止"请解释/请说明/请指出/请回答"；只针对题目本身，不假设学生的具体错误。' +
      relevanceRule +
      '同时给出 target_error（七类错因之一）、key_idea（该知识点在这道题里为什么关键）、difficulty（1-3）。' +
      JSON_ONLY
    : '你在为一道错题设计"追问"，用途是检验学生是否真的理解，而不是让学生复述答案。' +
      '追问要直击：①本次错误所在步骤的错因；②这一步的关键思路；③本题难点。' +
      wrongHint +
      relevanceRule +
      '每条 ≤60 字、第一人称、口语化，禁止"请解释/请说明/请指出/请回答"。' +
      '同时给出 target_error（七类错因之一）、key_idea（这一步为什么必须这么做）、difficulty（1-3）。' +
      JSON_ONLY
  const content = await completeForRole(
    'feynman_probe',
    [
      { role: 'system', content: systemPrompt },
      {
        role: 'user',
        content:
          `上下文：${input.payload}\n\n按此 schema 输出：{"probes":[{"probe_text":"","target_error":"概念误用",` +
          '"key_idea":"","difficulty":2,"probe_type":"causality"' +
          (wrongStepsCount > 0 ? ',"target_step":1' : '') +
          '}]}。probe_type 取：counterexample/boundary/causality/transfer；' +
          (wrongStepsCount > 0 ? '存在被标错步时，target_step 取该条追问针对的被标步骤序号；' : '') +
          'target_error 只能取：' +
          ERROR_LABELS.join('、') +
          '。最多 3 条。',
      },
    ],
    2000,
    input.timeoutMs,
    { signal: reqSignal() },
  )
  const raw = parseJsonObject(content)
  const rows = Array.isArray(raw?.probes) ? raw.probes : []
  const probes = rows
    .map((p: any) => ({
      probe_text: String(p?.probe_text ?? '').trim(),
      target_error: String(p?.target_error ?? '').trim(),
      key_idea: String(p?.key_idea ?? '').trim(),
      difficulty: Math.min(3, Math.max(1, Number(p?.difficulty) || 2)),
      probe_type: String(p?.probe_type ?? 'causality'),
      ...(Number.isInteger(Number(p?.target_step)) ? { target_step: Number(p.target_step) } : {}),
    }))
    .filter((p: { probe_text: string }) => p.probe_text)
    .slice(0, 3)
  if (!probes.length) throw new ApiError(502, 'MODEL_BAD_OUTPUT', '追问生成结果为空')
  return { probes }
}
