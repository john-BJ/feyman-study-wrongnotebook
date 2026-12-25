/**
 * rdfz 宿主模式 · V0.9.8 验收（同步扣子库 V0.9.6 / V0.9.7）
 *
 * 覆盖：托管运行规则未回退（平台身份 / 联网关闭 / API Key 关闭 / 存档关闭 / 向量路关闭）、
 * 单通道视觉识别（无 OCR 通道）、题目范围确认（region 校验 / 裁剪 / bbox 映射）、
 * 待核对确认、以及端到端批改不回归。不依赖真实密钥、不发任何出网请求。
 *
 * 运行：pnpm run test:v098
 */
import fs from 'node:fs'
import path from 'node:path'

process.env.RDFZ_APPLICATION_TOKEN = process.env.RDFZ_APPLICATION_TOKEN || 'qa-v098-host-token'
process.env.RDFZ_LESSON_ID = process.env.RDFZ_LESSON_ID || 'qa-v098'
process.env.LOG_LEVEL = 'silent'
// 本地 .env 可能配置了直连模型密钥（DIRECT_MODELS=1）；验收统一强制平台模型模式，确保只走宿主模型桩、不出网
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

const STUDENT = { studentId: 'st_qa_v098', schoolId: 'qa_v098', name: 'V0.9.8 验收同学' }
fs.rmSync(dataRootOf(STUDENT), { recursive: true, force: true })

/* --------------------------- 平台模型桩（无出网） --------------------------- */
const VISION_JSON = JSON.stringify({
  stem_text: '已知 a=2^{0.3}，b=2^{0.5}，比较 a 与 b 的大小。',
  questions: [
    {
      idx: 1,
      bbox: [60, 120, 860, 400],
      stem_text: '已知 a=2^{0.3}，b=2^{0.5}，比较 a 与 b 的大小。',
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
    { node_id: 'n1', goal: '用 y=2^x 的单调性比较', formula: '2^{0.3}<2^{0.5}', depends_on: [], common_errors: ['概念误用'], pass_criteria: '写出 y=2^x 单调递增' },
    { node_id: 'n2', goal: '得出大小关系', formula: 'a<b', depends_on: ['n1'], common_errors: ['符号错误'], pass_criteria: '结论 a<b' },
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
let visionCalls = 0
let textCalls = 0
async function chatStub(input: { messages: { role: string; content: unknown }[] }) {
  const raw = JSON.stringify(input.messages)
  if (raw.includes('"image"')) {
    visionCalls++
    return { content: VISION_JSON }
  }
  textCalls++
  if (raw.includes('ping')) return { content: 'pong' }
  return { content: REASON_JSON }
}

function multipart(fields: Record<string, string>, file: { name: string; type: string; data: Buffer }) {
  const boundary = `----qav098${Date.now()}`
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

await asStudent(STUDENT, async (inject) => {
  const poll = async (taskId: string) => {
    for (let i = 0; i < 120; i++) {
      const r = await inject<any>('GET', `/api/tasks/${taskId}`)
      if (r.data?.status === 'succeeded' || r.data?.status === 'failed') return r.data
      await new Promise((res) => setTimeout(res, 150))
    }
    return null
  }

  /* ---------------- 1. rdfz.ai 托管运行规则（不得回退） ---------------- */
  const meta = await inject<any>('GET', '/api/meta')
  check('GET /api/meta 200', meta.status === 200)
  check('托管身份仍为 platform（本地账号入口不启用）', meta.data?.auth_mode === 'platform', String(meta.data?.auth_mode))
  check('API Key 管理在托管下关闭', meta.data?.features?.api_keys === false)
  check('数据存档在托管下关闭', meta.data?.features?.archive === false)
  check('本地账号特性关闭', meta.data?.features?.local_auth === false)
  check('权威题源联网在托管下默认关闭', meta.data?.features?.official === false)
  check('类似题联网补充在托管下默认关闭', meta.data?.features?.similar_online === false)
  check('双路检索向量通道在托管下 disabled', meta.data?.dual_status?.vector_state === 'disabled', JSON.stringify(meta.data?.dual_status))
  check('meta.mode.models 不含 ocr 角色且含 vision', !('ocr' in (meta.data?.mode?.models ?? {})) && Boolean(meta.data?.mode?.models?.vision), JSON.stringify(meta.data?.mode?.models))
  const samples: any[] = meta.data?.samples ?? []
  check('样本标签不再出现「双通道/冲突」措辞', samples.length === 8 && samples.every((s) => !/双通道|冲突/.test(`${s.title} ${s.tag}`)), JSON.stringify(samples.map((s) => s.tag)))

  const login = await inject<any>('POST', '/api/auth/login', { account: 'qa-local', password: 'secret123' })
  check('托管模式下本地账号登录返回 410 HOST_IDENTITY_REQUIRED', login.status === 410 && login.data?.error?.code === 'HOST_IDENTITY_REQUIRED', `${login.status} ${JSON.stringify(login.data)}`)

  /* ---------------- 2. 模型健康检查（单通道 + 平台规则） ---------------- */
  const health = await inject<any>('GET', '/api/models/health')
  const providers: any[] = health.data?.providers ?? []
  check('GET /api/models/health 200', health.status === 200)
  check('健康检查不含 ocr 角色', providers.length > 0 && !providers.some((p) => p.role === 'ocr'), JSON.stringify(providers.map((p) => p.role)))
  const vis = providers.find((p) => p.role === 'vision')
  check('题目识别为 vision 单通道且标签已更新', Boolean(vis) && /视觉大模型/.test(String(vis?.label)), JSON.stringify(vis))
  check('平台模型探活成功（live_ready=true）', health.data?.live_ready === true, JSON.stringify(providers.map((p) => `${p.role}:${p.status}`)))

  /* ---------------- 3. 上传原图 ---------------- */
  const form = multipart({ phash: 'qa-v098', is_exam_question: 'false' }, { name: 'page.png', type: 'image/png', data: samplePng })
  const rawUp = await app.inject({
    method: 'POST',
    url: '/api/uploads',
    payload: form.payload,
    headers: { 'content-type': form.contentType },
  })
  const upload = JSON.parse(rawUp.rawPayload.toString('utf8') || '{}')
  check('上传原图返回 200 与有效尺寸', rawUp.statusCode === 200 && Boolean(upload.image_id) && (upload.width ?? 0) > 0 && (upload.height ?? 0) > 0, `${rawUp.statusCode} ${rawUp.body.slice(0, 120)}`)
  check('上传仍为原图直传（无服务端预裁剪字段）', upload.normalize_ms === undefined && upload.auto_trimmed === undefined)
  const image_id = String(upload.image_id)

  /* ---------------- 4. 非法题目范围 → 400 INVALID_REGION ---------------- */
  const bad1 = await inject<any>('POST', '/api/recognize', { image_id, region: { x: 0, y: 0, w: 0.01, h: 0.01 } })
  check('过小 region → 400 INVALID_REGION', bad1.status === 400 && bad1.data?.error?.code === 'INVALID_REGION', `${bad1.status} ${bad1.data?.error?.code}`)
  const bad2 = await inject<any>('POST', '/api/recognize', { image_id, region: { x: 'a', y: 0, w: 0.5, h: 0.5 } })
  check('非数字 region → 400 INVALID_REGION', bad2.status === 400 && bad2.data?.error?.code === 'INVALID_REGION', `${bad2.status} ${bad2.data?.error?.code}`)

  /* ---------------- 5. 不传 region → 整图单通道识别 ---------------- */
  const beforeCalls = visionCalls
  const r1Start = await inject<any>('POST', '/api/recognize', { image_id, is_exam_question: false })
  check('不传 region 识别请求 200', r1Start.status === 200 && Boolean(r1Start.data?.task_id))
  const r1Task = await poll(r1Start.data.task_id)
  check('识别任务成功（单通道 vision）', r1Task?.status === 'succeeded', JSON.stringify(r1Task?.error))
  check('识别仅调用一次视觉模型（无 OCR 调用）', visionCalls === beforeCalls + 1, `${beforeCalls} -> ${visionCalls}`)
  const r1 = await inject<any>('GET', `/api/recognitions/${r1Start.data.task_id}`)
  const rec1 = r1.data
  check('不传 region → region.source=full', rec1?.region?.source === 'full', JSON.stringify(rec1?.region))
  check('识别轨迹无 ocr 角色（仅 vision）', Array.isArray(rec1?.meta?.model_trace) && rec1.meta.model_trace.some((t: any) => t.role === 'vision') && !rec1.meta.model_trace.some((t: any) => t.role === 'ocr'), JSON.stringify((rec1?.meta?.model_trace ?? []).map((t: any) => t.role)))
  check('单通道 diff 为空', Array.isArray(rec1?.diff) && rec1.diff.length === 0)
  check('兼容字段 channel_ocr 由视觉题干派生', (rec1?.channel_ocr?.stem?.[0]?.text ?? '').includes('2^{0.3}'), rec1?.channel_ocr?.stem?.[0]?.text)
  check('兼容字段 channel_ocr.formulas 为空', Array.isArray(rec1?.channel_ocr?.formulas) && rec1.channel_ocr.formulas.length === 0)
  check('meta.ocr_* 为兼容占位值', rec1?.meta?.ocr_conf_avg === 0 && rec1?.meta?.ocr_fallback === null && rec1?.meta?.ocr_layout === 'none' && rec1?.meta?.ocr_conf_source === 'none')
  check('识别告警不再出现印刷体/双通道', !(rec1?.meta?.warnings ?? []).some((w: string) => /印刷体|双通道/.test(String(w))), JSON.stringify(rec1?.meta?.warnings))
  check('步骤与题干识别完整', rec1?.channel_vision?.steps?.length === 2 && (rec1?.questions?.[0]?.stem_text ?? '').includes('a=2^{0.3}'))

  /* ---------------- 6. 带 region → 服务端裁剪副本 + bbox 映射 ---------------- */
  const region = { x: 0.05, y: 0.1, w: 0.6, h: 0.5 }
  const beforeCalls2 = visionCalls
  const r2Start = await inject<any>('POST', '/api/recognize', { image_id, is_exam_question: false, region })
  check('带 region 识别请求 200', r2Start.status === 200 && Boolean(r2Start.data?.task_id), JSON.stringify(r2Start.data))
  const r2Task = await poll(r2Start.data.task_id)
  check('带 region 识别任务成功（sharp 裁剪副本送模型）', r2Task?.status === 'succeeded', JSON.stringify(r2Task?.error))
  check('带 region 识别仍只调用一次视觉模型', visionCalls === beforeCalls2 + 1)
  const r2 = await inject<any>('GET', `/api/recognitions/${r2Start.data.task_id}`)
  const rec2 = r2.data
  check('region 记录为用户框选（source=user 且数值一致）', rec2?.region?.source === 'user' && Math.abs(rec2.region.x - region.x) < 1e-3 && Math.abs(rec2.region.w - region.w) < 1e-3, JSON.stringify(rec2?.region))
  check('裁剪识别后 bbox 已映射回整图坐标（x ≥ 原框 x·W）', Array.isArray(rec2?.channel_vision?.steps?.[0]?.bbox) && rec2.channel_vision.steps[0].bbox[0] >= Math.round(region.x * upload.width), JSON.stringify(rec2?.channel_vision?.steps?.[0]?.bbox))

  /* ---------------- 7. 待核对确认（单通道无强制冲突阻断） + 批改不回归 ---------------- */
  const steps = (rec2?.channel_vision?.steps ?? []).map((s: any, i: number) => ({ idx: i + 1, text: s.text, latex: s.latex, included: true }))
  const cfm = await inject<any>('POST', '/api/solutions/confirm', {
    task_id: r2Start.data.task_id,
    steps,
    student_note: 'qa-v098',
    edits: [],
    resolved_conflicts: [],
  })
  check('单通道结果确认成功（无历史 diff 阻断）', cfm.status === 200 && Boolean(cfm.data?.confirm_id) && cfm.data?.version === 1, `${cfm.status} ${JSON.stringify(cfm.data).slice(0, 160)}`)

  const gStart = await inject<any>('POST', '/api/grade', { confirm_id: cfm.data.confirm_id })
  check('批改请求 200', gStart.status === 200 && Boolean(gStart.data?.task_id), `${gStart.status} ${JSON.stringify(gStart.data).slice(0, 160)}`)
  const gTask = await poll(gStart.data.task_id)
  check('批改任务成功', gTask?.status === 'succeeded', JSON.stringify(gTask?.error))
  const grading = await inject<any>('GET', `/api/gradings/${gStart.data.task_id}`)
  const gradeResult = grading.data?.result ?? grading.data
  const validOverall = ['correct', 'partial', 'wrong', 'unjudged'].includes(String(gradeResult?.overall))
  check(
    '批改结果可读且结论合法（正确时无首错步 / 有错时给首错步与主标签）',
    grading.status === 200 &&
      validOverall &&
      (gradeResult?.overall === 'correct' || (gradeResult?.error_localization?.first_error_step ?? 0) >= 1),
    `${grading.status} ${JSON.stringify(gradeResult).slice(0, 200)}`,
  )
  const notePatch = await inject<any>('PATCH', `/api/gradings/${gStart.data.task_id}/note`, { note: 'removed' })
  check('V0.9.15：自由补充接口已删除（PATCH /api/gradings/:id/note → 404）', notePatch.status === 404, `${notePatch.status} ${JSON.stringify(notePatch.data).slice(0, 120)}`)
  check('V0.9.15：批改结果不再返回 student_free_note 字段', !('student_free_note' in (gradeResult ?? {})), JSON.stringify(Object.keys(gradeResult ?? {})))
  const recDetail = await inject<any>('GET', `/api/records/${gStart.data.task_id}`)
  check('V0.9.15：单条记录详情不再返回 student_free_note 字段', recDetail.status === 200 && !('student_free_note' in (recDetail.data ?? {})), `${recDetail.status} ${JSON.stringify(Object.keys(recDetail.data ?? {}))}`)
}, { chatCompletion: chatStub })

/* ---------------- 8. 前端使用规则（静态约束） ---------------- */
const webRoot = path.resolve('apps/web/src')
const mainTsx = fs.readFileSync(path.join(webRoot, 'main.tsx'), 'utf8')
check('平台入口不注册 Service Worker（使用规则）', !/serviceWorker/.test(mainTsx))
const platformRoot = fs.readFileSync(path.join(webRoot, 'PlatformRoot.tsx'), 'utf8')
check('PlatformRoot 仍按身份版本重建 App', platformRoot.includes('useSyncExternalStore') && platformRoot.includes('<App key={version} />'))
const login = fs.readFileSync(path.join(webRoot, 'pages/LoginView.tsx'), 'utf8')
check('登录页不在挂载时自动触发平台登录（仅按钮点击调用 requestPlatformLogin）', !/useEffect\([^)]*requestPlatformLogin/.test(login) && /onClick=\{\(\) => void platformLogin\(\)\}/.test(login))
check('登录页使用说明已更新为范围确认 + 大模型识别 + 待核对确认', login.includes('拍照上传与范围确认') && login.includes('大模型识别') && login.includes('待核对步骤须确认'))
const uploadView = fs.readFileSync(path.join(webRoot, 'pages/UploadView.tsx'), 'utf8')
check('上传页提示「原图直传，下一步框选范围」', uploadView.includes('下一步框选范围'))
const settingsPanel = fs.readFileSync(path.join(webRoot, 'components/SettingsPanel.tsx'), 'utf8')
check('设置面板「本轮范围」已更新（范围确认 → 单通道识别）', settingsPanel.includes('题目范围确认') && settingsPanel.includes('大模型单通道识别'))
const rangeView = fs.readFileSync(path.join(webRoot, 'pages/RangeConfirmView.tsx'), 'utf8')
check('范围确认页提供拖动/缩放与确认按钮', rangeView.includes('确认范围并开始识别') && rangeView.includes('data-handle'))

console.log(`\n${pass}/${pass + fail} 通过`)
process.exit(fail ? 1 : 0)
