import test from 'node:test'
import assert from 'node:assert/strict'
import { env } from '../../apps/server/src/env'
import {
  assertProviderModelAllowed,
  isSiliconFlowAllowedModel,
  pickSiliconFlowModel,
  SILICONFLOW_ALLOWED_MODELS,
} from '../../apps/server/src/modules/model-gateway/policy'
import { targetsForRole } from '../../apps/server/src/modules/model-gateway/registry'
import { embeddingConfigState } from '../../apps/server/src/gateway/embed'

test('模型政策：硅基流动白名单仅 ASR 与 DeepSeek-V4.1-Flash', () => {
  assert.deepEqual([...SILICONFLOW_ALLOWED_MODELS].sort(), [
    'XingChenAGI/XingChenASR-V3.2-Ultra',
    'deepseek-ai/DeepSeek-V4.1-Flash',
  ].sort())
  assert.equal(isSiliconFlowAllowedModel('XingChenAGI/XingChenASR-V3.2-Ultra'), true)
  assert.equal(isSiliconFlowAllowedModel('deepseek-ai/DeepSeek-V4.1-Flash'), true)
  assert.equal(isSiliconFlowAllowedModel('GLM-5.3-Flash'), false)
  assert.equal(isSiliconFlowAllowedModel('glm-5.3-flash'), false)
  assert.equal(isSiliconFlowAllowedModel('PaddlePaddle/PaddleOCR-VL-1.5'), false)
  assert.equal(isSiliconFlowAllowedModel('BAAI/bge-m3'), false)
})

test('模型政策：禁止经硅基流动调用 GLM / PaddleOCR / 向量模型；GLM 仅可走智谱官方端点', () => {
  assert.throws(
    () => assertProviderModelAllowed('siliconflow', 'GLM-5.3-Flash', 'https://api.siliconflow.cn/v1'),
    (e: any) => e.code === 'MODEL_POLICY_DENIED',
  )
  assert.throws(
    () => assertProviderModelAllowed('siliconflow', 'PaddlePaddle/PaddleOCR-VL-1.5', 'https://api.siliconflow.cn/v1'),
    (e: any) => e.code === 'MODEL_POLICY_DENIED',
  )
  assert.throws(
    () => assertProviderModelAllowed('zhipu', 'glm-5.3-flash', 'https://api.siliconflow.cn/v1'),
    (e: any) => e.code === 'MODEL_POLICY_DENIED',
  )
  assert.doesNotThrow(() => assertProviderModelAllowed('siliconflow', 'deepseek-ai/DeepSeek-V4.1-Flash', 'https://api.siliconflow.cn/v1'))
  assert.doesNotThrow(() => assertProviderModelAllowed('siliconflow', 'XingChenAGI/XingChenASR-V3.2-Ultra', 'https://api.siliconflow.cn/v1'))
  assert.doesNotThrow(() => assertProviderModelAllowed('zhipu', 'glm-5.3-flash', 'https://open.bigmodel.cn/api/paas/v4'))
})

test('模型政策：配置错位不产生“硅基流动 + 非白名单模型”目标链', () => {
  const before = {
    keyDeepseek: env.siliconflow.keyDeepseek,
    keyGlm: env.zhipu.keyGlm,
    modelDeepseek: env.siliconflow.modelDeepseek,
    modelFeynman: env.siliconflow.modelFeynman,
    similarModel: env.similar.online.model,
  }
  env.siliconflow.keyDeepseek = 'test-deepseek-key'
  env.zhipu.keyGlm = 'test-glm-key'
  try {
    env.siliconflow.modelDeepseek = 'GLM-5.3-Flash'
    for (const role of ['reason', 'official', 'segment', 'step_audit', 'direct', 'tagging'] as const) {
      const targets = targetsForRole(role)
      assert.ok(targets.every((t) => t.provider !== 'siliconflow' || isSiliconFlowAllowedModel(t.model)), role)
      assert.equal(targets[0].provider, 'zhipu', role)
    }
    env.siliconflow.modelDeepseek = 'deepseek-ai/DeepSeek-V4.1-Flash'

    env.similar.online.model = 'glm-5.3-flash'
    assert.equal(pickSiliconFlowModel(env.similar.online.model, env.siliconflow.modelDeepseek), 'deepseek-ai/DeepSeek-V4.1-Flash')
    const sim = targetsForRole('similar_online')
    assert.equal(sim[0].provider, 'siliconflow')
    assert.equal(sim[0].model, 'deepseek-ai/DeepSeek-V4.1-Flash')
  } finally {
    env.siliconflow.keyDeepseek = before.keyDeepseek
    env.zhipu.keyGlm = before.keyGlm
    env.siliconflow.modelDeepseek = before.modelDeepseek
    env.siliconflow.modelFeynman = before.modelFeynman
    env.similar.online.model = before.similarModel
  }
})

test('模型政策：硅基流动官方端点上的非白名单向量模型停用向量路', () => {
  const before = { hostedDisabled: env.dual.hostedDisabled, mode: env.dual.mode }
  const emb = env.dual.embedding
  const beforeEmb = { provider: emb.provider, baseUrl: emb.baseUrl, model: emb.model }
  try {
    env.dual.hostedDisabled = false
    env.dual.mode = 'auto'
    Object.assign(emb, {
      provider: 'siliconflow',
      baseUrl: 'https://api.siliconflow.cn/v1',
      model: 'BAAI/bge-m3',
    })
    const st = embeddingConfigState()
    assert.equal(st.configured, false)
    assert.match(String(st.reason), /硅基流动仅允许调用/)
  } finally {
    env.dual.hostedDisabled = before.hostedDisabled
    env.dual.mode = before.mode
    Object.assign(emb, beforeEmb)
  }
})
