import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseHash } from '../../apps/web/src/lib/router'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8')
const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

test('V0.9.15：路由支持 #/solution/:id，且旧 #/grade/:id 仍保留用于刚批改后的结果页', () => {
  assert.deepEqual(parseHash('#/solution/task_123'), { name: 'solution', id: 'task_123' })
  assert.deepEqual(parseHash('#/solution/'), { name: 'ledger' })
  assert.deepEqual(parseHash('#/grade/task_123'), { name: 'grade', id: 'task_123' })
  const router = read('apps/web/src/lib/router.ts')
  assert.ok(router.includes("case 'solution':") && router.includes("name: 'solution'"))
})

test('V0.9.15：台账「看解析」统一进入仅标准答案页（列表 / 详情 / 今日复习三入口）', () => {
  const app = read('apps/web/src/App.tsx')
  assert.ok(app.includes("import { SolutionView } from './pages/SolutionView'"))
  assert.ok(app.includes("route.name === 'solution' && <SolutionView"))
  assert.ok(app.includes('onSolution={(id) => navigate(`/solution/${id}`)}'), '台账列表/复习入口应导航到 /solution/:id')
  assert.ok(app.includes('onSolution={() => navigate(`/solution/${route.id}`)}'), '详情页看解析入口应导航到 /solution/:id')
  assert.ok(app.includes("route.name === 'solution' ? 'ledger'"), 'solution 路由应高亮台账 tab')

  for (const file of ['apps/web/src/pages/LedgerView.tsx', 'apps/web/src/pages/LedgerDetailView.tsx', 'apps/web/src/pages/ReviewView.tsx']) {
    const src = strip(read(file))
    assert.ok(src.includes('onSolution'), `${file} 应使用 onSolution 入口`)
    assert.ok(!src.includes('onGrade'), `${file} 不应再把看解析指向旧 grade 页面`)
    assert.ok(src.includes('看解析'))
  }
})

test('V0.9.15：SolutionView 仅展示标准答案 / 标准步骤 / 完整推导，不含历史错题分析', () => {
  const src = strip(read('apps/web/src/pages/SolutionView.tsx'))
  assert.ok(src.includes('标准答案与解析'))
  assert.ok(src.includes('标准答案') && src.includes('标准解题步骤') && src.includes('完整推导'))
  assert.ok(src.includes('<AiSolutionSteps'))
  // 不传入任何历史/学生维度字段
  assert.ok(!src.includes('wrongSteps') && !src.includes('nodeJudgements') && !src.includes('origSteps'))
  // 不展示历史错题分析
  for (const forbidden of ['逐步判定', '本次批改分析', '首错步', '错因', 'error_localization', 'step_judgement', 'low_confidence', '第 1 步 · 有误']) {
    assert.ok(!src.includes(forbidden), `SolutionView 不应包含历史分析内容：${forbidden}`)
  }
  // 不需要解锁门，进入即展示标准解析
  assert.ok(!src.includes('解锁完整解析') && !src.includes('locked-panel'))
})

test('V0.9.15：LedgerDetailView 收敛为记录档案 + 历史批改分析，不再重复展示标准答案/解题骨架', () => {
  const src = strip(read('apps/web/src/pages/LedgerDetailView.tsx'))
  assert.ok(src.includes('本次批改分析'))
  assert.ok(src.includes('error_localization') && src.includes('step_judgement'))
  assert.ok(src.includes('你写的') && src.includes('应该做的') && src.includes('判定依据'))
  assert.ok(!src.includes('AiSolutionSteps'), '详情不再复用标准解步骤组件')
  assert.ok(!src.includes('解题骨架'), '详情不再展示解题骨架')
  assert.ok(!src.includes('标准答案：'), '详情不再展示标准答案正文（归看解析）')
  assert.ok(!src.includes('skeleton') && !src.includes('answer_latex'), '详情不读取标准解字段')
})

test('V0.9.15：彻底删除「自由补充」前后端入口、存储、类型与脚本残留', () => {
  const files: Record<string, string[]> = {
    'apps/web/src/pages/GradeView.tsx': ['自由补充', '保存补充', 'student_free_note', 'saveNote', 'noteError'],
    'apps/web/src/lib/api.ts': ['saveNote', '/note'],
    'apps/web/src/lib/types.ts': ['student_free_note'],
    'apps/server/src/routes/flow.ts': ['/note', 'getNote', 'upsertNote', 'student_free_note', '自由补充'],
    'apps/server/src/routes/records.ts': ['getNote', 'upsertNote', 'student_free_note'],
    'apps/server/src/store/db.ts': ['NoteRec', 'getNote', 'upsertNote', 'notes.journal', "notes: ['grade_task_id']"],
    'scripts/preview-mock.mjs': ['student_free_note'],
    'scripts/qa-wrong-steps.mjs': ['student_free_note'],
    'scripts/export-sqlite-to-json.mjs': ["rows('notes')"],
    'scripts/bench-store.ts': ['upsertNote'],
  }
  for (const [file, forbidden] of Object.entries(files)) {
    const src = strip(read(file))
    for (const token of forbidden) {
      assert.ok(!src.includes(token), `${file} 不应残留：${token}`)
    }
  }
  // 旧版遗留 notes 字段会在加载时清理
  const db = read('apps/server/src/store/db.ts')
  assert.ok(db.includes("if ('notes' in this.data) delete this.data.notes"))
  // 批改页仍保留「接下来做什么」与后续操作
  const grade = read('apps/web/src/pages/GradeView.tsx')
  assert.ok(grade.includes('接下来做什么') && grade.includes('讲给同学听'))
})
