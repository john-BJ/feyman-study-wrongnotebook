import { useCallback, useRef, useState } from 'react'
import { api, ApiError, pollTask, withInstanceRetry } from '../lib/api'
import { MAX_UPLOAD_BYTES, prepareRawImage, type PreparedImage } from '../lib/image'
import { navigate } from '../lib/router'
import type {
  BBox,
  ConfirmedSolution,
  CropRect,
  DiffItem,
  DirectAnswerResult,
  EditLog,
  ErrorLabel,
  GradeResult,
  LocateResult,
  Meta,
  RecognizeResult,
  RemovedMark,
  PrefetchSnapshot,
  KnowledgeTagResult,
  RedoContext,
  SubQuestion,
  TaskState,
} from '../lib/types'

/** 题目范围默认值：整张图（V0.9.6 题目范围确认） */
export const FULL_RANGE: CropRect = { x: 0, y: 0, w: 1, h: 1 }

/** 多图上传一次最多的图片数（V0.9.10） */
export const MAX_BATCH_IMAGES = 9

/** 多图上传：单张图片的识别进度（BatchRecognizeView 渲染） */
export interface BatchRunItem {
  /** 1-based 图片序号 */
  index: number
  name: string
  previewUrl: string
  status: 'pending' | 'uploading' | 'recognizing' | 'done' | 'failed'
  progress: number
  stage?: string
  questionCount?: number
  error?: string
}

export interface BatchRunState {
  total: number
  /** 当前正在处理的图片序号（1-based） */
  current: number
  items: BatchRunItem[]
}

/** 批次里的一道题：来自某张图的某次识别，number 为全局题号（题号圆圈导航用） */
export interface BatchQuestionItem {
  /** 全局唯一键：`${taskId}:${subId}` */
  key: string
  /** 全局题号（1-based，按图片顺序 → 图内阅读顺序） */
  number: number
  taskId: string
  subId: string
  /** 来源图片：第几张图（1-based）+ 该图的上传信息（确认页按题切图） */
  imageIndex: number
  meta: UploadMeta
  recognition: RecognizeResult
  question: SubQuestion
}

/** 一批识别出的题目（单图多题 / 多图上传都会汇总到这里，逐题确认后才录入错题本） */
export interface BatchState {
  totalImages: number
  items: BatchQuestionItem[]
  failed: { imageIndex: number; name: string; message: string }[]
}

export interface EditableStep {
  key: string
  idx: number
  text: string
  latex: string | null
  included: boolean
  bbox: BBox | null
  conf: number
  status: 'verified' | 'conflict' | 'unreadable'
  conflict: DiffItem | null
  resolvedChoice: 'ocr' | 'vision' | 'manual' | null
  /** 这一步由哪几行识别切片合并而来（逻辑分步留痕） */
  lines?: number[]
  /** 学生原稿里的分步标记（①②、综上…） */
  marker?: string | null
  /** UI 态：详情层是否展开（仅前端内存，不落库、提交前不重置） */
  expanded: boolean
}

export type Phase = 'boot' | 'upload' | 'ranging' | 'recognizing' | 'multi' | 'confirming' | 'locating' | 'grading' | 'graded' | 'reviewed'

/** 确认页步骤编辑的撤销快照：每次操作前存一份 steps，点「撤销」回退到上一步 */
export interface UndoEntry {
  label: string
  /** 同一字段连续输入时合并成一步撤销（避免逐字回退） */
  coalesce: string | null
  at: number
  steps: EditableStep[]
}

export interface DirectAnswerEntry {
  loading?: boolean
  data?: DirectAnswerResult
  error?: string
}

export function isDirectType(t: string | null | undefined): boolean {
  return t === 'single_choice' || t === 'multi_choice' || t === 'fill_blank' || t === 'true_false'
}

/**
 * 是否「直接出答案与解析」（V0.9.4）：题面是选择/填空/判断，且没有手写步骤。
 * 带手写步骤的填空题/选择题要走确认 → 逐步判分 → 错因诊断。
 */
export function isDirectQuestion(q: { question_type?: string | null; steps?: unknown[] | null }): boolean {
  return isDirectType(q.question_type) && !(Array.isArray(q.steps) && q.steps.length > 0)
}

/** 把某个子题（或旧单题）的识别结果映射为确认页可编辑步骤 */
function buildEditableSteps(rec: RecognizeResult, q: SubQuestion): EditableStep[] {
  const stepsSrc = q.steps ?? []
  const diffSrc = q.diff ?? rec.diff ?? []
  const logical = q.logical_steps ?? []
  return logical.length
    ? logical.map((l) => {
        const parts = l.lines.map((i) => stepsSrc.find((s) => s.idx === i)).filter(Boolean)
        const conflicts = l.lines
          .map((i) => diffSrc.find((d) => d.step === i && d.status === 'conflict'))
          .filter(Boolean) as DiffItem[]
        const status: EditableStep['status'] = conflicts.length
          ? 'conflict'
          : parts.some((p) => p!.status === 'unreadable')
            ? 'unreadable'
            : 'verified'
        return {
          key: nextKey(),
          idx: l.idx,
          text: l.text,
          latex: l.latex,
          included: true,
          bbox: l.bbox,
          conf: l.conf,
          status,
          conflict: conflicts[0] ?? null,
          resolvedChoice: null,
          lines: l.lines,
          marker: l.marker,
          expanded: false,
        }
      })
    : stepsSrc.map((st) => ({
        key: nextKey(),
        idx: st.idx,
        text: st.text,
        latex: st.latex,
        included: true,
        bbox: st.bbox,
        conf: st.conf,
        status: st.status,
        conflict: diffSrc.find((d) => d.step === st.idx && d.status === 'conflict') ?? null,
        resolvedChoice: null,
        lines: [st.idx],
        marker: null,
        expanded: false,
      }))
}

export interface FlowError {
  title: string
  detail?: string
  hint?: string
}

export interface UploadMeta {
  image_id: string
  image_uri: string
  width: number
  height: number
  bytes: number
  sha256: string
  phash: string | null
  mime: string
  dedup_hit: boolean
  duplicate_of: string | null
  sample_id: string | null
  sample_bound?: boolean
  /** 短时签名地址，<img> 用它拉原图（不用 access token） */
  image_src?: string
}

const EMPTY: FlowState = {
  phase: 'boot',
  meta: null,
  sessionError: null,
  prepared: null,
  sampleId: null,
  isExam: false,
  uploadPct: 0,
  uploading: false,
  uploadMeta: null,
  range: null,
  recognition: null,
  steps: [],
  removedMarks: [],
  task: null,
  confirm: null,
  locate: null,
  grade: null,
  error: null,
  edits: [],
  stageText: '',
  redoOf: null,
  reviewResult: null,
  stemDraft: '',
  prefetch: null,
  knowledgeTags: null,
  subQuestions: [],
  activeSubId: null,
  directAnswers: {},
  doneSubIds: [],
    wrongSteps: [],
    redoBaseline: null,
  undoStack: [],
  redoContext: null,
  batch: null,
  batchRun: null,
  batchConfirmed: {},
  activeBatchKey: null,
  toast: null,
}

/** 复做引导上下文加载态（原题照片/题干/知识点/上次错步） */
export interface RedoContextLoad {
  loading: boolean
  data: RedoContext | null
  error: string | null
}

export interface FlowState {
  phase: Phase
  meta: Meta | null
  sessionError: string | null
  prepared: PreparedImage | null
  sampleId: string | null
  isExam: boolean
  uploadPct: number
  uploading: boolean
  uploadMeta: UploadMeta | null
  /** 题目范围确认（V0.9.6）：确认后的框选区域（0–1 归一化）；未确认时为 null */
  range: CropRect | null
  recognition: RecognizeResult | null
  steps: EditableStep[]
  removedMarks: RemovedMark[]
  task: TaskState | null
  confirm: ConfirmedSolution | null
  locate: LocateResult | null
  grade: GradeResult | null
  error: FlowError | null
  edits: EditLog[]
  stageText: string
  /** 复做模式：不为空时，确认后提交到 ⑤ 的分步判题，而不是再次首次批改 */
  redoOf: string | null
  reviewResult: any | null
  /** 确认页可编辑的题干：参与题库匹配（为空时服务端回退识别原文） */
  stemDraft: string
  /** 识别期预取（官方解答 / 模型解答）的实时状态 */
  prefetch: PrefetchSnapshot | null
  /** T1：识别期知识标签（后台打标，确认页可编辑） */
  knowledgeTags: KnowledgeTagResult | null
  /** 多题切分结果（单题也有一项） */
  subQuestions: SubQuestion[]
  /** 当前进入确认页的子题 id；null 表示非多题流程 */
  activeSubId: string | null
  /** 直接答案（选择题/填空题）按 sub_id 缓存 */
  directAnswers: Record<string, DirectAnswerEntry>
  /** 已批改完成的解答子题 id */
  doneSubIds: string[]
  /** 错误步骤标记（AI 步骤序号 1…N，node_id 数字号）；乐观更新，失败回滚 */
  wrongSteps: number[]
  /** 复做/复习进入时保留上一轮的 AI 步骤与错步标记，作为对照提示（只读红底） */
  redoBaseline: { skeleton: import('../lib/types').SkeletonStep[]; method: string; wrongSteps: number[] } | null
  /** 确认页步骤编辑撤销栈（最多 30 步） */
  undoStack: UndoEntry[]
  /** V0.9.9 复做引导：进入复做后先拉原题上下文（照片 + 题干 + 知识点 + 上次错步），不含标准解 */
  redoContext: RedoContextLoad | null
  /** V0.9.10 多题/多图：一批识别出的题目（题号圆圈导航 + 逐题确认的依据）；单图单题解答题不走批次 */
  batch: BatchState | null
  /** V0.9.10 多图上传：逐张上传/识别进度（phase==='recognizing' 且 batchRun 非空时渲染批量进度页） */
  batchRun: BatchRunState | null
  /** V0.9.10 已确认并生成批改记录（= 已录入错题本）的题：key → 批改 task_id；未确认的题不进这里，也不写入台账 */
  batchConfirmed: Record<string, string>
  /** 当前正在确认页处理的那道批次题 key（phase==='confirming' 时有效） */
  activeBatchKey: string | null
  /** 轻量提示（标记保存失败等），由 App 顶部/底部 toast 呈现 */
  toast: string | null
}

let seq = 0
const nextKey = () => `s${++seq}`

export function useFlow() {
  const [state, setState] = useState<FlowState>(EMPTY)
  const preparedRef = useRef<PreparedImage | null>(null)
  /** V0.9.10 多图上传：本批图片的预览 URL（reset/新一轮上传时释放） */
  const batchPreparedRef = useRef<PreparedImage[]>([])
  /** 流水线代次守卫：重置/复做/切题时递增，让在途上传与轮询回调静默失效 */
  const runSeqRef = useRef(0)
  const stepsRef = useRef<EditableStep[]>([])
  stepsRef.current = state.steps

  /** 审计日志里记录的是「识别时的步骤序号」，与界面位置解耦，重排后仍可追溯 */
  const idxOf = (key: string) => stepsRef.current.find((s) => s.key === key)?.idx ?? 0

  const patch = useCallback((p: Partial<FlowState>) => {
    setState((s) => ({ ...s, ...p }))
  }, [])

  const pushEdit = useCallback((e: Omit<EditLog, 'at'>) => {
    setState((s) => ({ ...s, edits: [...s.edits, { ...e, at: new Date().toISOString() }] }))
  }, [])

  const bootstrap = useCallback(async () => {
    try {
      const meta = await api.meta()
      setState((s) => ({ ...s, meta, phase: s.phase === 'boot' ? 'upload' : s.phase }))
    } catch (e) {
      const msg = e instanceof Error ? e.message : '无法连接服务端'
      setState((s) => ({ ...s, sessionError: msg, phase: 'upload' }))
    }
  }, [])

  const clearError = useCallback(() => patch({ error: null }), [patch])

  /* ------------------------------ 选图 / 上传 ------------------------------ */

  const rejectTooLarge = useCallback(
    (file: File): boolean => {
      if (file.size <= MAX_UPLOAD_BYTES) return false
      patch({
        error: {
          title: '原图超过 12MB',
          detail: '请换一张不超过 12MB 的原图后再上传',
          hint: '可重新拍摄或从相册选择其它原图；上传过程不裁剪、不压缩',
        },
      })
      return true
    },
    [patch],
  )

  /** 失败回到首页恢复卡：prepared 保留可重试，uploadMeta 有值则不重复上传 */
  const failToRecovery = useCallback(
    (title: string, e: unknown, fallbackHint?: string) => {
      const err = e as ApiError
      const message = err?.message || (e instanceof Error ? e.message : '未知错误')
      patch({
        phase: 'upload',
        uploading: false,
        error: { title, detail: message, hint: err?.hint ?? fallbackHint },
      })
    },
    [patch],
  )

  /** T1：识别完成后轮询后台知识标签（2s 间隔，最多 6 次，直到非 running） */
  const pollKnowledgeTags = useCallback(
    async (taskId: string, seq?: number) => {
      const alive = () => seq === undefined || runSeqRef.current === seq
      for (let i = 0; i < 6; i++) {
        try {
          const r = await api.knowledgeTags(taskId)
          if (!alive()) return
          patch({
            knowledgeTags: {
              state: r.state,
              knowledge_points: r.knowledge_points ?? [],
              tag_ids: r.tag_ids ?? [],
              source: r.source ?? 'none',
              confidence: r.confidence ?? 0,
              notice: r.notice ?? null,
            },
          })
          if (r.state !== 'running') return
        } catch {
          return
        }
        await new Promise((res) => setTimeout(res, 2000))
        if (!alive()) return
      }
    },
    [patch],
  )

  /** 识别任务：识别等待页统一展示上传/识别阶段；失败保留 prepared/uploadMeta 供恢复卡重试。region=确认后的题目范围（不传=整图） */
  const runRecognize = useCallback(
    async (meta: UploadMeta, isExam: boolean, seq: number, region?: CropRect) => {
      const alive = () => runSeqRef.current === seq
      patch({
        phase: 'recognizing',
        uploading: false,
        task: null,
        error: null,
        range: region ?? null,
        stageText: '正在识别题目与手写步骤',
      })
      try {
        const { task_id } = await api.recognize(meta.image_id, isExam, region)
        if (!alive()) return
        const done = await pollTask(task_id, (t) => {
          if (alive()) setState((s) => ({ ...s, task: t, stageText: t.stage }))
        })
        if (!alive()) return
        if (done.status === 'failed') {
          patch({
            phase: 'upload',
            task: done,
            error: {
              title: '识别失败',
              detail: done.error?.message ?? '未知错误',
              hint: done.error?.hint ?? '照片已保留，可点「重新识别」再试一次',
            },
          })
          return
        }
        const rec = await withInstanceRetry(() => api.recognition(task_id))
        if (!alive()) return
        // 多题切分：以服务端 questions[] 为准；旧记录/旧 mock 无 questions 时包装为单题
        const ocrStem = rec.channel_ocr.stem.map((b) => b.text).join('')
        const qs: SubQuestion[] = rec.questions?.length
          ? rec.questions
          : [
              {
                sub_id: 'q1',
                idx: 1,
                bbox: null,
                stem_text: ocrStem,
                question_type: 'unknown',
                steps: rec.channel_vision.steps,
                removed_marks: rec.channel_vision.removed_marks,
                logical_steps: rec.channel_vision.logical_steps ?? [],
                diff: rec.diff,
              },
            ]
        const first = qs[0]
        const firstStem = ocrStem || first.stem_text || ''
        if (qs.length > 1 || isDirectQuestion(first)) {
          // 多题（或单题「无手写步骤的选择题/填空题」）：进入题目识别结果页 —— 顶部题号圆圈导航 + 逐题确认
          // V0.9.10：每题独立展示识别结果、必须由用户逐题确认（确认 → 批改）后才录入错题本；未确认的题不会写入台账
          const batchItems: BatchQuestionItem[] = qs.map((q, i) => ({
            key: `${rec.task_id}:${q.sub_id}`,
            number: i + 1,
            taskId: rec.task_id,
            subId: q.sub_id,
            imageIndex: 1,
            meta,
            recognition: rec,
            question: q,
          }))
          patch({
            phase: 'multi',
            recognition: rec,
            subQuestions: qs,
            activeSubId: null,
            activeBatchKey: null,
            batch: { totalImages: 1, items: batchItems, failed: [] },
            batchRun: null,
            batchConfirmed: {},
            directAnswers: {},
            doneSubIds: [],
            steps: [],
            removedMarks: [],
            undoStack: [],
            task: done,
            stemDraft: firstStem,
            prefetch: rec.meta.prefetch ?? null,
            knowledgeTags: rec.meta.knowledge_tags ?? null,
            error: null,
          })
          void pollKnowledgeTags(rec.task_id, seq)
          return
        }
        // 单题解答题：原确认页流程不变
        patch({
          phase: 'confirming',
          recognition: rec,
          subQuestions: qs,
          activeSubId: null,
          steps: buildEditableSteps(rec, first),
          removedMarks: first.removed_marks ?? rec.channel_vision.removed_marks,
          undoStack: [],
          task: done,
          stemDraft: firstStem,
          prefetch: rec.meta.prefetch ?? null,
          knowledgeTags: rec.meta.knowledge_tags ?? null,
        })
        void pollKnowledgeTags(rec.task_id, seq)
      } catch (e) {
        if (!alive()) return
        const err = e as ApiError
        patch({
          phase: 'upload',
          error: {
            title: '识别任务失败',
            detail: err?.message ?? '未知错误',
            hint: err?.hint ?? '照片已保留，可点「重新识别」再试一次',
          },
        })
      }
    },
    [patch, pollKnowledgeTags],
  )

  /**
   * 统一流水线（V0.9.6）：
   * 点样本 → 上传原图 → 直接识别；
   * 选图/拍照 → 上传原图（不裁剪、不压缩）→ 停在「题目范围确认」页 → 用户确认框选范围后才开始识别。
   */
  const runPipeline = useCallback(
    async (prepared: PreparedImage, opts: { sampleId: string | null; isExam: boolean }) => {
      const seq = ++runSeqRef.current
      const alive = () => runSeqRef.current === seq
      if (preparedRef.current && preparedRef.current.url && preparedRef.current.url !== prepared.url) {
        URL.revokeObjectURL(preparedRef.current.url)
      }
      preparedRef.current = prepared
      const { sampleId, isExam } = opts
      patch({
        phase: 'recognizing',
        prepared,
        sampleId,
        isExam,
        uploading: true,
        uploadPct: 0,
        uploadMeta: null,
        range: null,
        task: null,
        error: null,
        stageText: '正在上传原图',
      })
      try {
        const meta = (await api.upload(
          prepared.blob,
          prepared.name,
          { sampleId, phash: prepared.phash, isExam },
          (pct) => {
            if (alive()) patch({ uploadPct: pct })
          },
        )) as UploadMeta
        if (!alive()) return
        try {
          const signed = await api.signImage(meta.image_id)
          meta.image_src = signed.url
        } catch {
          meta.image_src = ''
        }
        if (!alive()) return
        if (sampleId) {
          // 样本图本身已是裁好的单题原图：视为「整张图范围已确认」，直接开始识别（保持一键试看）
          patch({ uploadMeta: meta, uploading: false, uploadPct: 100, sampleId, isExam, stageText: '照片已上传，正在等待服务端识别' })
          await runRecognize(meta, isExam, seq)
          return
        }
        // 题目范围确认（V0.9.8 同步自扣子库 V0.9.6）：上传原图后先展示照片，等用户查看/调整/确认框选范围后再识别
        patch({
          phase: 'ranging',
          uploadMeta: meta,
          uploading: false,
          uploadPct: 100,
          sampleId,
          isExam,
          range: FULL_RANGE,
          task: null,
          error: null,
          stageText: '',
        })
      } catch (e) {
        if (!alive()) return
        failToRecovery('图片上传失败', e, '照片已保留，点「重新上传并识别」即可重试，无需重拍')
      }
    },
    [failToRecovery, patch, runRecognize],
  )

  /** 题目范围确认：用户确认框选区域后开始识别（region 缺省=整图） */
  const confirmRange = useCallback(
    async (rect: CropRect) => {
      if (!state.uploadMeta) return
      const seq = ++runSeqRef.current
      patch({ range: rect, error: null })
      await runRecognize(state.uploadMeta, state.isExam, seq, rect)
    },
    [patch, runRecognize, state.isExam, state.uploadMeta],
  )

  /** 恢复卡一键重试：已上传则只「重新识别」（沿用已确认的题目范围），否则「重新上传并识别」 */
  const retryPipeline = useCallback(async () => {
    if (!state.prepared) return
    if (state.uploadMeta) {
      const seq = ++runSeqRef.current
      await runRecognize(state.uploadMeta, state.isExam, seq, state.range ?? undefined)
      return
    }
    await runPipeline(state.prepared, {
      sampleId: state.sampleId,
      isExam: state.isExam,
    })
  }, [runPipeline, runRecognize, state.isExam, state.prepared, state.range, state.sampleId, state.uploadMeta])

  /** 选图即上传原图并识别：不裁剪、不旋转、不压缩，保留完整题面 */
  const pickFile = useCallback(
    async (file: File, isExam: boolean) => {
      patch({ error: null })
      // 原图就超过 12MB 时直接提示，不发起请求（BUG-07）
      if (rejectTooLarge(file)) return
      try {
        const prepared = await prepareRawImage(file)
        await runPipeline(prepared, { sampleId: null, isExam })
      } catch (e) {
        patch({
          phase: 'upload',
          uploading: false,
          error: {
            title: '照片读取失败',
            detail: e instanceof Error ? e.message : '无法读取该图片',
            hint: '请换一张 JPG / PNG / WebP 原图后重试',
          },
        })
      }
    },
    [patch, rejectTooLarge, runPipeline],
  )

  /**
   * 多图上传（V0.9.10）：逐张上传原图（不裁剪、不压缩）→ 自动识别（整图，不框选）→ 汇总为批次题目列表。
   * 每张图会自动判断包含几道题（复用单通道视觉大模型的 questions[] 切分），全部题目按「图片顺序 → 图内顺序」统一编号；
   * 识别完成后进入题目识别结果页（题号圆圈导航 + 逐题确认），未确认的题目不会录入错题本。
   */
  const runBatchPipeline = useCallback(
    async (preparedList: PreparedImage[], opts: { isExam: boolean }) => {
      const seq = ++runSeqRef.current
      const alive = () => runSeqRef.current === seq
      if (batchPreparedRef.current.length) {
        for (const p of batchPreparedRef.current) URL.revokeObjectURL(p.url)
      }
      batchPreparedRef.current = preparedList
      const { isExam } = opts
      const total = preparedList.length
      const runItems: BatchRunItem[] = preparedList.map((p, i) => ({
        index: i + 1,
        name: p.name,
        previewUrl: p.url,
        status: 'pending',
        progress: 0,
      }))
      patch({
        phase: 'recognizing',
        uploading: true,
        uploadPct: 0,
        prepared: null,
        uploadMeta: null,
        range: null,
        task: null,
        error: null,
        recognition: null,
        subQuestions: [],
        activeSubId: null,
        activeBatchKey: null,
        batch: null,
        batchRun: { total, current: 1, items: runItems },
        batchConfirmed: {},
        directAnswers: {},
        doneSubIds: [],
        steps: [],
        removedMarks: [],
        undoStack: [],
        edits: [],
        confirm: null,
        locate: null,
        grade: null,
        wrongSteps: [],
        stageText: '准备上传图片',
      })
      const setRunItem = (idx: number, p: Partial<BatchRunItem>) => {
        if (!alive()) return
        setState((s) => {
          if (!s.batchRun) return s
          const items = s.batchRun.items.map((it) => (it.index === idx ? { ...it, ...p } : it))
          return { ...s, batchRun: { ...s.batchRun, current: idx, items } }
        })
      }
      const items: BatchQuestionItem[] = []
      const failed: BatchState['failed'] = []
      let number = 0
      for (let i = 0; i < preparedList.length; i++) {
        if (!alive()) return
        const p = preparedList[i]
        const idx = i + 1
        try {
          setRunItem(idx, { status: 'uploading', progress: 0, stage: '正在上传原图' })
          const meta = (await api.upload(
            p.blob,
            p.name,
            { sampleId: null, phash: p.phash, isExam },
            (pct) => setRunItem(idx, { progress: pct }),
          )) as UploadMeta
          if (!alive()) return
          try {
            const signed = await api.signImage(meta.image_id)
            meta.image_src = signed.url
          } catch {
            meta.image_src = meta.image_uri
          }
          if (!alive()) return
          setRunItem(idx, { status: 'recognizing', progress: 0, stage: '大模型识别题目与手写步骤' })
          const { task_id } = await api.recognize(meta.image_id, isExam)
          if (!alive()) return
          const doneTask = await pollTask(task_id, (t) => {
            setRunItem(idx, { stage: t.stage, progress: t.progress })
          })
          if (!alive()) return
          if (doneTask.status === 'failed') {
            throw new Error(doneTask.error?.message ?? '识别失败')
          }
          const rec = await withInstanceRetry(() => api.recognition(task_id))
          if (!alive()) return
          const ocrStem = rec.channel_ocr.stem.map((b) => b.text).join('')
          const qs: SubQuestion[] = rec.questions?.length
            ? rec.questions
            : [
                {
                  sub_id: 'q1',
                  idx: 1,
                  bbox: null,
                  stem_text: ocrStem,
                  question_type: 'unknown',
                  steps: rec.channel_vision.steps,
                  removed_marks: rec.channel_vision.removed_marks,
                  logical_steps: rec.channel_vision.logical_steps ?? [],
                  diff: rec.diff,
                },
              ]
          for (const q of qs) {
            number += 1
            items.push({
              key: `${task_id}:${q.sub_id}`,
              number,
              taskId: task_id,
              subId: q.sub_id,
              imageIndex: idx,
              meta,
              recognition: rec,
              question: q,
            })
          }
          setRunItem(idx, { status: 'done', progress: 100, questionCount: qs.length, stage: `识别到 ${qs.length} 道题` })
        } catch (e) {
          if (!alive()) return
          const message = e instanceof Error ? e.message : '识别失败'
          failed.push({ imageIndex: idx, name: p.name, message })
          setRunItem(idx, { status: 'failed', error: message, stage: '识别失败' })
        }
      }
      if (!alive()) return
      if (!items.length) {
        patch({
          phase: 'upload',
          uploading: false,
          batchRun: null,
          batch: null,
          error: {
            title: '图片识别失败',
            detail: failed[0]?.message ?? '没有识别到任何题目',
            hint: '请重新选择图片再试一次；若反复失败，可换更清晰、题面更集中的照片',
          },
        })
        return
      }
      patch({
        phase: 'multi',
        uploading: false,
        batchRun: null,
        batch: { totalImages: total, items, failed },
        batchConfirmed: {},
        directAnswers: {},
        activeSubId: null,
        activeBatchKey: null,
        task: null,
        error: null,
      })
    },
    [patch],
  )

  /** 多图上传入口：选择多张图片（或拖拽多张）→ 逐张上传并识别 → 汇总进入题目识别结果页 */
  const pickFiles = useCallback(
    async (files: File[], isExam: boolean) => {
      patch({ error: null })
      if (!files.length) return
      if (files.length > MAX_BATCH_IMAGES) {
        patch({
          error: {
            title: `一次最多上传 ${MAX_BATCH_IMAGES} 张图片`,
            detail: `当前选择了 ${files.length} 张，请分批上传`,
            hint: '多图上传会逐张识别并把识别出的题目汇总到同一页，逐题确认后才会录入错题本',
          },
        })
        return
      }
      for (const f of files) {
        if (rejectTooLarge(f)) return
      }
      try {
        const preparedList: PreparedImage[] = []
        for (const f of files) preparedList.push(await prepareRawImage(f))
        await runBatchPipeline(preparedList, { isExam })
      } catch (e) {
        patch({
          phase: 'upload',
          uploading: false,
          error: {
            title: '照片读取失败',
            detail: e instanceof Error ? e.message : '无法读取图片',
            hint: '请换 JPG / PNG / WebP 原图后重试',
          },
        })
      }
    },
    [patch, rejectTooLarge, runBatchPipeline],
  )

  const pickSample = useCallback(
    async (sampleId: string, imageUrlPath: string, isExam: boolean) => {
      patch({ error: null, uploading: true, uploadPct: 0 })
      try {
        // 样本图已是服务端裁好的原图：直接原样上传，不做客户端重编码，
        // 否则字节变了会被服务端的样本哈希校验拒绝绑定（BUG-19）
        const res = await fetch(imageUrlPath)
        if (!res.ok) throw new Error('样本图片加载失败')
        const blob = await res.blob()
        const prepared: PreparedImage = {
          blob,
          name: `${sampleId}.png`,
          url: URL.createObjectURL(blob),
          // 仅用于去重提示，不参与服务端样本绑定（绑定向来以 sha256 为准）
          phash: Array.from(sampleId)
            .map((c) => c.charCodeAt(0).toString(16).padStart(2, '0'))
            .join('')
            .slice(0, 16)
            .padEnd(16, '0'),
        }
        await runPipeline(prepared, { sampleId, isExam })
      } catch (e) {
        patch({
          phase: 'upload',
          uploading: false,
          error: {
            title: '演示样本加载失败',
            detail: e instanceof Error ? e.message : '未知错误',
            hint: '请确认服务端已启动并生成样本图（npm run samples）',
          },
        })
      }
    },
    [patch, runPipeline],
  )

  const setExamFlag = useCallback((v: boolean) => patch({ isExam: v }), [patch])

  /* ------------------------------ 步骤编辑 ------------------------------ */

  /** 步骤位置人话标签（第 N 步） */
  const posLabel = (key: string) => {
    const i = stepsRef.current.findIndex((s) => s.key === key)
    return i >= 0 ? `第 ${i + 1} 步` : '步骤'
  }

  /**
   * 带撤销快照的步骤变更：
   * - fn 返回同一个数组引用 → 视为无变化，不写撤销栈；
   * - coalesce 相同且 1.5s 内的连续输入合并为一步撤销（避免一个字一个字回退）；
   * - 其余操作（上移/下移/拆分/合并/划掉/裁定/删除/补充）各自独立一步。
   */
  const mutateSteps = useCallback(
    (label: string, fn: (prev: EditableStep[]) => EditableStep[], coalesce?: string) => {
      setState((s) => {
        const next = fn(s.steps)
        if (next === s.steps) return s
        const now = Date.now()
        const last = s.undoStack[s.undoStack.length - 1]
        const merge = Boolean(coalesce && last && last.coalesce === coalesce && now - last.at < 1500)
        const undoStack = merge
          ? [...s.undoStack.slice(0, -1), { ...last, at: now }]
          : [...s.undoStack, { label, coalesce: coalesce ?? null, at: now, steps: s.steps }].slice(-30)
        return { ...s, steps: next, undoStack }
      })
    },
    [],
  )

  const updateText = useCallback(
    (key: string, text: string) => {
      mutateSteps(
        `${posLabel(key)} 文字`,
        (prev) => prev.map((s) => (s.key === key ? { ...s, text } : s)),
        `text:${key}`,
      )
      pushEdit({ action: 'edit_text', target: idxOf(key), detail: text.slice(0, 40) })
    },
    [mutateSteps, pushEdit],
  )

  const updateLatex = useCallback(
    (key: string, latex: string) => {
      mutateSteps(
        `${posLabel(key)} 公式`,
        (prev) =>
          prev.map((s) =>
            s.key === key
              ? {
                  ...s,
                  latex: latex.trim() ? latex : null,
                  resolvedChoice: s.conflict && latex.trim() ? 'manual' : s.resolvedChoice,
                }
              : s,
          ),
        `latex:${key}`,
      )
      pushEdit({ action: 'edit_latex', target: idxOf(key), detail: latex.slice(0, 40) })
    },
    [mutateSteps, pushEdit],
  )

  const moveStep = useCallback(
    (key: string, dir: -1 | 1) => {
      mutateSteps(dir === -1 ? `${posLabel(key)} 上移` : `${posLabel(key)} 下移`, (prev) => {
        const i = prev.findIndex((x) => x.key === key)
        const j = i + dir
        if (i < 0 || j < 0 || j >= prev.length) return prev
        const next = [...prev]
        ;[next[i], next[j]] = [next[j], next[i]]
        return next
      })
      pushEdit({ action: 'reorder', target: idxOf(key), detail: dir === -1 ? '上移' : '下移' })
    },
    [mutateSteps, pushEdit],
  )

  const splitStep = useCallback(
    (key: string, position: number) => {
      mutateSteps(`${posLabel(key)} 拆分`, (prev) => {
        const i = prev.findIndex((x) => x.key === key)
        if (i < 0) return prev
        const cur = prev[i]
        const cut = Math.max(1, Math.min(position, cur.text.length - 1))
        if (cur.text.length < 2) return prev
        const first: EditableStep = { ...cur, text: cur.text.slice(0, cut).trim(), key: cur.key }
        const second: EditableStep = {
          ...cur,
          key: nextKey(),
          text: cur.text.slice(cut).trim() || '（补写步骤）',
          latex: null,
          conf: cur.conf,
          conflict: null,
          resolvedChoice: null,
          // 手动拆分后不再声称与原切片一一对应，留空以免误追溯
          lines: [],
          marker: null,
        }
        const next = [...prev]
        next.splice(i, 1, first, second)
        return next
      })
      pushEdit({ action: 'split', target: idxOf(key), detail: `在第 ${position} 字处拆分` })
    },
    [mutateSteps, pushEdit],
  )

  const mergeStep = useCallback(
    (key: string) => {
      mutateSteps(`${posLabel(key)} 合并下一步`, (prev) => {
        const i = prev.findIndex((x) => x.key === key)
        if (i < 0 || i >= prev.length - 1) return prev
        const a = prev[i]
        const b = prev[i + 1]
        const merged: EditableStep = {
          ...a,
          text: `${a.text}；${b.text}`,
          latex: a.latex ?? b.latex,
          conflict: a.conflict ?? b.conflict,
          conf: Math.min(a.conf, b.conf),
          lines: [...(a.lines ?? []), ...(b.lines ?? [])],
          marker: a.marker ?? b.marker ?? null,
        }
        const next = [...prev]
        next.splice(i, 2, merged)
        return next
      })
      pushEdit({ action: 'merge', target: idxOf(key), detail: '与下一步合并' })
    },
    [mutateSteps, pushEdit],
  )

  const toggleInclude = useCallback(
    (key: string) => {
      const cur = stepsRef.current.find((x) => x.key === key)
      if (!cur) return
      const nowIncluded = !cur.included
      mutateSteps(`${posLabel(key)} ${nowIncluded ? '恢复计入' : '划掉'}`, (prev) =>
        prev.map((x) => (x.key === key ? { ...x, included: !x.included } : x)),
      )
      pushEdit({
        action: nowIncluded ? 'restore' : 'strike',
        target: idxOf(key),
        detail: nowIncluded ? '恢复该步骤' : '标记为划掉（不计入解答）',
      })
    },
    [mutateSteps, pushEdit],
  )

  const resolveConflict = useCallback(
    (key: string, choice: 'ocr' | 'vision') => {
      mutateSteps(`${posLabel(key)} 冲突裁定`, (prev) =>
        prev.map((s) => {
          if (s.key !== key || !s.conflict) return s
          const value = choice === 'ocr' ? s.conflict.ocr : s.conflict.vision
          return {
            ...s,
            latex: value ?? s.latex,
            resolvedChoice: choice,
          }
        }),
      )
      pushEdit({
        action: 'resolve_conflict',
        target: idxOf(key),
        detail: choice === 'ocr' ? '采纳印刷/公式通道读数' : '采纳手写通道读数',
      })
    },
    [mutateSteps, pushEdit],
  )

  const addStep = useCallback(() => {
    mutateSteps('补充一步', (prev) => [
      ...prev,
      {
        key: nextKey(),
        idx: prev.length + 1,
        text: '',
        latex: null,
        included: true,
        bbox: null,
        conf: 1,
        status: 'verified',
        conflict: null,
        resolvedChoice: null,
        expanded: true,
      },
    ])
    pushEdit({ action: 'edit_text', target: 0, detail: '手动补充步骤' })
  }, [mutateSteps, pushEdit])

  const removeStep = useCallback(
    (key: string) => {
      mutateSteps(`${posLabel(key)} 删除`, (prev) => prev.filter((s) => s.key !== key))
      pushEdit({ action: 'strike', target: idxOf(key), detail: '删除空步骤' })
    },
    [mutateSteps, pushEdit],
  )

  /** 撤销上一步步骤编辑（确认页「↶ 撤销上一步」按钮 / Ctrl+Z） */
  const undoSteps = useCallback(() => {
    setState((s) => {
      if (!s.undoStack.length) return s
      const last = s.undoStack[s.undoStack.length - 1]
      return { ...s, steps: last.steps, undoStack: s.undoStack.slice(0, -1) }
    })
  }, [])

  /** 批改中误点「确认」后的回退：作废在途批改回执，回到确认页（保留已编辑的步骤） */
  const cancelGrading = useCallback(() => {
    if (state.phase !== 'grading') return
    runSeqRef.current += 1
    setState((s) =>
      s.phase === 'grading' ? { ...s, phase: 'confirming', stageText: '', task: null, error: null } : s,
    )
  }, [state.phase])

  /** 逐条独立展开/收起「详情」层（仅 UI 态，提交前不重置，不进入撤销栈） */
  const toggleStepExpand = useCallback(
    (idx: number | string) => {
      setState((s) => ({
        ...s,
        steps: s.steps.map((x) =>
          (typeof idx === 'string' ? x.key === idx : x.idx === idx) ? { ...x, expanded: !x.expanded } : x,
        ),
      }))
    },
    [],
  )

  /** 统一更新入口：patch 仅允许 text / latex / included（UI 态与其它字段不可借此修改） */
  const updateStep = useCallback(
    (idx: number | string, patch: Partial<Pick<EditableStep, 'text' | 'latex' | 'included'>>) => {
      const list = stepsRef.current
      const step = typeof idx === 'string' ? list.find((s) => s.key === idx) : list.find((s) => s.idx === idx)
      if (!step) return
      if (typeof patch.text === 'string') updateText(step.key, patch.text)
      if ('latex' in patch) updateLatex(step.key, patch.latex ?? '')
      if (typeof patch.included === 'boolean' && patch.included !== step.included) toggleInclude(step.key)
    },
    [toggleInclude, updateLatex, updateText],
  )

  /* -------------------------------- 确认 -------------------------------- */

  const unresolvedConflicts = state.steps
    .filter((s) => s.included && s.conflict && !s.resolvedChoice)
    .map((s) => s.idx)

  /** V0.9.11：至少要有 1 个「计入且有内容」的步骤（空步/空题干结果不能直接进定位批改） */
  const canConfirm =
    state.steps.some((s) => s.included && (s.text.trim() !== '' || (s.latex ?? '').trim() !== '')) &&
    unresolvedConflicts.length === 0

  /** 确认完成（或人工裁定原题）后统一进入批改；带世代守卫，切档案/重置后旧结果不再写入 state */
  const finishGrade = useCallback(
    async (confirm: ConfirmedSolution, seq: number) => {
      const alive = () => runSeqRef.current === seq
      patch({ phase: 'grading', stageText: '生成批改报告', error: null })
      try {
        // 多实例下 /api/grade 可能偶发落到没有该确认的实例（409 CONFIRM_REQUIRED）：重试几次
        const { task_id } = await withInstanceRetry(() => api.grade(confirm.confirm_id), { codes: ['CONFIRM_REQUIRED'] })
        if (!alive()) return
        const done = await pollTask(task_id, (t) => {
          if (alive()) setState((s) => ({ ...s, task: t, stageText: t.stage }))
        })
        if (!alive()) return
        if (done.status === 'failed') {
          patch({
            phase: 'confirming',
            error: {
              title: '批改失败',
              detail: done.error?.message ?? '未知错误',
              hint: done.error?.hint,
            },
          })
          return
        }
        const grade = await withInstanceRetry(() => api.grading(task_id))
        if (!alive()) return
        const doneSubIds = state.activeSubId
          ? Array.from(new Set([...state.doneSubIds, state.activeSubId]))
          : state.doneSubIds
        // V0.9.10：只把「用户已在确认页确认并通过批改」的这一题记为已录入错题本（批次里其余题保持待确认）
        const batchConfirmed = state.activeBatchKey
          ? { ...state.batchConfirmed, [state.activeBatchKey]: grade.task_id }
          : state.batchConfirmed
        patch({
          phase: 'graded',
          grade,
          task: done,
          doneSubIds,
          batchConfirmed,
          // 新批改默认无错步标记；若接口带回旧标记则同步（兼容重复进入）
          wrongSteps: Array.isArray(grade.wrong_steps) ? grade.wrong_steps : [],
        })
      } catch (e) {
        if (!alive()) return
        const err = e as ApiError
        patch({
          phase: 'confirming',
          error: { title: '批改流程中断', detail: err.message, hint: err.hint },
        })
      }
    },
    [patch, state.activeBatchKey, state.activeSubId, state.batchConfirmed, state.doneSubIds],
  )

  const confirmSolution = useCallback(
    async (studentNote: string) => {
      if (!state.recognition) return
      const seq = runSeqRef.current
      const alive = () => runSeqRef.current === seq
      const payload = {
        task_id: state.recognition.task_id,
        steps: state.steps.map((s, i) => ({
          idx: i + 1,
          text: s.text,
          latex: s.latex,
          included: s.included,
          lines: s.lines,
          marker: s.marker ?? null,
        })),
        student_note: studentNote,
        edits: state.edits,
        resolved_conflicts: state.steps.filter((s) => s.conflict && s.resolvedChoice).map((s) => s.idx),
        // B2：把确认页修正后的题干一并提交，供题库"完全相同"匹配
        stem: state.stemDraft.trim() || undefined,
        // A1：复做确认需要标明归属，服务端据此放行同题判题
        redo_of: state.redoOf ?? undefined,
        // 多题子题 id（单题旧流程为 undefined）
        sub_id: state.activeSubId ?? undefined,
        // T1：确认时定稿的知识标签（最多 5 个，空则由服务端回退识别期结果）
        knowledge_points: (state.knowledgeTags?.knowledge_points ?? []).map((t) => t.trim()).filter(Boolean).slice(0, 5),
      }
      patch({ phase: 'grading', stageText: '正在提交确认结果', error: null, grade: null, locate: null })
      try {
        const confirm = await withInstanceRetry(() => api.confirm(payload))
        if (!alive()) return
        if (state.redoOf) {
          const redoOf = state.redoOf
          patch({ confirm, stageText: '按节点判题' })
          const reviewResult = await withInstanceRetry(() => api.reviewSubmit(redoOf, confirm.confirm_id))
          if (!alive()) return
          patch({ phase: 'reviewed', reviewResult })
          return
        }
        patch({ confirm, stageText: '题库检索中' })
        const locate = await withInstanceRetry(() => api.locate(confirm.confirm_id))
        if (!alive()) return
        // 双路检索未达成一致：暂停自动批改，进入「定位候选确认」，由学生确认原题或按模型解批改
        const dual = locate.meta?.dual_retrieval
        if (dual?.decision === 'needs_review' && (dual.candidates?.length ?? 0) > 0) {
          patch({ locate, phase: 'locating', stageText: '双路检索未达成一致，请确认原题' })
          return
        }
        patch({ locate })
        await finishGrade(confirm, seq)
      } catch (e) {
        if (!alive()) return
        const err = e as ApiError
        patch({
          phase: 'confirming',
          error: { title: '批改流程中断', detail: err.message, hint: err.hint },
        })
      }
    },
    [finishGrade, patch, state.activeSubId, state.edits, state.knowledgeTags, state.recognition, state.redoOf, state.steps, state.stemDraft],
  )

  /** 学生从双路候选中点选「就是这道题」→ 采用题库标准解 → 继续批改 */
  const chooseLocateCandidate = useCallback(
    async (source: string, questionId: string) => {
      const confirm = state.confirm
      if (!confirm) return
      const seq = runSeqRef.current
      const alive = () => runSeqRef.current === seq
      patch({ error: null, stageText: '正在确认原题' })
      try {
        const locate = await withInstanceRetry(() => api.locateChoice(confirm.confirm_id, source, questionId))
        if (!alive()) return
        patch({ locate })
        await finishGrade(confirm, seq)
      } catch (e) {
        if (!alive()) return
        const err = e as ApiError
        patch({ error: { title: '确认原题失败', detail: err.message, hint: err.hint } })
      }
    },
    [finishGrade, patch, state.confirm],
  )

  /** 学生点「都不是，按模型解批改」→ 沿用本次模型解直接进入批改 */
  const skipLocateChoice = useCallback(async () => {
    const confirm = state.confirm
    if (!confirm) return
    const seq = runSeqRef.current
    await finishGrade(confirm, seq)
  }, [finishGrade, state.confirm])

  const setStem = useCallback((v: string) => patch({ stemDraft: v }), [patch])

  /** T1：确认页编辑知识标签（去重、去空、≤5、单个 ≤40 字）；source 标为 confirmed */
  const setKnowledgePoints = useCallback(
    (tags: string[]) => {
      const canonical = Array.from(
        new Set(tags.map((t) => String(t ?? '').trim()).filter(Boolean).map((t) => t.slice(0, 40))),
      ).slice(0, 5)
      patch({
        knowledgeTags: {
          state: 'ready',
          knowledge_points: canonical,
          tag_ids: [],
          source: 'confirmed',
          confidence: 1,
          notice: null,
        },
      })
    },
    [patch],
  )

  /* ---------------------- 多题：直接答案解析 / 子题切换 ---------------------- */

  const directInflight = useRef(new Set<string>())
  const directDone = useRef(new Set<string>())

  /**
   * 选择题/填空题直接答案（V0.9.10：按 `${taskId}:${subId}` 缓存，多图批次里不同图的 sub_id 不会互相覆盖）。
   * 只读生成「答案 + 解析」，不写入错题本台账；未确认的题不会产生任何台账记录。
   */
  const requestDirectAnswer = useCallback(async (taskId: string, subId: string) => {
    if (!taskId) return
    const key = `${taskId}:${subId}`
    if (directInflight.current.has(key) || directDone.current.has(key)) return
    directInflight.current.add(key)
    setState((s) => ({
      ...s,
      directAnswers: { ...s.directAnswers, [key]: { loading: true } },
    }))
    try {
      const data = await withInstanceRetry(() => api.directAnswer(taskId, subId))
      directDone.current.add(key)
      setState((s) => ({
        ...s,
        directAnswers: { ...s.directAnswers, [key]: { data } },
      }))
    } catch (e) {
      const err = e as ApiError
      setState((s) => ({
        ...s,
        directAnswers: {
          ...s.directAnswers,
          [key]: { error: err.message || '答案解析失败，请重试' },
        },
      }))
    } finally {
      directInflight.current.delete(key)
    }
  }, [])

  /**
   * 逐题确认入口（V0.9.10）：从题目识别结果页点某道题的「确认这道题」进入确认页。
   * 只把这道题所属的识别结果设为当前（确认、定位、批改都只作用于这一题），其余题保持待确认。
   */
  const enterBatchQuestion = useCallback(
    (key: string) => {
      const item = state.batch?.items.find((i) => i.key === key)
      if (!item) return
      const rec = item.recognition
      const q = item.question
      const ocrStem = rec.channel_ocr.stem.map((b) => b.text).join('')
      patch({
        activeSubId: item.subId,
        activeBatchKey: key,
        recognition: rec,
        subQuestions: rec.questions?.length ? rec.questions : [q],
        // 确认页左图右文按题切图：用这道题所在图片的上传信息（image_src / 宽高）
        uploadMeta: item.meta,
        phase: 'confirming',
        steps: buildEditableSteps(rec, q),
        removedMarks: q.removed_marks ?? [],
        undoStack: [],
        stemDraft: q.stem_text || ocrStem,
        edits: [],
        confirm: null,
        locate: null,
        grade: null,
        error: null,
        wrongSteps: [],
        prefetch: rec.meta.prefetch ?? null,
        knowledgeTags: rec.meta.knowledge_tags ?? null,
      })
    },
    [patch, state.batch],
  )

  const backToMulti = useCallback(() => {
    patch({
      phase: 'multi',
      activeSubId: null,
      activeBatchKey: null,
      uploadMeta: null,
      steps: [],
      removedMarks: [],
      undoStack: [],
      edits: [],
      confirm: null,
      locate: null,
      grade: null,
      error: null,
      wrongSteps: [],
    })
    navigate('/flow')
  }, [patch])

  /** 刷新识别期预取状态（官方题源 / 模型解答）：只读快照，不触发新请求 */
  const refreshPrefetch = useCallback(async () => {
    const taskId = state.recognition?.task_id
    if (!taskId) return
    try {
      const res = await api.prefetch(taskId)
      if (res.prefetch) patch({ prefetch: res.prefetch })
    } catch {
      /* 预取状态读不到不影响主流程 */
    }
  }, [patch, state.recognition?.task_id])

  /* -------------------------------- 重置 -------------------------------- */

  /** V0.9.9：拉取复做原题上下文（只读）；失败可重试，不阻塞上传复做过程 */
  const loadRedoContext = useCallback(async (gradeTaskId: string) => {
    setState((s) =>
      s.redoOf === gradeTaskId
        ? { ...s, redoContext: { loading: true, data: s.redoContext?.data ?? null, error: null } }
        : s,
    )
    try {
      const data = await withInstanceRetry(() => api.redoContext(gradeTaskId))
      setState((s) => (s.redoOf === gradeTaskId ? { ...s, redoContext: { loading: false, data, error: null } } : s))
    } catch (e) {
      const message = e instanceof Error ? e.message : '原题信息加载失败'
      setState((s) =>
        s.redoOf === gradeTaskId ? { ...s, redoContext: { loading: false, data: null, error: message } } : s,
      )
    }
  }, [])

  const reloadRedoContext = useCallback(() => {
    if (state.redoOf) void loadRedoContext(state.redoOf)
  }, [loadRedoContext, state.redoOf])

  const startRedo = useCallback(
    (gradeTaskId: string) => {
      runSeqRef.current += 1
      if (preparedRef.current) URL.revokeObjectURL(preparedRef.current.url)
      preparedRef.current = null
      setState((s) => ({
        ...EMPTY,
        meta: s.meta,
        phase: 'upload',
        redoOf: gradeTaskId,
        redoContext: { loading: true, data: null, error: null },
      }))
      void loadRedoContext(gradeTaskId)
      // 复做/复习进入时：若上一轮存在 wrong_steps，保留 AI 步骤与红底标记作为对照提示
      void withInstanceRetry(() => api.record(gradeTaskId))
        .then((rec: any) => {
          const ws: number[] = Array.isArray(rec?.wrong_steps)
            ? rec.wrong_steps.filter((n: unknown) => typeof n === 'number' && Number.isInteger(n))
            : []
          setState((s) =>
            s.redoOf === gradeTaskId
              ? {
                  ...s,
                  wrongSteps: ws,
                  redoBaseline:
                    ws.length > 0
                      ? {
                          skeleton: Array.isArray(rec?.skeleton) ? rec.skeleton : [],
                          method: String(rec?.method ?? ''),
                          wrongSteps: ws,
                        }
                      : null,
                }
              : s,
          )
        })
        .catch(() => undefined)
    },
    [loadRedoContext],
  )

  /** V0.9.9：复做中重拍/重选这次作答——保留复做模式与原题上下文，只清空本次照片与识别结果 */
  const resetUpload = useCallback(() => {
    runSeqRef.current += 1
    if (preparedRef.current) URL.revokeObjectURL(preparedRef.current.url)
    preparedRef.current = null
    if (batchPreparedRef.current.length) {
      for (const p of batchPreparedRef.current) URL.revokeObjectURL(p.url)
      batchPreparedRef.current = []
    }
    setState((s) => ({
      ...EMPTY,
      meta: s.meta,
      phase: 'upload',
      redoOf: s.redoOf,
      redoBaseline: s.redoBaseline,
      redoContext: s.redoContext,
      wrongSteps: s.wrongSteps,
      toast: null,
    }))
  }, [])

  /** 刷新/直达链接时按 task_id 复原批改页（BUG-17） */
  const hydrateFromTask = useCallback(async (taskId: string) => {
    runSeqRef.current += 1
    patch({ phase: 'grading', stageText: '正在加载批改结果', error: null })
    try {
      const [rec, detail] = await Promise.all([
        withInstanceRetry(() => api.record(taskId)),
        withInstanceRetry(() => api.ledgerDetail(taskId)),
      ])
      setState((s) => ({
        ...EMPTY,
        meta: s.meta,
        phase: 'graded',
        grade: rec,
        locate: detail?.locate
          ? ({
              hit: detail.locate.source?.type === 'bank' || detail.locate.source?.type === 'user_upload',
              question_id: rec.provenance?.question_id ?? null,
              stem: detail.locate.stem ?? null,
              knowledge_points: detail.locate.knowledge_points ?? [],
              standard_solution: null,
              source: detail.locate.source,
              meta: {
                notice: null,
                matched_by: detail.locate.meta?.matched_by ?? 'none',
                score: detail.locate.meta?.score ?? 1,
                derivation: [],
                dual_retrieval: detail.locate.meta?.dual_retrieval ?? {
                  enabled: false,
                  reason: '历史记录未保存双路明细',
                  candidates: [],
                },
              },
            } as unknown as LocateResult)
          : null,
        confirm: {
          confirm_id: (rec as any).confirm_id,
          version: 1,
          confirmed_at: (rec as any).created_at,
        } as unknown as ConfirmedSolution,
        stemDraft: detail?.locate?.stem ?? '',
        wrongSteps: Array.isArray((rec as any).wrong_steps) ? (rec as any).wrong_steps : [],
        redoBaseline: null,
        toast: null,
      }))
    } catch (e) {
      patch({
        phase: 'upload',
        error: { title: '无法打开该批改记录', detail: e instanceof Error ? e.message : '记录不存在或已删除' },
      })
    }
  }, [patch])

  const reset = useCallback(() => {
    runSeqRef.current += 1
    if (preparedRef.current) URL.revokeObjectURL(preparedRef.current.url)
    preparedRef.current = null
    if (batchPreparedRef.current.length) {
      for (const p of batchPreparedRef.current) URL.revokeObjectURL(p.url)
      batchPreparedRef.current = []
    }
    setState((s) => ({ ...EMPTY, meta: s.meta, phase: 'upload', toast: null }))
  }, [])

  /** 错误步骤标记：乐观更新 + 调接口，失败回滚并 toast（只改展示状态，不参与判分） */
  const toggleWrongStep = useCallback(
    async (n: number) => {
      const gradeTaskId = state.grade?.task_id
      if (!gradeTaskId) return
      const prev = state.wrongSteps
      const next = prev.includes(n)
        ? prev.filter((x) => x !== n)
        : Array.from(new Set([...prev, n])).sort((a, b) => a - b)
      patch({ wrongSteps: next })
      try {
        const res = await api.setWrongSteps(gradeTaskId, next)
        if (Array.isArray(res?.wrong_steps)) {
          setState((s) => (s.grade?.task_id === gradeTaskId ? { ...s, wrongSteps: res.wrong_steps } : s))
        }
      } catch (e) {
        setState((s) =>
          s.grade?.task_id === gradeTaskId
            ? { ...s, wrongSteps: prev, toast: `标记保存失败：${e instanceof Error ? e.message : '请稍后重试'}` }
            : s,
        )
        setTimeout(() => {
          setState((s) => ({ ...s, toast: null }))
        }, 3200)
      }
    },
    [patch, state.grade?.task_id, state.wrongSteps],
  )

  const imageSrc = state.uploadMeta
    ? state.uploadMeta.image_src || ''
    : state.prepared?.url ?? ''

  return {
    state,
    imageSrc,
    unresolvedConflicts,
    canConfirm,
    bootstrap,
    pickFile,
    pickFiles,
    pickSample,
    setExamFlag,
    retryPipeline,
    confirmRange,
    updateText,
    updateLatex,
    moveStep,
    splitStep,
    mergeStep,
    toggleInclude,
    resolveConflict,
    addStep,
    removeStep,
    toggleStepExpand,
    updateStep,
    undoSteps,
    cancelGrading,
    toggleWrongStep,
    confirmSolution,
    chooseLocateCandidate,
    skipLocateChoice,
    setStem,
    setKnowledgePoints,
    refreshPrefetch,
    requestDirectAnswer,
    enterBatchQuestion,
    backToMulti,
    reset,
    resetUpload,
    clearError,
    startRedo,
    reloadRedoContext,
    hydrateFromTask,
  }
}

export type FlowApi = ReturnType<typeof useFlow>
export type { ErrorLabel }
