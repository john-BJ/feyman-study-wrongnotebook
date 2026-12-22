/**
 * 识别进度页的阶段状态推导（V0.9.7 修复）。
 *
 * 背景（V0.9.7 线上 bug）：后端 `ctx.setStage('大模型识别题目与手写步骤', 18)` 是在**开始**调用视觉模型时
 * 就把进度设成 18，旧前端却把「progress >= 本阶段 at」当成「本阶段已完成」，
 * 于是进度刚到 18（模型还在识别，状态行仍写着「大模型识别题目与手写步骤 · 已用时 21s」），
 * 页面就已经把「大模型识别」打勾、把下一步「按学生逻辑分步」标成进行中——看起来像卡在分步环节。
 *
 * 正确口径：每个阶段的 at 是「进入该阶段」的门槛；一个阶段算完成，要等进度跨过**下一阶段**的 at。
 * 第一个尚未跨过下一门槛的阶段即「进行中」，之后的都是「待开始」。
 */
export interface RecognizeStage {
  label: string
  at: number
  note: string
}

export type StageStatus = 'done' | 'active' | 'pending'

export function stageStatuses(
  stages: readonly { at: number }[],
  opts: { uploaded: boolean; progress: number; succeeded: boolean },
): StageStatus[] {
  const n = stages.length
  if (!n) return []
  if (!opts.uploaded) return stages.map(() => 'pending')
  // 任务成功但页面还没切走的一瞬：前 n-1 个阶段都完成，最后一个（整理确认页）进行中
  const activeIdx = opts.succeeded
    ? n - 1
    : stages.findIndex((_, i) => opts.progress < (stages[i + 1]?.at ?? Number.POSITIVE_INFINITY))
  const idx = activeIdx < 0 ? n - 1 : activeIdx
  return stages.map((_, i) => (i < idx ? 'done' : i === idx ? 'active' : 'pending'))
}