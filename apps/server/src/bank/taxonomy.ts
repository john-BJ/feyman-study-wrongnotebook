/**
 * 题库筛选用的教材分类（V0.9.9）。
 *
 * 题库数据本身不写 grade/book 字段，按 chapter 派生，避免改动既有题目文件与导入格式：
 * - 必修一：预备知识、第一章~第三章
 * - 必修二：第四章、第六章
 * - 必修三：第七章、第九章
 * - 必修四：第十一章
 * 当前导入题库来自 2026 届高一讲义，必修一~四统一归入「高一」；未来出现选必章节/显式 grade 字段时自然扩展。
 */

export const BOOK_ORDER = ['必修一', '必修二', '必修三', '必修四'] as const
export const GRADE_ORDER = ['高一', '高二', '高三', '其他'] as const

/** 题库章节展示顺序（与教材目录一致） */
export const CHAPTER_ORDER = [
  '预备知识 数与式的变形',
  '第一章 集合与常用逻辑用语',
  '第二章 等式与不等式',
  '第三章 函数',
  '第四章 指数函数、对数函数与幂函数',
  '第六章 平面向量初步',
  '第七章 三角函数',
  '第九章 解三角形',
  '第十一章 立体几何初步',
] as const

const CHAPTER_BOOK_RULES: [RegExp, string][] = [
  [/^(预备知识|第一章|第二章|第三章)/, '必修一'],
  [/^(第四章|第六章)/, '必修二'],
  [/^(第七章|第九章)/, '必修三'],
  [/^(第十一章)/, '必修四'],
]

export function bookOfChapter(chapter: string): string {
  const text = String(chapter ?? '').trim()
  if (!text) return '其他'
  for (const [re, book] of CHAPTER_BOOK_RULES) {
    if (re.test(text)) return book
  }
  return '其他'
}

export function gradeOfBook(book: string, grade?: string): string {
  const explicit = String(grade ?? '').trim()
  if (explicit) return explicit
  const b = String(book ?? '').trim()
  if (b.startsWith('必修')) return '高一'
  if (b.startsWith('选必')) return '高二'
  return '其他'
}

export function chapterRank(chapter: string): number {
  const idx = (CHAPTER_ORDER as readonly string[]).indexOf(chapter)
  return idx < 0 ? CHAPTER_ORDER.length : idx
}
