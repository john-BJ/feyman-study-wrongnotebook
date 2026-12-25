import { ApiError } from '../../lib/errors'

/**
 * 模型调用合规口径（唯一事实来源，3 站一致）：
 * - 硅基流动 API 仅可调用 XingChenAGI/XingChenASR-V3.2-Ultra（ASR）与
 *   deepseek-ai/DeepSeek-V4.1-Flash；禁止通过硅基流动调用 GLM-5.3 / GLM-5.3-Flash；
 * - GLM-5.3-Flash 仅可通过智谱官方平台 API 调用。
 */
export const SILICONFLOW_ALLOWED_MODELS = [
  'XingChenAGI/XingChenASR-V3.2-Ultra',
  'deepseek-ai/DeepSeek-V4.1-Flash',
] as const

export function isSiliconFlowAllowedModel(model: string): boolean {
  return (SILICONFLOW_ALLOWED_MODELS as readonly string[]).includes(String(model ?? '').trim())
}

/** 是否为硅基流动端点（官方域名或包含 siliconflow 的地址） */
export function isSiliconFlowEndpoint(baseUrl: string): boolean {
  try {
    const host = new URL(baseUrl).hostname.toLowerCase()
    return host === 'api.siliconflow.cn' || host.endsWith('.siliconflow.cn') || host.includes('siliconflow')
  } catch {
    return false
  }
}

/** 按供应商校验：硅基流动只允许白名单模型；GLM 系列只允许走智谱（且智谱端点不可指向硅基流动） */
export function assertProviderModelAllowed(provider: string, model: string, baseUrl = ''): void {
  const m = String(model ?? '').trim()
  if (provider === 'siliconflow' && !isSiliconFlowAllowedModel(m)) {
    throw new ApiError(
      403,
      'MODEL_POLICY_DENIED',
      '模型路由被策略拒绝',
      `硅基流动仅允许调用 XingChenAGI/XingChenASR-V3.2-Ultra 与 deepseek-ai/DeepSeek-V4.1-Flash，已拦截模型 ${m}`,
    )
  }
  if (/glm/i.test(m) && provider !== 'zhipu') {
    throw new ApiError(403, 'MODEL_POLICY_DENIED', '模型路由被策略拒绝', 'GLM-5.3-Flash 仅可通过智谱官方平台 API 调用')
  }
  if (provider === 'zhipu' && isSiliconFlowEndpoint(baseUrl)) {
    throw new ApiError(403, 'MODEL_POLICY_DENIED', '模型路由被策略拒绝', 'GLM-5.3-Flash 仅可通过智谱官方平台 API 调用，禁止发往硅基流动端点')
  }
}

/** similar_online 等可覆盖模型：非白名单覆盖项一律回退到默认 DeepSeek 模型 */
export function pickSiliconFlowModel(override: string | undefined, fallback: string): string {
  const m = String(override ?? '').trim()
  return m && isSiliconFlowAllowedModel(m) ? m : fallback
}
