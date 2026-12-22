import { SAMPLE_MAP, blockBBox, blockOf, type Sample } from '../bank/samples'
import { questionMap } from '../bank/questions'
import type { RemovedMark, SolutionNode, StandardSolution, SubQuestion, VisionStep } from '../types'

/**
 * Mock Provider：用作者标注的 8 条样本模拟真实模型的**单通道**输出（V0.9.6 起不再有 OCR 通道）。
 * 一个视觉大模型同时给出：题干 stem_text、学生手写步骤 steps、涂改 removed_marks 与多题切分 questions。
 */

export interface VisionOutput {
  steps: VisionStep[]
  removed_marks: RemovedMark[]
  /** 模型顺带读出的印刷体题干（识别期预取官方解答与题库定位的依据；读不出为 null） */
  stem_text?: string | null
  /** 多题切分结果：单题也包装为长度 1；旧结构可不填，由路由层包装 */
  questions?: SubQuestion[]
}

export function mockVision(sample: Sample): VisionOutput {
  const steps: VisionStep[] = sample.steps.map((s, i) => {
    const block = blockOf(sample, s.block_id)
    return {
      idx: i + 1,
      text: s.text,
      latex: s.latex,
      bbox: block ? blockBBox(block) : null,
      readable: s.status !== 'unreadable',
      conf: s.conf,
      status: s.status,
    }
  })

  const removed_marks: RemovedMark[] = sample.removed.map((r, i) => {
    const block = blockOf(sample, r.block_id)
    return {
      idx: i + 1,
      reason: r.reason,
      text: r.text,
      bbox: block ? blockBBox(block) : null,
    }
  })

  // 单通道唯一来源：题干也由同一个视觉大模型读出（以前由已删除的 mockOcr 提供）
  const stemBlock = blockOf(sample, 'stem')
  const stemText = stemBlock ? stemBlock.lines.join('') : ''
  const stemBBox = stemBlock ? blockBBox(stemBlock) : null
  const questions: SubQuestion[] = [
    {
      sub_id: 'q1',
      idx: 1,
      bbox: stemBBox,
      stem_text: stemText,
      question_type: 'solution',
      steps,
      removed_marks,
      logical_steps: [],
      diff: [],
    },
  ]

  return { steps, removed_marks, stem_text: stemText, questions }
}

/** 题库未命中时，reason 模型的独立解答（mock 用自建题库里的同题解，标注来源为 model_solution） */
const FALLBACK_MAP: Record<string, string> = {
  s8: 'M-LOG-004',
}

export function mockReasonSolution(sampleId: string): {
  solution: StandardSolution
  derivation: { text: string; latex: string | null }[]
  nodes: SolutionNode[]
} {
  const qid = FALLBACK_MAP[sampleId]
  const q = qid ? questionMap().get(qid) : undefined
  if (!q) {
    // 没有对应题目的样本（理论上不会发生）：明确抛错而不是编造一份解
    throw new Error('MOCK_NO_REASON_SAMPLE')
  }
  return {
    solution: { ...q.standard_solution },
    derivation: q.full_derivation,
    nodes: q.standard_solution.nodes,
  }
}

export function sampleOf(id: string | null | undefined): Sample | null {
  if (!id) return null
  return SAMPLE_MAP.get(id) ?? null
}
