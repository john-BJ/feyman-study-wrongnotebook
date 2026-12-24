/**
 * rdfz 宿主模式 · V0.9.9 复做模式引导验收
 *
 * 覆盖：复做引导上下文接口（原题照片/题干/知识点/上次错步/复做次数，且不泄露标准解）、
 * 图片可访问、缺失记录与跨学生越权 404、以及前端复做入口/状态反馈/重试的静态约束。
 * 不依赖真实密钥、不发任何出网请求。
 *
 * 运行：pnpm run test:redo
 */
import fs from 'node:fs'
import path from 'node:path'

process.env.RDFZ_APPLICATION_TOKEN = process.env.RDFZ_APPLICATION_TOKEN || 'qa-redo-host-token'
process.env.RDFZ_LESSON_ID = process.env.RDFZ_LESSON_ID || 'qa-redo'
process.env.LOG_LEVEL = 'silent'
process.env.MODEL_MODE = 'platform'
process.env.STEP_SEGMENT_AI = '0'
process.env.STEP_AUDIT_AI = '0'

const { asStudent, dataRootOf, hostApp } = await import('./lib/host-context')

let pass = 0
let fail = 0
function check(name: string, cond: boolean, detail = '') {
  if (cond) {
    pass++
    console.log(`  ✓ ${name}`)
  } else {
    fail++
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`)
  }
}

const STUDENT = { studentId: 'st_qa_redo', schoolId: 'qa_redo', name: '复做验收同学' }
fs.rmSync(dataRootOf(STUDENT), { recursive: true, force: true })

/* --------------------------- 平台模型桩（无出网） --------------------------- */
const STEM = '已知 a=2^{0.3}，b=2^{0.5}，比较 a 与 b 的大小。'
const VISION_JSON = JSON.stringify({
  stem_text: STEM,
  questions: [
    {
      idx: 1,
      bbox: [60, 120, 860, 400],
      stem_text: STEM,
      stem_latex: 'a=2^{0.3}, b=2^{0.5}',
      question_type: 'solution',
      steps: [
        {
          idx: 1,
          text: '因为 0.3<0.5，所以 2^{0.3}<2^{0.5}',
          latex: '2^{0.3}<2^{0.5}',
          bbox: [80, 300, 780, 64],
          readable: true,
          conf: 0.88,
          status: 'verified',
        },
        { idx: 2, text: '所以 a<b', latex: 'a<b', bbox: [80, 420, 500, 60], readable: true, conf: 0.9, status: 'verified' },
      ],
      removed_marks: [],
    },
  ],
})
const REASON_JSON = JSON.stringify({
  method: '指数函数单调性',
  answer: 'a<b',
  nodes: [
    {
      node_id: 'n1',
      goal: '用 y=2^x 的单调性比较',
      formula: '2^{0.3}<2^{0.5}',
      depends_on: [],
      common_errors: ['概念误用'],
      pass_criteria: '写出 y=2^x 单调递增',
    },
    {
      node_id: 'n2',
      goal: '得出大小关系',
      formula: 'a<b',
      depends_on: ['n1'],
      common_errors: ['符号错误'],
      pass_criteria: '结论 a<b',
    },
  ],
  derivation: [
    { text: 'y=2^x 在 R 上单调递增', latex: 'y=2^{x}\\uparrow' },
    { text: '又 0.3<0.5，所以', latex: '2^{0.3}<2^{0.5}' },
  ],
  knowledge_points: ['指数函数', '单调性'],
  total_steps: 2,
  confidence: 0.86,
  basis: '根据指数函数单调性',
})
async function chatStub(input: { messages: { role: string; content: unknown }[] }) {
  const raw = JSON.stringify(input.messages)
  if (raw.includes('"image"')) return { content: VISION_JSON }
  if (raw.includes('ping')) return { content: 'pong' }
  return { content: REASON_JSON }
}

function multipart(fields: Record<string, string>, file: { name: string; type: string; data: Buffer }) {
  const boundary = `----qaredo${Date.now()}`
  const chunks: Buffer[] = []
  for (const [key, value] of Object.entries(fields)) {
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`))
  }
  chunks.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`,
    ),
  )
  chunks.push(file.data)
  chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`))
  return { payload: Buffer.concat(chunks), contentType: `multipart/form-data; boundary=${boundary}` }
}

const app = await hostApp()
const samplePng = fs.readFileSync(path.resolve('apps/server/public/samples/s1-exp-compare.png'))

let gradeTaskId = ''
let originalImageId = ''

await asStudent(STUDENT, async (inject) => {
  const poll = async (taskId: string) => {
    for (let i = 0; i < 120; i++) {
      const r = await inject<any>('GET', `/api/tasks/${taskId}`)
      if (r.data?.status === 'succeeded' || r.data?.status === 'failed') return r.data
      await new Promise((res) => setTimeout(res, 150))
    }
    return null
  }

  /* ---------------- 1. 造一条真实批改记录（上传 → 识别 → 确认 → 批改） ---------------- */
  const form = multipart({ phash: 'qa-redo', is_exam_question: 'false' }, { name: 'page.png', type: 'image/png', data: samplePng })
  const rawUp = await app.inject({
    method: 'POST',
    url: '/api/uploads',
    payload: form.payload,
    headers: { 'content-type': form.contentType },
  })
  const upload = JSON.parse(rawUp.rawPayload.toString('utf8') || '{}')
  originalImageId = String(upload.image_id ?? '')
  check('上传原图成功', rawUp.statusCode === 200 && Boolean(originalImageId), `${rawUp.statusCode} ${rawUp.body.slice(0, 120)}`)

  const recStart = await inject<any>('POST', '/api/recognize', { image_id: originalImageId, is_exam_question: false })
  check('识别请求 200', recStart.status === 200 && Boolean(recStart.data?.task_id), JSON.stringify(recStart.data).slice(0, 160))
  const recTask = await poll(recStart.data.task_id)
  check('识别任务成功', recTask?.status === 'succeeded', JSON.stringify(recTask?.error))
  const rec = await inject<any>('GET', `/api/recognitions/${recStart.data.task_id}`)
  const steps = (rec.data?.channel_vision?.steps ?? []).map((s: any, i: number) => ({
    idx: i + 1,
    text: s.text,
    latex: s.latex,
    included: true,
  }))
  const cfm = await inject<any>('POST', '/api/solutions/confirm', {
    task_id: recStart.data.task_id,
    steps,
    student_note: 'qa-redo',
    edits: [],
    resolved_conflicts: [],
  })
  check('确认提交成功', cfm.status === 200 && Boolean(cfm.data?.confirm_id), JSON.stringify(cfm.data).slice(0, 160))

  const gStart = await inject<any>('POST', '/api/grade', { confirm_id: cfm.data.confirm_id })
  check('批改请求 200', gStart.status === 200 && Boolean(gStart.data?.task_id), JSON.stringify(gStart.data).slice(0, 160))
  gradeTaskId = String(gStart.data?.task_id ?? '')
  const gTask = await poll(gradeTaskId)
  check('批改任务成功', gTask?.status === 'succeeded', JSON.stringify(gTask?.error))
  const grading = await inject<any>('GET', `/api/gradings/${gradeTaskId}`)
  check('批改结果可读', grading.status === 200)

  /* ---------------- 2. 复做上下文：首次复做（无历史 attempt） ---------------- */
  const first = await inject<any>('GET', `/api/gradings/${gradeTaskId}/redo-context`)
  const ctx = first.data ?? {}
  check('GET redo-context 200', first.status === 200, `${first.status} ${JSON.stringify(first.data).slice(0, 160)}`)
  check('返回 grade_task_id 一致', ctx.grade_task_id === gradeTaskId)
  check('原题题干非空且来自识别/确认（含 2^{0.3}）', typeof ctx.stem === 'string' && ctx.stem.includes('2^{0.3}'), String(ctx.stem).slice(0, 80))
  check(
    '原题照片地址指向本次上传图片',
    ctx.original_image_url === `/api/images/${originalImageId}`,
    String(ctx.original_image_url),
  )
  check('知识点为数组（来自题库/确认标签）', Array.isArray(ctx.knowledge_points))
  check('首次复做 attempt_count=0', ctx.attempt_count === 0, String(ctx.attempt_count))
  check('计划复习信息可读（stage/review_count/due_at）', typeof ctx.review_stage === 'number' && typeof ctx.review_count === 'number' && Boolean(ctx.due_at))
  check(
    '不泄露标准解（无 standard_solution/skeleton/derivation/answer/nodes 字段）',
    !('standard_solution' in ctx) && !('skeleton' in ctx) && !('derivation' in ctx) && !('answer' in ctx) && !('nodes' in ctx),
    Object.keys(ctx).join(','),
  )
  check('无缺省 notice（有图有题干）', ctx.notice === null, String(ctx.notice))

  // 原题照片可通过返回地址取到（<img> 用宿主同源身份）
  const img = await app.inject({ method: 'GET', url: String(ctx.original_image_url) })
  check('原题照片地址可访问且为图片', img.statusCode === 200 && /^image\//.test(String(img.headers['content-type'] ?? '')), `${img.statusCode} ${img.headers['content-type']}`)

  /* ---------------- 3. 发生过复做后：attempt_count / last_overall 更新 ---------------- */
  const { repo } = await import('../apps/server/src/store/db')
  const g = repo.getGrading(gradeTaskId)
  check('数据域内可读取批改记录（用于模拟一次复做尝试）', Boolean(g?.owner_id))
  if (g?.owner_id) {
    repo.insertAttempt({
      attempt_id: 'att_qa_redo_1',
      owner_id: g.owner_id,
      grade_task_id: gradeTaskId,
      image_id: null,
      confirm_id: cfm.data.confirm_id,
      node_judgement: [],
      overall: 'wrong',
      stage_before: 0,
      stage_after: 0,
      created_at: new Date().toISOString(),
    })
    const second = await inject<any>('GET', `/api/gradings/${gradeTaskId}/redo-context`)
    check('复做后 attempt_count=1', second.data?.attempt_count === 1, String(second.data?.attempt_count))
    check('last_overall 反映最近一次复做结果', second.data?.last_overall === 'wrong', String(second.data?.last_overall))
  }

  /* ---------------- 4. 缺失/越权 → 404 ---------------- */
  const missing = await inject<any>('GET', '/api/gradings/gr_not_exist/redo-context')
  check('不存在的批改记录 → 404', missing.status === 404, `${missing.status}`)

  // 统一使用同一 Fastify 实例的原始 inject，避免嵌套上下文误用
  await asStudent({ studentId: 'st_qa_redo_other', schoolId: 'qa_redo', name: '另一位同学' }, async () => {
    const res = await app.inject({ method: 'GET', url: `/api/gradings/${gradeTaskId}/redo-context` })
    check('其他学生越权读取 → 404', res.statusCode === 404, `${res.statusCode}`)
  })
}, { chatCompletion: chatStub })

/* ---------------- 5. 前端复做入口与状态反馈（静态约束） ---------------- */
const webRoot = path.resolve('apps/web/src')
const redoView = fs.readFileSync(path.join(webRoot, 'pages/RedoUploadView.tsx'), 'utf8')
check('复做页展示原题区（原题回顾/原题照片/题干）', redoView.includes('原题回顾') && redoView.includes('redo-origin-img') && redoView.includes('redo-origin-stem'))
check('复做页有 4 步操作引导（看原题→写过程→拍照上传→再识别判题）', redoView.includes('redo-guide') && redoView.includes('看原题') && redoView.includes('AI 再识别'))
check('复做页提供拍照与上传入口（只拍这次作答）', redoView.includes('拍照上传我的复做') && redoView.includes('从相册选择') && redoView.includes('flow.pickFile(f, false)'))
check('复做页有失败重试（重新识别/重新上传并识别/重拍换一张）', redoView.includes('重新识别') && redoView.includes('重新上传并识别') && redoView.includes('flow.resetUpload'))
check('复做页原生题加载失败可重试', redoView.includes('原题加载失败') && redoView.includes('flow.reloadRedoContext'))
const appTsx = fs.readFileSync(path.join(webRoot, 'App.tsx'), 'utf8')
check('App 在复做模式挂载复做页并切换步骤条', appTsx.includes('RedoUploadView') && appTsx.includes('state.redoOf ? <RedoUploadView') && appTsx.includes('REDO_STEPS'))
const flowTs = fs.readFileSync(path.join(webRoot, 'store/useFlow.ts'), 'utf8')
check('useFlow 加载复做上下文并提供重试/重拍方法', flowTs.includes('api.redoContext') && flowTs.includes('reloadRedoContext') && flowTs.includes('resetUpload'))
const rangeView = fs.readFileSync(path.join(webRoot, 'pages/RangeConfirmView.tsx'), 'utf8')
check('范围确认页复做文案并保留复做状态', rangeView.includes('复做模式 · 作答范围确认') && rangeView.includes('flow.resetUpload') && rangeView.includes('确认范围并重新识别'))
const recogView = fs.readFileSync(path.join(webRoot, 'pages/RecognizeView.tsx'), 'utf8')
check('识别页复做文案（AI 重新识别你的复做步骤）与重拍', recogView.includes('AI 重新识别你的复做步骤') && recogView.includes('flow.resetUpload'))
const confirmView = fs.readFileSync(path.join(webRoot, 'pages/ConfirmView.tsx'), 'utf8')
check('确认页复做提示与判题按钮文案', confirmView.includes('复做 · 步骤确认') && confirmView.includes('开始复做判题'))

console.log(`\n${pass}/${pass + fail} 通过`)
process.exit(fail ? 1 : 0)
