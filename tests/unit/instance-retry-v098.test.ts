import test from 'node:test'
import assert from 'node:assert/strict'
import { isInstanceMiss, withInstanceRetry } from '../../apps/web/src/lib/transient'

const err = (status: number, code: string) => Object.assign(new Error(code), { status, code })

test('V0.9.8 多实例错位重试：404 与指定业务码判定为可重试', () => {
  assert.equal(isInstanceMiss(err(404, 'NOT_FOUND')), true)
  assert.equal(isInstanceMiss(err(409, 'CONFIRM_REQUIRED')), false)
  assert.equal(isInstanceMiss(err(409, 'CONFIRM_REQUIRED'), ['CONFIRM_REQUIRED']), true)
  assert.equal(isInstanceMiss(err(500, 'INTERNAL')), false)
  assert.equal(isInstanceMiss(null), false)
  assert.equal(isInstanceMiss('oops'), false)
})

test('V0.9.8 多实例错位重试：前两次 404、第三次成功 → 返回结果并等待两次', async () => {
  let calls = 0
  const sleeps: number[] = []
  const out = await withInstanceRetry(
    async () => {
      calls++
      if (calls < 3) throw err(404, 'NOT_FOUND')
      return 'ok'
    },
    { tries: 6, gapMs: 123, sleep: async (ms) => void sleeps.push(ms) },
  )
  assert.equal(out, 'ok')
  assert.equal(calls, 3)
  assert.deepEqual(sleeps, [123, 123])
})

test('V0.9.8 多实例错位重试：持续 404 → 用尽次数后抛出原错误', async () => {
  let calls = 0
  await assert.rejects(
    () =>
      withInstanceRetry(
        async () => {
          calls++
          throw err(404, 'NOT_FOUND')
        },
        { tries: 4, gapMs: 1, sleep: async () => {} },
      ),
    (e: any) => e.status === 404 && e.code === 'NOT_FOUND',
  )
  assert.equal(calls, 4)
})

test('V0.9.8 多实例错位重试：非错位错误（500）立即抛出、不重试；codes 指定后 409 可重试', async () => {
  let calls = 0
  await assert.rejects(
    () =>
      withInstanceRetry(
        async () => {
          calls++
          throw err(500, 'INTERNAL')
        },
        { tries: 5, gapMs: 1, sleep: async () => {} },
      ),
    /INTERNAL/,
  )
  assert.equal(calls, 1)

  let c2 = 0
  const out = await withInstanceRetry(
    async () => {
      c2++
      if (c2 === 1) throw err(409, 'CONFIRM_REQUIRED')
      return 42
    },
    { codes: ['CONFIRM_REQUIRED'], tries: 3, gapMs: 1, sleep: async () => {} },
  )
  assert.equal(out, 42)
  assert.equal(c2, 2)
})
