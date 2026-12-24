import test from 'node:test'
import assert from 'node:assert/strict'
import { env } from '../../apps/server/src/env'
import { call } from '../../apps/server/src/gateway/index'
import { liveVision } from '../../apps/server/src/gateway/live'
import { breaker } from '../../apps/server/src/modules/model-gateway/circuit'

/**
 * V0.9.9 实拍手写图稳定性：liveVision 是 vision 唯一重试层。
 * - model-gateway 内层 maxRetries 固定 0（不再 3×2 层放大成 6 次调用 / 15 分钟）；
 * - 最多 VISION_MAX_ATTEMPTS 次、总预算 VISION_TOTAL_TIMEOUT_SEC（默认 120s < 前端 pollTask 180s）；
 * - 空输出 / 畸形 JSON（MODEL_BAD_OUTPUT）在同一次 liveVision 预算内重试一次。
 */

function validVisionJson(): string {
  return JSON.stringify({
    questions: [
      {
        sub_id: 'q1',
        idx: 1,
        bbox: [0, 0, 100, 100],
        stem_text: '测试题干',
        question_type: 'solution',
        options: [],
        steps: [{ idx: 1, text: 'a=2', latex: 'a=2', bbox: [0, 0, 10, 10], readable: true, conf: 0.9, status: 'verified' }],
        removed_marks: [],
      },
    ],
    stem_text: '测试题干',
    steps: [{ idx: 1, text: 'a=2', latex: 'a=2', bbox: [0, 0, 10, 10], readable: true, conf: 0.9, status: 'verified' }],
    removed_marks: [],
  })
}

function responseWith(content: string): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }], usage: {} }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

async function withEnvAndFetch(
  patch: Partial<typeof env>,
  fakeFetch: typeof fetch,
  run: () => Promise<void>,
): Promise<void> {
  const saved: Record<string, unknown> = {}
  for (const key of Object.keys(patch)) saved[key] = (env as any)[key]
  const savedFetch = globalThis.fetch
  const savedModelMode = env.modelMode
  const savedKey = env.zhipu.keyGlm
  const savedSilicon = env.siliconflow.keyDeepseek
  const savedProvider = env.visionProvider
  Object.assign(env, patch)
  env.modelMode = 'direct'
  env.visionProvider = 'zhipu'
  env.zhipu.keyGlm = 'unit-test-zhipu-key'
  // 只保留智谱目标，精确断言 liveVision 尝试次数（避免 siliconflow 兜底混入计数）
  env.siliconflow.keyDeepseek = ''
  // 避免上一条用例的熔断器/缓存影响计数
  breaker.reset()
  globalThis.fetch = fakeFetch
  try {
    await run()
  } finally {
    globalThis.fetch = savedFetch
    breaker.reset()
    env.modelMode = savedModelMode
    env.zhipu.keyGlm = savedKey
    env.siliconflow.keyDeepseek = savedSilicon
    env.visionProvider = savedProvider
    for (const key of Object.keys(saved)) (env as any)[key] = saved[key]
  }
}

test('liveVision：单层重试——空输出后重试一次成功，总调用数 2（不乘 model-gateway 内层重试）', async () => {
  let calls = 0
  const fakeFetch = (async () => {
    calls += 1
    if (calls === 1) return responseWith('') // MODEL_EMPTY_OUTPUT
    return responseWith(validVisionJson())
  }) as unknown as typeof fetch
  await withEnvAndFetch(
    { visionMaxAttempts: 2, visionTimeoutSec: 5, visionTotalTimeoutSec: 10, gatewayMaxRetries: 1 },
    fakeFetch,
    async () => {
      const out = await liveVision({ imageBase64: 'AAAA', mime: 'image/jpeg', timeoutMs: 5000, maxAttempts: 2, totalBudgetMs: 10000 })
      assert.equal(calls, 2)
      assert.equal(out.questions?.[0].stem_text, '测试题干')
      assert.equal(out.steps.length, 1)
    },
  )
})

test('liveVision：畸形 JSON（MODEL_BAD_OUTPUT）在同层预算内重试并通过修复兜底解析', async () => {
  let calls = 0
  const malformed = '{"questions":[{"idx":1,"steps":[{"idx":10,"text">","text":"> 2 - 5/(3+(2^x+2^{1-x}))","latex":"","bbox":[0,0,10,10],"readable":false,"conf":0.3,"status":"verified"}]}]}'
  const fakeFetch = (async () => {
    calls += 1
    if (calls === 1) return responseWith('{"questions": [broken json')
    return responseWith(malformed)
  }) as unknown as typeof fetch
  await withEnvAndFetch({ visionMaxAttempts: 2, visionTimeoutSec: 5, visionTotalTimeoutSec: 10 }, fakeFetch, async () => {
    const out = await liveVision({ imageBase64: 'AAAA', mime: 'image/jpeg', timeoutMs: 5000, maxAttempts: 2, totalBudgetMs: 10000 })
    assert.equal(calls, 2)
    assert.equal(out.questions?.[0].steps[0].text, '> 2 - 5/(3+(2^x+2^{1-x}))')
  })
})

test('liveVision：持续失败时最多尝试 VISION_MAX_ATTEMPTS 次并返回最后错误（非 6 次放大）', async () => {
  let calls = 0
  const fakeFetch = (async () => {
    calls += 1
    return new Response(JSON.stringify({ error: { message: 'busy' } }), { status: 503, headers: { 'content-type': 'application/json' } })
  }) as unknown as typeof fetch
  await withEnvAndFetch({ visionMaxAttempts: 2, visionTimeoutSec: 5, visionTotalTimeoutSec: 10, gatewayMaxRetries: 1 }, fakeFetch, async () => {
    await assert.rejects(
      () => liveVision({ imageBase64: 'AAAA', mime: 'image/jpeg', timeoutMs: 5000, maxAttempts: 2, totalBudgetMs: 10000 }),
      (e: any) => e?.code === 'MODEL_UPSTREAM_BUSY',
    )
    assert.equal(calls, 2)
  })
})

test('gateway.call(vision)：不再叠加外层 withRetry，持续 503 时 fetch 次数等于 VISION_MAX_ATTEMPTS（2）而非 3×2=6', async () => {
  let calls = 0
  const fakeFetch = (async () => {
    calls += 1
    return new Response(JSON.stringify({ error: { message: 'busy' } }), { status: 503, headers: { 'content-type': 'application/json' } })
  }) as unknown as typeof fetch
  await withEnvAndFetch({ visionMaxAttempts: 2, visionTimeoutSec: 5, visionTotalTimeoutSec: 10, gatewayMaxRetries: 1 }, fakeFetch, async () => {
    await assert.rejects(
      () => call('vision', { imageBase64: 'AAAA', mime: 'image/jpeg' }, []),
      (e: any) => e?.code === 'MODEL_UPSTREAM_BUSY',
    )
    assert.equal(calls, 2)
  })
})

test('liveVision：上游挂起时受单次超时 + 总预算约束，返回 MODEL_TIMEOUT 且不无限等待', async () => {
  let calls = 0
  const fakeFetch = ((_url: unknown, init?: { signal?: AbortSignal }) => {
    calls += 1
    return new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal
      const onAbort = () => {
        const err = new Error('aborted')
        err.name = 'AbortError'
        reject(err)
      }
      if (signal?.aborted) onAbort()
      else signal?.addEventListener('abort', onAbort, { once: true })
    })
  }) as unknown as typeof fetch
  await withEnvAndFetch({ visionMaxAttempts: 2, visionTimeoutSec: 0.15, visionTotalTimeoutSec: 1.2, gatewayMaxRetries: 1 }, fakeFetch, async () => {
    const started = Date.now()
    await assert.rejects(
      () => liveVision({ imageBase64: 'AAAA', mime: 'image/jpeg', timeoutMs: 150, maxAttempts: 2, totalBudgetMs: 1200 }),
      (e: any) => e?.code === 'MODEL_TIMEOUT' && e?.status === 504,
    )
    const elapsed = Date.now() - started
    assert.ok(calls <= 2, `应最多 2 次尝试，实际 ${calls}`)
    assert.ok(elapsed < 1100, `总耗时应受 1200ms 预算约束，实际 ${elapsed}ms`)
  })
})
