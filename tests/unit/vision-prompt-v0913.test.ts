import test from 'node:test'
import assert from 'node:assert/strict'
import { env } from '../../apps/server/src/env'
import { liveVision, VISION_SYSTEM, VISION_TASK_PROMPT, VISION_USER } from '../../apps/server/src/gateway/live'
import { breaker } from '../../apps/server/src/modules/model-gateway/circuit'

/**
 * V0.9.13：发送图片时自动附带明确任务提示词。
 * 覆盖「识别图片中的题目并转换为 LaTeX 文本、识别用户提供的题目步骤并整理为分步格式」，
 * 且每次视觉请求（含拍题/复做/多图识别的统一入口 liveVision）都把提示词与图片放在同一个 user message 中。
 */

function validVisionJson(): string {
  return JSON.stringify({
    questions: [
      {
        idx: 1,
        bbox: [0, 0, 100, 100],
        stem_text: '已知函数 f(x)=a^x',
        stem_latex: '已知函数 f(x)=a^{x}',
        question_type: 'solution',
        options: [],
        steps: [{ idx: 1, text: 'a=2', latex: 'a=2', bbox: [0, 0, 10, 10], readable: true, conf: 0.9, status: 'verified' }],
        removed_marks: [],
      },
    ],
  })
}

test('VISION_TASK_PROMPT：覆盖题目→LaTeX、步骤识别、分步格式，且作为 VISION_USER 前缀随图发送', () => {
  for (const kw of ['识别图片中的题目', 'LaTeX 文本', '题目步骤', '分步格式']) {
    assert.ok(VISION_TASK_PROMPT.includes(kw), `任务提示词应包含：${kw}`)
  }
  assert.ok(VISION_USER.startsWith(VISION_TASK_PROMPT), 'VISION_USER 应以任务提示词开头')
  assert.ok(VISION_USER.includes('"stem_latex"') && VISION_USER.includes('"steps"'), 'VISION_USER 应保留输出 schema')
  assert.ok(VISION_SYSTEM.includes('stem_latex') && VISION_SYSTEM.includes('LaTeX'), '系统提示词应约束题干 LaTeX 转换')
  assert.ok(VISION_SYSTEM.includes('分步格式') && VISION_SYSTEM.includes('latex'), '系统提示词应约束步骤分步与公式 LaTeX')
})

test('liveVision：每条视觉请求都把任务提示词与图片放在同一 user message 自动附带', async () => {
  const savedFetch = globalThis.fetch
  const savedMode = env.modelMode
  const savedProvider = env.visionProvider
  const savedKey = env.zhipu.keyGlm
  const savedSilicon = env.siliconflow.keyDeepseek
  const savedMaxAttempts = env.visionMaxAttempts
  const savedTimeout = env.visionTimeoutSec
  const savedTotal = env.visionTotalTimeoutSec
  const bodies: any[] = []
  globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
    bodies.push(JSON.parse(String(init?.body ?? '{}')))
    return new Response(JSON.stringify({ choices: [{ message: { content: validVisionJson() } }], usage: {} }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }) as unknown as typeof fetch
  env.modelMode = 'direct'
  env.visionProvider = 'zhipu'
  env.zhipu.keyGlm = 'unit-test-zhipu-key'
  env.siliconflow.keyDeepseek = ''
  env.visionMaxAttempts = 1
  env.visionTimeoutSec = 5
  env.visionTotalTimeoutSec = 5
  breaker.reset()
  try {
    const out = await liveVision({ imageBase64: 'AAAA', mime: 'image/jpeg', timeoutMs: 5000, maxAttempts: 1, totalBudgetMs: 5000 })
    assert.equal(out.questions?.[0]?.stem_latex, '已知函数 f(x)=a^{x}')
    assert.equal(bodies.length, 1, '应只发起一次视觉请求')
    const messages = bodies[0].messages as { role: string; content: any }[]
    assert.equal(messages.length, 2)
    assert.equal(messages[0].role, 'system')
    assert.ok(String(messages[0].content).includes('stem_latex'))
    assert.equal(messages[1].role, 'user')
    const parts = messages[1].content as { type: string; text?: string; image_url?: { url: string } }[]
    assert.equal(parts[0].type, 'text')
    assert.ok(parts[0].text?.startsWith(VISION_TASK_PROMPT), '图片请求首个文本块应为明确任务提示词')
    assert.ok(parts[0].text?.includes('分步格式'))
    assert.ok(parts[0].text?.includes('"questions"'))
    assert.equal(parts[1].type, 'image_url')
    assert.equal(parts[1].image_url?.url, 'data:image/jpeg;base64,AAAA')
  } finally {
    globalThis.fetch = savedFetch
    env.modelMode = savedMode
    env.visionProvider = savedProvider
    env.zhipu.keyGlm = savedKey
    env.siliconflow.keyDeepseek = savedSilicon
    env.visionMaxAttempts = savedMaxAttempts
    env.visionTimeoutSec = savedTimeout
    env.visionTotalTimeoutSec = savedTotal
    breaker.reset()
  }
})
