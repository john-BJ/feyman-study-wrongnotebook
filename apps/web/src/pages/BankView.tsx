import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'
import { MathText, RichText, Tex } from '../components/Tex'
import { Badge, Banner, EmptyState, PanelHead, Spinner } from '../components/ui'
import type { BankFacets, Question, SubjectGraph } from '../lib/types'

type Tab = 'math' | 'physics' | 'bank'

/** 题库规范 v1.1 §4.4 专题标签（triangle 同时容纳「三角函数」与「解三角形」两个 chapter） */
const TOPIC_LABEL: Record<string, string> = {
  bridging: '初高衔接',
  set: '集合',
  logic: '逻辑用语',
  quadratic: '三个二次',
  'mean-inequality': '均值不等式',
  'function-concept': '函数定义',
  'function-range': '值域',
  monotonicity: '单调性',
  parity: '奇偶性',
  'power-function': '幂函数',
  exponential: '指数函数',
  logarithm: '对数函数',
  vector: '平面向量',
  triangle: '三角',
  'solid-geometry': '立体几何',
}
const TOPIC_ORDER = Object.keys(TOPIC_LABEL)
const DIFFICULTY_LABEL: Record<number, string> = { 1: '★', 2: '★★', 3: '★★★' }
const PAGE_SIZE = 12

export function BankView() {
  const [tab, setTab] = useState<Tab>('math')
  const [graph, setGraph] = useState<Record<string, SubjectGraph>>({})
  const [questions, setQuestions] = useState<Question[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [topic, setTopic] = useState<string>('all')
  // V0.9.9 组合筛选：年级 / 册次 / 难度（多选）/ 知识点（多选）
  const [grade, setGrade] = useState<string>('all')
  const [book, setBook] = useState<string>('all')
  const [difficulties, setDifficulties] = useState<number[]>([])
  const [kps, setKps] = useState<string[]>([])
  const [kpOpen, setKpOpen] = useState(false)
  const [kpQuery, setKpQuery] = useState('')
  const [facets, setFacets] = useState<BankFacets | null>(null)
  const [bankCount, setBankCount] = useState(0)
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [topics, setTopics] = useState<Record<string, number>>({})
  const [bankMeta, setBankMeta] = useState<{ ok: boolean; count: number; loaded_at: string | null } | null>(null)
  const anchorRef = useRef<HTMLDivElement>(null)
  const filtersRef = useRef<HTMLDivElement>(null)
  const firstScroll = useRef(true)

  const diffKey = difficulties.join(',')
  const kpKey = kps.join('\u0001')
  const hasFilters = topic !== 'all' || grade !== 'all' || book !== 'all' || difficulties.length > 0 || kps.length > 0
  const activeCount =
    (topic !== 'all' ? 1 : 0) +
    (grade !== 'all' ? 1 : 0) +
    (book !== 'all' ? 1 : 0) +
    (difficulties.length > 0 ? 1 : 0) +
    (kps.length > 0 ? 1 : 0)

  // 翻页或筛选变化后把视野带回列表顶部，别停在页脚看不到新题
  useEffect(() => {
    if (tab !== 'bank') return
    if (firstScroll.current) {
      firstScroll.current = false
      return
    }
    anchorRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [tab, topic, grade, book, diffKey, kpKey, page])

  // 选中的专题标签可能落在横向滚动区外，滚动到中间让当前筛选可见
  useEffect(() => {
    if (tab !== 'bank') return
    filtersRef.current?.querySelector('.chip[aria-pressed="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest' })
  }, [tab, topic])

  useEffect(() => {
    let alive = true
    setLoading(true)
    const jobs: Promise<unknown>[] = []
    if (!graph.math) {
      jobs.push(api.graph('math').then((g) => alive && setGraph((s) => ({ ...s, math: g }))))
    }
    if (!graph.physics) {
      jobs.push(api.graph('physics').then((g) => alive && setGraph((s) => ({ ...s, physics: g }))))
    }
    Promise.all(jobs)
      .catch(() => undefined)
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 题库分页拉取：只在「题库」页签、且筛选/页码变化时请求
  useEffect(() => {
    if (tab !== 'bank') return
    let alive = true
    setLoading(true)
    api
      .questions({
        topic: topic === 'all' ? undefined : topic,
        grade: grade === 'all' ? undefined : grade,
        book: book === 'all' ? undefined : book,
        difficulty: difficulties.length ? difficulties : undefined,
        kp: kps.length ? kps : undefined,
        limit: PAGE_SIZE,
        offset: (page - 1) * PAGE_SIZE,
      })
      .then((r) => {
        if (!alive) return
        setQuestions(r.items)
        setTotal(r.total)
        if (r.topics) setTopics(r.topics)
        if (r.facets) setFacets(r.facets)
        if (r.bank?.count != null) setBankCount(r.bank.count)
        setBankMeta((prev) => prev ?? { ok: true, count: r.total, loaded_at: null })
      })
      .catch(() => {
        if (!alive) return
        setQuestions([])
        setTotal(0)
      })
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, topic, grade, book, diffKey, kpKey, page])

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const switchTopic = (t: string) => {
    setTopic(t)
    setPage(1)
  }
  const switchGrade = (g: string) => {
    setGrade(g)
    setPage(1)
  }
  const switchBook = (b: string) => {
    setBook(b)
    setPage(1)
  }
  const toggleDifficulty = (d: number) => {
    setDifficulties((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort((a, b) => a - b)))
    setPage(1)
  }
  const toggleKp = (name: string) => {
    setKps((prev) => (prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]))
    setPage(1)
  }
  const clearFilters = () => {
    setTopic('all')
    setGrade('all')
    setBook('all')
    setDifficulties([])
    setKps([])
    setKpQuery('')
    setKpOpen(false)
    setPage(1)
  }

  const queryText = kpQuery.trim().toLowerCase()
  const kpGroups = (facets?.kp_groups ?? [])
    .map((g) => {
      const chapterHit = queryText && g.chapter.toLowerCase().includes(queryText)
      const items = !queryText || chapterHit ? g.items : g.items.filter((it) => it.name.toLowerCase().includes(queryText))
      return { ...g, items }
    })
    .filter((g) => g.items.length > 0)

  return (
    <div className="panel">
      <div className="bank-head">
        <PanelHead eyebrow="Knowledge" title="知识脉络与题库" sub="数学依据教材知识图谱整理" />
        <div className="seg" style={{ marginLeft: 'auto' }}>
          <button aria-pressed={tab === 'math'} onClick={() => setTab('math')}>
            数学脉络
          </button>
          <button aria-pressed={tab === 'physics'} onClick={() => setTab('physics')}>
            物理脉络
          </button>
          <button aria-pressed={tab === 'bank'} onClick={() => setTab('bank')}>
            数学题库
          </button>
        </div>
      </div>

      {loading && (
        <div className="hint">
          <Spinner /> 加载中…
        </div>
      )}

      {(tab === 'math' || tab === 'physics') && (
        <>
          {graph[tab] && !graph[tab].verified && (
            <Banner tone="warn">
              物理脉络尚无教材资料支撑，当前按人教 2019 版通用目录自拟，仅作学科导航，不参与判题。
              提供教材/提纲后可替换为正式版本。
            </Banner>
          )}
          {graph[tab]?.lines.map((line) => (
            <details key={line.line} className="line-block" open={tab === 'math' && line.line.includes('函数')}>
              <summary>
                <span className="idx">{line.line}</span>
                <span>{line.desc}</span>
                <span className="desc">{line.chapters.length} 章</span>
              </summary>
              {line.chapters.map((c) => (
                <div key={c.chapter} className="chapter">
                  <h4>
                    {c.chapter}
                    <span className="book">{c.book}</span>
                  </h4>
                  <ul>
                    {c.concepts.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                  {c.formulas.length > 0 && (
                    <div style={{ marginTop: 6 }}>
                      {c.formulas.map((f) => (
                        <div key={f} className="hint" style={{ color: 'var(--ink-2)' }}>
                          · <Tex latex={f} />
                        </div>
                      ))}
                    </div>
                  )}
                  {c.methods.length > 0 && (
                    <div className="hint" style={{ marginTop: 6 }}>
                      方法：{c.methods.join(' / ')}
                    </div>
                  )}
                  {c.traps.length > 0 && <div className="traps">易错：{c.traps.join('；')}</div>}
                </div>
              ))}
            </details>
          ))}
          {!graph[tab] && !loading && <EmptyState title="暂无脉络数据" />}
        </>
      )}

      {tab === 'bank' && (
        <>
          {/* 翻页/换筛选后把视野拉回这里：既能看到当前筛选，也能看到新一页的第一题 */}
          <div ref={anchorRef}>
            <Banner tone="info">
              共 {total} 道题
              {hasFilters ? `（筛选自 ${bankCount || total} 道题库）` : ''}
              {topic !== 'all' ? ` · ${TOPIC_LABEL[topic] ?? topic} ${topics[topic] ?? 0} 道` : ''}，
              带标准解节点、易错标签与解析；题库内容只作溯源印证。
              {bankMeta && !bankMeta.ok && ' 题库文件当前未成功加载，请检查 BANK_FILE。'}
            </Banner>

            {/* 专题筛选：一条横向滚动的标签组，避免下拉框在窄屏里被截断 */}
            <div className="bank-filters" ref={filtersRef}>
              <button className="chip" aria-pressed={topic === 'all'} onClick={() => switchTopic('all')}>
                全部 <span className="num">{Object.values(topics).reduce((a, b) => a + b, 0) || total}</span>
              </button>
              {TOPIC_ORDER.filter((t) => (topics[t] ?? 0) > 0).map((t) => (
                <button key={t} className="chip" aria-pressed={topic === t} onClick={() => switchTopic(t)}>
                  {TOPIC_LABEL[t]} <span className="num">{topics[t]}</span>
                </button>
              ))}
            </div>

            {/* V0.9.9 组合筛选：年级 / 册次 / 难度 / 知识点层级 */}
            <div className="bank-filter-box">
              <div className="bank-filter-head">
                <span className="hint">
                  {hasFilters ? `已启用 ${activeCount} 项筛选` : '可按年级、册次、难度与知识点组合筛选'}
                </span>
                {hasFilters && (
                  <button className="btn btn-ghost btn-sm" id="bank-clear-filters" onClick={clearFilters}>
                    清空筛选
                  </button>
                )}
              </div>

              {facets && (
                <>
                  <div className="bank-filter-row">
                    <span className="filter-label">年级</span>
                    <div className="bank-filters">
                      <button className="chip" aria-pressed={grade === 'all'} onClick={() => switchGrade('all')}>
                        全部
                      </button>
                      {facets.grades
                        .filter((g) => g.count > 0)
                        .map((g) => (
                          <button key={g.key} className="chip" aria-pressed={grade === g.key} onClick={() => switchGrade(g.key)}>
                            {g.key} <span className="num">{g.count}</span>
                          </button>
                        ))}
                    </div>
                  </div>

                  <div className="bank-filter-row">
                    <span className="filter-label">册次</span>
                    <div className="bank-filters">
                      <button className="chip" aria-pressed={book === 'all'} onClick={() => switchBook('all')}>
                        全部
                      </button>
                      {facets.books
                        .filter((b) => b.count > 0)
                        .map((b) => (
                          <button key={b.key} className="chip" aria-pressed={book === b.key} onClick={() => switchBook(b.key)}>
                            {b.key} <span className="num">{b.count}</span>
                          </button>
                        ))}
                    </div>
                  </div>

                  <div className="bank-filter-row">
                    <span className="filter-label">难度</span>
                    <div className="bank-filters">
                      <button className="chip" aria-pressed={difficulties.length === 0} onClick={() => { setDifficulties([]); setPage(1) }}>
                        全部
                      </button>
                      {facets.difficulties.map((d) => (
                        <button
                          key={d.key}
                          className="chip"
                          aria-pressed={difficulties.includes(d.key)}
                          onClick={() => toggleDifficulty(d.key)}
                        >
                          {DIFFICULTY_LABEL[d.key] ?? d.key} <span className="num">{d.count}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="bank-filter-row bank-filter-kp">
                    <span className="filter-label">知识点</span>
                    <div className="kp-picked">
                      <button
                        className="chip"
                        aria-expanded={kpOpen}
                        aria-pressed={kpOpen || kps.length > 0}
                        onClick={() => setKpOpen((v) => !v)}
                      >
                        {kpOpen ? '收起知识点' : '选择知识点'}
                        <span className="num">{kps.length > 0 ? `已选 ${kps.length}` : '多选'}</span>
                      </button>
                      {kps.map((k) => (
                        <button
                          key={k}
                          className="chip chip-selected"
                          title={`移除知识点：${k}`}
                          aria-label={`移除知识点 ${k}`}
                          onClick={() => toggleKp(k)}
                        >
                          {k} <span aria-hidden="true">×</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {kpOpen && (
                    <div className="kp-panel" role="region" aria-label="知识点筛选">
                      <div className="kp-panel-head">
                        <input
                          className="field kp-search"
                          type="search"
                          placeholder="搜索知识点或章节…"
                          aria-label="搜索知识点"
                          value={kpQuery}
                          onChange={(e) => setKpQuery(e.target.value)}
                        />
                        <span className="hint">同维度多选为「任一匹配」，不同维度需同时满足</span>
                        {kps.length > 0 && (
                          <button className="btn btn-ghost btn-sm" onClick={() => { setKps([]); setPage(1) }}>
                            清空知识点
                          </button>
                        )}
                      </div>
                      {kpGroups.length === 0 && <div className="hint kp-empty">没有匹配的知识点</div>}
                      <div className="kp-groups">
                        {kpGroups.map((g) => (
                          <details key={g.chapter} className="kp-group" open={queryText ? true : undefined}>
                            <summary>
                              <span>{g.chapter}</span>
                              <span className="book">{g.book}</span>
                              <span className="hint">{g.items.length} 个知识点</span>
                            </summary>
                            <div className="kp-items">
                              {g.items.map((item) => (
                                <label key={item.name} className="kp-item">
                                  <input
                                    type="checkbox"
                                    checked={kps.includes(item.name)}
                                    onChange={() => toggleKp(item.name)}
                                    aria-label={`知识点 ${item.name}`}
                                  />
                                  <span>{item.name}</span>
                                  <span className="num">{item.count}</span>
                                </label>
                              ))}
                            </div>
                          </details>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          <div className="bank-list">
            {questions?.map((q) => (
              <div key={q.question_id} className="q-card">
                <div className="spread">
                  <span className="qid">{q.question_id}</span>
                  <div className="row">
                    <Badge tone={q.topic === 'exponential' ? 'accent' : 'info'}>{TOPIC_LABEL[q.topic] ?? q.topic}</Badge>
                    <Badge tone="neutral">难度 {'★'.repeat(q.difficulty)}</Badge>
                  </div>
                </div>
                <div className="q-stem">
                  <RichText text={q.stem} />
                </div>
                {q.figures?.map((f, i) => (
                  <figure key={i} className="q-figure">
                    <img src={f.url} alt={f.alt} />
                    {f.caption && <figcaption>{f.caption}</figcaption>}
                  </figure>
                ))}
                {q.options && q.options.length > 0 && (
                  <div className="q-options">
                    {q.options.map((o) => (
                      <div key={o.key}>
                        <b>{o.key}.</b> <RichText text={o.text} />
                      </div>
                    ))}
                  </div>
                )}
                <details className="q-solution">
                  <summary className="hint">
                    方法：{q.standard_solution.method} · 答案：<MathText text={q.standard_solution.answer} />
                  </summary>
                  {q.standard_solution.nodes.map((n) => (
                    <div key={n.node_id} className="node-row">
                      <span className="nid">{n.node_id}</span>
                      <div>
                        <div>{n.goal}</div>
                        <div style={{ color: 'var(--ink-3)' }}>
                          <MathText text={n.formula} />
                        </div>
                      </div>
                    </div>
                  ))}
                  {q.analysis && (
                    <div className="hint" style={{ marginTop: 6, lineHeight: 1.7 }}>
                      解析：<RichText text={q.analysis} />
                    </div>
                  )}
                  <div className="hint" style={{ marginTop: 6 }}>
                    知识点：{q.knowledge_points.join(' · ')} · {q.source.license_note}
                  </div>
                </details>
              </div>
            ))}
          </div>

          {!questions?.length && !loading && (
            <div className="bank-empty">
              <EmptyState
                title={hasFilters ? '没有符合当前筛选条件的题目' : '题库暂无题目'}
                desc={hasFilters ? '可放宽年级、册次、难度或知识点条件，或清空筛选查看全部题目。' : undefined}
              />
              {hasFilters && (
                <button className="btn btn-ghost btn-sm" onClick={clearFilters}>
                  清空筛选
                </button>
              )}
            </div>
          )}

          {total > PAGE_SIZE && (
            <div className="pager">
              <button className="btn btn-ghost btn-sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                上一页
              </button>
              <span className="hint">
                第 {page} / {totalPages} 页 · 共 {total} 题
              </span>
              <button
                className="btn btn-ghost btn-sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                下一页
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
