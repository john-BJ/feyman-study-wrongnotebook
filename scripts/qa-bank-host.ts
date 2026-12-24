/**
 * 题库（宿主上下文）验收 —— P1 完成后版本。
 *
 * 验证：
 *   1. 题库数据文件加载成功（937 题 + 8 道内置演示题）
 *   2. /api/meta 的统计与数据源状态
 *   3. 列表接口的 topic 过滤与分页
 *   4. V0.9.9 组合筛选：年级 / 册次 / 难度多选 / 知识点多选 / 跨维度 AND / 空结果
 *   5. V0.9.9 facets 分面计数与知识点章节层级
 *   6. /api/bank/status 可用
 *
 * 运行：pnpm run test:bank:host
 */
import { asStudent } from './lib/host-context'

let pass = 0
let fail = 0

function check(name: string, ok: boolean, detail = '') {
  if (ok) {
    pass++
    console.log('  ✓', name)
  } else {
    fail++
    console.log('  ✗', name, detail)
  }
}

interface Meta {
  bank?: {
    math_questions?: number
    demo_questions?: number
    exponential?: number
    logarithm?: number
    source?: { file?: string; ok?: boolean; count?: number }
  }
}
interface QuestionList {
  total?: number
  limit?: number
  offset?: number
  items?: { question_id: string; topic: string; chapter: string; difficulty: number; knowledge_points: string[]; grade?: string; book?: string }[]
  topics?: Record<string, number>
  facets?: {
    grades?: { key: string; count: number }[]
    books?: { key: string; count: number }[]
    difficulties?: { key: number; count: number }[]
    kp_groups?: { chapter: string; book?: string; items?: { name: string; count: number }[] }[]
  }
}

async function main() {
  const result = await asStudent(
    { studentId: 'st_p1_bank', schoolId: 'sch_p1', name: 'P1 题库自检' },
    async (inject) => {
      const meta = await inject<Meta>('GET', '/api/meta')
      const page = await inject<QuestionList>('GET', '/api/bank/questions?limit=5')
      const filtered = await inject<QuestionList>('GET', '/api/bank/questions?limit=3&topic=exponential')
      const all = await inject<QuestionList>('GET', '/api/bank/questions')
      const grade = await inject<QuestionList>('GET', `/api/bank/questions?grade=${encodeURIComponent('高一')}&limit=200`)
      const book = await inject<QuestionList>('GET', `/api/bank/questions?book=${encodeURIComponent('必修一')}&limit=200`)
      const diff = await inject<QuestionList>('GET', '/api/bank/questions?difficulty=1,3&limit=200')
      const kpOne = await inject<QuestionList>('GET', `/api/bank/questions?kp=${encodeURIComponent('正弦定理')}&limit=200`)
      const kpMulti = await inject<QuestionList>(
        'GET',
        `/api/bank/questions?kp=${encodeURIComponent('正弦定理')}&kp=${encodeURIComponent('余弦定理')}&limit=200`,
      )
      const combined = await inject<QuestionList>(
        'GET',
        `/api/bank/questions?book=${encodeURIComponent('必修三')}&difficulty=2&kp=${encodeURIComponent('正弦定理')}&limit=200`,
      )
      const empty = await inject<QuestionList>('GET', `/api/bank/questions?kp=${encodeURIComponent('不存在的知识点XYZ')}`)
      const status = await inject<{ count?: number; ok?: boolean; file?: string }>('GET', '/api/bank/status')
      return { meta, page, filtered, all, grade, book, diff, kpOne, kpMulti, combined, empty, status }
    },
  )

  console.log('== 题库加载 ==')
  const bank = result.meta.data?.bank
  check('/api/meta 返回 200', result.meta.status === 200, `实际 ${result.meta.status}`)
  check('数据文件加载成功', bank?.source?.ok === true, JSON.stringify(bank?.source ?? null))
  check('题库题数 >= 900', (bank?.source?.count ?? 0) >= 900, `实际 ${bank?.source?.count}`)
  check('内置演示题 8 道', bank?.demo_questions === 8, `实际 ${bank?.demo_questions}`)
  check(
    '专题分布可读',
    (bank?.exponential ?? 0) > 0 && (bank?.logarithm ?? 0) > 0,
    `指数 ${bank?.exponential} / 对数 ${bank?.logarithm}`,
  )

  console.log('\n== 列表接口 ==')
  check('/api/bank/questions 返回 200', result.page.status === 200, `实际 ${result.page.status}`)
  check('limit=5 生效', result.page.data?.items?.length === 5, `实际 ${result.page.data?.items?.length}`)
  check(
    'total 与题库规模一致',
    (result.page.data?.total ?? 0) >= 900,
    `实际 ${result.page.data?.total}`,
  )
  check(
    'topic 过滤生效',
    (result.filtered.data?.items ?? []).every((q) => q.topic === 'exponential'),
    `返回 ${result.filtered.data?.items?.length} 条`,
  )
  check(
    '列表带专题分布',
    Object.keys(result.filtered.data?.topics ?? {}).length > 0,
    JSON.stringify(result.filtered.data?.topics ?? null).slice(0, 100),
  )

  console.log('\n== 组合筛选（V0.9.9） ==')
  const allItems = result.all.data?.items ?? []
  check('全量列表可读且派生 grade/book', allItems.length >= 900 && allItems.every((x) => x.grade === '高一' && Boolean(x.book)), `条数 ${allItems.length}`)
  check(
    'grade=高一 过滤等于全量',
    (result.grade.data?.total ?? -1) === result.all.data?.total && (result.grade.data?.items ?? []).every((x) => x.grade === '高一'),
    `total ${result.grade.data?.total} / all ${result.all.data?.total}`,
  )
  check(
    'book=必修一 过滤生效',
    (result.book.data?.total ?? 0) > 0 && (result.book.data?.items ?? []).every((x) => x.book === '必修一'),
    `total ${result.book.data?.total}`,
  )
  check(
    'difficulty=1,3 多选生效',
    (result.diff.data?.total ?? 0) > 0 &&
      (result.diff.data?.total ?? 0) < (result.all.data?.total ?? 0) &&
      (result.diff.data?.items ?? []).every((x) => x.difficulty === 1 || x.difficulty === 3),
    `total ${result.diff.data?.total}`,
  )
  check(
    'kp=正弦定理 过滤生效',
    (result.kpOne.data?.total ?? 0) === 61 && (result.kpOne.data?.items ?? []).every((x) => x.knowledge_points.includes('正弦定理')),
    `total ${result.kpOne.data?.total}`,
  )
  check(
    '知识点多选为 OR（正弦 ∪ 余弦）',
    (result.kpMulti.data?.total ?? 0) >= (result.kpOne.data?.total ?? 0) &&
      (result.kpMulti.data?.items ?? []).every((x) => x.knowledge_points.includes('正弦定理') || x.knowledge_points.includes('余弦定理')),
    `total ${result.kpMulti.data?.total}`,
  )
  check(
    '跨维度 AND（必修三 + 难度2 + 正弦定理）',
    (result.combined.data?.total ?? 0) > 0 &&
      (result.combined.data?.items ?? []).every(
        (x) => x.book === '必修三' && x.difficulty === 2 && x.knowledge_points.includes('正弦定理'),
      ),
    `total ${result.combined.data?.total}`,
  )
  check('空结果返回 0 题', result.empty.data?.total === 0 && (result.empty.data?.items ?? []).length === 0, `total ${result.empty.data?.total}`)

  console.log('\n== 分面 facets ==')
  const facets = result.all.data?.facets
  check('返回 facets（年级/册次/难度/知识点层级）', Boolean(facets?.grades?.length && facets?.books?.length && facets?.difficulties?.length === 3 && facets?.kp_groups?.length))
  check(
    '册次分面覆盖必修一~四',
    (facets?.books ?? []).map((b) => b.key).join(',') === ['必修一', '必修二', '必修三', '必修四'].join(','),
    JSON.stringify(facets?.books ?? null),
  )
  check(
    '知识点按章节分组且带计数',
    (facets?.kp_groups ?? []).length > 0 && (facets?.kp_groups ?? []).every((g) => Boolean(g.chapter && g.items?.length && g.items.every((it) => it.count > 0))),
  )
  const bookFacet = result.book.data?.facets?.books ?? []
  check(
    '分面计数忽略自身维度',
    bookFacet.reduce((a, b) => a + b.count, 0) === (result.all.data?.total ?? 0),
    `sum ${bookFacet.reduce((a, b) => a + b.count, 0)} / all ${result.all.data?.total}`,
  )
  const diffFacet = result.book.data?.facets?.difficulties ?? []
  check(
    '分面计数保留其他维度',
    diffFacet.reduce((a, b) => a + b.count, 0) === (result.book.data?.total ?? 0),
    `sum ${diffFacet.reduce((a, b) => a + b.count, 0)} / book ${result.book.data?.total}`,
  )
  const repaired = await asStudent(
    { studentId: 'st_p1_bank', schoolId: 'sch_p1', name: 'P1 题库自检' },
    async (inject) => inject<QuestionList>('GET', '/api/bank/questions?limit=5'),
  )
  check('清空筛选后回到全量', repaired.data?.total === result.all.data?.total, `total ${repaired.data?.total}`)

  console.log('\n== 状态接口 ==')
  check('/api/bank/status 返回 200', result.status.status === 200, `实际 ${result.status.status}`)
  check('状态里带题数', (result.status.data?.count ?? 0) >= 900, `实际 ${result.status.data?.count}`)

  console.log(`\n结果：通过 ${pass}，失败 ${fail}`)
  if (fail) process.exit(1)
}

await main()
