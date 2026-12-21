import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { AsyncLocalStorage } from 'node:async_hooks'
import { APP_ROOT, ensureDirs } from '../env'
import { lessonRequests, runtime, currentRequest } from '../host'
import { ApiError } from '../lib/errors'
import type { ConfirmedSolution, DirectAnswerRec, GradeResult, LocateResult, RecognizeResult, TaskState } from '../types'

export interface UserRec {
  user_id: string
  /** 本站账户名（登录用；6–15 位字母/数字/下划线/中文；旧邮箱账号迁移时自动生成） */
  username: string
  /** 历史字段：邮箱仅保留兼容旧数据，已不作为登录入口 */
  email?: string
  display_name: string
  password_hash: string
  password_salt: string
  created_at: string
  /** 令牌版本：递增即让该用户已签发的 access/refresh 全部失效 */
  token_version?: number
  /** 当前有效 refresh 的 jti 哈希（轮换后旧 refresh 立即失效；兼容旧字段，仅保留最近一条） */
  refresh_jti?: string | null
  /** 多设备并存：每个设备一条 refresh 记录（新方案，优先读这个） */
  refresh_jtis?: { hash: string; created_at: string }[]
  /** 已同意的用户协议版本与时间（登录/注册时勾选） */
  consent_terms_version?: string | null
  consented_at?: string | null
  /** 默认学习档案 id（旧账号惰性补建；默认档案 profile_id = owner_id = user_id） */
  default_profile_id?: string
}

/** 学习档案（账号下隔离错题/复习/费曼/PDF/图片的独立数据域） */
export interface LearnerProfileRec {
  profile_id: string
  account_id: string
  owner_id: string
  name: string
  is_default: boolean
  created_at: string
  updated_at: string
  archived_at: string | null
}

export interface ImageRec {
  image_id: string
  owner_id: string
  file: string
  uri: string
  width: number
  height: number
  bytes: number
  sha256: string
  phash: string | null
  mime: string
  sample_id: string | null
  is_exam_question: boolean
  created_at: string
}

export interface RecognitionRec extends RecognizeResult {
  image_id: string
  owner_id: string
  sample_id: string | null
  created_at: string
}

export interface GradingRec {
  task_id: string
  confirm_id: string
  owner_id: string
  result: GradeResult
  derivation: { text: string; latex: string | null }[]
  created_at: string
  /** T1：批改时的知识标签快照（旧数据缺省时回退 locate） */
  knowledge_points?: string[]
  /** ocr=常规批改；copy=复制错题补做（不进台账卡片、不建复习计划） */
  source?: 'ocr' | 'copy'
  /** 复制错题指向的原批改 task_id */
  copied_from?: string | null
  /** 多题子题 id（q1/q2…） */
  sub_id?: string | null
  /** 题型（单题旧记录可为空） */
  question_type?: string | null
  /** steps=常规分步批改；direct=直接答案解析（预留，默认不写入） */
  grading_mode?: 'steps' | 'direct'
  /** 用户手动标记的错误步骤序号（AI 步骤 1…N，即 node_id 数字号）；不参与判分 */
  wrong_steps?: number[]
}

export interface NoteRec {
  grade_task_id: string
  owner_id: string
  note: string
  updated_at: string
}

export interface LocateRec {
  confirm_id: string
  owner_id: string
  result: LocateResult
  created_at: string
}

export interface RecordSummary {
  task_id: string
  created_at: string
  overall: string
  primary_label: string | null
  first_error_step: number | null
  question_id: string | null
  method: string
  stem_snippet: string
  source_type: string
}

/* ------------------------------ V4 增量记录类型 ----------------------------- */

export interface ReviewScheduleRec {
  grade_task_id: string
  owner_id: string
  question_id: string | null
  stage: number
  due_at: string
  last_reviewed_at: string | null
  review_count: number
  status: string
  created_at: string
}

export interface ReviewAttemptRec {
  attempt_id: string
  owner_id: string
  grade_task_id: string
  image_id: string | null
  confirm_id: string | null
  node_judgement: { node_id: string; verdict: string; evidence: string; judge_mode?: string }[]
  overall: string
  stage_before: number | null
  stage_after: number | null
  created_at: string
}

export interface FeynmanSessionRec {
  session_id: string
  owner_id: string
  grade_task_id: string
  question_id: string | null
  template_version: string
  state: 'pending' | 'reviewing' | 'mastered'
  rounds_planned: number
  rounds_done: number
  mastery_confidence: number | null
  mastery_probability: number | null
  memorized_recitation: boolean
  patched: boolean
  created_at: string
  finished_at: string | null
}

export interface FeynmanRoundRec {
  round_id: string
  session_id: string
  idx: number
  q_text: string
  q_template_id: string | null
  a_text: string | null
  input_mode: 'text' | 'voice' | null
  /** 学生复做的解题过程照片（仅存档对照，不参与本轮评分；旧记录缺省为 null） */
  image_id?: string | null
  /** rdfz：语音作答对应的 ASR 转写记录 id（asr_utterances.utterance_id） */
  audio_ref?: string | null
  round_kind: 'ask' | 'reask'
  reask_of: string | null
  probe_type: string | null
  jargon_flag: boolean
  score: { concept: number; condition: number; causality: number; completeness: number } | null
  verdict: string | null
  effective_verdict: string | null
  gap: string | null
  created_at: string
}

export interface ReviewStateRec {
  owner_id: string
  scope: 'question' | 'node'
  target_id: string
  state: 'pending' | 'reviewing' | 'mastered'
  mastery_confidence: number | null
  consecutive_fail: number
  memorized_flag: boolean
  updated_at: string
}

/** 题级标准解（按 question_id 归并，保证同一道题每次判分标准一致） */
export interface QuestionSolutionRec {
  question_id: string
  stem: string
  method: string
  answer: string
  nodes: unknown[]
  derivation: { text: string; latex: string | null }[]
  updated_at: string
}

export interface PdfRecordRec {
  pdf_id: string
  owner_id: string
  kind: 'single' | 'bundle'
  scope: string[]
  status: string
  url: string | null
  pages: number | null
  bytes: number | null
  content_hash: string | null
  template_version: string
  render_version: string
  data_version: number
  generated_at: string
  error: string | null
}

export interface BatchRec {
  batch_id: string
  owner_id: string
  source_type: 'pdf' | 'images'
  page_count: number
  status: string
  payload: any
  created_at: string
}

export interface BatchCandidateRec {
  cand_id: string
  batch_id: string
  owner_id: string
  page_idx: number
  bbox: [number, number, number, number]
  question_no: string | null
  stem_text: string
  stem_hash: string
  dup_of: string | null
  ocr_conf: number
  kg: string[]
  state: 'pending' | 'accepted' | 'skipped' | 'merged'
  question_id: string | null
  created_at: string
}

/* ---------------------------- 下一迭代：公共题池 ---------------------------- */

/** 用户题目写回题库（全站共享；owner_id 仅作贡献者留痕，不做可见性隔离） */
export interface UserQuestionRec {
  uq_id: string
  /** 首个提交者；继续被命中不再改主 */
  owner_id: string
  question_id: string | null
  stem: string
  stem_plain: string
  /** sha256(normText(stem_plain))，完全相同判定用 */
  stem_hash: string
  knowledge_points: string[]
  standard_solution: { method: string; nodes: any[]; answer: string }
  full_derivation: { text: string; latex: string | null }[]
  source: { type: 'user_submitted'; url: string | null; license_note: string }
  hit_count: number
  created_at: string
}

/** 复制错题的一次补做记录（归属原题，不新增错题卡片） */
export interface CopyAttemptRec {
  copy_id: string
  owner_id: string
  /** 原批改 task_id */
  grade_task_id: string
  question_id: string | null
  stem: string
  knowledge_points: string[]
  image_id: string | null
  steps_count: number
  grading: GradeResult | null
  created_at: string
}

/** 费曼追问：首次批改时生成并存入台账，仅服务端使用（不对用户展示原文） */
export interface FeynmanProbeRec {
  probe_id: string
  owner_id: string
  grade_task_id: string
  question_id: string | null
  probe_text: string
  target_error: string
  key_idea: string
  difficulty: 1 | 2 | 3
  probe_type: string
  source: 'ai' | 'template'
  template_id: string | null
  created_at: string
  /** T2：来源——首次批改定向生成（grade）还是识别期探针池补足（pool） */
  origin?: 'grade' | 'pool'
  pool_probe_id?: string | null
  /** Q1：被标错步作为追问靶点时，记录的 AI 步骤序号（1…N）；无标记/普通探针为空 */
  target_step?: number | null
}

/** T2：题目级费曼探针池（识别期预生成，不依赖具体错因；原文只服务端可见） */
export interface FeynmanProbePoolRec {
  pool_id: string
  owner_id: string
  recognition_task_id: string
  stem_hash: string
  question_id: string | null
  probe_text: string
  target_error: string
  key_idea: string
  difficulty: 1 | 2 | 3
  probe_type: string
  source: 'ai' | 'template'
  created_at: string
}

/** T3/T4：类似题推荐缓存（按 grade_task_id 归属，TTL 由 expires_at 控制） */
export interface SimilarRecommendationRec {
  grade_task_id: string
  owner_id: string
  question_id: string | null
  knowledge_points: string[]
  topic: string | null
  bank_result: unknown
  online_result: unknown | null
  fallback: unknown | null
  created_at: string
  expires_at: string
  /** 在线失败缓存截止时间（5 分钟内不重试） */
  online_failed_until?: string | null
}

/** rdfz：语音转写落库记录（ASR 原文 + 音频归档指针，主库无此表） */
export interface AsrUtteranceRec {
  utterance_id: string; owner_id: string
  text: string; model: string
  input_mode: 'voice'
  mime: string; bytes: number; sha256: string
  audio_blob_key: string | null; audio_file: string | null
  source: 'feynman' | 'standalone'
  session_id: string | null; round_id: string | null
  created_at: string; archived_at: string | null
}

const tableKeys: Record<string, string[]> = {
  users: ['user_id'], images: ['image_id'], tasks: ['task_id'], recognitions: ['task_id'],
  confirmations: ['confirm_id'], locates: ['confirm_id'], gradings: ['task_id'], notes: ['grade_task_id'],
  review_schedules: ['grade_task_id'], review_attempts: ['attempt_id'], feynman_sessions: ['session_id'],
  feynman_rounds: ['round_id'], review_states: ['owner_id', 'scope', 'target_id'], pdf_records: ['pdf_id'],
  batches: ['batch_id'], batch_candidates: ['cand_id'], copy_attempts: ['copy_id'], feynman_probes: ['probe_id'],
  asr_utterances: ['utterance_id'],
  /* 主库 V0.7+ 新增表 */
  question_solutions: ['question_id'], user_questions: ['uq_id'], feynman_probe_pool: ['pool_id'],
  similar_recommendations: ['grade_task_id'], direct_answers: ['task_id', 'sub_id'],
  /** V0.9.5：学习档案（按账号归属；owner_id 为数据域隔离键） */
  profiles: ['profile_id'],
}
const tables = Object.keys(tableKeys)
function rowKey(table: string, row: any): string {
  const values = tableKeys[table].map(key => row[key])
  if (values.some(value => typeof value !== 'string' || !value)) {
    throw new ApiError(503, 'STORAGE_CORRUPT', '记录主键无效，拒绝覆盖')
  }
  return JSON.stringify(values)
}
function indexed(table: string, rows: any[]): Map<string, any> {
  const result = new Map<string, any>()
  for (const row of rows) {
    const key = rowKey(table, row)
    if (result.has(key)) throw new ApiError(503, 'STORAGE_CORRUPT', '记录主键重复，拒绝覆盖')
    result.set(key, row)
  }
  return result
}
class Repo {
  private data: any
  private baseline: any
  private file: string
  constructor(readonly directory: string, private readonly staged = false) {
    ensureDirs(directory)
    this.file = path.join(directory, 'db.json')
    this.reload()
    this.baseline = structuredClone(this.data)
  }
  reload() {
    let loaded: any = {}
    if (fs.existsSync(this.file)) {
      try { loaded = JSON.parse(fs.readFileSync(this.file, 'utf8')) }
      catch { throw new ApiError(503, 'STORAGE_CORRUPT', '数据文件损坏，拒绝覆盖') }
    }
    this.data = { version: 1, ...loaded }
    for (const table of tables) {
      if (this.data[table] === undefined) this.data[table] = []
      if (!Array.isArray(this.data[table])) throw new ApiError(503, 'STORAGE_CORRUPT', '数据表格式错误，拒绝覆盖')
    }
    const journal = path.join(this.directory, 'notes.journal')
    if (fs.existsSync(journal)) {
      for (const line of fs.readFileSync(journal, 'utf8').split('\n').filter(Boolean)) {
        try {
          const e = JSON.parse(line)
          if (e.t !== 'note') continue
          const existing = this.getNote(e.grade_task_id)
          if (existing && existing.updated_at > e.at) continue
          const note = { grade_task_id: e.grade_task_id, owner_id: e.owner_id, note: e.note, updated_at: e.at }
          if (existing) Object.assign(existing, note)
          else this.data.notes.push(note)
        } catch { /* 保留损坏日志原件 */ }
      }
    }
  }
  private save() {
    if (this.staged) return
    const tmp = this.file + '.' + crypto.randomUUID() + '.tmp'
    try {
      const fd = fs.openSync(tmp, 'wx')
      try { fs.writeFileSync(fd, JSON.stringify(this.data)); fs.fsyncSync(fd) }
      finally { fs.closeSync(fd) }
      if (fs.existsSync(this.file)) fs.copyFileSync(this.file, this.file + '.bak')
      fs.renameSync(tmp, this.file)
    } catch {
      throw new ApiError(503, 'STORAGE_BUSY', '存储写入失败，请稍后重试')
    } finally { fs.rmSync(tmp, { force: true }) }
  }
  // 调用者必须已持有 SDK 短写锁。逐条比较原快照，合并到刚读取的最新数据。
  commit() {
    const latest = new Repo(this.directory)
    let changed = false
    for (const table of tables) {
      const before = indexed(table, this.baseline[table])
      const after = indexed(table, this.data[table])
      const current = indexed(table, latest.data[table])
      for (const key of new Set([...before.keys(), ...after.keys()])) {
        const oldRow = before.get(key)
        const nextRow = after.get(key)
        if (isDeepStrictEqual(oldRow, nextRow)) continue
        const currentRow = current.get(key)
        if (isDeepStrictEqual(currentRow, nextRow)) continue
        if (!isDeepStrictEqual(currentRow, oldRow)) {
          throw new ApiError(409, 'STORAGE_CONFLICT', '同一记录已被其他操作更新，请重新读取后再操作')
        }
        if (nextRow === undefined) current.delete(key)
        else current.set(key, structuredClone(nextRow))
        changed = true
      }
      latest.data[table] = [...current.values()]
    }
    if (changed) latest.save()
    this.baseline = structuredClone(this.data)
  }
  private tx<T>(run: () => T): T {
    const before = structuredClone(this.data)
    try { const result = run(); this.save(); return result }
    catch (error) { this.data = before; throw error }
  }
  private byId(table: string, key: string, id: string): any { return this.data[table].find((r: any) => r[key] === id) }
  private put(table: string, key: string, rec: any) {
    this.tx(() => {
      const i = this.data[table].findIndex((r: any) => r[key] === rec[key])
      if (i >= 0) this.data[table][i] = { ...rec }
      else this.data[table].push({ ...rec })
    })
  }
  private patch(table: string, key: string, id: string, patch: any) {
    const row = this.byId(table, key, id)
    if (row) this.tx(() => Object.assign(row, patch))
  }
  async settle(): Promise<void> { /* 请求快照由 withRepository 在响应返回前统一合并落盘。 */ }
  close() { /* 无后台写入或常驻锁。 */ }
  seedDemoUser(): UserRec {
    return this.findUserByEmail('demo@cuoti.local') ?? this.createUser({ email: 'demo@cuoti.local', display_name: '演示同学', password: 'demo1234', user_id: 'u_demo' })
  }
  findUserByEmail(email: string): UserRec | undefined { return this.data.users.find((u: UserRec) => (u.email ?? '').toLowerCase() === email.toLowerCase()) }
  findUserByEmailInsensitive(email: string): UserRec | undefined { return this.findUserByEmail(email) }

  /* ------------------------------ 学习档案 ------------------------------ */

  ensureDefaultProfile(account: { user_id: string; username?: string; email?: string; display_name?: string }): LearnerProfileRec {
    const existing = this.findDefaultProfile(account.user_id)
    if (existing) return existing
    const now = nowIso()
    const name = (String(account.display_name ?? '').trim() || String(account.username ?? '').trim() || String(account.email ?? '').trim() || '我的学习档案').slice(0, 20)
    const rec: LearnerProfileRec = {
      profile_id: account.user_id,
      account_id: account.user_id,
      owner_id: account.user_id,
      name,
      is_default: true,
      created_at: now,
      updated_at: now,
      archived_at: null,
    }
    this.tx(() => {
      this.data.profiles.push(rec)
      const u = this.findUserById(account.user_id)
      if (u) u.default_profile_id = rec.profile_id
    })
    return rec
  }

  findDefaultProfile(account_id: string): LearnerProfileRec | undefined {
    const list: LearnerProfileRec[] = this.data.profiles
    return (
      list.find((p) => p.account_id === account_id && p.is_default && !p.archived_at) ??
      list.find((p) => p.account_id === account_id && p.profile_id === account_id && !p.archived_at)
    )
  }

  getProfile(profile_id: string): LearnerProfileRec | undefined {
    return (this.data.profiles as LearnerProfileRec[]).find((p) => p.profile_id === profile_id)
  }

  listProfiles(account_id: string, includeArchived = false): LearnerProfileRec[] {
    return (this.data.profiles as LearnerProfileRec[])
      .filter((p) => p.account_id === account_id && (includeArchived || !p.archived_at))
      .sort((a, b) => {
        if (a.is_default !== b.is_default) return a.is_default ? -1 : 1
        if (a.created_at !== b.created_at) return a.created_at < b.created_at ? -1 : 1
        return a.profile_id < b.profile_id ? -1 : a.profile_id > b.profile_id ? 1 : 0
      })
  }

  countActiveProfiles(account_id: string): number {
    return this.listProfiles(account_id, false).length
  }

  insertProfile(rec: LearnerProfileRec) {
    this.tx(() => {
      this.data.profiles.push({ ...rec })
    })
  }

  updateProfile(
    profile_id: string,
    patch: Partial<Pick<LearnerProfileRec, 'name' | 'archived_at' | 'updated_at' | 'is_default'>>,
  ): LearnerProfileRec | undefined {
    const cur = this.getProfile(profile_id)
    if (!cur) return undefined
    this.tx(() => {
      Object.assign(cur, patch)
    })
    return cur
  }

  setDefaultProfileId(account_id: string, profile_id: string) {
    const u = this.findUserById(account_id)
    if (!u) return
    this.tx(() => {
      u.default_profile_id = profile_id
    })
  }
  findUserById(id: string): UserRec | undefined { return this.byId('users', 'user_id', id) }
  createUser(input: { email: string; display_name: string; password: string; user_id?: string }): UserRec {
    const salt = crypto.randomBytes(16).toString('hex')
    const rec: UserRec = { user_id: input.user_id ?? `u_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
      username: input.email.trim(), email: input.email.trim(), display_name: input.display_name.trim() || input.email.split('@')[0],
      password_hash: hashPassword(input.password, salt), password_salt: salt, created_at: nowIso() }
    this.tx(() => this.data.users.push(rec))
    return rec
  }
  countUsers(): number { return this.data.users.length }
  tokenVersion(id: string): number { return Number(this.findUserById(id)?.token_version ?? 0) }
  bumpTokenVersion(id: string): number {
    const next = this.tokenVersion(id) + 1
    if (!this.findUserById(id)) return 0
    this.patch('users', 'user_id', id, { token_version: next, refresh_jti: null }); return next
  }
  setRefreshJti(id: string, hash: string | null) { this.patch('users', 'user_id', id, { refresh_jti: hash }) }
  getRefreshJti(id: string): string | null { return this.findUserById(id)?.refresh_jti ?? null }
  insertImage(rec: ImageRec) { this.put('images', 'image_id', rec) }
  getImage(id: string): ImageRec | undefined { return this.byId('images', 'image_id', id) }
  getImageOwned(id: string, owner: string): ImageRec | undefined { return this.data.images.find((r: ImageRec) => r.image_id === id && r.owner_id === owner) }
  findDuplicate(owner: string, sha: string, phash: string | null, sample: string | null): ImageRec | undefined {
    const rows: ImageRec[] = this.data.images.filter((r: ImageRec) => r.owner_id === owner && (r.sample_id ?? '') === (sample ?? '')).sort((a: ImageRec, b: ImageRec) => b.created_at.localeCompare(a.created_at))
    return rows.find(r => r.sha256 === sha) ?? (phash ? rows.filter(r => r.phash).slice(0, 50).find(r => phashDistance(r.phash!, phash) <= 5) : undefined)
  }
  setImageExamFlag(id: string, owner: string, flag: boolean) { if (this.getImageOwned(id, owner)) this.patch('images', 'image_id', id, { is_exam_question: flag }) }
  upsertTask(task: TaskState) { this.put('tasks', 'task_id', task) }
  upsertTaskProgress(task: TaskState) {
    const row = this.byId('tasks', 'task_id', task.task_id)
    if (row) Object.assign(row, task)
  }
  getTask(id: string): TaskState | undefined { const r = this.byId('tasks', 'task_id', id); return r ? { ...r } : undefined }
  insertRecognition(rec: RecognitionRec) { this.put('recognitions', 'task_id', rec) }
  getRecognition(id: string): RecognitionRec | undefined { return this.byId('recognitions', 'task_id', id) }
  insertConfirmation(sol: ConfirmedSolution) { this.put('confirmations', 'confirm_id', sol) }
  getConfirmation(id: string): ConfirmedSolution | undefined { return this.byId('confirmations', 'confirm_id', id) }
  listConfirmationsByTask(id: string): ConfirmedSolution[] { return this.data.confirmations.filter((r: ConfirmedSolution) => r.task_id === id).sort((a: ConfirmedSolution, b: ConfirmedSolution) => a.version - b.version) }
  insertLocate(rec: LocateRec) { this.put('locates', 'confirm_id', rec) }
  getLocate(id: string): LocateResult | undefined { return this.byId('locates', 'confirm_id', id)?.result }
  insertGrading(rec: GradingRec, stemSnippet: string) {
    const r = rec.result
    const row = {
      task_id: rec.task_id,
      confirm_id: rec.confirm_id,
      owner_id: rec.owner_id,
      overall: r.overall,
      primary_label: r.error_localization.primary_label,
      first_error_step: r.error_localization.first_error_step,
      question_id: r.provenance.question_id,
      method: r.method,
      stem_snippet: stemSnippet,
      source_type: r.provenance.source_type,
      result: r,
      derivation: rec.derivation,
      created_at: rec.created_at,
      source: rec.source ?? 'ocr',
      copied_from: rec.copied_from ?? null,
      sub_id: rec.sub_id ?? null,
      question_type: rec.question_type ?? null,
      knowledge_points: rec.knowledge_points ?? [],
      grading_mode: rec.grading_mode ?? 'steps',
      wrong_steps: Array.isArray(rec.wrong_steps) ? [...rec.wrong_steps] : [],
    }
    this.tx(() => {
      const i = this.data.gradings.findIndex((g: any) => g.task_id === rec.task_id)
      if (i >= 0) this.data.gradings[i] = row
      else this.data.gradings.push(row)
    })
  }

  countGradings(owner_id: string, opts: { labels?: string[]; overall?: string } = {}): number {
    return this.data.gradings
      .filter((r: any) => r.owner_id === owner_id && (r.source ?? 'ocr') !== 'copy')
      .filter((r: any) => (opts.labels?.length ? opts.labels.includes(r.primary_label) : true))
      .filter((r: any) => (opts.overall ? r.overall === opts.overall : true)).length
  }

  private gradingView(r: any): GradingRec {
    return {
      task_id: r.task_id,
      confirm_id: r.confirm_id,
      owner_id: r.owner_id,
      result: r.result,
      derivation: r.derivation,
      created_at: r.created_at,
      knowledge_points: r.knowledge_points ?? [],
      source: r.source ?? 'ocr',
      copied_from: r.copied_from ?? null,
      sub_id: r.sub_id ?? null,
      question_type: r.question_type ?? null,
      grading_mode: r.grading_mode ?? 'steps',
      // 旧数据无此字段时按空数组处理
      wrong_steps: Array.isArray(r.wrong_steps) ? r.wrong_steps : [],
    }
  }

  getGrading(task_id: string): GradingRec | undefined {
    const r = this.byId('gradings', 'task_id', task_id)
    return r ? this.gradingView(r) : undefined
  }

  findGradingByConfirm(confirm_id: string, owner_id: string): GradingRec | undefined {
    const r = this.data.gradings.find((g: any) => g.confirm_id === confirm_id && g.owner_id === owner_id)
    return r ? this.gradingView(r) : undefined
  }

  /** 写入错误步骤标记（仅展示状态，不改 result / 判分字段） */
  setWrongSteps(task_id: string, owner_id: string, wrong_steps: number[]): GradingRec | undefined {
    const row = this.data.gradings.find((g: any) => g.task_id === task_id && g.owner_id === owner_id)
    if (!row) return undefined
    this.tx(() => {
      row.wrong_steps = [...wrong_steps]
    })
    return this.getGrading(task_id)
  }

  listGradings(owner_id: string, opts: { labels?: string[]; overall?: string; limit?: number; offset?: number } = {}): RecordSummary[] {
    const limit = Math.min(10000, opts.limit ?? 50)
    const offset = Math.max(0, opts.offset ?? 0)
    return this.data.gradings
      .filter((r: any) => r.owner_id === owner_id && (r.source ?? 'ocr') !== 'copy')
      .filter((r: any) => (opts.labels?.length ? opts.labels.includes(r.primary_label) : true))
      .filter((r: any) => (opts.overall ? r.overall === opts.overall : true))
      .sort((a: any, b: any) => b.created_at.localeCompare(a.created_at))
      .slice(offset, offset + limit)
      .map((r: any) => ({
        task_id: r.task_id,
        created_at: r.created_at,
        overall: r.overall,
        primary_label: r.primary_label,
        first_error_step: r.first_error_step,
        question_id: r.question_id,
        method: r.method,
        stem_snippet: r.stem_snippet,
        source_type: r.source_type,
      }))
  }

  labelCounts(owner_id: string): { label: string; count: number }[] {
    const map = new Map<string, number>()
    for (const r of this.data.gradings) {
      if (r.owner_id !== owner_id || !r.primary_label || (r.source ?? 'ocr') === 'copy') continue
      map.set(r.primary_label, (map.get(r.primary_label) ?? 0) + 1)
    }
    return [...map.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count)
  }

  overallCounts(owner_id: string): { overall: string; count: number }[] {
    const map = new Map<string, number>()
    for (const r of this.data.gradings) {
      if (r.owner_id !== owner_id || (r.source ?? 'ocr') === 'copy') continue
      map.set(r.overall, (map.get(r.overall) ?? 0) + 1)
    }
    return [...map.entries()].map(([overall, count]) => ({ overall, count }))
  }

  getNote(id: string): NoteRec | undefined { return this.byId('notes', 'grade_task_id', id) }
  upsertNote(id: string, owner: string, note: string) { this.put('notes', 'grade_task_id', { grade_task_id: id, owner_id: owner, note, updated_at: nowIso() }) }
  ensureSchedule(id: string, owner: string, question: string | null, dueAt?: string) {
    if (this.getSchedule(id)) return
    this.put('review_schedules', 'grade_task_id', { grade_task_id: id, owner_id: owner, question_id: question,
      stage: 0, due_at: dueAt ?? new Date(Date.now() + 86400000).toISOString(), last_reviewed_at: null,
      review_count: 0, status: 'pending', created_at: nowIso() })
  }
  getSchedule(id: string): ReviewScheduleRec | undefined { return this.byId('review_schedules', 'grade_task_id', id) }
  listSchedules(owner: string): ReviewScheduleRec[] {
    return this.data.review_schedules.filter((r: ReviewScheduleRec) => r.owner_id === owner)
      .sort((a: ReviewScheduleRec, b: ReviewScheduleRec) => a.due_at.localeCompare(b.due_at))
  }
  listDueSchedules(owner: string, before: string): ReviewScheduleRec[] {
    return this.data.review_schedules.filter((r: ReviewScheduleRec) => r.owner_id === owner && r.due_at <= before && r.status !== 'paused')
      .sort((a: ReviewScheduleRec, b: ReviewScheduleRec) => a.due_at.localeCompare(b.due_at)).slice(0, 200)
  }
  advanceSchedule(id: string, passed: boolean, intervals: number[]) {
    const row = this.getSchedule(id)
    if (!row) return
    const stage = passed ? Math.min(row.stage + 1, intervals.length - 1) : 0
    this.patch('review_schedules', 'grade_task_id', id, { stage, due_at: new Date(Date.now() + intervals[stage] * 86400000).toISOString(), last_reviewed_at: nowIso(), review_count: row.review_count + 1 })
  }
  insertAttempt(rec: ReviewAttemptRec) { this.tx(() => this.data.review_attempts.push({ ...rec })) }
  listAttempts(owner: string, id: string): ReviewAttemptRec[] {
    return this.data.review_attempts.filter((r: ReviewAttemptRec) => r.owner_id === owner && r.grade_task_id === id)
      .sort((a: ReviewAttemptRec, b: ReviewAttemptRec) => b.created_at.localeCompare(a.created_at))
  }
  insertSession(rec: FeynmanSessionRec) { this.tx(() => this.data.feynman_sessions.push({ ...rec })) }
  updateSession(id: string, patch: Partial<FeynmanSessionRec>) { this.patch('feynman_sessions', 'session_id', id, patch) }
  getSession(id: string): FeynmanSessionRec | undefined { return this.byId('feynman_sessions', 'session_id', id) }
  listSessions(owner: string, id?: string): FeynmanSessionRec[] {
    const rows = this.data.feynman_sessions.filter((r: FeynmanSessionRec) => r.owner_id === owner && (!id || r.grade_task_id === id))
      .sort((a: FeynmanSessionRec, b: FeynmanSessionRec) => b.created_at.localeCompare(a.created_at))
    return id ? rows : rows.slice(0, 100)
  }
  insertRound(rec: FeynmanRoundRec) { this.tx(() => this.data.feynman_rounds.push({ ...rec })) }
  updateRound(id: string, patch: Partial<FeynmanRoundRec>) { this.patch('feynman_rounds', 'round_id', id, patch) }
  listRounds(id: string): FeynmanRoundRec[] { return this.data.feynman_rounds.filter((r: FeynmanRoundRec) => r.session_id === id).sort((a: FeynmanRoundRec, b: FeynmanRoundRec) => a.idx - b.idx) }
  insertAsrUtterance(rec: AsrUtteranceRec) { this.tx(() => this.data.asr_utterances.push({ ...rec })) }
  getAsrUtterance(id: string): AsrUtteranceRec | undefined { return this.byId('asr_utterances', 'utterance_id', id) }
  listAsrUtterances(owner: string, opts: { limit?: number } = {}): AsrUtteranceRec[] {
    const limit = Math.min(1000, Math.max(1, opts.limit ?? 100))
    return this.data.asr_utterances.filter((r: AsrUtteranceRec) => r.owner_id === owner)
      .sort((a: AsrUtteranceRec, b: AsrUtteranceRec) => b.created_at.localeCompare(a.created_at)).slice(0, limit)
  }
  upsertState(rec: ReviewStateRec) {
    this.tx(() => {
      const row = this.data.review_states.find((r: ReviewStateRec) => r.owner_id === rec.owner_id && r.scope === rec.scope && r.target_id === rec.target_id)
      if (row) Object.assign(row, rec)
      else this.data.review_states.push({ ...rec })
    })
  }
  getState(owner: string, scope: string, id: string): ReviewStateRec | undefined { return this.data.review_states.find((r: ReviewStateRec) => r.owner_id === owner && r.scope === scope && r.target_id === id) }
  listStates(owner: string): ReviewStateRec[] { return this.data.review_states.filter((r: ReviewStateRec) => r.owner_id === owner) }
  insertPdf(rec: PdfRecordRec) { this.put('pdf_records', 'pdf_id', rec) }
  getPdf(id: string, owner: string): PdfRecordRec | undefined { return this.data.pdf_records.find((r: PdfRecordRec) => r.pdf_id === id && r.owner_id === owner) }
  findPdfByHash(owner: string, hash: string): PdfRecordRec | undefined {
    return this.data.pdf_records.filter((r: PdfRecordRec) => r.owner_id === owner && r.content_hash === hash
      && (r.status === 'ok' || r.status === 'html_only'))
      .sort((a: PdfRecordRec, b: PdfRecordRec) => b.generated_at.localeCompare(a.generated_at))[0]
  }
  listPdfs(owner: string): PdfRecordRec[] { return this.data.pdf_records.filter((r: PdfRecordRec) => r.owner_id === owner).sort((a: PdfRecordRec, b: PdfRecordRec) => b.generated_at.localeCompare(a.generated_at)).slice(0, 50) }
  insertBatch(rec: BatchRec) { this.tx(() => this.data.batches.push({ ...rec })) }
  updateBatch(id: string, patch: { status?: string; payload?: any; page_count?: number }) { this.patch('batches', 'batch_id', id, patch) }
  getBatch(id: string, owner: string): BatchRec | undefined { return this.data.batches.find((r: BatchRec) => r.batch_id === id && (!owner || r.owner_id === owner)) }
  insertCandidate(rec: BatchCandidateRec) { this.tx(() => this.data.batch_candidates.push({ ...rec })) }
  listCandidates(id: string): BatchCandidateRec[] { return this.data.batch_candidates.filter((r: BatchCandidateRec) => r.batch_id === id).sort((a: BatchCandidateRec, b: BatchCandidateRec) => a.page_idx - b.page_idx || a.created_at.localeCompare(b.created_at)) }
  updateCandidate(id: string, patch: Partial<BatchCandidateRec>) {
    const row = this.byId('batch_candidates', 'cand_id', id)
    if (row) this.patch('batch_candidates', 'cand_id', id, { state: patch.state ?? row.state, question_id: patch.question_id ?? row.question_id })
  }
  insertCopyAttempt(rec: CopyAttemptRec) {
    this.tx(() => {
      const i = this.data.copy_attempts.findIndex((r: CopyAttemptRec) => r.copy_id === rec.copy_id)
      if (i >= 0) this.data.copy_attempts[i] = { ...rec }
      else this.data.copy_attempts.push({ ...rec })
    })
  }
  getCopyAttempt(id: string): CopyAttemptRec | undefined { return this.byId('copy_attempts', 'copy_id', id) }
  listCopyAttempts(owner: string, gradeTaskId: string): CopyAttemptRec[] {
    return this.data.copy_attempts.filter((r: CopyAttemptRec) => r.owner_id === owner && r.grade_task_id === gradeTaskId)
      .sort((a: CopyAttemptRec, b: CopyAttemptRec) => b.created_at.localeCompare(a.created_at))
  }
  insertProbe(rec: FeynmanProbeRec) { this.tx(() => this.data.feynman_probes.push({ ...rec })) }
  listProbes(owner: string, gradeTaskId: string): FeynmanProbeRec[] {
    return this.data.feynman_probes.filter((r: FeynmanProbeRec) => r.owner_id === owner && r.grade_task_id === gradeTaskId)
      .sort((a: FeynmanProbeRec, b: FeynmanProbeRec) => a.created_at.localeCompare(b.created_at))
  }
  hasProbes(owner: string, gradeTaskId: string): boolean {
    return this.data.feynman_probes.some((r: FeynmanProbeRec) => r.owner_id === owner && r.grade_task_id === gradeTaskId)
  }

  /* ===================== 主库 V0.7+ 新增存储方法 ===================== */

  /** 题级标准解：同一 question_id 的解答只存一份，复做/再次上传都复用它 */
  upsertQuestionSolution(rec: QuestionSolutionRec) {
    this.tx(() => {
      const list = this.data.question_solutions as QuestionSolutionRec[]
      const i = list.findIndex((r) => r.question_id === rec.question_id)
      if (i >= 0) list[i] = { ...rec }
      else list.push({ ...rec })
    })
  }
  getQuestionSolution(questionId: string): QuestionSolutionRec | undefined {
    return this.byId('question_solutions', 'question_id', questionId)
  }

  insertUserQuestion(rec: UserQuestionRec) {
    this.tx(() => {
      const i = this.data.user_questions.findIndex((r: UserQuestionRec) => r.uq_id === rec.uq_id)
      if (i >= 0) this.data.user_questions[i] = { ...rec }
      else this.data.user_questions.push({ ...rec })
    })
  }
  findUserQuestionByStemHash(stem_hash: string): UserQuestionRec | undefined {
    return this.data.user_questions.find((r: UserQuestionRec) => r.stem_hash === stem_hash)
  }
  listUserQuestions(): UserQuestionRec[] {
    return this.data.user_questions.slice()
  }
  bumpUserQuestionHit(uq_id: string) {
    const cur = this.data.user_questions.find((r: UserQuestionRec) => r.uq_id === uq_id)
    if (!cur) return
    this.tx(() => { cur.hit_count = Number(cur.hit_count ?? 0) + 1 })
  }

  /* ---------------- T2：题目级探针池 ---------------- */
  insertPoolProbe(rec: FeynmanProbePoolRec) {
    this.tx(() => this.data.feynman_probe_pool.push({ ...rec }))
  }
  listPoolProbes(owner_id: string, stem_hash: string): FeynmanProbePoolRec[] {
    return (this.data.feynman_probe_pool as FeynmanProbePoolRec[])
      .filter((r) => r.owner_id === owner_id && r.stem_hash === stem_hash)
      .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.pool_id.localeCompare(b.pool_id))
  }
  listPoolProbesByTask(owner_id: string, recognition_task_id: string): FeynmanProbePoolRec[] {
    return (this.data.feynman_probe_pool as FeynmanProbePoolRec[])
      .filter((r) => r.owner_id === owner_id && r.recognition_task_id === recognition_task_id)
      .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.pool_id.localeCompare(b.pool_id))
  }
  hasPoolProbes(owner_id: string, stem_hash: string): boolean {
    return (this.data.feynman_probe_pool as FeynmanProbePoolRec[]).some((r) => r.owner_id === owner_id && r.stem_hash === stem_hash)
  }

  /* ---------------- T3/T4：类似题推荐缓存 ---------------- */
  getSimilarRec(grade_task_id: string): SimilarRecommendationRec | undefined {
    return (this.data.similar_recommendations as SimilarRecommendationRec[]).find((r) => r.grade_task_id === grade_task_id)
  }
  upsertSimilarRec(rec: SimilarRecommendationRec) {
    this.tx(() => {
      const list = this.data.similar_recommendations as SimilarRecommendationRec[]
      const i = list.findIndex((r) => r.grade_task_id === rec.grade_task_id)
      if (i >= 0) list[i] = { ...rec }
      else list.push({ ...rec })
    })
  }

  /* ======================= 选择题/填空题：直接答案解析 ======================= */
  insertDirectAnswer(rec: DirectAnswerRec) {
    this.tx(() => {
      const i = this.data.direct_answers.findIndex((r: DirectAnswerRec) => r.task_id === rec.task_id && r.sub_id === rec.sub_id)
      if (i >= 0) this.data.direct_answers[i] = { ...rec }
      else this.data.direct_answers.push({ ...rec })
    })
  }
  getDirectAnswer(task_id: string, sub_id: string): DirectAnswerRec | undefined {
    return this.data.direct_answers.find((r: DirectAnswerRec) => r.task_id === task_id && r.sub_id === sub_id)
  }
}

const activeRepository = new AsyncLocalStorage<Repo>()
export async function withRepository<T>(directory: string, run: () => Promise<T>): Promise<T> {
  const request = currentRequest()
  request.request.signal.throwIfAborted()
  // 每个请求独占工作快照，避免模型等待期间另一请求 reload 覆盖内存。
  const store = await runtime.withStoreWriteLock(directory, async () => {
    request.request.signal.throwIfAborted()
    return new Repo(directory, true)
  })
  try {
    const result = await activeRepository.run(store, run)
    request.request.signal.throwIfAborted()
    await runtime.withStoreWriteLock(directory, async () => {
      request.request.signal.throwIfAborted()
      store.commit()
    })
    return result
  } finally { store.close() }
}
export function closeRepositories() {
  utilityRepository?.close()
  utilityRepository = undefined
}
// 独立数据工具保留原显式 DATA_DIR；宿主请求不得回退到工具目录。
let utilityRepository: Repo | undefined
function selectedRepository(): Repo {
  const active = activeRepository.getStore()
  if (active) return active
  if (lessonRequests.getStore() || process.env.RDFZ_APPLICATION_TOKEN) {
    throw new ApiError(403, 'DATA_SCOPE_REQUIRED', '数据操作缺少有效作用域')
  }
  if (!process.env.DATA_DIR) throw new Error('独立数据工具必须显式设置 DATA_DIR')
  return utilityRepository ??= new Repo(path.resolve(APP_ROOT, process.env.DATA_DIR))
}
export const repo: Repo = new Proxy(Object.create(Repo.prototype), {
  get(_target, property) {
    const selected = selectedRepository()
    const value = Reflect.get(selected, property)
    return typeof value === 'function' ? value.bind(selected) : value
  },
})
export function nowIso(): string { return new Date().toISOString() }
export function hashPassword(password: string, salt: string): string { return crypto.scryptSync(password, salt, 32).toString('hex') }
export function phashDistance(a: string, b: string): number {
  try { return (BigInt(`0x${a}`) ^ BigInt(`0x${b}`)).toString(2).replace(/0/g, '').length }
  catch { return 64 }
}
