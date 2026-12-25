import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'
import { Banner, PanelHead, Spinner } from '../components/ui'
import { Tex } from '../components/Tex'
import { AiSolutionSteps } from '../components/AiSolutionSteps'
import type { GradeResult } from '../lib/types'

/**
 * 台账「看解析」：仅展示标准答案（答案 / 方法 / 标准解题步骤 / 完整推导）。
 * 不展示历史错题分析（首错步、逐步判定、错因标签、置信度、标记错步等），
 * 历史记录与作答分析统一归「详情」。
 */
export function SolutionView({ gradeTaskId, onBack }: { gradeTaskId: string; onBack: () => void }) {
  const [grade, setGrade] = useState<GradeResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [derivation, setDerivation] = useState<{ text: string; latex: string | null }[] | null>(null)
  const [derivationError, setDerivationError] = useState<string | null>(null)
  const [derivationLoading, setDerivationLoading] = useState(false)

  const loadDerivation = useCallback(async () => {
    setDerivationLoading(true)
    setDerivationError(null)
    try {
      const res = await api.derivation(gradeTaskId)
      setDerivation(Array.isArray(res.derivation) ? res.derivation : [])
    } catch (e) {
      setDerivation(null)
      setDerivationError(e instanceof Error ? e.message : '完整推导加载失败')
    } finally {
      setDerivationLoading(false)
    }
  }, [gradeTaskId])

  useEffect(() => {
    let alive = true
    setLoading(true)
    setError(null)
    setGrade(null)
    setDerivation(null)
    api
      .ledgerDetail(gradeTaskId)
      .then((r) => {
        if (alive) setGrade((r?.grading ?? null) as GradeResult | null)
      })
      .catch((e) => alive && setError(e instanceof Error ? e.message : '加载失败'))
      .finally(() => alive && setLoading(false))
    void loadDerivation()
    return () => {
      alive = false
    }
  }, [gradeTaskId, loadDerivation])

  if (loading) {
    return (
      <div className="panel" style={{ textAlign: 'center', padding: 50 }}>
        <Spinner /> <span className="hint">加载标准答案…</span>
      </div>
    )
  }
  if (error) {
    return (
      <div className="panel">
        <Banner tone="err">{error}</Banner>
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

  return (
    <div className="panel solution-view">
      <div className="spread" style={{ marginBottom: 10 }}>
        <PanelHead eyebrow="看解析" title="标准答案与解析" sub="仅展示标准答案与标准解法，不含历史作答分析" />
        <button className="btn btn-sm" onClick={onBack}>
          返回台账
        </button>
      </div>

      {!grade ? (
        <Banner tone="warn">该记录暂无可用的标准答案。</Banner>
      ) : (
        <>
          <div className="answer-card">
            <div className="label">标准答案</div>
            <div className="answer-body">
              {grade.answer_latex ? <Tex latex={grade.answer_latex} display /> : <span className="hint">暂无答案文本</span>}
            </div>
            {grade.method && (
              <div className="method-line">
                <span style={{ color: 'var(--ink-3)' }}>方法</span>
                <strong>{grade.method}</strong>
              </div>
            )}
          </div>

          <section className="detail-block" style={{ marginTop: 14 }}>
            <h3>标准解题步骤</h3>
            <AiSolutionSteps steps={grade.skeleton ?? []} method={grade.method} readOnly />
          </section>

          <section className="detail-block">
            <h3>完整推导</h3>
            {derivationLoading ? (
              <div className="hint">
                <Spinner /> 加载中…
              </div>
            ) : derivationError ? (
              <Banner tone="err">
                完整推导加载失败：{derivationError}
                <button className="btn btn-sm" style={{ marginLeft: 10 }} onClick={() => void loadDerivation()}>
                  重试
                </button>
              </Banner>
            ) : derivation && derivation.length > 0 ? (
              <div className="derivation">
                {derivation.map((d, i) => (
                  <div key={i} className="line">
                    <span className="n">{i + 1}</span>
                    <div>
                      {d.text && <div>{d.text}</div>}
                      {d.latex && (
                        <div className="tex">
                          <Tex latex={d.latex} display />
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="hint">本题暂无更细的推导内容。</div>
            )}
          </section>
        </>
      )}
    </div>
  )
}
