import test from 'node:test'
import assert from 'node:assert/strict'
import { decideDual } from '../../apps/server/src/locate/dual'
import { startPrefetch } from '../../apps/server/src/modules/answer-prefetch'

/** V0.9.11：异常 A/B 修复（排查报告 20261224）的纯函数断言 */

test('decideDual：向量不可用原因归类透传到 reason_code（hosted_disabled）', () => {
  const f = [{ source: 'self_built_bank' as const, question_id: 'B', score: 0.9 }]
  const out = decideDual({
    fingerprint: f,
    vector: [],
    vectorAvailable: false,
    vectorUnavailableReason: '托管环境未启用向量通道',
    vectorUnavailableCode: 'hosted_disabled',
  })
  assert.equal(out.decision, 'degraded_single')
  assert.equal(out.reason_code, 'hosted_disabled')
  assert.equal(out.hit, true)
})

test('decideDual：未给 code 时 reason_code 为 null（兼容旧调用）', () => {
  const out = decideDual({ fingerprint: [], vector: [], vectorAvailable: false })
  assert.equal(out.decision, 'degraded_single')
  assert.equal(out.reason_code, null)
})

test('startPrefetch：空题干 → status=skipped，official 给 skipped + notice（不再为 null）', () => {
  const snap = startPrefetch('task-empty-stem-qa', '   ')
  assert.equal(snap.status, 'skipped')
  assert.ok(snap.official, 'official 快照不应为 null')
  assert.equal(snap.official!.state, 'skipped')
  assert.match(String(snap.official!.notice), /题干为空/)
})