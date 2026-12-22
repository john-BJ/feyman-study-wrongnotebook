/**
 * 多实例部署下的「实例错位」重试（V0.9.8 同步自扣子库 V0.9.6）：
 * rdfz.ai 托管或自建多实例时，各实例的数据目录/临时目录互相独立——刚在实例 A 创建的任务 / 确认 / 批改，
 * 下一次读请求若落到实例 B，会得到 404 NOT_FOUND（或 409 CONFIRM_REQUIRED / 404 CONFIRM_NOT_FOUND）。
 * 这类错误是瞬时的：同一请求重试几次，落到持有数据的实例即成功；超过次数才把错误抛给调用方。
 */
export interface RetryableLike {
  status?: number
  code?: string
}

export interface InstanceRetryOptions {
  /** 最多尝试次数（含首次），默认 6 */
  tries?: number
  /** 每次重试间隔（毫秒），默认 700 */
  gapMs?: number
  /** 除 404 之外额外视为「实例错位」的业务错误码（如 CONFIRM_REQUIRED） */
  codes?: string[]
  /** 测试注入：自定义等待函数 */
  sleep?: (ms: number) => Promise<void>
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export function isInstanceMiss(e: unknown, codes: string[] = []): boolean {
  const ae = e as RetryableLike | null
  if (!ae || typeof ae !== 'object') return false
  if (ae.status === 404) return true
  return typeof ae.code === 'string' && codes.includes(ae.code)
}

export async function withInstanceRetry<T>(fn: () => Promise<T>, opts: InstanceRetryOptions = {}): Promise<T> {
  const tries = Math.max(1, opts.tries ?? 6)
  const gapMs = opts.gapMs ?? 700
  const sleep = opts.sleep ?? defaultSleep
  let lastErr: unknown
  for (let i = 0; i < tries; i++) {
    try {
      return await fn()
    } catch (e) {
      lastErr = e
      if (!isInstanceMiss(e, opts.codes) || i === tries - 1) throw e
      await sleep(gapMs)
    }
  }
  throw lastErr
}