import type { Question } from '../types'
import { BOOK_ORDER, GRADE_ORDER, bookOfChapter, chapterRank, gradeOfBook } from './taxonomy'

/**
 * 题库组合筛选（V0.9.9）。
 *
 * 语义：同一维度内多选为「任一匹配」（OR），不同维度之间为「同时满足」（AND）。
 * 分面计数：计算某维度计数时忽略该维度自身的选择，保留其他维度条件，
 * 这样切换某个年级/难度/知识点时，其他选项的题数仍然可信。
 */

export type BankFilterDimension = 'topic' | 'grade' | 'book' | 'difficulty' | 'kp'

export interface NormalizedBankQuery {
  topics: string[]
  grades: string[]
  books: string[]
  difficulties: number[]
  kps: string[]
}

export interface FacetItem {
  key: string
  count: number
}

export interface DifficultyFacetItem {
  key: number
  count: number
}

export interface KnowledgePointFacetItem {
  name: string
  count: number
}

export interface KnowledgePointGroup {
  chapter: string
  book: string
  items: KnowledgePointFacetItem[]
}

export interface BankFacets {
  grades: FacetItem[]
  books: FacetItem[]
  difficulties: DifficultyFacetItem[]
  kp_groups: KnowledgePointGroup[]
}

const MAX_LIST = 50

function toList(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap((v) => toList(v))
  if (typeof value !== 'string') return []
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

function uniqStrings(list: string[]): string[] {
  return Array.from(new Set(list)).slice(0, MAX_LIST)
}

function parseDifficulties(value: unknown): number[] {
  const nums = toList(value)
    .map((s) => Number(s))
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= 3)
  return Array.from(new Set(nums)).sort((a, b) => a - b)
}

export function parseBankQuery(raw: Record<string, unknown>): NormalizedBankQuery {
  const pick = (...keys: string[]) => {
    for (const key of keys) {
      if (raw[key] !== undefined) return raw[key]
    }
    return undefined
  }
  return {
    topics: uniqStrings(toList(pick('topic', 'topics'))),
    grades: uniqStrings(toList(pick('grade', 'grades'))),
    books: uniqStrings(toList(pick('book', 'books'))),
    difficulties: parseDifficulties(pick('difficulty', 'difficulties')),
    kps: uniqStrings(toList(pick('kp', 'knowledge_point', 'knowledge_points'))),
  }
}

export function gradeOf(q: Question): string {
  return String(q.grade ?? '').trim() || gradeOfBook(bookOf(q))
}

export function bookOf(q: Question): string {
  return String(q.book ?? '').trim() || bookOfChapter(q.chapter)
}

export function hasActiveFilter(query: NormalizedBankQuery): boolean {
  return (
    query.topics.length > 0 ||
    query.grades.length > 0 ||
    query.books.length > 0 ||
    query.difficulties.length > 0 ||
    query.kps.length > 0
  )
}

function matches(q: Question, query: NormalizedBankQuery, skip?: BankFilterDimension): boolean {
  if (skip !== 'topic' && query.topics.length && !query.topics.includes(q.topic)) return false
  if (skip !== 'grade' && query.grades.length && !query.grades.includes(gradeOf(q))) return false
  if (skip !== 'book' && query.books.length && !query.books.includes(bookOf(q))) return false
  if (skip !== 'difficulty' && query.difficulties.length && !query.difficulties.includes(q.difficulty)) return false
  if (skip !== 'kp' && query.kps.length) {
    const kps = q.knowledge_points ?? []
    if (!kps.some((k) => query.kps.includes(k))) return false
  }
  return true
}

function countTopics(list: Question[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const q of list) {
    const t = String(q.topic)
    out[t] = (out[t] ?? 0) + 1
  }
  return out
}

function orderBy(keys: string[], order: readonly string[]): string[] {
  const known = order.filter((k) => keys.includes(k))
  const extra = keys.filter((k) => !order.includes(k)).sort()
  return [...known, ...extra]
}

function buildFacets(all: Question[], query: NormalizedBankQuery): BankFacets {
  const gradesScope = all.filter((q) => matches(q, query, 'grade'))
  const booksScope = all.filter((q) => matches(q, query, 'book'))
  const diffScope = all.filter((q) => matches(q, query, 'difficulty'))
  const kpScope = all.filter((q) => matches(q, query, 'kp'))

  const gradeCounts = new Map<string, number>()
  for (const q of gradesScope) {
    const g = gradeOf(q)
    gradeCounts.set(g, (gradeCounts.get(g) ?? 0) + 1)
  }
  const grades: FacetItem[] = orderBy([...gradeCounts.keys()], GRADE_ORDER).map((key) => ({
    key,
    count: gradeCounts.get(key) ?? 0,
  }))

  const bookCounts = new Map<string, number>()
  for (const q of booksScope) {
    const b = bookOf(q)
    bookCounts.set(b, (bookCounts.get(b) ?? 0) + 1)
  }
  const books: FacetItem[] = orderBy([...bookCounts.keys()], BOOK_ORDER).map((key) => ({
    key,
    count: bookCounts.get(key) ?? 0,
  }))

  const diffCounts = new Map<number, number>()
  for (const q of diffScope) diffCounts.set(q.difficulty, (diffCounts.get(q.difficulty) ?? 0) + 1)
  const difficulties: DifficultyFacetItem[] = [1, 2, 3].map((key) => ({ key, count: diffCounts.get(key) ?? 0 }))

  // 知识点归组：只在当前分面范围（已应用其他维度筛选）内取它出现的最靠前章节，
  // 避免选中「必修二」后仍挂着「预备知识」等范围外章节；跨章节知识点只归一组，避免重复渲染。
  const kpChapter = new Map<string, string>()
  const kpCounts = new Map<string, number>()
  for (const q of kpScope) {
    for (const kp of new Set(q.knowledge_points ?? [])) {
      kpCounts.set(kp, (kpCounts.get(kp) ?? 0) + 1)
      const prev = kpChapter.get(kp)
      if (!prev || chapterRank(q.chapter) < chapterRank(prev)) kpChapter.set(kp, q.chapter)
    }
  }
  const chapterCounts = new Map<string, Map<string, number>>()
  for (const [name, count] of kpCounts) {
    const chapter = kpChapter.get(name) ?? '其他'
    let bucket = chapterCounts.get(chapter)
    if (!bucket) {
      bucket = new Map()
      chapterCounts.set(chapter, bucket)
    }
    bucket.set(name, count)
  }
  const chapters = [...chapterCounts.keys()].sort((a, b) => {
    const diff = chapterRank(a) - chapterRank(b)
    return diff !== 0 ? diff : a.localeCompare(b)
  })
  const kp_groups: KnowledgePointGroup[] = chapters.map((chapter) => ({
    chapter,
    book: bookOfChapter(chapter),
    items: [...(chapterCounts.get(chapter)?.entries() ?? [])]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
  }))

  return { grades, books, difficulties, kp_groups }
}

export interface BankQueryResult {
  filtered: Question[]
  topics: Record<string, number>
  facets: BankFacets
}

export function queryBank(all: Question[], query: NormalizedBankQuery): BankQueryResult {
  const filtered = all.filter((q) => matches(q, query))
  const topics = countTopics(all.filter((q) => matches(q, query, 'topic')))
  const facets = buildFacets(all, query)
  return { filtered, topics, facets }
}
