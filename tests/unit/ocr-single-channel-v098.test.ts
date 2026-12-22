import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { gatewayMode } from '../../apps/server/src/gateway'
import { parseVisionOutput } from '../../apps/server/src/gateway/live'
import { normalizeRegion, createBBoxRemapper } from '../../apps/server/src/lib/image-crop'
import { shouldDirectAnswer } from '../../apps/server/src/modules/direct-answer'
import { listAliases } from '../../apps/server/src/modules/model-gateway'
import type { RecognitionRegion } from '../../apps/server/src/types'

const ROOT = process.cwd()

/* ---------------------- 1. 网页识别主流程去掉 OCR 通道 ---------------------- */

test('V0.9.8：网页识别主流程单通道——gatewayMode.models 无 ocr，vision 仍是照片识别唯一角色', () => {
  const mode = gatewayMode()
  assert.equal((mode.models as Record<string, string>).ocr, undefined)
  assert.ok((mode.models as Record<string, string>).vision)
})

test('V0.9.8：识别路由不再调用 OCR 模型 / 不再做双通道 diff（/api/recognize 只走 vision）', () => {
  const flow = fs.readFileSync(path.join(ROOT, 'apps/server/src/routes/flow.ts'), 'utf8')
  assert.ok(!/call<[^>]*OcrOutput/.test(flow), 'flow.ts 不应再调用 ocr 角色')
  assert.ok(!/\bcall\s*(?:<[^>]*>)?\s*\(\s*'ocr'/.test(flow), "flow.ts 不应再以 'ocr' 角色调用模型网关（记录 source='ocr' 属正常字段）")
  assert.ok(!/buildDiff\(/.test(flow), 'flow.ts 不应再构建双通道 diff')
  assert.ok(!/applyDiffToSteps\(/.test(flow), 'flow.ts 不应再应用双通道 diff')
  assert.ok(/cropForRecognition/.test(flow), 'flow.ts 应使用服务端裁剪副本')
  const gateway = fs.readFileSync(path.join(ROOT, 'apps/server/src/gateway/index.ts'), 'utf8')
  const codeLines = gateway
    .split('\n')
    .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
    .join('\n')
  assert.ok(!/liveOcr\b/.test(codeLines) && !/liveOcrFallback\b/.test(codeLines) && !/mockOcr\b/.test(codeLines))
  assert.ok(!/'ocr'/.test(codeLines), "gateway/index.ts 不应再分发 'ocr' 角色")
})

test('V0.9.8：rdfz 专属能力保留——/v1/ocr 别名与模型网关 ocr 角色仍可用（不参与网页主流程）', () => {
  const aliases = listAliases()
  assert.ok(aliases.some((a) => a.alias === 'cuoti-ocr' && a.role === 'ocr'), '应保留 cuoti-ocr 外部 API 别名')
  assert.ok(fs.existsSync(path.join(ROOT, 'apps/server/src/modules/ocr-text.ts')), '/v1/ocr 仍需 ocr-text 提示词')
  const v1ocr = fs.readFileSync(path.join(ROOT, 'apps/server/src/routes/v1/ocr.ts'), 'utf8')
  assert.ok(v1ocr.includes("completeForRole('ocr'"), '/v1/ocr 应保持模型网关 ocr 角色调用')
})

test('V0.9.8：前端用户可见代码不再出现「双通道 / 印刷体与手写同时识别 / 双通道互校 / 手写识别与全量转写」旧流程文案', () => {
  const webFiles: string[] = []
  const walk = (d: string) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, ent.name)
      if (ent.isDirectory()) walk(p)
      else if (/\.(tsx?|css)$/.test(p)) webFiles.push(p)
    }
  }
  walk(path.join(ROOT, 'apps/web/src'))
  assert.ok(webFiles.length > 20)
  const legacyWords = ['双通道', '印刷体与手写同时识别', '双通道互校', '手写识别与全量转写', '开始双通道识别']
  const hits: string[] = []
  for (const f of webFiles) {
    const src = fs.readFileSync(f, 'utf8')
    const codeLines = src
      .split('\n')
      .filter((l) => !/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(l))
      .join('\n')
    for (const w of legacyWords) if (codeLines.includes(w)) hits.push(`${path.relative(ROOT, f)}: ${w}`)
  }
  assert.deepEqual(hits, [])
})

test('V0.9.8：前端具备题目范围确认页、ranging 阶段与使用说明更新', () => {
  const range = fs.readFileSync(path.join(ROOT, 'apps/web/src/pages/RangeConfirmView.tsx'), 'utf8')
  assert.ok(range.includes('确认范围并开始识别') && range.includes('data-handle'))
  const flow = fs.readFileSync(path.join(ROOT, 'apps/web/src/store/useFlow.ts'), 'utf8')
  assert.ok(flow.includes("'ranging'") && flow.includes('confirmRange'))
  const app = fs.readFileSync(path.join(ROOT, 'apps/web/src/App.tsx'), 'utf8')
  assert.ok(app.includes('<RangeConfirmView'))
  const login = fs.readFileSync(path.join(ROOT, 'apps/web/src/pages/LoginView.tsx'), 'utf8')
  assert.ok(login.includes('拍照上传与范围确认') && login.includes('大模型识别') && login.includes('待核对步骤须确认'))
})

/* ------------------------------ 2. 题目范围归一化 ------------------------------ */

test('normalizeRegion：缺省 / 覆盖整图 → 整图识别', () => {
  for (const input of [undefined, null, { x: 0, y: 0, w: 1, h: 1 }, { x: -0.05, y: -0.05, w: 1.2, h: 1.2 }]) {
    const r = normalizeRegion(input)
    assert.deepEqual(r, { x: 0, y: 0, w: 1, h: 1, source: 'full' })
  }
})

test('normalizeRegion：合法框选 → 保留归一化区域并标 source=user', () => {
  const r = normalizeRegion({ x: 0.05, y: 0.1, w: 0.6, h: 0.5 })
  assert.deepEqual(r, { x: 0.05, y: 0.1, w: 0.6, h: 0.5, source: 'user' })
  const r2 = normalizeRegion({ x: 0.8, y: 0.6, w: 0.5, h: 0.5 })
  assert.deepEqual(r2, { x: 0.8, y: 0.6, w: 0.2, h: 0.4, source: 'user' })
})

test('normalizeRegion：过小 / 非法输入 → 400 INVALID_REGION', () => {
  const bad: unknown[] = [
    { x: 0, y: 0, w: 0.03, h: 0.5 },
    { x: 0, y: 0, w: 0.5, h: 0.01 },
    { x: 0.97, y: 0.9, w: 0.2, h: 0.2 },
    { x: 'a', y: 0, w: 0.5, h: 0.5 },
    { x: Number.NaN, y: 0, w: 0.5, h: 0.5 },
    [0.1, 0.1, 0.5, 0.5],
    'region',
    123,
  ]
  for (const b of bad) {
    assert.throws(
      () => normalizeRegion(b),
      (e: any) => e?.status === 400 && e?.code === 'INVALID_REGION',
      JSON.stringify(b),
    )
  }
})

test('createBBoxRemapper：把裁剪副本里的 bbox 映射回整图像素坐标；整图不映射', () => {
  const region: RecognitionRegion = { x: 0.1, y: 0.2, w: 0.5, h: 0.5, source: 'user' }
  const map = createBBoxRemapper(region, 1000, 800, 500, 400)
  assert.deepEqual(map([100, 50, 200, 100]), [200, 210, 200, 100])
  assert.equal(map(null), null)
  const map2 = createBBoxRemapper(region, 1000, 800, 250, 200)
  assert.deepEqual(map2([100, 50, 200, 100]), [300, 260, 400, 200])
  const full: RecognitionRegion = { x: 0, y: 0, w: 1, h: 1, source: 'full' }
  assert.deepEqual(createBBoxRemapper(full, 1000, 800, 1000, 800)([10, 20, 30, 40]), [10, 20, 30, 40])
})

/* ---------------------- 3. 模型判定「有没有手写」 ---------------------- */

test('parseVisionOutput：模型判定无手写（steps=[]）的选择题可正常解析并走直答', () => {
  const json = JSON.stringify({
    questions: [
      {
        idx: 1,
        bbox: [10, 20, 500, 200],
        stem_text: '下列说法正确的是（  ）',
        stem_latex: '',
        question_type: 'single_choice',
        options: [
          { key: 'A', text: '甲' },
          { key: 'B', text: '乙' },
        ],
        steps: [],
        removed_marks: [],
      },
    ],
  })
  const v = parseVisionOutput(json)
  assert.equal(v.questions?.length, 1)
  const q = v.questions![0]
  assert.equal(q.question_type, 'single_choice')
  assert.equal(q.steps.length, 0)
  assert.equal(v.stem_text, '下列说法正确的是（  ）')
  assert.equal(shouldDirectAnswer(q), true, '无手写步骤的选择题 → 直接出答案')
})

test('parseVisionOutput：模型同时给出题干 + 手写步骤（单通道）→ 带步骤不直答', () => {
  const json = JSON.stringify({
    questions: [
      {
        idx: 1,
        bbox: [10, 20, 900, 600],
        stem_text: '已知 a=2^{0.3}，b=2^{0.5}，比较 a 与 b 的大小。',
        question_type: 'solution',
        steps: [
          { idx: 1, text: '因为 0.3<0.5，所以 2^{0.3}<2^{0.5}', latex: '2^{0.3}<2^{0.5}', bbox: [60, 300, 400, 60], readable: true, conf: 0.88 },
          { idx: 2, text: '所以 a<b', latex: 'a<b', bbox: [60, 400, 200, 60], readable: false, conf: 0.3 },
        ],
        removed_marks: [],
      },
    ],
  })
  const v = parseVisionOutput(json)
  const q = v.questions![0]
  assert.equal(q.steps.length, 2)
  assert.equal(q.steps[0].status, 'verified')
  assert.equal(q.steps[1].status, 'unreadable')
  assert.equal(shouldDirectAnswer(q), false)
})
