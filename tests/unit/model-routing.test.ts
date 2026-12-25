import test from 'node:test'
import assert from 'node:assert/strict'
import { env } from '../../apps/server/src/env'
import { targetsForRole } from '../../apps/server/src/modules/model-gateway/registry'
import { gatewayMode } from '../../apps/server/src/gateway'

/**
 * rdfz 模型路由测试（按 rdfz 网关架构改写自主库 model-routing.test.ts）：
 * - 有直连密钥（MODEL_MODE=auto/direct）时按角色目标链路由；
 * - 无直连密钥（默认/托管 platform）时目标链为空，统一回退宿主平台模型（platform-selected）。
 */

const TEXT_ROLES = ['reason', 'feynman', 'feynman_probe', 'official', 'segment', 'step_audit', 'direct', 'tagging', 'similar_online'] as const

test('默认（未配置直连密钥）：所有直连角色无目标，gatewayMode 标出全部角色且走宿主平台模型', () => {
  const before = { ...env.siliconflow }
  const beforeGlm = env.zhipu.keyGlm
  env.siliconflow.keyDeepseek = ''
  env.siliconflow.keyAsr = ''
  env.zhipu.keyGlm = ''
  try {
    for (const role of TEXT_ROLES) assert.equal(targetsForRole(role).length, 0, role)
    const mode = gatewayMode()
    assert.equal(mode.mode, 'live')
    assert.equal(mode.models.reason, 'platform-selected')
    assert.equal(mode.models.official, 'platform-selected')
    assert.equal(mode.models.direct, 'platform-selected')
    assert.equal(mode.models.tagging, 'platform-selected')
    assert.equal(mode.models.similar_online, 'platform-selected')
    assert.equal(mode.models.asr, 'unavailable')
  } finally {
    Object.assign(env.siliconflow, before)
    env.zhipu.keyGlm = beforeGlm
  }
})

test('直连模式：文本/推理类角色（含主库新增 6 角色）统一走 DeepSeek', () => {
  const before = { keyDeepseek: env.siliconflow.keyDeepseek, keyGlm: env.zhipu.keyGlm }
  env.siliconflow.keyDeepseek = 'test-deepseek-key'
  env.zhipu.keyGlm = 'test-glm-key'
  try {
    for (const role of TEXT_ROLES) {
      const targets = targetsForRole(role)
      assert.ok(targets.length > 0, role)
      assert.equal(targets[0].provider, 'siliconflow', role)
      assert.equal(targets[0].key, env.siliconflow.keyDeepseek, role)
      assert.equal(targets[0].model, env.siliconflow.modelDeepseek, role)
      assert.ok(targets[0].model.includes('DeepSeek'), `${role} model=${targets[0].model}`)
    }
  } finally {
    env.siliconflow.keyDeepseek = before.keyDeepseek
    env.zhipu.keyGlm = before.keyGlm
  }
})

test('直连模式：照片识别角色包含智谱 GLM 视觉通道（手写识别默认 GLM）；/v1/ocr 走白名单 DeepSeek→GLM', () => {
  const before = { keyDeepseek: env.siliconflow.keyDeepseek, keyGlm: env.zhipu.keyGlm }
  env.siliconflow.keyDeepseek = 'test-deepseek-key'
  env.zhipu.keyGlm = 'test-glm-key'
  try {
    const vision = targetsForRole('vision')
    assert.ok(vision.length > 0)
    const zp = vision.find((t) => t.provider === 'zhipu')
    assert.ok(zp, 'vision 目标链应包含智谱')
    assert.equal(zp!.model, env.zhipu.modelGlm)
    const ocr = targetsForRole('ocr')
    assert.equal(ocr[0].provider, 'siliconflow')
    assert.equal(ocr[0].model, 'deepseek-ai/DeepSeek-V4.1-Flash')
    assert.ok(ocr.some((t) => t.provider === 'zhipu' && t.model === env.zhipu.modelGlm), 'ocr 兜底应包含智谱')
    assert.ok(!ocr.some((t) => /PaddleOCR/i.test(t.model)), '不再通过硅基流动调用 PaddleOCR-VL')
    assert.ok(!targetsForRole('reason')[0].model.toLowerCase().includes('qwen'))
  } finally {
    env.siliconflow.keyDeepseek = before.keyDeepseek
    env.zhipu.keyGlm = before.keyGlm
  }
})

test('直连模式：ASR 保留专用语音模型（例外）', () => {
  const before = { keyAsr: env.siliconflow.keyAsr }
  env.siliconflow.keyAsr = 'test-asr-key'
  try {
    const targets = targetsForRole('asr')
    assert.equal(targets.length, 1)
    assert.equal(targets[0].provider, 'siliconflow')
    assert.equal(targets[0].key, env.siliconflow.keyAsr)
    assert.equal(targets[0].model, env.siliconflow.modelAsr)
  } finally {
    env.siliconflow.keyAsr = before.keyAsr
  }
})
