import { useCallback, useEffect, useRef, useState } from 'react'
import type { FlowApi } from '../store/useFlow'
import { FULL_RANGE } from '../store/useFlow'
import type { CropRect } from '../lib/types'
import { Banner, Spinner } from '../components/ui'
import { CheckIcon, ReloadIcon } from '../components/Icons'

/** 选框最小边长（占整图比例，与服务端 MIN_SIDE_RATIO 一致） */
const MIN_SIDE = 0.08

type Handle = 'nw' | 'ne' | 'sw' | 'se'
type DragMode = 'move' | Handle | 'draw'
interface DragState {
  pointerId: number
  mode: DragMode
  startNx: number
  startNy: number
  startRect: CropRect
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const round4 = (v: number) => Math.round(v * 10000) / 10000
const pct = (v: number) => `${Math.round(v * 100)}%`

/** 按手柄方向计算缩放后的框（夹取在整图内、不小于 MIN_SIDE） */
function resizeByHandle(start: CropRect, handle: Handle, nx: number, ny: number): CropRect {
  const x2 = start.x + start.w
  const y2 = start.y + start.h
  let x1 = start.x
  let y1 = start.y
  let rx = x2
  let ry = y2
  if (handle === 'nw' || handle === 'sw') x1 = clamp(nx, 0, x2 - MIN_SIDE)
  if (handle === 'ne' || handle === 'se') rx = clamp(nx, start.x + MIN_SIDE, 1)
  if (handle === 'nw' || handle === 'ne') y1 = clamp(ny, 0, y2 - MIN_SIDE)
  if (handle === 'sw' || handle === 'se') ry = clamp(ny, start.y + MIN_SIDE, 1)
  return { x: round4(x1), y: round4(y1), w: round4(rx - x1), h: round4(ry - y1) }
}

/**
 * 题目范围确认（V0.9.8 同步自扣子库 V0.9.6）：
 * 上传原图后先展示照片，用户可拖动/缩放方框（或直接在图上拉出新框）圈出要识别的题目区域，
 * 点「确认范围并开始识别」后才开始识别；框外内容不会送去模型。
 */
export function RangeConfirmView({ flow }: { flow: FlowApi }) {
  const { state } = flow
  const [rect, setRect] = useState<CropRect>(state.range ?? FULL_RANGE)
  const [dragging, setDragging] = useState(false)
  const [imgFailed, setImgFailed] = useState(false)
  const canvasRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<DragState | null>(null)
  const rectRef = useRef<CropRect>(rect)
  rectRef.current = rect

  const src = state.prepared?.url || state.uploadMeta?.image_src || ''
  const busy = state.uploading

  // 重新上传（换图）后重置选框并清除加载失败态
  useEffect(() => {
    setRect(state.range ?? FULL_RANGE)
    setImgFailed(false)
  }, [src, state.range])

  const normalizePoint = useCallback((clientX: number, clientY: number) => {
    const box = canvasRef.current?.getBoundingClientRect()
    if (!box || !box.width || !box.height) return { nx: 0, ny: 0 }
    return {
      nx: clamp((clientX - box.left) / box.width, 0, 1),
      ny: clamp((clientY - box.top) / box.height, 0, 1),
    }
  }, [])

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== undefined && e.button !== 0) return
    const target = e.target as HTMLElement
    const handle = target.closest('[data-handle]')?.getAttribute('data-handle') as Handle | null
    const inBox = Boolean(target.closest('[data-box="1"]'))
    const { nx, ny } = normalizePoint(e.clientX, e.clientY)
    const mode: DragMode = handle ?? (inBox ? 'move' : 'draw')
    dragRef.current = {
      pointerId: e.pointerId,
      mode,
      startNx: nx,
      startNy: ny,
      startRect: { ...rectRef.current },
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      /* 某些老浏览器不支持捕获，仍可拖动 */
    }
    setDragging(true)
    e.preventDefault()
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current
    if (!d || d.pointerId !== e.pointerId) return
    const { nx, ny } = normalizePoint(e.clientX, e.clientY)
    if (d.mode === 'move') {
      const x = clamp(d.startRect.x + (nx - d.startNx), 0, 1 - d.startRect.w)
      const y = clamp(d.startRect.y + (ny - d.startNy), 0, 1 - d.startRect.h)
      setRect({ x: round4(x), y: round4(y), w: d.startRect.w, h: d.startRect.h })
      return
    }
    if (d.mode === 'draw') {
      const x1 = Math.min(d.startNx, nx)
      const y1 = Math.min(d.startNy, ny)
      const x2 = Math.max(d.startNx, nx)
      const y2 = Math.max(d.startNy, ny)
      const w = Math.max(MIN_SIDE, x2 - x1)
      const h = Math.max(MIN_SIDE, y2 - y1)
      setRect({
        x: round4(clamp(x1, 0, 1 - w)),
        y: round4(clamp(y1, 0, 1 - h)),
        w: round4(clamp(w, MIN_SIDE, 1)),
        h: round4(clamp(h, MIN_SIDE, 1)),
      })
      return
    }
    setRect(resizeByHandle(d.startRect, d.mode, nx, ny))
  }

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) {
      dragRef.current = null
      setDragging(false)
    }
  }

  /** 键盘微调：方向键移动选框，Shift+方向键调整宽高（供不方便拖拽时使用） */
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 0.05 : 0.01
    const cur = rectRef.current
    let next: CropRect | null = null
    if (!e.shiftKey && e.key === 'ArrowLeft') next = { ...cur, x: round4(clamp(cur.x - step, 0, 1 - cur.w)) }
    if (!e.shiftKey && e.key === 'ArrowRight') next = { ...cur, x: round4(clamp(cur.x + step, 0, 1 - cur.w)) }
    if (!e.shiftKey && e.key === 'ArrowUp') next = { ...cur, y: round4(clamp(cur.y - step, 0, 1 - cur.h)) }
    if (!e.shiftKey && e.key === 'ArrowDown') next = { ...cur, y: round4(clamp(cur.y + step, 0, 1 - cur.h)) }
    if (e.shiftKey && e.key === 'ArrowLeft') next = { ...cur, w: round4(clamp(cur.w - step, MIN_SIDE, 1 - cur.x)) }
    if (e.shiftKey && e.key === 'ArrowRight') next = { ...cur, w: round4(clamp(cur.w + step, MIN_SIDE, 1 - cur.x)) }
    if (e.shiftKey && e.key === 'ArrowUp') next = { ...cur, h: round4(clamp(cur.h - step, MIN_SIDE, 1 - cur.y)) }
    if (e.shiftKey && e.key === 'ArrowDown') next = { ...cur, h: round4(clamp(cur.h + step, MIN_SIDE, 1 - cur.y)) }
    if (next) {
      e.preventDefault()
      setRect(next)
    }
  }

  const isFull = rect.x <= 0.001 && rect.y <= 0.001 && rect.w >= 0.999 && rect.h >= 0.999

  const isRedo = Boolean(state.redoOf)
  /** 复做中重选照片应保留复做模式与原题上下文，不能退回普通拍题 */
  const reselect = () => (isRedo ? flow.resetUpload() : flow.reset())

  if (!src) {
    return (
      <div className="panel upload-panel">
        <Banner tone="err">
          <strong>{isRedo ? '本次复做照片尚未上传完成' : '图片尚未上传完成'}</strong>
          <div className="hint" style={{ marginTop: 4 }}>
            {isRedo ? '请返回复做页重新拍照或选图。' : '请返回重新选择照片。'}
          </div>
        </Banner>
        <div className="row" style={{ marginTop: 12 }}>
          <button className="btn" onClick={reselect}>
            {isRedo ? '返回复做页' : '返回重选'}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="range-page">
      <header className="upload-hero">
        <div className="eyebrow">{isRedo ? '复做模式 · 作答范围确认' : 'STEP 01b · 题目范围确认'}</div>
        <h1>{isRedo ? '框出你这次作答的识别范围' : '框出要识别的题目范围'}</h1>
        <p className="hint">
          {isRedo
            ? '拖动方框圈出你这次写的解题过程（含题干和每一步作答），拖四角圆点可缩放，也可在图上直接拉出新框；'
            : '拖动方框圈出要识别的题目（含题干、选项和你的解答），拖四角圆点可缩放，也可在图上直接拉出新框；'}
          <strong>框外的其他题目、草稿不会送去识别</strong>。确认后大模型{isRedo ? '重新识别你的复做步骤' : '才开始识别'}。
        </p>
      </header>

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

      <section className="panel range-panel">
        <div className="range-toolbar">
          <span className="range-readout">
            已选区域：<b>宽 {pct(rect.w)}</b> × <b>高 {pct(rect.h)}</b>
            {isFull && <span className="range-full-tag">整张图</span>}
          </span>
          <button className="btn btn-sm" type="button" onClick={() => setRect(FULL_RANGE)} disabled={isFull}>
            整张图
          </button>
          <button className="btn btn-sm" type="button" onClick={reselect} disabled={busy}>
            {isRedo ? '重拍 / 换一张' : '重新选图'}
          </button>
        </div>

        <div className="range-stage">
          <div
            ref={canvasRef}
            className={`range-canvas${dragging ? ' dragging' : ''}`}
            tabIndex={0}
            role="group"
            aria-label="拖动方框选择题目范围；方向键移动，Shift 加方向键调整大小"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onKeyDown={onKeyDown}
          >
            {imgFailed ? (
              <div className="empty" style={{ padding: 40 }}>
                原图加载失败
                <div className="hint">图片链接可能已过期，请重新选图</div>
              </div>
            ) : (
              <img
                src={src}
                alt="待识别题目原图"
                draggable={false}
                onError={() => setImgFailed(true)}
              />
            )}
            {!imgFailed && (
              <>
                {/* 选框外的遮暗层（四块矩形，纯视觉提示，不拦截指针） */}
                <div className="range-dim" aria-hidden="true">
                  <i style={{ left: 0, top: 0, width: '100%', height: pct(rect.y) }} />
                  <i style={{ left: 0, top: pct(rect.y + rect.h), width: '100%', height: pct(Math.max(0, 1 - rect.y - rect.h)) }} />
                  <i style={{ left: 0, top: pct(rect.y), width: pct(rect.x), height: pct(rect.h) }} />
                  <i style={{ left: pct(rect.x + rect.w), top: pct(rect.y), width: pct(Math.max(0, 1 - rect.x - rect.w)), height: pct(rect.h) }} />
                </div>
                <div
                  className={`range-box${isFull ? ' full' : ''}`}
                  data-box="1"
                  style={{ left: pct(rect.x), top: pct(rect.y), width: pct(rect.w), height: pct(rect.h) }}
                >
                  <span className="range-corner nw" data-handle="nw" aria-hidden="true" />
                  <span className="range-corner ne" data-handle="ne" aria-hidden="true" />
                  <span className="range-corner sw" data-handle="sw" aria-hidden="true" />
                  <span className="range-corner se" data-handle="se" aria-hidden="true" />
                  <span className="range-tag">识别范围</span>
                </div>
              </>
            )}
          </div>
        </div>

        <div className="range-foot">
          <div className="hint">
            {state.uploadMeta
              ? `原图 ${state.uploadMeta.width} × ${state.uploadMeta.height} 已上传（不裁剪、不压缩，框选只决定识别范围）`
              : '原图已上传'}
          </div>
          <div className="row range-actions">
            <button
              className="btn"
              type="button"
              onClick={reselect}
              disabled={busy}
            >
              {isRedo ? '取消，返回重拍' : '取消，返回重选'}
            </button>
            <button
              className="btn btn-primary"
              type="button"
              onClick={() => void flow.confirmRange(rect)}
              disabled={busy || imgFailed}
            >
              {busy ? <Spinner /> : <CheckIcon size={16} />}
              {isRedo ? '确认范围并重新识别' : '确认范围并开始识别'}
            </button>
          </div>
        </div>
      </section>

      <p className="hint range-tips">
        <ReloadIcon size={14} />{' '}
        {isRedo
          ? '识别开始后会先回显 AI 重新识别出的你的复做步骤，由你逐条确认（可修改）后才按节点判题。'
          : '识别开始后仍会先回显识别结果，由你逐条确认（题干与步骤都能改）后才进入批改。'}
      </p>
    </div>
  )
}