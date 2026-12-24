import type { FlowApi } from '../store/useFlow'
import { Badge, Banner, PanelHead, Spinner } from '../components/ui'

/**
 * 多图上传进度页（V0.9.10）：逐张上传原图 → 自动识别每张图里是否包含多道题。
 * 全部图片处理完后汇总进入「题目识别结果页」（题号圆圈导航 + 逐题确认）。
 */
export function BatchRecognizeView({ flow }: { flow: FlowApi }) {
  const run = flow.state.batchRun
  if (!run) return null

  const settled = run.items.filter((it) => it.status === 'done' || it.status === 'failed').length
  const doneCount = run.items.filter((it) => it.status === 'done').length
  const failedCount = run.items.filter((it) => it.status === 'failed').length
  const cur = run.items.find((it) => it.index === run.current)
  const inProgress = run.items.some((it) => it.status === 'uploading' || it.status === 'recognizing')
  const curFrac = cur && inProgress ? Math.max(0, Math.min(100, cur.progress)) / 100 : 0
  const pct = Math.max(2, Math.min(99, Math.round(((settled + curFrac) / Math.max(1, run.total)) * 100)))

  return (
    <div className="panel progress-wrap batch-run" aria-live="polite">
      <PanelHead
        eyebrow="多图上传 · 自动识别"
        title={`正在识别第 ${run.current} / ${run.total} 张图片`}
        sub="逐张上传原图（不裁剪、不压缩）并自动判断每张图里有几道题；全部完成后汇总到同一页，逐题确认后才会录入错题本"
      />
      <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="多图识别进度">
        <i style={{ width: `${pct}%` }} />
      </div>
      <div className="spread">
        <span className="hint">
          <Spinner /> {cur ? `第 ${cur.index} 张 · ${cur.stage || '识别中'}` : '正在准备图片…'}
        </span>
        <span className="mono">{pct}%</span>
      </div>

      <ul className="batch-run-list">
        {run.items.map((it) => (
          <li key={it.index} className={`batch-run-item status-${it.status}`}>
            <span className="batch-run-thumb">
              <img src={it.previewUrl} alt={`第 ${it.index} 张图片预览`} />
            </span>
            <span className="batch-run-meta">
              <strong>第 {it.index} 张</strong>
              <span className="hint">{it.name}</span>
            </span>
            <span className="batch-run-status">
              {it.status === 'pending' && <Badge tone="neutral">等待中</Badge>}
              {it.status === 'uploading' && <Badge tone="info">上传中 {it.progress}%</Badge>}
              {it.status === 'recognizing' && <Badge tone="info">识别中{it.stage ? ` · ${it.stage}` : ''}</Badge>}
              {it.status === 'done' && <Badge tone="ok">完成 · 识别到 {it.questionCount ?? 0} 道题</Badge>}
              {it.status === 'failed' && <Badge tone="warn">失败：{it.error || '识别失败'}</Badge>}
            </span>
          </li>
        ))}
      </ul>

      {failedCount > 0 && doneCount === 0 && (
        <Banner tone="warn">
          有 {failedCount} 张图片识别失败，已跳过并继续处理其余图片；若全部失败会提示重新上传。
        </Banner>
      )}

      <div className="row" style={{ marginTop: 12 }}>
        <button className="btn" onClick={flow.reset}>
          取消，返回重选
        </button>
        <span className="hint">识别结果不会直接生效：下一步需要你逐题确认，未确认的题目不会写入错题本。</span>
      </div>
    </div>
  )
}