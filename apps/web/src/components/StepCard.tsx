import { useEffect, useRef, useState } from 'react'
import { MathMaybe, MathText, Tex } from './Tex'
import { isDuplicateFormula } from '../lib/mixed'
import { Badge } from './ui'
import type { EditableStep } from '../store/useFlow'

interface Props {
  step: EditableStep
  position: number
  active: boolean
  isLast: boolean
  onFocusStep: () => void
  onText: (v: string) => void
  onLatex: (v: string) => void
  onMove: (dir: -1 | 1) => void
  onSplit: (pos: number) => void
  onMerge: () => void
  onToggle: () => void
  onResolve: (choice: 'ocr' | 'vision') => void
  onRemove: () => void
  /** 展开/收起「详情」层（逐条独立，仅前端内存状态） */
  onToggleExpand: () => void
}

/** LaTeX 快捷插入片段：before + (选中的文字) + after，光标落在 before 之后或末尾 */
interface LatexSnippet {
  label: string
  title: string
  before: string
  after: string
  /** 无选区时光标：inside=落在 before 与 after 之间；end=落在末尾（默认） */
  caret?: 'inside' | 'end'
  /** 是否放在第一排常用按钮（其余收进「更多符号」） */
  primary?: boolean
}

const LATEX_SNIPPETS: LatexSnippet[] = [
  { label: 'x²', title: '平方 x² （插 ^{2}）', before: '^{2}', after: '', primary: true },
  { label: 'xⁿ', title: '上标 x^{ }：先选中文字可一键包进去', before: '^{', after: '}', caret: 'inside', primary: true },
  { label: 'xₙ', title: '下标 x_{ }', before: '_{', after: '}', caret: 'inside', primary: true },
  { label: '√', title: '根号 \\sqrt{ }', before: '\\sqrt{', after: '}', caret: 'inside', primary: true },
  { label: '分数', title: '分数 \\frac{分子}{分母}', before: '\\frac{', after: '}{}', caret: 'inside', primary: true },
  { label: 'log', title: '对数 \\log', before: '\\log ', after: '', primary: true },
  { label: '≤', title: '≤  \\le', before: '\\le ', after: '', primary: true },
  { label: '≥', title: '≥  \\ge', before: '\\ge ', after: '', primary: true },
  { label: '≠', title: '≠  \\ne', before: '\\ne ', after: '', primary: true },
  { label: '×', title: '×  \\times', before: '\\times ', after: '', primary: true },
  { label: '÷', title: '÷  \\div', before: '\\div ', after: '', primary: true },
  { label: '⇒', title: '推出  \\Rightarrow', before: '\\Rightarrow ', after: '', primary: true },
  { label: '∴', title: '所以  \\therefore', before: '\\therefore ', after: '', primary: true },
  { label: 'π', title: 'π  \\pi', before: '\\pi ', after: '', primary: true },
  { label: '±', title: '±  \\pm', before: '\\pm ', after: '' },
  { label: '≈', title: '≈  \\approx', before: '\\approx ', after: '' },
  { label: '⇔', title: '等价  \\Leftrightarrow', before: '\\Leftrightarrow ', after: '' },
  { label: '∵', title: '因为  \\because', before: '\\because ', after: '' },
  { label: '∠', title: '角  \\angle', before: '\\angle ', after: '' },
  { label: '△', title: '三角形  \\triangle', before: '\\triangle ', after: '' },
  { label: '⊥', title: '垂直  \\perp', before: '\\perp ', after: '' },
  { label: '∥', title: '平行  \\parallel', before: '\\parallel ', after: '' },
  { label: '∈', title: '属于  \\in', before: '\\in ', after: '' },
  { label: '⊆', title: '包含于  \\subseteq', before: '\\subseteq ', after: '' },
  { label: '∪', title: '并集  \\cup', before: '\\cup ', after: '' },
  { label: '∩', title: '交集  \\cap', before: '\\cap ', after: '' },
  { label: '∅', title: '空集  \\emptyset', before: '\\emptyset ', after: '' },
  { label: '∞', title: '无穷  \\infty', before: '\\infty ', after: '' },
  { label: 'α', title: 'α  \\alpha', before: '\\alpha ', after: '' },
  { label: 'β', title: 'β  \\beta', before: '\\beta ', after: '' },
  { label: 'θ', title: 'θ  \\theta', before: '\\theta ', after: '' },
  { label: 'sin', title: '\\sin', before: '\\sin ', after: '' },
  { label: 'cos', title: '\\cos', before: '\\cos ', after: '' },
  { label: 'tan', title: '\\tan', before: '\\tan ', after: '' },
  { label: 'ln', title: '\\ln', before: '\\ln ', after: '' },
]

const PRIMARY_SNIPPETS = LATEX_SNIPPETS.filter((s) => s.primary)
const MORE_SNIPPETS = LATEX_SNIPPETS.filter((s) => !s.primary)
const SUPER_SNIPPET = LATEX_SNIPPETS.find((s) => s.label === 'xⁿ')!
const SUB_SNIPPET = LATEX_SNIPPETS.find((s) => s.label === 'xₙ')!

/** 快捷符号条：点按钮把片段插入当前输入框（步骤文字 / 公式共用） */
function SnippetBar({ onPick, label }: { onPick: (sn: LatexSnippet) => void; label?: string }) {
  return (
    <div className="latex-snippets" role="toolbar" aria-label="快捷插入数学符号">
      {label && <span className="hint" style={{ marginRight: 2 }}>{label}</span>}
      {PRIMARY_SNIPPETS.map((sn) => (
        <button
          key={sn.label}
          type="button"
          className="latex-chip"
          title={sn.title}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(sn)}
        >
          {sn.label}
        </button>
      ))}
      <details className="latex-more">
        <summary>更多符号</summary>
        <div className="latex-snippets">
          {MORE_SNIPPETS.map((sn) => (
            <button
              key={sn.label}
              type="button"
              className="latex-chip"
              title={sn.title}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onPick(sn)}
            >
              {sn.label}
            </button>
          ))}
        </div>
      </details>
    </div>
  )
}

/**
 * 确认页步骤卡片分两层：
 * - 默认层：只呈现人话版手写过程「第 i 步：{text}」+ 公式 Tex(latex)，不出现 JSON / 字段名 / 原始 conf 小数；
 * - 详情层（▾ 详情展开）：可编辑 text / latex（实时 Tex 预览）/ 冲突裁定 / 拆分合并等维护操作。
 */
export function StepCard({
  step,
  position,
  active,
  isLast,
  onFocusStep,
  onText,
  onLatex,
  onMove,
  onSplit,
  onMerge,
  onToggle,
  onResolve,
  onRemove,
  onToggleExpand,
}: Props) {
  const textRef = useRef<HTMLTextAreaElement>(null)
  const latexRef = useRef<HTMLInputElement>(null)
  const [splitMode, setSplitMode] = useState(false)
  /** 插入快捷片段后待恢复的光标位置：等受控输入框重渲染把新值写进 DOM 后再定位 */
  const pendingCaret = useRef<{ field: 'text' | 'latex'; pos: number } | null>(null)

  useEffect(() => {
    const p = pendingCaret.current
    if (!p) return
    pendingCaret.current = null
    const el = p.field === 'latex' ? latexRef.current : textRef.current
    if (!el) return
    el.focus()
    el.setSelectionRange(p.pos, p.pos)
  }, [step.text, step.latex])

  const conflict = step.conflict
  const resolved = Boolean(step.resolvedChoice)
  const lowConf = step.conf < 0.6
  const expanded = Boolean(step.expanded)

  /** 在光标处插入片段（步骤文字 / 公式两个输入框共用）：有选区就包住选区，无选区按 caret 决定光标落在花括号内还是末尾 */
  function insertIntoField(
    field: 'text' | 'latex',
    el: HTMLInputElement | HTMLTextAreaElement | null,
    cur: string,
    sn: LatexSnippet,
    apply: (v: string) => void,
  ) {
    const start = el?.selectionStart ?? cur.length
    const end = el?.selectionEnd ?? cur.length
    const sel = cur.slice(start, end)
    const next = cur.slice(0, start) + sn.before + sel + sn.after + cur.slice(end)
    let caret: number
    if (sel) caret = start + sn.before.length + sel.length + sn.after.length
    else if (sn.caret === 'end') caret = start + sn.before.length + sn.after.length
    else caret = start + sn.before.length
    pendingCaret.current = { field, pos: caret }
    apply(next)
  }

  const insertLatex = (sn: LatexSnippet) => insertIntoField('latex', latexRef.current, step.latex ?? '', sn, onLatex)
  const insertText = (sn: LatexSnippet) => insertIntoField('text', textRef.current, step.text, sn, onText)

  return (
    <div
      className={`step-card${active ? ' active' : ''}${step.included ? '' : ' excluded'}${expanded ? ' expanded' : ''}`}
      onClick={onFocusStep}
      data-step-key={step.key}
    >
      {/* 默认层：人话版手写过程 */}
      <div className="step-row">
        <span className="step-no">{position}</span>
        <div className="step-row-main">
          {/* 注意：这里不能用 .step-line——那个类名属于顶部 Stepper 的连接线（height:1px），
              会串到步骤文字上把整行压成 1px 高、与下方的公式预览重叠成一团。 */}
          <div className="step-text">
            <span className="step-prefix">第 {position} 步：</span>
            <span className="step-row-text">
              {step.text ? <MathText text={step.text} /> : step.latex ? null : '（未填写文字）'}
            </span>
          </div>
          {step.latex && !isDuplicateFormula(step.text, step.latex) && (
            <div className="step-formula-preview">
              <Tex latex={step.latex} />
            </div>
          )}
        </div>
        <div className="step-row-side" onClick={(e) => e.stopPropagation()}>
          {conflict && !resolved && (
            <Badge tone="warn" dot>
              待裁定
            </Badge>
          )}
          {conflict && resolved && (
            <Badge tone="ok" dot>
              已裁定
            </Badge>
          )}
          {lowConf && <Badge tone="warn">待核对</Badge>}
          {step.status === 'unreadable' && <Badge tone="err">无法辨认</Badge>}
          {!step.included && <Badge tone="neutral">已划掉</Badge>}
          <button
            type="button"
            className="btn btn-ghost btn-sm detail-toggle"
            aria-expanded={expanded}
            onClick={onToggleExpand}
          >
            {expanded ? '▴ 收起' : '▾ 详情'}
          </button>
        </div>
      </div>

      {/* 详情层：可编辑识别明细 */}
      {expanded && (
        <div className="step-body" onClick={(e) => e.stopPropagation()}>
          <div className="step-toolbar">
            <span className="hint">识别明细</span>
            {(step.lines?.length ?? 0) > 1 && <Badge tone="neutral">合并 {step.lines!.length} 行</Badge>}
            {step.marker && <Badge tone="neutral">{step.marker}</Badge>}
            <div className="step-actions" style={{ marginLeft: 'auto' }}>
              <button className="icon-btn" title="上移" onClick={() => onMove(-1)} disabled={position === 1}>
                ↑
              </button>
              <button className="icon-btn" title="下移" onClick={() => onMove(1)} disabled={isLast}>
                ↓
              </button>
              <button
                className="icon-btn"
                title="在光标处拆分"
                onClick={() => setSplitMode((v) => !v)}
                disabled={step.text.length < 2}
              >
                ✂
              </button>
              <button className="icon-btn" title="与下一步合并" onClick={onMerge} disabled={isLast}>
                ⇩
              </button>
              <button
                className="icon-btn"
                title={step.included ? '标记为划掉（不计入解答）' : '恢复该步骤'}
                onClick={onToggle}
              >
                {step.included ? '⊘' : '↺'}
              </button>
              {!step.bbox && (
                <button className="icon-btn" title="删除该步骤" onClick={onRemove}>
                  ×
                </button>
              )}
            </div>
          </div>

          <div className="field-label">这一步写了什么（可改写）</div>
          {/* 步骤文字也能一键插平方/根号/log 等符号：插进去的就是普通文字，显示时自动按公式排版 */}
          <SnippetBar onPick={insertText} label="快捷符号：" />
          <textarea
            ref={textRef}
            className="field"
            value={step.text}
            rows={Math.min(5, Math.max(2, Math.ceil(step.text.length / 26)))}
            placeholder="这一步写了什么？可直接改写（可点上面按钮插平方、根号、log 等）"
            onChange={(e) => onText(e.target.value)}
          />

          {splitMode && (
            <div className="conflict-box" style={{ borderColor: 'var(--line-strong)', background: 'var(--paper-2)' }}>
              <div className="conflict-title" style={{ color: 'var(--ink-2)' }}>
                拆分模式
              </div>
              <div className="hint">把光标放到要断开的位置，然后确认。拆出的两段都会保留，可继续编辑。</div>
              <div className="row">
                <button
                  className="btn btn-sm btn-primary"
                  onClick={() => {
                    const pos = textRef.current?.selectionStart ?? Math.floor(step.text.length / 2)
                    if (pos <= 0 || pos >= step.text.length) {
                      alert('请先把光标放在文字中间')
                      return
                    }
                    onSplit(pos)
                    setSplitMode(false)
                  }}
                >
                  在光标处拆分
                </button>
                <button className="btn btn-sm" onClick={() => setSplitMode(false)}>
                  取消
                </button>
              </div>
            </div>
          )}

          <div>
            <div className="field-label">公式（LaTeX）</div>
            {/* 快捷符号：点按钮即可插入，不用背 LaTeX 命令；有选区时会把选中文字包进去 */}
            <SnippetBar onPick={insertLatex} />
            <input
              ref={latexRef}
              className="field latex"
              value={step.latex ?? ''}
              placeholder="例如 \frac{1}{2}x^{2}-3x+1（不会写公式可留空；也可点上面按钮插符号）"
              onChange={(e) => onLatex(e.target.value)}
              onKeyDown={(e) => {
                if (e.ctrlKey || e.metaKey || e.altKey) return
                // 快捷键盘：直接敲 ^ 自动补全上标 ^{ }，敲 _ 自动补全下标 _{ }，光标落在花括号里
                if (e.key === '^') {
                  e.preventDefault()
                  insertLatex(SUPER_SNIPPET)
                } else if (e.key === '_') {
                  e.preventDefault()
                  insertLatex(SUB_SNIPPET)
                }
              }}
              spellCheck={false}
            />
            <div className="hint" style={{ marginTop: 4 }}>
              快捷键：直接敲 <b>^</b> 补上标、<b>_</b> 补下标；也可以先选中一段文字再点上面的符号按钮把它包进去。
            </div>
            <div className="formula-preview" style={{ marginTop: 6 }}>
              {step.latex ? <Tex latex={step.latex} /> : <span className="hint">暂无公式，可留空</span>}
            </div>
          </div>

          {conflict && (
            <div className={`conflict-box${resolved ? ' resolved' : ''}`}>
              <div className="conflict-title">
                {resolved ? '✓ 冲突已裁定' : '⚠ 两个通道读数不一致'}
                <span className="hint" style={{ fontWeight: 400 }}>
                  {conflict.level === 'slice'
                    ? '（切片粒度不同）'
                    : conflict.level === 'char'
                      ? '（个别字符不同）'
                      : '（公式结构不同）'}
                </span>
              </div>
              <div className="candidates">
                <button
                  className={`candidate${step.resolvedChoice === 'ocr' ? ' chosen' : ''}`}
                  onClick={() => onResolve('ocr')}
                >
                  <span className="src">A · 印刷/公式通道</span>
                  <span className="val">
                    <MathMaybe text={conflict.ocr} />
                  </span>
                </button>
                <button
                  className={`candidate${step.resolvedChoice === 'vision' ? ' chosen' : ''}`}
                  onClick={() => onResolve('vision')}
                >
                  <span className="src">B · 手写通道</span>
                  <span className="val">
                    <MathMaybe text={conflict.vision} />
                  </span>
                </button>
              </div>
              {!resolved && (
                <div className="hint">
                  两条候选都不对？直接改上方公式框，改完即视为「自行改写」，冲突自动消解。
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}