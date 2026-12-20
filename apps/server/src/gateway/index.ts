import { env } from '../env'
import { ApiError } from '../lib/errors'
import { logger } from '../lib/logger'
import { currentRequest, platformCompletion } from '../host'
import { asrConfigured, modelForRole, probeAsr, probeRole, providerFor, providerLabelForRole, type ModelRole } from '../model-providers'
import { liveDirectAnswer, liveFeynman, liveFeynmanProbe, liveJson, liveOcr, liveOcrFallback, liveReason, liveVision } from './live'
import type { OcrOutput, VisionOutput } from './mock'

export type Role = ModelRole
export interface CallTrace { role: string; model: string; ms: number }
export interface CallInput {
  imageBase64?: string; mime?: string; sampleId?: string | null; stemText?: string
  prompt?: string; payload?: string; isExamQuestion?: boolean
  /** feynman_probe：首次批改时生成追问所需的上下文（只传结构化字段） */
  probeContext?: string
  /** reason：联网检索得到的材料（仅文本，不含图片/个人身份） */
  evidence?: string
  /** reason：自检不一致时的修订反馈 */
  retryNote?: string
  /** direct：题型 / 选项 / 参考答案（写解析时作基准） */
  questionType?: string
  options?: { key: string; text: string }[]
  referenceAnswer?: string
}
async function withRetry<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    currentRequest().request.signal.throwIfAborted()
    try { return await run() }
    catch (error) {
      if (attempt >= 2 || !(error instanceof ApiError) || !['MODEL_UPSTREAM_BUSY', 'MODEL_UPSTREAM_ERROR', 'MODEL_EMPTY_OUTPUT'].includes(error.code)) throw error
      const signal = currentRequest().request.signal
      await new Promise<void>((resolve, reject) => {
        const onAbort = () => { clearTimeout(timer); reject(signal.reason) }
        const timer = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve() }, 600 * 2 ** attempt)
        signal.addEventListener('abort', onAbort, { once: true })
        if (signal.aborted) onAbort()
      })
    }
  }
}
export async function call<T>(role: Role, input: CallInput, trace: CallTrace[] = []): Promise<T> {
  const started = Date.now()
  try {
    let result: unknown
    if (role === 'ocr') {
      if (!input.imageBase64 || !input.mime) throw new ApiError(400, 'MISSING_IMAGE', '缺少图片数据')
      const image = { imageBase64: input.imageBase64, mime: input.mime, timeoutMs: env.ocrTimeoutSec * 1000 }
      try { result = await withRetry(() => liveOcr(image)) }
      catch (error) {
        currentRequest().request.signal.throwIfAborted()
        if (error instanceof ApiError && error.code === 'OCR_BLANK_IMAGE') throw error
        result = await liveOcrFallback({ ...image, timeoutMs: env.llmTimeoutSec * 1000 })
      }
    } else if (role === 'vision') {
      if (!input.imageBase64 || !input.mime) throw new ApiError(400, 'MISSING_IMAGE', '缺少图片数据')
      result = await withRetry(() => liveVision({ imageBase64: input.imageBase64!, mime: input.mime!, timeoutMs: env.visionTimeoutSec * 1000 }))
    } else if (role === 'feynman_probe') {
      if (!input.probeContext) throw new ApiError(400, 'MISSING_PROBE_CONTEXT', '缺少追问上下文')
      result = await withRetry(() => liveFeynmanProbe({ payload: input.probeContext!, timeoutMs: env.llmTimeoutSec * 1000 }))
    } else if (role === 'feynman') {
      if (!input.prompt || !input.payload) throw new ApiError(400, 'MISSING_PROMPT', '缺少费曼评分参数')
      result = await withRetry(() => liveFeynman({ prompt: input.prompt!, payload: input.payload!, timeoutMs: env.llmTimeoutSec * 1000 }))
    } else if (role === 'official' || role === 'segment' || role === 'step_audit' || role === 'tagging' || role === 'similar_online') {
      if (!input.prompt || !input.payload) throw new ApiError(400, 'MISSING_PROMPT', '缺少结构化任务参数')
      const timeoutMs = role === 'similar_online' ? env.similar.online.timeoutMs : env.llmTimeoutSec * 1000
      result = await withRetry(() => liveJson(role, { prompt: input.prompt!, payload: input.payload!, timeoutMs }))
    } else if (role === 'direct') {
      if (!input.stemText) throw new ApiError(400, 'MISSING_STEM', '缺少题干文本')
      result = await withRetry(() => liveDirectAnswer({
        stemText: input.stemText!,
        questionType: input.questionType ?? 'unknown',
        options: input.options ?? [],
        referenceAnswer: input.referenceAnswer,
        timeoutMs: env.llmTimeoutSec * 1000,
      }))
    } else if (input.prompt && input.payload) {
      result = await withRetry(() => liveFeynman({ prompt: input.prompt!, payload: input.payload!, timeoutMs: env.llmTimeoutSec * 1000 }))
    } else {
      if (!input.stemText) throw new ApiError(400, 'MISSING_STEM', '缺少题干文本')
      result = await withRetry(() => liveReason({
        stemText: input.stemText!,
        evidence: input.evidence,
        retryNote: input.retryNote,
        timeoutMs: env.llmTimeoutSec * 1000,
      }))
    }
    return result as T
  } finally {
    const ms = Date.now() - started
    const model = modelForRole(role)
    trace.push({ role, model, ms })
    logger.info({ role, model, provider: providerLabelForRole(role), ms, mode: 'live' }, 'gateway.call')
  }
}
export function gatewayMode() {
  const direct = env.modelMode !== 'platform' && (['ocr', 'vision', 'reason', 'feynman', 'feynman_probe'] as const).some((role) => providerFor(role))
  return {
    mode: 'live',
    provider: direct ? (env.modelMode === 'direct' ? '直连模型（硅基流动 / 智谱）' : '直连模型（硅基流动 / 智谱），失败回退平台') : '宿主模型服务',
    models: {
      ocr: modelForRole('ocr'),
      vision: modelForRole('vision'),
      reason: modelForRole('reason'),
      feynman: modelForRole('feynman'),
      feynman_probe: modelForRole('feynman_probe'),
      official: modelForRole('official'),
      segment: modelForRole('segment'),
      step_audit: modelForRole('step_audit'),
      direct: modelForRole('direct'),
      tagging: modelForRole('tagging'),
      similar_online: modelForRole('similar_online'),
      asr: asrConfigured() ? env.siliconflow.modelAsr : 'unavailable',
    },
  }
}
export type { OcrOutput, VisionOutput }
export interface ProviderHealth {
  role: Role | 'asr'
  label: string
  model: string
  configured: boolean
  status: 'ok' | 'failed' | 'unconfigured' | 'unverified' | 'unauthenticated'
  latency_ms?: number
  error?: string
}

interface PlatformProbeFailure {
  status: 'failed' | 'unauthenticated'
  error: string
}

function isUnauthenticatedError(error: unknown): boolean {
  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 403) return true
    if (['UNAUTHORIZED', 'REQUEST_REQUIRED'].includes(error.code)) return true
  }
  const raw = error as { status?: unknown; statusCode?: unknown; code?: unknown; message?: unknown } | null
  const status = Number(raw?.status ?? raw?.statusCode)
  if (status === 401 || status === 403) return true
  const code = typeof raw?.code === 'string' ? raw.code.toUpperCase() : ''
  if (['UNAUTHORIZED', 'REQUEST_REQUIRED'].includes(code)) return true
  const message = typeof raw?.message === 'string' ? raw.message : ''
  return /未登录|请先确认学生身份|请先.*登录|unauthori[sz]ed/i.test(message)
}

function classifyPlatformProbeFailure(error: unknown): PlatformProbeFailure {
  if (isUnauthenticatedError(error)) {
    // 401/403：请求没有可用的学生身份，与模型自身异常分开提示，避免误导用户去改模型配置
    return { status: 'unauthenticated', error: '尚未登录学生身份，请先完成学生登录后再测试连接' }
  }
  if (error instanceof ApiError && error.code === 'MODEL_EMPTY_OUTPUT') {
    return { status: 'failed', error: '宿主模型未返回可用内容（可能被思考过程耗尽 token），请稍后重试' }
  }
  return { status: 'failed', error: '宿主模型请求失败，请稍后重试' }
}

export async function healthCheck() {
  const defs: { role: ModelRole; label: string }[] = [
    { role: 'ocr', label: '印刷体识别' },
    { role: 'vision', label: '手写识别' },
    { role: 'reason', label: '解题与核验' },
    { role: 'feynman', label: '费曼评分' },
  ]
  // 未配置直连的通道统一走宿主平台模型探活一次；
  // 共享同一个 probe Promise，避免并发调用时其它通道在探活结束前误报 ok。
  let platformProbe: Promise<PlatformProbeFailure | null> | undefined
  const checkPlatform = () => {
    platformProbe ??= (async () => {
      const started = Date.now()
      try {
        // 宿主模型默认开启思考：maxTokens=1 会被思考 token 吃光导致 content 为空（MODEL_EMPTY_OUTPUT）。
        // 使用 64 预留思考 + 实际输出预算，探活消息仍不含任何题目或学生数据。
        await platformCompletion([{ role: 'user', content: 'ping' }], 64, 12000)
        return null
      } catch (error) {
        logger.warn({ err: error instanceof Error ? error.message : String(error), ms: Date.now() - started }, 'platform model health probe failed')
        return classifyPlatformProbeFailure(error)
      }
    })()
    return platformProbe
  }
  const providers: ProviderHealth[] = await Promise.all(
    defs.map(async ({ role, label }): Promise<ProviderHealth> => {
      if (!providerFor(role)) {
        const failure = await checkPlatform()
        return {
          role,
          label,
          model: 'platform-selected',
          configured: true,
          status: failure ? failure.status : 'ok',
          error: failure?.error,
        }
      }
      const probe = await probeRole(role)
      return {
        role,
        label,
        model: probe.model,
        configured: probe.configured,
        status: probe.ok ? 'ok' : 'failed',
        latency_ms: probe.ms,
        error: probe.ok ? undefined : probe.error ?? '连接失败',
      }
    }),
  )
  // 新增业务角色（official/segment/step_audit/direct/tagging）与 reason 共用同一目标链（同一 deepseek 模型）：
  // 复用 reason 的探活结果，避免同一 provider 重复探活；similar_online 配了独立模型时单独探活。
  const reasonEntry = providers.find((p) => p.role === 'reason')
  if (reasonEntry) {
    const extra: { role: ModelRole; label: string }[] = [
      { role: 'official', label: '官方解答抽取' },
      { role: 'segment', label: '逻辑分步' },
      { role: 'step_audit', label: '逐步判分' },
      { role: 'direct', label: '直接答案解析' },
      { role: 'tagging', label: '知识标签' },
    ]
    for (const { role, label } of extra) providers.push({ ...reasonEntry, role, label })
    if (env.similar.online.model && env.similar.online.model !== env.siliconflow.modelDeepseek && providerFor('similar_online')) {
      const probe = await probeRole('similar_online')
      providers.push({
        role: 'similar_online',
        label: '类似题联网补充',
        model: probe.model,
        configured: probe.configured,
        status: probe.ok ? 'ok' : 'failed',
        latency_ms: probe.ms,
        error: probe.ok ? undefined : probe.error ?? '连接失败',
      })
    } else {
      providers.push({ ...reasonEntry, role: 'similar_online', label: '类似题联网补充' })
    }
  }
  const asr = await probeAsr()
  providers.push({
    role: 'asr',
    label: '语音转写',
    model: asr.model,
    configured: asr.configured,
    status: asr.ok ? 'ok' : asr.configured ? 'failed' : 'unconfigured',
    latency_ms: asr.ms || undefined,
    error: asr.ok ? undefined : asr.error,
  })
  return {
    mode: 'live',
    // 可选通道（如未配置的 ASR）不阻断主流程就绪；已配置但探活失败仍视为未就绪。
    live_ready: providers.every((p) => p.status === 'ok' || p.status === 'unconfigured'),
    providers,
    checked_at: new Date().toISOString(),
  }
}
