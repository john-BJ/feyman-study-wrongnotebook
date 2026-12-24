import { useEffect, useRef, useState } from 'react'
import type { FlowApi } from '../store/useFlow'
import { assetUrl } from '../lib/api'
import { RichText } from '../components/Tex'
import { Modal } from '../components/Modal'
import { Badge, Banner, PanelHead, Spinner } from '../components/ui'
import { CameraCapture, canLiveCapture } from '../features/capture/CameraCapture'
import {
  ArrowRightIcon,
  CameraIcon,
  CheckIcon,
  GalleryIcon,
  ReloadIcon,
} from '../components/Icons'

const REDO_TIPS = [
  { title: '不用再拍原题，只拍这次的解答', desc: '照着原题在纸上重新完整写一遍解题过程' },
  { title: '每一步写清楚、标上序号', desc: 'AI 会按你的步骤逐条识别并判分，步骤越清楚判得越准' },
  { title: '正对纸面拍全，避开阴影反光', desc: '确保这次的每一步都在画面里，不要只拍最后的答案' },
]

/**
 * 复做模式入口（V0.9.9）：
 * 与首次「拍题录入」明确区分——先展示原题（照片 + 题干 + 知识点 + 上次错步），
 * 只要求用户拍下/上传「这次写的作答过程」，再交给 AI 重新识别与按节点判题。
 */
export function RedoUploadView({ flow }: { flow: FlowApi }) {
  const { state } = flow
  const cameraRef = useRef<HTMLInputElement>(null)
  const galleryRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [liveOpen, setLiveOpen] = useState(false)
  const [liveOk] = useState(canLiveCapture)
  const [zoomOpen, setZoomOpen] = useState(false)
  const [imgFailed, setImgFailed] = useState(false)

  const ctxLoad = state.redoContext
  const ctx = ctxLoad?.data ?? null
  const imgSrc = ctx?.original_image_url ? assetUrl(ctx.original_image_url) : ''
  useEffect(() => {
    setImgFailed(false)
  }, [imgSrc])

  // 上传或识别失败：本次复做照片与已上传结果保留，可一键重试
  const recovering = Boolean(state.prepared) && (Boolean(state.error) || Boolean(state.uploadMeta))
  const busy = state.uploading
  const roundNo = (ctx?.attempt_count ?? 0) + 1

  return (
    <div className="redo-page">
      <header className="redo-hero">
        <div className="eyebrow">复做模式 · 第 {roundNo} 次复做</div>
        <h1>先看原题，再把这次的过程做给 AI 看</h1>
        <p className="hint">
          复做不需要再拍原题：对照左侧原题在纸上重新完整做一遍，然后只拍下<strong>你这次的作答过程</strong>；上传后 AI
          会重新识别你的步骤，确认后按节点逐条判题。
        </p>
      </header>

      <ol className="redo-guide" aria-label="复做步骤">
        <li>
          <span className="redo-guide-no">1</span>
          <div>
            <strong>看原题</strong>
            <span className="hint">先不看答案，自己回想思路</span>
          </div>
        </li>
        <li>
          <span className="redo-guide-no">2</span>
          <div>
            <strong>在纸上重新写一遍</strong>
            <span className="hint">步骤写全，标清 ①②③</span>
          </div>
        </li>
        <li>
          <span className="redo-guide-no">3</span>
          <div>
            <strong>拍下这次作答并上传</strong>
            <span className="hint">只拍你的手写过程</span>
          </div>
        </li>
        <li>
          <span className="redo-guide-no">4</span>
          <div>
            <strong>AI 再识别 → 确认 → 判题</strong>
            <span className="hint">逐步核对后按节点给结果</span>
          </div>
        </li>
      </ol>

      <div className="redo-grid">
        <section className="panel redo-origin">
          <PanelHead eyebrow="原题回顾" title="你要复做的原题" sub="标准解已隐藏，提交后再判" />

          {ctxLoad?.loading && !ctx && (
            <div className="hint redo-origin-loading">
              <Spinner /> 正在加载原题…
            </div>
          )}

          {ctxLoad?.error && !ctx && (
            <Banner tone="err">
              <strong>原题加载失败</strong>
              <div style={{ marginTop: 2 }}>{ctxLoad.error}</div>
              <div className="row" style={{ marginTop: 8 }}>
                <button className="btn btn-sm" type="button" onClick={flow.reloadRedoContext}>
                  <ReloadIcon size={14} /> 重试加载原题
                </button>
                <span className="hint">也可以直接上传你的复做过程，不影响判题</span>
              </div>
            </Banner>
          )}

          {ctx && (
            <>
              {ctx.notice && !imgSrc && !ctx.stem && <Banner tone="warn">{ctx.notice}</Banner>}

              {imgSrc && !imgFailed ? (
                <button
                  className="redo-origin-img"
                  type="button"
                  onClick={() => setZoomOpen(true)}
                  title="点击放大查看原题"
                >
                  <img src={imgSrc} alt="原题照片" onError={() => setImgFailed(true)} />
                  <span className="redo-origin-zoom">点击放大</span>
                </button>
              ) : (
                <div className="redo-origin-blank hint">
                  {imgFailed ? '原题照片加载失败，可按下方题干复做' : '该记录没有保存原题照片，可按下方题干复做'}
                </div>
              )}

              <div className="redo-origin-stem">
                <div className="eyebrow">题干</div>
                {ctx.stem ? (
                  <RichText text={ctx.stem} />
                ) : (
                  <span className="hint">未记录题干，可对照上方原题照片</span>
                )}
              </div>

              {ctx.knowledge_points?.length > 0 && (
                <div className="row" style={{ flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                  {ctx.knowledge_points.map((k) => (
                    <Badge key={k} tone="neutral">
                      {k}
                    </Badge>
                  ))}
                </div>
              )}

              <div className="redo-history">
                <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
                  {ctx.first_error_step ? <Badge tone="warn">上次卡在第 {ctx.first_error_step} 步</Badge> : null}
                  {ctx.last_label ? (
                    <Badge tone="neutral">上次错因：{ctx.last_label}</Badge>
                  ) : null}
                  {ctx.attempt_count > 0 ? (
                    <Badge tone="info">已复做 {ctx.attempt_count} 次</Badge>
                  ) : (
                    <Badge tone="info">首次复做</Badge>
                  )}
                </div>
                <div className="hint" style={{ marginTop: 6 }}>
                  {ctx.first_error_step
                    ? '这次特别留意上次出错的那一步，整道题仍要完整做完。'
                    : '按自己的思路从头做一遍，写清每一步的依据。'}
                  {ctx.due_at ? ` · 计划复习 ${new Date(ctx.due_at).toLocaleDateString('zh-CN')}` : ''}
                </div>
              </div>

              {ctxLoad?.error && (
                <div className="hint" style={{ marginTop: 8 }}>
                  原题刷新失败（{ctxLoad.error}），当前显示的是上次加载的内容。
                  <button className="link-btn" type="button" onClick={flow.reloadRedoContext}>
                    重试
                  </button>
                </div>
              )}
            </>
          )}
        </section>

        <section className="panel upload-panel redo-answer">
          <PanelHead eyebrow="你的复做" title="拍下这次写的解答过程" sub="上传后由 AI 重新识别" />

          {state.error && (
            <Banner tone="err">
              <strong>{state.error.title}</strong>
              {state.error.detail && <div style={{ marginTop: 2 }}>{state.error.detail}</div>}
              {state.error.hint && (
                <div className="hint" style={{ marginTop: 4 }}>
                  {state.error.hint}
                </div>
              )}
            </Banner>
          )}

          {recovering && state.prepared ? (
            <div className="recover-card">
              <div className="recover-thumb">
                <img src={state.prepared.url} alt="本次复做照片预览" />
              </div>
              <div className="recover-body">
                <div className="recover-title">
                  {state.uploadMeta ? '这次作答已上传，但识别没有完成' : '这次作答上传没有完成，照片已保留'}
                </div>
                <div className="hint">
                  {state.uploadMeta
                    ? '可直接「重新识别」，已上传的照片不会重复上传。'
                    : '可直接「重新上传并识别」，不需要重新拍照。'}
                </div>
                <div className="row" style={{ marginTop: 10, flexWrap: 'wrap' }}>
                  <button
                    className="btn btn-primary"
                    type="button"
                    onClick={() => void flow.retryPipeline()}
                    disabled={busy}
                  >
                    {busy ? <Spinner /> : <ReloadIcon size={16} />}
                    {state.uploadMeta ? '重新识别' : '重新上传并识别'}
                  </button>
                  <button className="btn" type="button" onClick={flow.resetUpload}>
                    重拍 / 换一张
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div
                className={`dropzone redo-drop${dragging ? ' dragging' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault()
                  setDragging(true)
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault()
                  setDragging(false)
                  const f = e.dataTransfer.files?.[0]
                  if (f) void flow.pickFile(f, false)
                }}
              >
                <div className="entry-grid">
                  <button
                    className="entry-card entry-primary"
                    type="button"
                    onClick={() => cameraRef.current?.click()}
                  >
                    <span className="entry-icon">
                      <CameraIcon size={24} />
                    </span>
                    <span className="entry-text">
                      <strong>拍照上传我的复做</strong>
                      <small>打开相机，拍下这次写的手写过程</small>
                    </span>
                    <ArrowRightIcon size={20} />
                  </button>
                  <button
                    className="entry-card entry-secondary"
                    type="button"
                    onClick={() => galleryRef.current?.click()}
                  >
                    <span className="entry-icon">
                      <GalleryIcon size={24} />
                    </span>
                    <span className="entry-text">
                      <strong>从相册选择</strong>
                      <small>选一张这次作答的照片或截图</small>
                    </span>
                    <ArrowRightIcon size={20} />
                  </button>
                </div>

                <div className="drag-hint">
                  桌面端可直接把图片拖到这里 · JPG / PNG / WebP · 单张 ≤ 12MB
                  {liveOk && (
                    <>
                      {' · '}
                      <button className="link-btn" type="button" onClick={() => setLiveOpen(true)}>
                        页内取景
                      </button>
                    </>
                  )}
                </div>

                <input
                  ref={cameraRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) void flow.pickFile(f, false)
                    e.target.value = ''
                  }}
                />
                <input
                  ref={galleryRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) void flow.pickFile(f, false)
                    e.target.value = ''
                  }}
                />
              </div>

              <div className="redo-flow-hint">
                <span>选好照片后：</span>
                <b>框选作答范围</b>
                <ArrowRightIcon size={12} />
                <b>AI 重新识别你的步骤</b>
                <ArrowRightIcon size={12} />
                <b>逐条确认</b>
                <ArrowRightIcon size={12} />
                <b>按节点判题</b>
              </div>

              <ul className="upload-tips">
                {REDO_TIPS.map((t) => (
                  <li key={t.title}>
                    <span className="tip-check">
                      <CheckIcon size={14} />
                    </span>
                    <span>
                      <strong>{t.title}</strong>
                      <span className="hint"> · {t.desc}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>

      <div className="redo-exit">
        <button className="btn btn-sm" type="button" onClick={flow.reset}>
          退出复做，回到普通拍题
        </button>
      </div>

      <Modal
        open={zoomOpen}
        title="原题照片"
        subtitle="对照原题，在纸上重新完整做一遍"
        onClose={() => setZoomOpen(false)}
        width={880}
      >
        {imgSrc ? <img src={imgSrc} alt="原题照片大图" style={{ width: '100%', borderRadius: 8 }} /> : null}
      </Modal>

      <CameraCapture
        open={liveOpen}
        onClose={() => setLiveOpen(false)}
        onUse={(f) => {
          setLiveOpen(false)
          void flow.pickFile(f, false)
        }}
      />
    </div>
  )
}
