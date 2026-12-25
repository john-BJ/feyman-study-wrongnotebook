import { useEffect, useState } from 'react'
import type { FlowApi } from '../store/useFlow'
import { CheckIcon } from '../components/Icons'
import { Spinner } from '../components/ui'
import { stageStatuses } from '../lib/recognize-stages'

/**
 * 识别阶段（与后端 stage 文案并行；仅作节奏展示，不影响业务判定）。
 * V0.9.6：识别只调用一个视觉大模型（不再有 OCR 通道/双通道互校）。
 * V0.9.7：at 是「进入该阶段」的进度门槛（后端 setStage 时写入），
 *         阶段是否完成由 recognize-stages.ts 的 stageStatuses 按「下一阶段门槛」推导，
 *         修正进度刚到 18% 就把「大模型识别」打勾、提前把「按学生逻辑分步」标成进行中的错位。
 */
const STAGES = [
  { label: '大模型识别题目与手写步骤', at: 18, note: '单个视觉大模型统一判定：题目数量与切分、题干/选项/公式、手写步骤与涂改' },
  { label: '按学生逻辑分步', at: 72, note: '按书写逻辑合并为若干步' },
  { label: '官方解答检索（后台）', at: 82, note: '权威题库按优先级：学科网 / 菁优网 / 组卷网等' },
  { label: '整理确认页', at: 95, note: '标注低置信/不可辨认的待核对项' },
]

const TIPS = [
  '框选的题目范围已提交识别；框外的其他题目和草稿不会送去识别。',
  '公式里的上标、下标和负号最容易认错，下一步可以逐条改。',
  '没有手写步骤的选择题/填空题会直接给出答案与解析；写了步骤的仍会逐步判分。',
  'AI 已自动附带识图要求（题目转 LaTeX、手写步骤分步）：通常十几秒，页面会自动进入下一步，无需重复点击。',
]

export function RecognizeView({ flow }: { flow: FlowApi }) {
  const { state } = flow
  const [elapsed, setElapsed] = useState(0)
  const [tipIdx, setTipIdx] = useState(0)

  useEffect(() => {
    const t = setInterval(() => setElapsed((v) => v + 1), 1000)
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    const t = setInterval(() => setTipIdx((v) => (v + 1) % TIPS.length), 4200)
    return () => clearInterval(t)
  }, [])

  const isRedo = Boolean(state.redoOf)
  const stages = isRedo
    ? [
        {
          ...STAGES[0],
          label: 'AI 重新识别你的复做步骤',
          note: '重新识别这次的题干、公式与手写步骤，只作复做判题',
        },
        ...STAGES.slice(1),
      ]
    : STAGES
  const tips = isRedo
    ? ['复做模式：只识别你这次写的作答过程，确认后按节点逐条判题，不再首次批改。', ...TIPS.slice(0, 3)]
    : TIPS

  const uploaded = Boolean(state.uploadMeta)
  const uploading = state.uploading && !state.uploadMeta
  const task = state.task
  const succeeded = task?.status === 'succeeded'
  const taskProgress = task?.progress ?? 0
  const statuses = stageStatuses(stages, { uploaded, progress: taskProgress, succeeded })

  let percent: number
  if (!uploaded) percent = Math.max(2, Math.min(24, Math.round((state.uploadPct || 0) * 0.24)))
  else if (succeeded) percent = 95
  else percent = Math.min(95, 26 + Math.round(taskProgress * 0.66))

  const title = !uploaded
    ? isRedo
      ? '正在上传你的复做照片'
      : '正在上传原图'
    : succeeded
      ? isRedo
        ? '正在整理你的复做步骤'
        : '正在整理确认页'
      : isRedo
        ? '正在重新识别你的作答步骤'
        : '正在识别题目与手写步骤'
  const statusLine = uploading
    ? `正在上传${isRedo ? '复做照片' : '原图'}${state.uploadPct ? ` · ${Math.round(state.uploadPct)}%` : ''}`
    : !uploaded
      ? isRedo
        ? '正在上传你的复做照片'
        : '正在上传原图'
      : !task
        ? // V0.9.9：此时原图已上传完，只是在等服务端受理识别任务（POST /api/recognize 返回 task_id 之前）。
          // 旧文案「照片已上传，正在等待服务端识别…」+「上传完成后自动开始识别」会让人误以为卡在上传阶段。
          '已上传，正在等待服务端受理识别任务…'
        : state.stageText || (isRedo ? '正在重新识别你的作答步骤' : '正在识别题干与公式')

  return (
    <div className="panel progress-wrap" aria-live="polite">
      <div className="recognize-grid">
        <div className="scan-art" aria-hidden="true">
          <div className="scan-sheet">
            <i className="scan-line" />
            <i className="line w82" />
            <i className="line w64" />
            <i className="line w90" />
            <i className="line w56" />
            <i className="line w74" />
          </div>
          <span className="scan-badge b1">大模型识别</span>
          <span className="scan-badge b2">题目 + 手写步骤</span>
        </div>

        <div className="recognize-info">
          <div className="eyebrow">{isRedo ? '复做 · AI 再识别中 · 请稍候' : '识别中 · 请稍候'}</div>
          <h2>{title}</h2>
          <p className="recognize-status">
            {statusLine} · 已用时 {elapsed}s
          </p>
          {uploaded && task && !succeeded && task.status === 'running' && elapsed >= 45 && (
            <p className="hint" role="status">
              模型仍在处理这张照片（通常 10–30 秒，复杂手写可能稍久），请勿关闭页面；超时会自动提示重试并保留照片。
            </p>
          )}

          <div
            className="bar"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-label="识别进度"
          >
            <i style={{ width: `${percent}%` }} />
          </div>
          <div className="spread">
            <span className="hint">
              <Spinner />{' '}
              {task
                ? '长任务异步执行，页面会自动更新'
                : uploaded
                  ? '原图已上传，等待服务端受理识别任务（实例首次唤醒可能稍慢）'
                  : '上传完成后自动开始识别'}
            </span>
            <span className="mono">{percent}%</span>
          </div>

          <div className="stage-list">
            <div className={`stage-item${uploaded ? ' done' : ' active'}`}>
              <span className="tick">{uploaded ? <CheckIcon size={15} /> : '·'}</span>
              <span style={{ flex: 1 }}>{isRedo ? '上传你的复做照片' : '上传原图'}</span>
              <span className="hint">
                {isRedo ? '完整上传这次的作答过程，不裁剪、不压缩' : '完整上传所见照片，不裁剪、不压缩'}
              </span>
            </div>
            {stages.map((s, i) => {
              // V0.9.7：done/active 由 stageStatuses 统一推导（阶段完成 = 进度跨过下一阶段门槛），不再提前打勾/提前高亮下一步
              const status = statuses[i]
              const done = status === 'done'
              const active = status === 'active'
              return (
                <div key={s.label} className={`stage-item${done ? ' done' : active ? ' active' : ''}`} data-status={status}>
                  <span className="tick">{done ? <CheckIcon size={15} /> : active ? <Spinner /> : ''}</span>
                  <span style={{ flex: 1 }}>{s.label}</span>
                  <span className="hint">{s.note}</span>
                </div>
              )
            })}
          </div>

          <div className="recognize-tip" key={tipIdx}>
            <span className="tip-label">小贴士</span>
            {tips[tipIdx]}
          </div>

          <div className="recognize-actions">
            <button className="btn" onClick={isRedo ? flow.resetUpload : flow.reset}>
              {isRedo ? '取消，重拍这次作答' : '取消，返回重选'}
            </button>
            <span className="hint">
              {isRedo
                ? '这是复做：AI 正在重新识别你这次的作答步骤，确认后只按节点判题，不再首次批改。'
                : '识别结果不会直接生效，下一步需要你逐条确认。'}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
