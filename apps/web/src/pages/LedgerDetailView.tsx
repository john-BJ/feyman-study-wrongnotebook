import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { Badge, Banner, PanelHead, Spinner } from '../components/ui'
import { RichText, Tex } from '../components/Tex'
import { exportSinglePdf } from '../lib/pdf'

const OVERALL_TEXT: Record<string, string> = {
  correct: '全对',
  partial: '部分正确',
  wrong: '有错',
  unjudged: '未判定',
}

const STATE_TEXT: Record<string, { label: string; tone: 'ok' | 'warn' | 'neutral' }> = {
  mastered: { label: '已掌握', tone: 'ok' },
  reviewing: { label: '待加强', tone: 'warn' },
  pending: { label: '未判定', tone: 'neutral' },
}

/** 来源枚举 → 用户能懂的说明（不暴露 model_solution 等内部字段值） */
const SOURCE_LABEL: Record<string, string> = {
  bank: '题库命中',
  user_upload: '我的错题库',
  official_web: '官方题库检索',
  web: '联网检索',
  model_solution: '模型解答',
}

function sourceText(source: any): string {
  if (typeof source === 'string') return SOURCE_LABEL[source] ?? source
  const label = SOURCE_LABEL[source?.type] ?? '模型解答'
  return source?.url ? `${label} · ${source.url}` : label
}

/** 台账详情：记录档案（题干、知识点、来源、当时的批改分析、复习/费曼/补做历史、下次到期）；标准答案归「看解析」 */
export function LedgerDetailView({
  gradeTaskId,
  onBack,
  onSolution,
  onFeynman,
  onRedo,
  onCopy,
}: {
  gradeTaskId: string
  onBack: () => void
  onSolution: () => void
  onFeynman: () => void
  onRedo: () => void
  onCopy: () => void
}) {
  const [data, setData] = useState<any>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [pdfBusy, setPdfBusy] = useState(false)
  const [pdfNotice, setPdfNotice] = useState<string | null>(null)
  const [pdfError, setPdfError] = useState<string | null>(null)
  const [pdfFormat, setPdfFormat] = useState<'pdf' | 'html' | null>(null)
  const pdfLabel = pdfFormat === 'html' ? '导出 PDF（打印另存）' : '导出 PDF'

  useEffect(() => {
    let alive = true
    api
      .pdfCapability()
      .then((r) => alive && setPdfFormat(r.format))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    let alive = true
    setLoading(true)
    setError(null)
    api
      .ledgerDetail(gradeTaskId)
      .then((r) => alive && setData(r))
      .catch((e) => alive && setError(e instanceof Error ? e.message : '加载失败'))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [gradeTaskId])

  if (loading) {
    return (
      <div className="panel" style={{ textAlign: 'center', padding: 50 }}>
        <Spinner /> <span className="hint">加载详情…</span>
      </div>
    )
  }
  if (error || !data) {
    return (
      <div className="panel">
        <Banner tone="err">{error ?? '记录不存在'}</Banner>
        <div className="row" style={{ marginTop: 12 }}>
          <button className="btn" onClick={onBack}>
            返回台账
          </button>
          <button className="btn btn-primary" onClick={() => location.reload()}>
            重试
          </button>
        </div>
      </div>
    )
  }

  async function exportPdf() {
    setPdfBusy(true)
    setPdfError(null)
    setPdfNotice(null)
    // 在点击手势里同步预开占位标签：稍后写入可打印页并自动弹打印对话框（另存为 PDF）
    const printWindow = pdfFormat === 'html' ? window.open('about:blank', '_blank') : null
    try {
      const outcome = await exportSinglePdf(gradeTaskId, { printWindow })
      setPdfNotice(
        outcome.degraded
          ? outcome.printed
            ? '已在新标签打开可打印页并弹出打印窗口：目标选「另存为 PDF」即可保存成 PDF（也可直接打印）。'
            : '浏览器拦截了新标签：已改为下载可打印页（HTML），用浏览器打开后按 Ctrl+P → 另存为 PDF 即可。'
          : `已生成 PDF${outcome.record.pages ? ` · ${outcome.record.pages} 页` : ''}，下载已开始。`,
      )
    } catch (e) {
      try {
        printWindow?.close()
      } catch {
        /* ignore */
      }
      setPdfError(e instanceof Error ? e.message : '导出失败，请重试')
    } finally {
      setPdfBusy(false)
    }
  }

  const g = data.grading
  const loc = data.locate
  const st = STATE_TEXT[data.state?.state ?? 'pending'] ?? STATE_TEXT.pending
  const label = g?.error_localization?.primary_label

  return (
    <div className="panel">
      <div className="spread" style={{ marginBottom: 10 }}>
        <PanelHead eyebrow="错题详情" title="错题详情" sub={data.state?.reason} />
        <button className="btn btn-sm" onClick={onBack}>
          返回台账
        </button>
      </div>

      <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
        <Badge tone={st.tone}>{st.label}</Badge>
        {label && <Badge tone="accent">{label}</Badge>}
        {g?.error_localization?.first_error_step != null && (
          <Badge tone="neutral">首错步 第 {g.error_localization.first_error_step} 步</Badge>
        )}
        {data.schedule?.due_at && (
          <span className="hint">下次复习 {new Date(data.schedule.due_at).toLocaleDateString('zh-CN')}</span>
        )}
      </div>

      <section className="detail-block">
        <h3>题干</h3>
        <div className="detail-stem">
          <RichText text={loc?.stem ?? '（未记录题干）'} />
        </div>
        {loc?.knowledge_points?.length > 0 && (
          <div className="row" style={{ flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
            {loc.knowledge_points.map((k: string) => (
              <Badge key={k} tone="neutral">
                {k}
              </Badge>
            ))}
          </div>
        )}
        {loc?.source && (
          <div className="hint" style={{ marginTop: 6 }}>
            来源：{sourceText(loc.source)}
          </div>
        )}
      </section>

      {(g?.error_localization || (g?.meta?.step_judgement?.length ?? 0) > 0) && (
        <section className="detail-block">
          <h3>本次批改分析（历史记录，仅供回顾）</h3>
          {g?.error_localization && (
            <div className="stack" style={{ gap: 6 }}>
              <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
                <Badge tone={g.overall === 'correct' ? 'ok' : 'warn'}>{OVERALL_TEXT[g.overall] ?? g.overall ?? '未判定'}</Badge>
                {g.error_localization.primary_label && <Badge tone="err">{g.error_localization.primary_label}</Badge>}
                {g.error_localization.first_error_step != null && (
                  <Badge tone="neutral">首错步 第 {g.error_localization.first_error_step} 步</Badge>
                )}
                {typeof g.error_localization.confidence === 'number' && (
                  <Badge tone="neutral">置信度 {Math.round(g.error_localization.confidence * 100)}%</Badge>
                )}
              </div>
              {g.overall !== 'correct' && g.error_localization.first_error_step != null && (
                <>
                  <div className="error-step">
                    <span className="k">第 {g.error_localization.first_error_step} 步 · 你写的</span>
                    <div>{g.error_localization.step_text}</div>
                    {g.error_localization.step_latex && (
                      <div style={{ marginTop: 6 }}>
                        <Tex latex={g.error_localization.step_latex} />
                      </div>
                    )}
                  </div>
                  <div className="error-step">
                    <span className="k">应该做的</span>
                    <div>{g.error_localization.expected_action}</div>
                    {g.error_localization.expected_formula && (
                      <div style={{ marginTop: 6 }}>
                        <Tex latex={g.error_localization.expected_formula} />
                      </div>
                    )}
                  </div>
                </>
              )}
              {g.error_localization.basis && <div className="basis">判定依据：{g.error_localization.basis}</div>}
            </div>
          )}

          {(g?.secondary_errors?.length ?? 0) > 0 && (
            <div style={{ marginTop: 10 }}>
              <div className="field-label">次生错误（不计入主错因统计）</div>
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                {g.secondary_errors.map((s: any, i: number) => (
                  <Badge key={`${s.step}-${i}`} tone="warn">
                    第 {s.step} 步 · {s.label}
                  </Badge>
                ))}
              </div>
            </div>
          )}

          {(g?.meta?.step_judgement?.length ?? 0) > 0 && (
            <div style={{ marginTop: 10 }}>
              <div className="field-label">逐步判定（按当时的作答分析，只读）</div>
              <div className="stack" style={{ gap: 4 }}>
                {g.meta.step_judgement.map((it: any) => (
                  <div key={it.step} className="row" style={{ alignItems: 'flex-start', gap: 8 }}>
                    <Badge tone={it.verdict === 'correct' ? 'ok' : it.verdict === 'wrong' ? 'err' : 'warn'}>
                      第 {it.step} 步 · {it.verdict === 'correct' ? '成立' : it.verdict === 'wrong' ? '有误' : '待核'}
                    </Badge>
                    {it.label && <Badge tone="neutral">{it.label}</Badge>}
                    <span className="hint" style={{ flex: 1 }}>
                      {it.reason}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {Array.isArray(data.wrong_steps) && data.wrong_steps.length > 0 && (
            <div className="hint" style={{ marginTop: 10 }}>
              当时手动标记的错步：第 {data.wrong_steps.join('、')} 步
            </div>
          )}
        </section>
      )}

      <section className="detail-block">
        <h3>复习记录</h3>
        {(data.attempts ?? []).length === 0 ? (
          <div className="hint">还没有复做记录；到期后从「今日复习」进入。</div>
        ) : (
          <ul className="detail-list">
            {data.attempts.map((a: any) => (
              <li key={a.attempt_id}>
                {new Date(a.created_at).toLocaleString('zh-CN')} · 结果 {a.overall} · 阶段 {a.stage_after ?? '-'}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="detail-block">
        <h3>费曼检验</h3>
        {(data.feynman ?? []).length === 0 ? (
          <div className="hint">还没有做过费曼检验。</div>
        ) : (
          <ul className="detail-list">
            {data.feynman.map((s: any) => (
              <li key={s.session_id}>
                {new Date(s.created_at).toLocaleString('zh-CN')} · {s.state} · 掌握概率{' '}
                {s.mastery_probability != null ? `${Math.round(s.mastery_probability * 100)}%` : '未判定'} ·{' '}
                {s.rounds?.length ?? 0} 轮
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="detail-block">
        <h3>补做记录（复制这道题）</h3>
        {(data.copies ?? []).length === 0 ? (
          <div className="hint">还没有补做记录。点下方「复制这道题」，题干已带出，只需填新的步骤。</div>
        ) : (
          <ul className="detail-list">
            {data.copies.map((c: any) => (
              <li key={c.copy_id}>
                {new Date(c.created_at).toLocaleString('zh-CN')} · {c.steps_count} 步 · 结果 {c.overall ?? '未判定'}
                {c.primary_label ? ` · ${c.primary_label}` : ''}
                {c.first_error_step != null ? ` · 首错步 ${c.first_error_step}` : ''}
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="row" style={{ marginTop: 16, flexWrap: 'wrap' }}>
        <button className="btn btn-primary" onClick={onSolution} title="仅查看标准答案与标准解法">
          看解析
        </button>
        <button className="btn" onClick={onRedo}>
          复做
        </button>
        <button className="btn" onClick={onCopy}>
          复制这道题
        </button>
        <button className="btn" onClick={onFeynman}>
          费曼学习·讲解
        </button>
        <button className="btn" onClick={() => void exportPdf()} disabled={pdfBusy}>
          {pdfBusy ? <Spinner /> : null}
          {pdfBusy ? '生成中…' : pdfLabel}
        </button>
      </div>
      {pdfNotice && <Banner tone="info">{pdfNotice}</Banner>}
      {pdfError && <Banner tone="err">{pdfError}</Banner>}
    </div>
  )
}
