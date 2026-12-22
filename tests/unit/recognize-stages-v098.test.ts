import test from 'node:test'
import assert from 'node:assert/strict'
import { stageStatuses } from '../../apps/web/src/lib/recognize-stages'

// 与 RecognizeView.tsx 的 STAGES 阈值保持一致（后端 setStage：18 → 72 → 82 → 95）
const STAGES = [{ at: 18 }, { at: 72 }, { at: 82 }, { at: 95 }]
const at = (progress: number, extra: { uploaded?: boolean; succeeded?: boolean } = {}) =>
  stageStatuses(STAGES, { uploaded: extra.uploaded ?? true, progress, succeeded: extra.succeeded ?? false })

test('V0.9.8 识别阶段状态：未上传完成前全部待开始', () => {
  assert.deepEqual(stageStatuses(STAGES, { uploaded: false, progress: 0, succeeded: false }), [
    'pending',
    'pending',
    'pending',
    'pending',
  ])
  assert.deepEqual(stageStatuses([], { uploaded: true, progress: 18, succeeded: false }), [])
})

test('V0.9.8 识别阶段状态：进度刚到 18（大模型识别开始）时不能提前打勾「大模型识别」、不能提前高亮「按学生逻辑分步」', () => {
  assert.deepEqual(at(18), ['active', 'pending', 'pending', 'pending'])
  assert.deepEqual(at(0), ['active', 'pending', 'pending', 'pending'])
  assert.deepEqual(at(5), ['active', 'pending', 'pending', 'pending'])
  assert.deepEqual(at(71), ['active', 'pending', 'pending', 'pending'])
})

test('V0.9.8 识别阶段状态：进度跨过下一阶段门槛才完成，进行中始终只有一项', () => {
  assert.deepEqual(at(72), ['done', 'active', 'pending', 'pending'])
  assert.deepEqual(at(81), ['done', 'active', 'pending', 'pending'])
  assert.deepEqual(at(82), ['done', 'done', 'active', 'pending'])
  assert.deepEqual(at(94), ['done', 'done', 'active', 'pending'])
  assert.deepEqual(at(95), ['done', 'done', 'done', 'active'])
  assert.deepEqual(at(100), ['done', 'done', 'done', 'active'])
})

test('V0.9.8 识别阶段状态：任务成功（整理确认页）时前三个完成、最后一项进行中', () => {
  assert.deepEqual(at(95, { succeeded: true }), ['done', 'done', 'done', 'active'])
  assert.deepEqual(at(18, { succeeded: true }), ['done', 'done', 'done', 'active'])
})

test('V0.9.8 识别阶段状态：任意进度下 done 都在 active 之前、pending 之后，绝不出现「下一步先高亮」', () => {
  for (let p = 0; p <= 100; p += 1) {
    const s = at(p)
    const activeIdx = s.indexOf('active')
    assert.equal(s.filter((x) => x === 'active').length, 1, `progress=${p} 应恰好有一项进行中: ${s}`)
    for (let i = 0; i < activeIdx; i++) assert.equal(s[i], 'done', `progress=${p} 第 ${i} 项应已完成: ${s}`)
    for (let i = activeIdx + 1; i < s.length; i++) assert.equal(s[i], 'pending', `progress=${p} 第 ${i} 项应待开始: ${s}`)
  }
})
