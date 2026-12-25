import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { env } from '../../apps/server/src/env'
import { lessonRequests } from '../../apps/server/src/host'
import { gradeConfirmed } from '../../apps/server/src/grade/service'
import { judgeNodes } from '../../apps/server/src/modules/judge'
import { auditStudentSteps } from '../../apps/server/src/modules/steps/audit'
import { startPrefetch, awaitModelPrefetch } from '../../apps/server/src/modules/answer-prefetch'
import { breaker } from '../../apps/server/src/modules/model-gateway/circuit'
import type { ConfirmedSolution, SolutionNode } from '../../apps/server/src/types'

/**
 * V0.9.14：批改 + 标答生成并行优化
 * - gradeConfirmed：节点级判题（reason）与逐步审计（step_audit）并行发起，输出与串行口径一致、model_trace 顺序稳定；
 * - 并发稳定性：多路批改同时运行无串扰；任一模型失败按既有降级路径兜底，不阻断批改；
 * - 标答生成：定位阶段复用识别期在飞的模型解答，不重复发起解题 AI 请求。
 */

const SOLVE_JSON = JSON.stringify({
  total_steps: 2,
  method: '测试方法',
  answer: 'x=2, y=3',
  knowledge_points: ['测试知识点'],
  nodes: [
    { node_id: 'n1', goal: '求 x 的值', formula: 'x=2', depends_on: [], common_errors: ['计算失误'], stage: '求解', summary: '求出 x 的值', pass_criteria: '写出 x=2 并说明理由' },
    { node_id: 'n2', goal: '求 y 的值', formula: 'y=3', depends_on: ['n1'], common_errors: ['计算失误'], stage: '求解', summary: '求出 y 的值', pass_criteria: '写出 y=3' },
  ],
  derivation: [
    { text: '由条件得', latex: 'x=2' },
    { text: '所以', latex: 'x=2, y=3' },
  ],
  confidence: 0.9,
  basis: '测试',
})

interface Fixture {
  port: number
  stats: { judge: number; audit: number; solve: number; inflight: number; maxInflight: number; overlap: number }
  delays: { judge: number; audit: number; solve: number }
  fail: { judge: boolean; audit: boolean }
  reset(): void
}

let fixturePromise: Promise<Fixture> | null = null
let activeServer: http.Server | undefined
after(async () => {
  if (activeServer) await new Promise<void>((resolve) => activeServer!.close(() => resolve()))
})

function ensureFixture(): Promise<Fixture> {
  fixturePromise ??= (async () => {
    const stats = { judge: 0, audit: 0, solve: 0, inflight: 0, maxInflight: 0, overlap: 0 }
    const delays = { judge: 40, audit: 30, solve: 40 }
    const fail = { judge: false, audit: false }
    const active: string[] = []
    const server = http.createServer((req, res) => {
      let raw = ''
      req.on('data', (c) => { raw += c })
      req.on('end', () => {
        let body: any = {}
        try { body = JSON.parse(raw || '{}') } catch { body = {} }
        const msgs = Array.isArray(body?.messages) ? body.messages : []
        const sys = String(msgs[0]?.content ?? '')
        const usr = String(msgs[1]?.content ?? '')
        const kind = sys.includes('按判据逐条判题的执行器')
          ? 'judge'
          : sys.includes('逐步判题器')
            ? 'audit'
            : sys.includes('高中数学解题助手')
              ? 'solve'
              : 'other'
        if (kind === 'judge') stats.judge++
        if (kind === 'audit') stats.audit++
        if (kind === 'solve') stats.solve++
        if ((kind === 'judge' || kind === 'audit') && active.includes(kind === 'judge' ? 'audit' : 'judge')) stats.overlap++
        if (kind === 'judge' && fail.judge) {
          res.writeHead(401, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ error: { message: 'fake judge unauthorized' } }))
          return
        }
        if (kind === 'audit' && fail.audit) {
          res.writeHead(401, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ error: { message: 'fake audit unauthorized' } }))
          return
        }
        let content = JSON.stringify({ ok: true })
        if (kind === 'judge') {
          let verdicts: any[] = []
          try {
            const data = JSON.parse(usr)
            verdicts = (data.items ?? []).map((it: any) => ({ k: it.k, verdict: 'correct', evidence: `满足判据：${it.goal}` }))
          } catch { /* ignore */ }
          content = JSON.stringify({ verdicts })
        } else if (kind === 'audit') {
          let items: any[] = []
          try {
            const data = JSON.parse(usr)
            items = (data.align ?? []).map((a: any) => ({
              step: a.step,
              verdict: a.step === 2 ? 'wrong' : 'correct',
              reason: a.step === 2 ? '第二步代入计算错误' : '本步数学上成立',
              label: a.step === 2 ? '计算失误' : null,
              logic_ok: a.step !== 2,
            }))
          } catch { /* ignore */ }
          content = JSON.stringify({ items })
        } else if (kind === 'solve') {
          content = SOLVE_JSON
        }
        stats.inflight++
        stats.maxInflight = Math.max(stats.maxInflight, stats.inflight)
        active.push(kind)
        const delay = kind === 'judge' ? delays.judge : kind === 'audit' ? delays.audit : delays.solve
        setTimeout(() => {
          const i = active.indexOf(kind)
          if (i >= 0) active.splice(i, 1)
          stats.inflight--
          res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
          res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }], usage: { total_tokens: 42 } }))
        }, delay)
      })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    activeServer = server
    const port = (server.address() as { port: number }).port
    env.modelMode = 'direct'
    env.siliconflow.baseUrl = `http://127.0.0.1:${port}/v1`
    env.siliconflow.keyDeepseek = 'unit-test-grade-key'
    env.siliconflow.modelDeepseek = 'deepseek-ai/DeepSeek-V4.1-Flash'
    env.siliconflow.keyAsr = ''
    env.zhipu.keyGlm = ''
    env.gatewayMaxRetries = 0
    env.steps.auditAi = true
    breaker.reset()
    return {
      port,
      stats,
      delays,
      fail,
      reset() {
        stats.judge = 0
        stats.audit = 0
        stats.solve = 0
        stats.inflight = 0
        stats.maxInflight = 0
        stats.overlap = 0
        active.length = 0
      },
    }
  })()
  return fixturePromise
}

function inLesson<T>(fn: () => Promise<T>): Promise<T> {
  const ctx = {
    request: new Request('http://localhost/api/grade'),
    context: { student: null, teacher: null },
    pathSegments: ['api', 'grade'],
    runtimeServices: { chatCompletion: async () => ({ content: '' }) },
  }
  return lessonRequests.run(ctx as never, fn)
}

const nodes: SolutionNode[] = [
  { node_id: 'n1', goal: '求 x 的值', formula: '', depends_on: [], common_errors: ['计算失误'], pass_criteria: '写出 x=2 并说明理由' },
  { node_id: 'n2', goal: '求 y 的值', formula: '', depends_on: ['n1'], common_errors: ['计算失误'], pass_criteria: '写出 y=3' },
]
const steps = [
  { idx: 1, text: '求 x 的值，解得 x=2', latex: null, included: true },
  { idx: 2, text: '求 y 的值，所以 y=4', latex: null, included: true },
]
const confirmed: ConfirmedSolution = {
  confirm_id: 'cfm-unit-grade',
  task_id: 'task-unit-grade',
  confirmed_at: new Date().toISOString(),
  version: 1,
  steps: steps as never,
  student_note: '',
  edits: [],
  excluded_marks: [],
  confirmed_by: 'u-unit',
}

function runGrade(trace: any[] = []) {
  return inLesson(() =>
    gradeConfirmed({
      confirmed,
      grade_task_id: 'grade-unit',
      nodes,
      answer: 'x=2, y=3',
      method: '测试方法',
      question_id: null,
      source_type: 'model_solution',
      notice: null,
      trace,
      oracle: null,
      origSteps: steps as never,
      stem: '已知 x=2 且 y=3，求 x 与 y 的值',
    }),
  )
}

function stripTrace(result: any) {
  return {
    ...result,
    meta: {
      ...result.meta,
      model_trace: (result.meta.model_trace ?? []).map((t: any) => ({ role: t.role, model: t.model })),
    },
  }
}

test('gradeConfirmed：节点判题与逐步审计并行发起，耗时显著低于串行，输出与串行口径一致', async () => {
  const fx = await ensureFixture()
  fx.reset()
  fx.delays.judge = 220
  fx.delays.audit = 180
  fx.fail.judge = false
  fx.fail.audit = false

  const seqT0 = performance.now()
  await inLesson(async () => {
    await judgeNodes(nodes, steps as never, { stem: '已知 x=2 且 y=3，求 x 与 y 的值', trace: [] })
    await auditStudentSteps({ steps: steps as never, nodes, stem: '已知 x=2 且 y=3，求 x 与 y 的值', trace: [] })
  })
  const seqMs = performance.now() - seqT0
  const seqStats = { ...fx.stats }

  fx.reset()
  const trace: any[] = []
  const parT0 = performance.now()
  const result = await runGrade(trace)
  const parMs = performance.now() - parT0

  assert.equal(seqStats.maxInflight, 1, '串行对照同一时刻只应有 1 个在飞请求')
  assert.equal(seqStats.overlap, 0)
  assert.equal(fx.stats.judge, 1)
  assert.equal(fx.stats.audit, 1)
  assert.ok(fx.stats.overlap >= 1, `judge 与 audit 应发生重叠，实际 overlap=${fx.stats.overlap}`)
  assert.ok(fx.stats.maxInflight >= 2, `应同时有 2 个在飞请求，实际 ${fx.stats.maxInflight}`)
  assert.ok(parMs < seqMs * 0.8, `并行耗时应显著低于串行：parallel=${Math.round(parMs)}ms sequential=${Math.round(seqMs)}ms`)

  assert.equal(result.overall, 'partial')
  assert.equal(result.error_localization.first_error_step, 2)
  assert.equal(result.error_localization.primary_label, '计算失误')
  assert.equal(result.node_judgement.length, 2)
  assert.ok(result.node_judgement.every((j) => j.verdict === 'correct' && j.evidence.includes('满足判据')))
  assert.equal(result.meta.step_judgement?.length, 2)
  assert.ok(result.meta.step_judgement?.every((i) => i.mode === 'verify'))
  assert.equal(result.answer_latex, 'x=2, y=3')
  assert.equal(result.method, '测试方法')
  assert.equal(result.total_steps, 2)
  assert.equal(trace.map((t) => t.role).join(','), 'reason,step_audit', 'model_trace 顺序应稳定为 judge → audit')
})

test('gradeConfirmed：连续多次运行输出完全一致（格式稳定），不因并行改变字段', async () => {
  const fx = await ensureFixture()
  fx.delays.judge = 50
  fx.delays.audit = 30
  fx.fail.judge = false
  fx.fail.audit = false
  const first = stripTrace(await runGrade([]))
  for (let i = 0; i < 3; i++) {
    const out = stripTrace(await runGrade([]))
    assert.deepEqual(out, first, `第 ${i + 1} 次运行输出应与首次一致`)
    assert.equal(out.meta.model_trace.map((t) => t.role).join(','), 'reason,step_audit')
  }
})

test('gradeConfirmed：多路并发稳定 + 单路 judge/audit 失败按既有降级路径兜底不阻断', async () => {
  const fx = await ensureFixture()
  fx.delays.judge = 90
  fx.delays.audit = 70
  fx.fail.judge = false
  fx.fail.audit = false
  const expected = stripTrace(await runGrade([]))

  fx.reset()
  const results = await Promise.all(Array.from({ length: 4 }, () => runGrade([])))
  for (const r of results) assert.deepEqual(stripTrace(r), expected)
  assert.equal(fx.stats.judge, 4)
  assert.equal(fx.stats.audit, 4)
  assert.ok(fx.stats.maxInflight >= 4, `4 路批改应至少 4 个请求在飞，实际 ${fx.stats.maxInflight}`)

  // audit 模型 401：批改不中断，逐步审计降级 compare
  fx.fail.audit = true
  fx.delays.judge = 20
  fx.delays.audit = 20
  const auditFail = await runGrade([])
  assert.ok(auditFail.meta.step_judgement?.every((i) => i.mode === 'compare'), 'audit 失败应降级 compare')
  assert.ok(auditFail.node_judgement.every((j) => j.verdict === 'correct'), 'judge 仍应正常生效')
  fx.fail.audit = false

  // judge 模型 401：批改不中断，节点判定降级 compare，audit 仍正常
  fx.fail.judge = true
  const judgeFail = await runGrade([])
  assert.ok(judgeFail.node_judgement.every((j) => j.evidence.includes('模型核验失败')), 'judge 失败应回退文本比对')
  assert.ok(judgeFail.meta.step_judgement?.some((i) => i.mode === 'verify'), 'audit 仍应正常生效')
  fx.fail.judge = false
})

test('awaitModelPrefetch：复用识别期在飞的模型解答，不重复发起解题 AI 请求；题干不匹配立即返回 null', async () => {
  const fx = await ensureFixture()
  fx.reset()
  fx.delays.solve = 160
  fx.fail.judge = false
  fx.fail.audit = false
  const taskId = `task-unit-prefetch-${Date.now()}`
  const stem = `【并行标答单元测试】若 p=2 且 q=3，求 p 与 q 的和 ${Date.now()}`
  const { got, mismatch, mismatchMs } = await inLesson(async () => {
    startPrefetch(taskId, stem, [])
    const got = await awaitModelPrefetch(taskId, stem, 3000)
    const t0 = performance.now()
    const mismatch = await awaitModelPrefetch(taskId, '题干已被人工改成另一道题', 3000)
    return { got, mismatch, mismatchMs: performance.now() - t0 }
  })
  assert.equal(fx.stats.solve, 1, '整条链路只应发起 1 次解题 AI 请求')
  assert.equal(got?.solution.answer, 'x=2, y=3')
  assert.equal(got?.solution.nodes.length, 2)
  assert.equal(mismatch, null)
  assert.ok(mismatchMs < 200, `题干不匹配不应等待旧预取，实际 ${Math.round(mismatchMs)}ms`)
})
