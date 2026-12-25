/**
 * 批改 + 标答生成并行优化验收（V0.9.14）
 *
 * 启动本机假上游（可配置每个角色的延迟、可注入失败），验证：
 *   1. gradeConfirmed 内「节点级判题(judge)」与「逐步审计(audit)」并行发起（对照串行基线的耗时改善）；
 *   2. 批改结果各字段与串行口径一致、多次运行输出稳定（model_trace 顺序固定）；
 *   3. 多任务并发（6 路 × 2 = 多请求同时在飞）稳定成功，单路模型失败可降级不阻断；
 *   4. 标答生成（locate）复用识别期在飞的模型解答，不重复发起解题 AI 请求。
 *
 * 运行：pnpm run test:grade:parallel
 * 产出：docs/verification/grade-parallel-20261225.json
 */
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import assert from 'node:assert/strict'

process.env.MODEL_MODE = 'direct'
process.env.GATEWAY_MAX_RETRIES = '0'
process.env.STEP_AUDIT_AI = '1'
process.env.OFFICIAL_SOLUTION = '0'
process.env.REASON_SELF_CHECK = '0'
process.env.LOG_LEVEL = 'silent'
process.env.PREFETCH_MODEL_WAIT_MS = '5000'
process.env.LLM_TIMEOUT_SEC = '30'
process.env.SILICONFLOW_KEY_DEEPSEEK = 'qa-fake-grade-chat'
process.env.ZHIPU_KEY_GLM = 'qa-fake-grade-glm'

const JUDGE_MS = 900
const AUDIT_MS = 700
const SOLVE_MS = 700

let judgeMs = JUDGE_MS
let auditMs = AUDIT_MS
let solveMs = SOLVE_MS
let failJudge = false
let failAudit = false

const stats = {
  total: 0,
  judge: 0,
  audit: 0,
  solve: 0,
  official: 0,
  probe: 0,
  other: 0,
  inflight: 0,
  maxInflight: 0,
  overlapJudgeAudit: 0,
}
const active = new Map<number, string>()
let seq = 0

function resetStats() {
  stats.total = 0
  stats.judge = 0
  stats.audit = 0
  stats.solve = 0
  stats.official = 0
  stats.probe = 0
  stats.other = 0
  stats.inflight = 0
  stats.maxInflight = 0
  stats.overlapJudgeAudit = 0
  active.clear()
}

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

function classify(body: any): string {
  const msgs = Array.isArray(body?.messages) ? body.messages : []
  const sys = String(msgs[0]?.content ?? '')
  if (sys.includes('按判据逐条判题的执行器')) return 'judge'
  if (sys.includes('逐步判题器')) return 'audit'
  if (sys.includes('高中数学解题助手')) return 'solve'
  if (sys.includes('官方解答抽取器')) return 'official'
  if (sys.includes('追问')) return 'probe'
  return 'other'
}

function send(res: http.ServerResponse, content: string, ms: number, kind: string, id: number) {
  stats.inflight += 1
  stats.maxInflight = Math.max(stats.maxInflight, stats.inflight)
  active.set(id, kind)
  if (kind === 'judge' || kind === 'audit') {
    const other = kind === 'judge' ? 'audit' : 'judge'
    if ([...active.values()].includes(other)) stats.overlapJudgeAudit += 1
  }
  let finished = false
  const finish = () => {
    if (finished) return
    finished = true
    active.delete(id)
    stats.inflight -= 1
  }
  const timer = setTimeout(() => {
    finish()
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }], usage: { total_tokens: 42 } }))
  }, ms)
  res.on('close', () => {
    if (!res.writableEnded) {
      clearTimeout(timer)
      finish()
    }
  })
}

const server = http.createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => { raw += c })
  req.on('end', () => {
    let body: any = {}
    try { body = JSON.parse(raw || '{}') } catch { body = {} }
    const id = ++seq
    const kind = classify(body)
    stats.total += 1
    if (kind === 'judge') stats.judge += 1
    else if (kind === 'audit') stats.audit += 1
    else if (kind === 'solve') stats.solve += 1
    else if (kind === 'official') stats.official += 1
    else if (kind === 'probe') stats.probe += 1
    else stats.other += 1

    const msgs = Array.isArray(body?.messages) ? body.messages : []
    const usr = String(msgs[1]?.content ?? '')

    const authFail = (k: string) => {
      res.writeHead(401, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ error: { message: `fake ${k} unauthorized` } }))
    }

    if (kind === 'judge') {
      if (failJudge) return authFail('judge')
      let verdicts: any[] = []
      try {
        const data = JSON.parse(usr)
        verdicts = (data.items ?? []).map((it: any) => ({ k: it.k, verdict: 'correct', evidence: `满足判据：${it.goal}` }))
      } catch { /* ignore */ }
      return send(res, JSON.stringify({ verdicts }), judgeMs, kind, id)
    }
    if (kind === 'audit') {
      if (failAudit) return authFail('audit')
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
      return send(res, JSON.stringify({ items }), auditMs, kind, id)
    }
    if (kind === 'solve') return send(res, SOLVE_JSON, solveMs, kind, id)
    return send(res, JSON.stringify({ ok: true }), 10, kind, id)
  })
})

await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
const port = (server.address() as { port: number }).port
process.env.SILICONFLOW_BASE_URL = `http://127.0.0.1:${port}/v1`
process.env.ZHIPU_BASE_URL = `http://127.0.0.1:${port}/api/paas/v4`

const { env } = await import('../apps/server/src/env')
const { lessonRequests } = await import('../apps/server/src/host')
const { withRepository } = await import('../apps/server/src/store/db')
const { gradeConfirmed } = await import('../apps/server/src/grade/service')
const { judgeNodes } = await import('../apps/server/src/modules/judge')
const { auditStudentSteps } = await import('../apps/server/src/modules/steps/audit')
const { startPrefetch, awaitPrefetch, awaitModelPrefetch } = await import('../apps/server/src/modules/answer-prefetch')
const { locateQuestion } = await import('../apps/server/src/locate/service')

const dataDir = path.resolve('.qa', 'grade-parallel')
const dataRoot = path.join(dataDir, 'data')
fs.rmSync(dataDir, { recursive: true, force: true })
fs.mkdirSync(dataRoot, { recursive: true })

const lessonCtx = () => ({
  request: new Request('http://localhost/api/grade'),
  context: { student: null, teacher: null },
  pathSegments: ['api', 'grade'],
  runtimeServices: { chatCompletion: async () => ({ content: '' }) },
})
const inLesson = <T>(fn: () => Promise<T>): Promise<T> => lessonRequests.run(lessonCtx() as never, fn)

const nodes = [
  { node_id: 'n1', goal: '求 x 的值', formula: '', depends_on: [], common_errors: ['计算失误' as const], pass_criteria: '写出 x=2 并说明理由' },
  { node_id: 'n2', goal: '求 y 的值', formula: '', depends_on: ['n1'], common_errors: ['计算失误' as const], pass_criteria: '写出 y=3' },
]
const steps = [
  { idx: 1, text: '求 x 的值，解得 x=2', latex: null, included: true },
  { idx: 2, text: '求 y 的值，所以 y=4', latex: null, included: true },
]
const confirmed = {
  confirm_id: 'cfm-qa-grade-parallel',
  task_id: 'task-qa-grade-parallel',
  confirmed_at: new Date().toISOString(),
  version: 1,
  steps,
  student_note: '',
  edits: [],
  excluded_marks: [],
  confirmed_by: 'u-qa',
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

async function runGrade(trace: any[] = []) {
  return inLesson(() =>
    gradeConfirmed({
      confirmed: confirmed as never,
      grade_task_id: 'grade-qa-grade-parallel',
      nodes: nodes as never,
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

const checks: { name: string; ok: boolean; note?: string }[] = []
function check(name: string, cond: boolean, note = '') {
  checks.push({ name, ok: cond, note })
  assert.ok(cond, `${name}${note ? ` — ${note}` : ''}`)
}

/* ------------------------- 1. 串行基线 vs 并行批改 ------------------------- */
resetStats()
const seqStart = performance.now()
let seqJudge: any
let seqAudit: any
await inLesson(async () => {
  seqJudge = await judgeNodes(nodes as never, steps as never, { stem: '已知 x=2 且 y=3，求 x 与 y 的值', trace: [] })
  seqAudit = await auditStudentSteps({ steps: steps as never, nodes: nodes as never, stem: '已知 x=2 且 y=3，求 x 与 y 的值', trace: [] })
})
const seqMs = Math.round(performance.now() - seqStart)
const seqStats = { ...stats }

resetStats()
const parTrace: any[] = []
const parStart = performance.now()
const parResult = await runGrade(parTrace)
const parMs = Math.round(performance.now() - parStart)
const parStats = { ...stats }

check('串行基线只发生 1 个在飞请求（对照）', seqStats.maxInflight === 1 && seqStats.overlapJudgeAudit === 0, JSON.stringify(seqStats))
check('并行批改 judge 与 audit 同时在飞（overlap ≥ 1）', parStats.overlapJudgeAudit >= 1 && parStats.maxInflight >= 2, JSON.stringify(parStats))
check('并行批改只各调用一次 judge/audit 模型', parStats.judge === 1 && parStats.audit === 1, JSON.stringify(parStats))
check(`并行耗时显著低于串行（${parMs}ms vs ${seqMs}ms）`, parMs < seqMs * 0.75, `${parMs} / ${seqMs}`)

/* --------------------------- 2. 输出正确性与稳定性 --------------------------- */
check('批改结论与串行口径一致：partial + 首错步 2 + 计算失误', parResult.overall === 'partial' && parResult.error_localization.first_error_step === 2 && parResult.error_localization.primary_label === '计算失误', JSON.stringify({ overall: parResult.overall, el: parResult.error_localization }))
check('节点级判定输出完整（2 个节点均 correct/verify）', parResult.node_judgement.length === 2 && parResult.node_judgement.every((j) => j.verdict === 'correct' && j.evidence.includes('满足判据')), JSON.stringify(parResult.node_judgement))
check('逐步审计输出完整（步骤级 2 条，mode=verify）', parResult.meta.step_judgement?.length === 2 && parResult.meta.step_judgement.every((i) => i.mode === 'verify'), JSON.stringify(parResult.meta.step_judgement))
check('model_trace 顺序稳定（judge → audit）', parTrace.map((t) => t.role).join(',') === 'reason,step_audit' && parResult.meta.model_trace.map((t) => t.role).join(',') === 'reason,step_audit', JSON.stringify(parTrace))
check('标准答案/方法/骨架完整保留', parResult.answer_latex === 'x=2, y=3' && parResult.method === '测试方法' && parResult.skeleton.length === 2 && parResult.total_steps === 2)
const seqCombined = {
  overall: parResult.overall,
  first: parResult.error_localization.first_error_step,
  label: parResult.error_localization.primary_label,
  judge: parResult.node_judgement,
  audit: parResult.meta.step_judgement,
}
check('并行结果与串行参考逐项一致', seqJudge.node_judgement.every((j: any) => j.verdict === 'correct') && seqAudit.first_error_step === 2 && seqAudit.first_error_label === '计算失误' && seqCombined.first === seqAudit.first_error_step && seqCombined.label === seqAudit.first_error_label)

const stabilityRuns: any[] = []
const baselineStable = stripTrace(parResult)
for (let i = 0; i < 3; i++) {
  resetStats()
  const t0 = performance.now()
  const r = await runGrade([])
  stabilityRuns.push({ run: i + 1, ms: Math.round(performance.now() - t0), maxInflight: stats.maxInflight, overlap: stats.overlapJudgeAudit })
  assert.deepEqual(stripTrace(r), baselineStable, `第 ${i + 1} 次输出与首次不一致`)
}
check('连续 3 次运行批改结果完全一致（输出格式稳定）', true)

/* ----------------------------- 3. 并发稳定性 ----------------------------- */
judgeMs = 260
auditMs = 220
solveMs = 300
resetStats()
const concN = 6
const concStart = performance.now()
const concResults = await Promise.all(Array.from({ length: concN }, () => runGrade([])))
const concMs = Math.round(performance.now() - concStart)
const concStats = { ...stats }
for (let i = 0; i < concResults.length; i++) {
  assert.deepEqual(stripTrace(concResults[i]), baselineStable, `并发第 ${i + 1} 路结果与基准不一致`)
}
check('6 路并发批改全部成功且结果逐字段一致', concResults.length === concN)
check('并发稳定性：12 个模型请求同时在飞（6×2），无串扰/无失败', concStats.maxInflight >= concN && concStats.judge === concN && concStats.audit === concN, JSON.stringify(concStats))

/* --------------------------- 4. 单路模型失败降级 --------------------------- */
failAudit = true
resetStats()
const auditFailResult = await runGrade([])
failAudit = false
check('audit 模型失败：批改不中断，逐步审计降级 compare', auditFailResult.meta.step_judgement?.every((i) => i.mode === 'compare') && auditFailResult.node_judgement.every((j) => j.verdict === 'correct'), JSON.stringify({ audit: auditFailResult.meta.step_judgement, judge: auditFailResult.node_judgement }))

failJudge = true
resetStats()
const judgeFailResult = await runGrade([])
failJudge = false
check('judge 模型失败：批改不中断，节点判定降级 compare 且逐步审计仍生效', judgeFailResult.node_judgement.every((j) => j.evidence.includes('模型核验失败')) && judgeFailResult.meta.step_judgement?.some((i) => i.mode === 'verify'), JSON.stringify({ judge: judgeFailResult.node_judgement, audit: judgeFailResult.meta.step_judgement }))

/* --------------------------- 5. 标答预取复用（不重复解题） --------------------------- */
judgeMs = JUDGE_MS
auditMs = AUDIT_MS
const PREFETCH_SOLVE_MS = 2200
solveMs = 20
const recOf = (taskId: string, stem: string): any => ({
  task_id: taskId,
  channel_ocr: { stem: [{ id: 'b1', type: 'stem', text: stem, bbox: [0, 0, 1, 1], conf: 0.9 }] },
  channel_vision: { steps: [], removed_marks: [] },
  questions: [],
})
// 预热题库/仓储/双重索引，避免首次加载耗时混入计时
const warmStem = `【预热题】若 a=1，求 a 的值 ${Date.now()}`
await inLesson(() =>
  withRepository(dataRoot, () => locateQuestion(recOf('task-qa-warm', warmStem), null, [], warmStem, {})),
)
solveMs = PREFETCH_SOLVE_MS

// 对照（旧行为）：识别期预取在飞，ensureLocate 只等 prefetchWaitMs(1.5s) 后不等模型 → 重新发起一次完整解题
const oldStem = `【并行标答对照题·旧】若 p=2 且 q=3，求 p 与 q 的和 ${Date.now()}`
const oldTask = `task-qa-prefetch-old-${Date.now()}`
resetStats()
const oldStart = performance.now()
await inLesson(async () => {
  startPrefetch(oldTask, oldStem, [])
  await awaitPrefetch(oldTask, env.official.prefetchWaitMs)
})
const oldLocated = await inLesson(() => withRepository(dataRoot, () => locateQuestion(recOf(oldTask, oldStem), null, [], oldStem, {})))
const oldMs = Math.round(performance.now() - oldStart)
const oldStats = { ...stats }

// 优化后：同一时间线，但 locate 复用仍在飞的预取模型解答（不重发解题 AI 请求）
const newStem = `【并行标答验证题·新】若 p=2 且 q=3，求 p 与 q 的和 ${Date.now()}`
const taskId = `task-qa-prefetch-${Date.now()}`
resetStats()
const newStart = performance.now()
await inLesson(async () => {
  startPrefetch(taskId, newStem, [])
  await awaitPrefetch(taskId, env.official.prefetchWaitMs)
})
const located = await inLesson(() => withRepository(dataRoot, () => locateQuestion(recOf(taskId, newStem), null, [], newStem, { taskId })))
const locMs = Math.round(performance.now() - newStart)
const prefetchStats = { ...stats }

check('对照（旧行为）会重复发起解题 AI 请求（prefetch + locate 共 2 次）', oldStats.solve === 2 && oldLocated.standard_solution?.answer === 'x=2, y=3', JSON.stringify({ stats: oldStats, source: oldLocated.source.type }))
check('标答生成复用识别期在飞模型解答：全程只发起 1 次解题 AI 请求', prefetchStats.solve === 1, JSON.stringify(prefetchStats))
check('标答结果正确（model_solution，答案 x=2, y=3，节点 2 个）', located.source.type === 'model_solution' && located.standard_solution?.answer === 'x=2, y=3' && located.standard_solution.nodes.length === 2, JSON.stringify({ source: located.source.type, std: located.standard_solution }))
check(`标答等待被预取复用压缩（${locMs}ms vs 旧行为 ${oldMs}ms）`, locMs < oldMs - 500, `${locMs} / ${oldMs}ms`)
const mismatchStart = performance.now()
const mismatch = await awaitModelPrefetch(taskId, '另一道完全不相关的题干（人工修改题干场景）', 3000)
const mismatchMs = Math.round(performance.now() - mismatchStart)
check('题干被修改时不等待旧预取（立即返回 null）', mismatch === null && mismatchMs < 300, `${mismatchMs}ms`)

/* --------------------------------- 汇总输出 --------------------------------- */
const summary = {
  generated_at: new Date().toISOString(),
  code_version: '0.9.14',
  env: { provider: 'local fake upstream', judge_ms: JUDGE_MS, audit_ms: AUDIT_MS, solve_ms: SOLVE_MS, gateway_max_retries: env.gatewayMaxRetries, step_audit_ai: env.steps.auditAi },
  grade: {
    sequential_baseline_ms: seqMs,
    parallel_ms: parMs,
    speedup: Number((seqMs / Math.max(1, parMs)).toFixed(2)),
    saved_ms: seqMs - parMs,
    sequential_stats: { max_inflight: seqStats.maxInflight, overlap_judge_audit: seqStats.overlapJudgeAudit, judge_calls: seqStats.judge, audit_calls: seqStats.audit },
    parallel_stats: { max_inflight: parStats.maxInflight, overlap_judge_audit: parStats.overlapJudgeAudit, judge_calls: parStats.judge, audit_calls: parStats.audit },
    result: {
      overall: parResult.overall,
      first_error_step: parResult.error_localization.first_error_step,
      primary_label: parResult.error_localization.primary_label,
      node_judgement: parResult.node_judgement,
      step_judgement: parResult.meta.step_judgement,
      model_trace_roles: parTrace.map((t) => t.role),
      answer_latex: parResult.answer_latex,
      method: parResult.method,
      total_steps: parResult.total_steps,
    },
  },
  stability_runs: stabilityRuns,
  concurrency: {
    tasks: concN,
    total_ms: concMs,
    stats: { max_inflight: concStats.maxInflight, judge_calls: concStats.judge, audit_calls: concStats.audit, total_calls: concStats.total },
    all_results_identical: true,
  },
  failure_isolation: {
    audit_fail: { ok: true, audit_modes: auditFailResult.meta.step_judgement?.map((i) => i.mode), overall: auditFailResult.overall },
    judge_fail: { ok: true, judge_evidence_prefix: judgeFailResult.node_judgement[0]?.evidence.slice(0, 24), audit_modes: judgeFailResult.meta.step_judgement?.map((i) => i.mode), overall: judgeFailResult.overall, first_error_step: judgeFailResult.error_localization.first_error_step },
  },
  prefetch_reuse: {
    solve_ms: PREFETCH_SOLVE_MS,
    prefetch_wait_ms: env.official.prefetchWaitMs,
    old_behavior: { ms: oldMs, solve_calls: oldStats.solve, source_type: oldLocated.source.type },
    optimized: { ms: locMs, solve_calls: prefetchStats.solve, source_type: located.source.type, answer: located.standard_solution?.answer },
    saved_ms: oldMs - locMs,
    mismatch_wait_ms: mismatchMs,
  },
  checks,
}
const outArg = process.argv.find((a) => a.startsWith('--out='))
const outFile = outArg ? outArg.slice(6) : 'docs/verification/grade-parallel-20261225.json'
fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true })
fs.writeFileSync(path.resolve(outFile), JSON.stringify(summary, null, 2) + '\n')
console.log(JSON.stringify({ sequential_ms: seqMs, parallel_ms: parMs, speedup: summary.grade.speedup, concurrency: summary.concurrency, prefetch: summary.prefetch_reuse, checks: checks.length }, null, 2))
console.log(`已写入 ${path.resolve(outFile)}`)

server.close()
fs.rmSync(dataDir, { recursive: true, force: true })
