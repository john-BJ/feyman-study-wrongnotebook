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
  '识别通常需要十几秒，页面会自动进入下一步，无需重复点击。',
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

  const uploaded = Boolean(state.uploadMeta)
  const uploading = state.uploading && !state.uploadMeta
  const task = state.task
  const succeeded = task?.status === 'succeeded'
  const taskProgress = task?.progress ?? 0
  const statuses = stageStatuses(STAGES, { uploaded, progress: taskProgress, succeeded })

  let percent: number
  if (!uploaded) percent = Math.max(2, Math.min(24, Math.round((state.uploadPct || 0) * 0.24)))
  else if (succeeded) percent = 95
  else percent = Math.min(95, 26 + Math.round(taskProgress * 0.66))

  const title = !uploaded ? '正在上传原图' : succeeded ? '正在整理确认页' : '正在识别题目与手写步骤'
  const statusLine = uploading
    ? `正在上传原图${state.uploadPct ? ` · ${Math.round(state.uploadPct)}%` : ''}`
    : !uploaded
      ? '正在上传原图'
      : !task
        ? '照片已上传，正在等待服务端识别…'
        : state.stageText || '正在识别题干与公式'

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
          <div className="eyebrow">识别中 · 请稍候</div>
          <h2>{title}</h2>
          <p className="recognize-status">
            {statusLine} · 已用时 {elapsed}s
          </p>
          {uploaded && task && !succeeded && task.status === 'running' && elapsed >= 45 && (
            <p className="hint" role="status">
              模型仍在处理这张照片（复杂手写题通常需要 1–2 分钟），请勿关闭页面；超时会提示重试并保留照片。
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
              <Spinner /> {task ? '长任务异步执行，页面会自动更新' : '上传完成后自动开始识别'}
            </span>
            <span className="mono">{percent}%</span>
          </div>

          <div className="stage-list">
            <div className={`stage-item${uploaded ? ' done' : ' active'}`}>
              <span className="tick">{uploaded ? <CheckIcon size={15} /> : '·'}</span>
              <span style={{ flex: 1 }}>上传原图</span>
              <span className="hint">完整上传所见照片，不裁剪、不压缩</span>
            </div>
            {STAGES.map((s, i) => {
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
            {TIPS[tipIdx]}
          </div>

          <div className="recognize-actions">
            <button className="btn" onClick={flow.reset}>
              取消，返回重选
            </button>
            <span className="hint">
              {state.redoOf ? '这是复做：识别后只按节点判题，不再首次批改。' : '识别结果不会直接生效，下一步需要你逐条确认。'}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
