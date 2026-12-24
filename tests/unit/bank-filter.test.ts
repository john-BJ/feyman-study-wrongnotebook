import test from 'node:test'
import assert from 'node:assert/strict'
import { parseBankQuery, queryBank } from '../../apps/server/src/bank/query'
import { bookOfChapter, gradeOfBook } from '../../apps/server/src/bank/taxonomy'
import type { Question } from '../../apps/server/src/types'

function q(partial: Partial<Question> & { question_id: string; chapter: string }): Question {
  return {
    subject: 'math',
    topic: 'set',
    stem: '',
    stem_plain: '',
    knowledge_points: [],
    difficulty: 1,
    standard_solution: { method: '', nodes: [], answer: '' },
    full_derivation: [],
    source: { type: 'other', url: null, license_note: '' },
    ...partial,
  } as Question
}

const BANK: Question[] = [
  q({
    question_id: 'Q1',
    topic: 'set',
    chapter: '第一章 集合与常用逻辑用语',
    knowledge_points: ['集合', '子集'],
    difficulty: 1,
  }),
  q({
    question_id: 'Q2',
    topic: 'set',
    chapter: '第一章 集合与常用逻辑用语',
    knowledge_points: ['集合'],
    difficulty: 2,
  }),
  q({
    question_id: 'Q3',
    topic: 'exponential',
    chapter: '第四章 指数函数、对数函数与幂函数',
    knowledge_points: ['指数函数'],
    difficulty: 3,
  }),
  q({
    question_id: 'Q4',
    topic: 'triangle',
    chapter: '第七章 三角函数',
    knowledge_points: ['正弦定理', '余弦定理'],
    difficulty: 2,
  }),
  q({
    question_id: 'Q5',
    topic: 'solid-geometry',
    chapter: '第十一章 立体几何初步',
    knowledge_points: ['线面平行'],
    difficulty: 3,
    grade: '高二',
  }),
]

test('章节 → 册次/年级派生规则', () => {
  assert.equal(bookOfChapter('预备知识 数与式的变形'), '必修一')
  assert.equal(bookOfChapter('第三章 函数'), '必修一')
  assert.equal(bookOfChapter('第四章 指数函数、对数函数与幂函数'), '必修二')
  assert.equal(bookOfChapter('第六章 平面向量初步'), '必修二')
  assert.equal(bookOfChapter('第七章 三角函数'), '必修三')
  assert.equal(bookOfChapter('第九章 解三角形'), '必修三')
  assert.equal(bookOfChapter('第十一章 立体几何初步'), '必修四')
  assert.equal(bookOfChapter('未知章节'), '其他')
  assert.equal(gradeOfBook('必修一'), '高一')
  assert.equal(gradeOfBook('选必一'), '高二')
  assert.equal(gradeOfBook('其他'), '其他')
})

test('parseBankQuery：支持逗号分隔、重复参数与非法值过滤', () => {
  const p = parseBankQuery({
    topic: 'set',
    grade: ['高一', '高二'],
    book: '必修一',
    difficulty: ['1,3', '9', 'x'],
    kp: ['集合,子集', '集合'],
  })
  assert.deepEqual(p.topics, ['set'])
  assert.deepEqual(p.grades, ['高一', '高二'])
  assert.deepEqual(p.books, ['必修一'])
  assert.deepEqual(p.difficulties, [1, 3])
  assert.deepEqual(p.kps, ['集合', '子集'])
})

test('组合筛选：同维度 OR、跨维度 AND', () => {
  const r1 = queryBank(BANK, parseBankQuery({ topic: 'set', difficulty: '2' }))
  assert.deepEqual(r1.filtered.map((x) => x.question_id), ['Q2'])

  const r2 = queryBank(BANK, parseBankQuery({ kp: ['指数函数', '正弦定理'] }))
  assert.deepEqual(r2.filtered.map((x) => x.question_id), ['Q3', 'Q4'])

  const r3 = queryBank(BANK, parseBankQuery({ grade: '高一', book: '必修三', difficulty: '1,2' }))
  assert.deepEqual(r3.filtered.map((x) => x.question_id), ['Q4'])

  // 显式 grade 覆盖派生值
  const r4 = queryBank(BANK, parseBankQuery({ grade: '高二' }))
  assert.deepEqual(r4.filtered.map((x) => x.question_id), ['Q5'])
})

test('分面计数：忽略自身维度、保留其他维度', () => {
  const r = queryBank(BANK, parseBankQuery({ book: '必修二' }))
  assert.deepEqual(r.filtered.map((x) => x.question_id), ['Q3'])
  // 册次分面不应用 book，仍展示全部册次
  assert.deepEqual(
    r.facets.books.map((b) => [b.key, b.count]),
    [
      ['必修一', 2],
      ['必修二', 1],
      ['必修三', 1],
      ['必修四', 1],
    ],
  )
  // 难度分面应用了 book=必修二，只剩 Q3 的 3 星
  assert.deepEqual(
    r.facets.difficulties.map((d) => [d.key, d.count]),
    [
      [1, 0],
      [2, 0],
      [3, 1],
    ],
  )
  // 专题分面应用了 book=必修二
  assert.deepEqual(r.topics, { exponential: 1 })
})

test('知识点层级分面：按章节分组并保留选中项计数', () => {
  const r = queryBank(BANK, parseBankQuery({ kp: ['集合'] }))
  assert.deepEqual(r.filtered.map((x) => x.question_id), ['Q1', 'Q2'])
  const first = r.facets.kp_groups.find((g) => g.chapter === '第一章 集合与常用逻辑用语')
  assert.ok(first)
  assert.equal(first.book, '必修一')
  const jh = first.items.find((it) => it.name === '集合')
  assert.equal(jh?.count, 2)
  const chapterOrder = r.facets.kp_groups.map((g) => g.chapter)
  assert.deepEqual(chapterOrder, ['第一章 集合与常用逻辑用语', '第四章 指数函数、对数函数与幂函数', '第七章 三角函数', '第十一章 立体几何初步'])
})

test('知识点分组随其他维度收窄（不显示范围外章节）', () => {
  const r = queryBank(BANK, parseBankQuery({ book: '必修二', difficulty: '3' }))
  assert.deepEqual(r.filtered.map((x) => x.question_id), ['Q3'])
  assert.deepEqual(r.facets.kp_groups.map((g) => g.chapter), ['第四章 指数函数、对数函数与幂函数'])
})

test('空结果：未知知识点返回 0 题且不抛错', () => {
  const r = queryBank(BANK, parseBankQuery({ kp: '不存在的知识点XYZ' }))
  assert.equal(r.filtered.length, 0)
  assert.ok(r.facets.kp_groups.length > 0)
})
