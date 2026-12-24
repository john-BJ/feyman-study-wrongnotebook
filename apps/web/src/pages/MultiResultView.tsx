import { useCallback, useEffect, useRef, useState } from 'react'
import type { BatchQuestionItem, FlowApi } from '../store/useFlow'
import { isDirectQuestion } from '../store/useFlow'
import { MathText, RichText, Tex } from '../components/Tex'
import { Badge, Banner, PanelHead, Spinner } from '../components/ui'
import type { DirectAnswerResult, QuestionType } from '../lib/types'

const TYPE_LABEL: Record<QuestionType, string> = {
  single_choice: '单选题',
  multi_choice: '多选题',
  fill_blank: '填空题',
  true_false: '判断题',
  solution: '解答题',
  unknown: '解答题',
}

function sourceText(d: DirectAnswerResult): string {
  const s = d.source
  if (s.type === 'bank') return '来源：题库原题（直接复用）'
  if (s.type === 'user_upload') return '来源：题库原题（直接复用）'
  if (s.type === 'official_web') return `来源：权威题库${s.site_name ? ` · ${s.site_name}` : ''}${s.url ? `（${s.url}）` : ''}`
  return '来源：模型直接给出，仅供参考'
}

/**
 * 题目识别结果卡片（V0.9.10）：
 * 每道识别出的题目单独一张卡片展示识别结果（题干/选项/手写步骤或答案解析）；
 * 只有用户逐题点「确认这道题 →」进入确认页并完成批改（已生成批改记录）后，该题才录入错题本；
 * 未确认的题目不会写入错题本台账。
 */
function QuestionCard({
  flow,
  item,
  totalImages,
  setRef,
}: {
  flow: FlowApi
  item: BatchQuestionItem
  totalImages: number
  setRef: (n: number, el: HTMLElement | null) => void
}) {
  const { state } = flow
  const q = item.question
  // 带手写步骤的填空题/选择题不走直答：仍需确认 → 逐步判分 → 错因诊断
  const direct = isDirectQuestion(q)
  const entry = state.directAnswers[item.key]
  const gradeTaskId = state.batchConfirmed[item.key]
  const confirmed = Boolean(gradeTaskId)
  const steps = q.steps ?? []
  // 工程字段（步骤切片、来源明细等）一律收进「详情」层，默认不展示
  const [detailOpen, setDetailOpen] = useState(false)

  return (
    <section
      className={`panel qcard${confirmed ? ' qcard-done' : ''}`}
      id={`qcard-${item.number}`}
      data-qno={item.number}
      aria-label={`第 ${item.number} 题`}
      ref={(el) => setRef(item.number, el)}
    >
      <div className="qcard-head">
        <span className="qcard-no" aria-hidden="true">
          {item.number}
        </span>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <Badge tone="accent">第 {item.number} 题</Badge>
          <Badge tone="neutral">{TYPE_LABEL[q.question_type] ?? '解答题'}</Badge>
          {totalImages > 1 && <Badge tone="neutral">第 {item.imageIndex} 张图</Badge>}
          {direct && <Badge tone="info">直接出答案解析</Badge>}
          {confirmed ? (
            <Badge tone="ok">已确认 · 已录入错题本</Badge>
          ) : direct ? (
            <Badge tone="neutral">不写入错题本</Badge>
          ) : (
            <Badge tone="warn">待确认</Badge>
          )}
        </div>
      </div>

      <div className="qcard-stem" style={{ fontSize: 15, lineHeight: 1.9 }}>
        <MathText text={q.stem_text || '（未识别到题干，请重新拍摄）'} />
      </div>

      {q.options && q.options.length > 0 && (
        <ul className="qcard-options" style={{ listStyle: 'none', padding: 0, margin: '10px 0 0', display: 'grid', gap: 4 }}>
          {q.options.map((o) => (
            <li key={o.key} style={{ lineHeight: 1.8 }}>
              <strong style={{ marginRight: 6 }}>{o.key}.</strong>
              <MathText text={o.text} />
            </li>
          ))}
        </ul>
      )}

      {direct ? (
        <div className="qcard-direct">
          {(!entry || entry.loading) && (
            <span className="hint">
              <Spinner /> 正在生成答案与解析…
            </span>
          )}
          {entry?.error && (
            <Banner tone="err">
              {entry.error}{' '}
              <button className="btn btn-sm" onClick={() => void flow.requestDirectAnswer(item.taskId, item.subId)}>
                重试
              </button>
            </Banner>
          )}
          {entry?.data && (
            <>
              <div>
                <div className="field-label">答案</div>
                <div style={{ fontSize: 16, lineHeight: 1.8 }}>
                  <MathText text={entry.data.answer || '（模型未给出明确答案）'} />
                </div>
              </div>
              <div style={{ marginTop: 10 }}>
                <div className="field-label">解析</div>
                <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.9 }}>
                  {entry.data.analysis ? <RichText text={entry.data.analysis} /> : <span className="hint">暂无解析</span>}
                </div>
              </div>
            </>
          )}
          {!entry && <span className="hint">等待生成…</span>}
          <div className="hint" style={{ marginTop: 8 }}>
            选择题/填空题（无手写步骤）直接给出答案与解析，不进入错题本台账。
          </div>
        </div>
      ) : (
        <>
          <div className="qcard-steps">
            <div className="field-label">手写步骤（识别结果 · {steps.length} 步）</div>
            {steps.length === 0 ? (
              <div className="hint">未识别到手写步骤</div>
            ) : (
              <ol className="qcard-steplist">
                {steps.map((st, i) => (
                  <li key={st.idx ?? i} className={st.readable === false || st.status === 'unreadable' ? 'qcard-step-low' : ''}>
                    {st.text || '（无文字）'}
                    {st.latex && (
                      <span style={{ marginLeft: 6 }}>
                        <Tex latex={st.latex} />
                      </span>
                    )}
                    {(st.readable === false || st.status === 'unreadable') && <Badge tone="warn">待核对</Badge>}
                  </li>
                ))}
              </ol>
            )}
            {(q.removed_marks ?? []).length > 0 && (
              <div className="hint" style={{ marginTop: 4 }}>
                已划掉/涂改 {q.removed_marks.length} 处，不计入解答
              </div>
            )}
          </div>

          <div className="row" style={{ marginTop: 12, gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {confirmed ? (
              <span className="hint">
                这道题已确认并完成批改，已录入错题本（批改号 {gradeTaskId.slice(-6).toUpperCase()}）。其余未确认的题目不会自动录入。
              </span>
            ) : (
              <>
                <button className="btn btn-primary btn-sm" onClick={() => flow.enterBatchQuestion(item.key)}>
                  确认这道题 →
                </button>
                <span className="hint">确认并批改后才录入错题本；不点确认，这道题不会写入台账</span>
              </>
            )}
          </div>
        </>
      )}

      <div className="recog-detail-row">
        <button
          type="button"
          className="btn btn-ghost btn-sm detail-toggle"
          aria-expanded={detailOpen}
          onClick={() => setDetailOpen((v) => !v)}
        >
          {detailOpen ? '▴ 收起详情' : '▾ 详情'}
        </button>
      </div>
      {detailOpen && (
        <div className="recog-detail-box">
          <div className="hint">题型：{TYPE_LABEL[q.question_type] ?? '解答题'}</div>
          {!direct && (
            <>
              {(q.steps ?? []).length === 0 ? (
                <div className="hint">未识别到手写步骤</div>
              ) : (
                <div className="stack" style={{ gap: 4, marginTop: 4 }}>
                  {(q.steps ?? []).map((st, i) => (
                    <div key={st.idx} className="hint">
                      第 {i + 1} 行：{st.text || '（无文字）'}
                      {st.latex && (
                        <span style={{ marginLeft: 6 }}>
                          <Tex latex={st.latex} />
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {(q.removed_marks ?? []).length > 0 && (
                <div className="hint" style={{ marginTop: 4 }}>
                  已划掉/涂改 {q.removed_marks.length} 处，不计入解答
                </div>
              )}
            </>
          )}
          {direct && entry?.data && (
            <>
              {entry.data.knowledge_points?.length > 0 && (
                <div className="hint" style={{ marginTop: 4 }}>
                  知识点：{entry.data.knowledge_points.join('、')}
                </div>
              )}
              <div className="hint" style={{ marginTop: 4 }}>
                {sourceText(entry.data)}
                {entry.data.notice ? ` · ${entry.data.notice}` : ''}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  )
}

/**
 * 题目识别结果页（V0.9.10：单图多题 / 多图上传共用）：
 * - 多道题时，页面顶部提供题号圆圈导航（参考小猿搜题）：点击圆圈滚动定位到对应题号的卡片，并高亮当前题；
 * - 每道题单独展示识别结果；
 * - 逐题确认：只有点了某题的「确认这道题 →」→ 确认页确认 → 批改成功，这道题才录入错题本；
 *   未确认的题目保持「待确认」，不会自动写入台账。
 */
export function MultiResultView({ flow }: { flow: FlowApi }) {
  const { state } = flow
  const batch = state.batch
  const items = batch?.items ?? []
  const itemSig = items.map((i) => i.key).join('|')
  const [activeNo, setActiveNo] = useState(1)
  const cardEls = useRef<Record<number, HTMLElement | null>>({})
  const requestedRef = useRef(new Set<string>())

  const setRef = useCallback((n: number, el: HTMLElement | null) => {
    cardEls.current[n] = el
  }, [])

  // 选择题/填空题：自动按顺序请求直接答案（串行，避免同时打满模型）；只读展示，不写入错题本
  useEffect(() => {
    if (!items.length) return
    let cancelled = false
    const run = async () => {
      for (const it of items) {
        if (cancelled) break
        if (!isDirectQuestion(it.question)) continue
        if (requestedRef.current.has(it.key)) continue
        requestedRef.current.add(it.key)
        await flow.requestDirectAnswer(it.taskId, it.subId)
      }
    }
    void run()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemSig])

  // 换了一批结果：高亮回到第 1 题
  useEffect(() => {
    setActiveNo(1)
  }, [itemSig])

  const jumpTo = useCallback((n: number) => {
    setActiveNo(n)
    const el = cardEls.current[n]
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  // 滚动时同步高亮「当前正在看的那道题」
  useEffect(() => {
    if (items.length <= 1) return
    let raf = 0
    const onScroll = () => {
      if (raf) return
      raf = requestAnimationFrame(() => {
        raf = 0
        let cur = items[0].number
        // 已经滚到页面底部：最后一张卡片可能到不了顶部阈值线，此时高亮最后一道题
        const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4
        if (atBottom) {
          cur = items[items.length - 1].number
        } else {
          for (const it of items) {
            const el = cardEls.current[it.number]
            if (el && el.getBoundingClientRect().top <= 180) cur = it.number
          }
        }
        setActiveNo((prev) => (prev === cur ? prev : cur))
      })
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    onScroll()
    return () => {
      window.removeEventListener('scroll', onScroll)
      if (raf) cancelAnimationFrame(raf)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemSig, items.length])

  if (!batch || !items.length) {
    return (
      <div className="panel" style={{ textAlign: 'center', padding: 40 }}>
        <div className="hint">还没有识别结果。</div>
        <div className="row" style={{ justifyContent: 'center', marginTop: 12 }}>
          <button className="btn" onClick={flow.reset}>
            重新上传
          </button>
        </div>
      </div>
    )
  }

  const confirmable = items.filter((it) => !isDirectQuestion(it.question)).length
  const directCount = items.length - confirmable
  const confirmedCount = items.filter((it) => state.batchConfirmed[it.key]).length
  const multi = items.length > 1

  return (
    <div className="qresult">
      <PanelHead
        eyebrow={batch.totalImages > 1 ? `多图上传 · ${batch.totalImages} 张图` : '多题识别结果'}
        title={`识别到 ${items.length} 道题`}
        sub="每道题单独展示识别结果；逐题确认并批改后才录入错题本，未确认的题目不会写入台账"
      />
      <Banner tone="info">
        共 {items.length} 道：需逐题确认 {confirmable} 道（已确认 {confirmedCount} 道），直接出答案解析 {directCount} 道（选择题/填空题不进入错题本）。
      </Banner>
      {batch.failed.length > 0 && (
        <Banner tone="warn">
          第 {batch.failed.map((f) => f.imageIndex).join('、')} 张图片识别失败已跳过：{batch.failed[0].message}
        </Banner>
      )}

      {multi && (
        <nav className="qnav" aria-label="题号导航">
          <span className="qnav-label">题号</span>
          <div className="qnav-dots">
            {items.map((it) => {
              const done = Boolean(state.batchConfirmed[it.key])
              const isDirect = isDirectQuestion(it.question)
              return (
                <button
                  key={it.key}
                  type="button"
                  className={`qnav-dot${activeNo === it.number ? ' active' : ''}${done ? ' done' : ''}${isDirect ? ' direct' : ''}`}
                  aria-current={activeNo === it.number ? 'true' : undefined}
                  aria-label={`跳到第 ${it.number} 题${done ? '（已确认）' : ''}`}
                  title={`第 ${it.number} 题${done ? ' · 已确认' : isDirect ? ' · 直接出答案' : ' · 待确认'}`}
                  onClick={() => jumpTo(it.number)}
                >
                  {it.number}
                </button>
              )
            })}
          </div>
          <span className="hint qnav-count">
            已确认 {confirmedCount}/{confirmable} 题
          </span>
        </nav>
      )}

      {items.map((it) => (
        <QuestionCard key={it.key} flow={flow} item={it} totalImages={batch.totalImages} setRef={setRef} />
      ))}

      <div className="row" style={{ marginTop: 8, justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <span className="hint">按图片顺序与阅读顺序编号；各题确认与批改互不影响，未确认的题不会写入错题本。</span>
        <button className="btn" onClick={flow.reset}>
          重新上传
        </button>
      </div>
    </div>
  )
}