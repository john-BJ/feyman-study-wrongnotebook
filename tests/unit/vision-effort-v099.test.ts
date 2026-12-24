import test from 'node:test'
import assert from 'node:assert/strict'
import { env, visionEffort } from '../../apps/server/src/env'
import { chatOnce } from '../../apps/server/src/modules/model-gateway/adapters/openai-compatible'
import { parseVisionOutput, repairModelJson } from '../../apps/server/src/gateway/live'
import type { ProviderTarget } from '../../apps/server/src/modules/model-gateway/types'

/**
 * V0.9.9（同步扣子库）：实拍整页图识别超时 / 空内容 的根因是
 * 智谱 GLM-5.3-Flash 始终思考且默认 reasoning_effort=max，复杂图把 8000 max_tokens 全烧在 reasoning 上。
 * 修复：rdfz 直连智谱的 vision 请求体带 reasoning_effort（默认 low，VISION_REASONING_EFFORT 可覆盖 low|high|max）；
 * low 档下模型偶尔把以 > 开头的文本写成 `"text"> …`（缺冒号+引号），补兜底修复 repairModelJson。
 */

const zhipuTarget = (): ProviderTarget => ({
  provider: 'zhipu',
  providerLabel: '智谱',
  baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
  key: 'test-glm-key',
  model: env.zhipu.modelGlm,
})
const siliconflowTarget = (): ProviderTarget => ({
  provider: 'siliconflow',
  providerLabel: '硅基流动',
  baseUrl: 'http://127.0.0.1:1/v1',
  key: 'test-deepseek-key',
  model: env.siliconflow.modelDeepseek,
})

test('visionEffort：默认 low，大小写/空格容错，非法值回落默认', () => {
  assert.equal(visionEffort(undefined), 'low')
  assert.equal(visionEffort(''), 'low')
  assert.equal(visionEffort(' LOW '), 'low')
  assert.equal(visionEffort('high'), 'high')
  assert.equal(visionEffort('MAX'), 'max')
  assert.equal(visionEffort('disabled'), 'low')
  assert.equal(visionEffort('thinking-off', 'high'), 'high')
})

test('chatOnce：智谱 vision 请求体带 reasoning_effort（默认 low）；非 vision 角色/非智谱目标不携带', async () => {
  const originalFetch = globalThis.fetch
  const bodies: Record<string, unknown>[] = []
  globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
    bodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>)
    return new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }], usage: {} }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }) as unknown as typeof fetch

  try {
    const messages = [{ role: 'user', content: 'ping' }] as never
    await chatOnce(zhipuTarget(), 'vision', messages, { maxTokens: 8000, timeoutMs: 5000 })
    await chatOnce(zhipuTarget(), 'reason', messages, { maxTokens: 1000, timeoutMs: 5000 })
    await chatOnce(siliconflowTarget(), 'vision', messages, { maxTokens: 8000, timeoutMs: 5000 })

    assert.equal(bodies.length, 3)
    assert.equal(bodies[0].reasoning_effort, 'low')
    assert.equal(bodies[0].max_tokens, 8000)
    assert.equal(bodies[0].temperature, 0)
    assert.equal(Object.prototype.hasOwnProperty.call(bodies[1], 'reasoning_effort'), false, '文本角色不应带 reasoning_effort')
    assert.equal(Object.prototype.hasOwnProperty.call(bodies[2], 'reasoning_effort'), false, '非智谱目标不应带 reasoning_effort')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('repairModelJson：修复 low 档实测笔误 `"text"> …`（缺冒号+引号）与末尾多余逗号，合法 JSON 不受影响', () => {
  const bad =
    '{"questions":[{"idx":1,"stem_text":"已知函数","question_type":"solution","steps":[' +
    '{"idx":1,"text":"> 正常写法","latex":"","bbox":[0,0,10,10],"readable":true,"conf":0.8,"status":"verified"},' +
    '{"idx":10,"text"> 2- 5/(3(2^x+2^{1-x}))","latex":"","bbox":[0,0,10,10],"readable":false,"conf":0.4,"status":"verified"},' +
    ']}]}'
  assert.throws(() => JSON.parse(bad), '原始输出确实不是合法 JSON（复现线上 MODEL_BAD_OUTPUT 的输入）')
  const parsed = JSON.parse(repairModelJson(bad)) as { questions: { steps: { text: string }[] }[] }
  assert.equal(parsed.questions[0].steps[0].text, '> 正常写法')
  assert.equal(parsed.questions[0].steps[1].text, '> 2- 5/(3(2^x+2^{1-x}))')
  const out = parseVisionOutput(bad)
  assert.equal(out.questions?.[0].steps.length, 2)
  assert.equal(out.questions?.[0].steps[1].text, '> 2- 5/(3(2^x+2^{1-x}))')
  assert.equal(out.questions?.[0].steps[1].readable, false)
  const good = '{"text":"> a","note":"a>b"}'
  assert.equal(repairModelJson(good), good)
})

test('repairModelJson：修复真实手写图 low 档输出 `"text">","text":"> …`（重复键残缺片段）', () => {
  // 来自随附真实手写图 tests/fixtures/vision/real-photo-2.jpg 的 low 档原始输出片段（2026-12-24 实测）
  const bad =
    '{"questions":[{"idx":1,"steps":[' +
    '{"idx":10,"text">","text":"> 2 - 5/(3+(2^x+2^{1-x}))","latex":"> 2-\\\\frac{5}{3+(2^x+2^{1-x})}",' +
    '"bbox":[500,380,620,760],"readable":false,"conf":0.35,"status":"verified"}' +
    ']}]}'
  assert.throws(() => JSON.parse(bad))
  const repaired = JSON.parse(repairModelJson(bad)) as { questions: { steps: { idx: number; text: string; latex: string }[] }[] }
  assert.equal(repaired.questions[0].steps.length, 1)
  assert.equal(repaired.questions[0].steps[0].text, '> 2 - 5/(3+(2^x+2^{1-x}))')
  assert.equal(repaired.questions[0].steps[0].latex, '> 2-\\frac{5}{3+(2^x+2^{1-x})}')
  const out = parseVisionOutput(bad)
  assert.equal(out.questions?.[0].steps[0].readable, false)
  // 合法 JSON 不应被新规则误伤
  const good = '{"questions":[],"text":"> x","other":"a > b"}'
  assert.equal(repairModelJson(good), good)
})