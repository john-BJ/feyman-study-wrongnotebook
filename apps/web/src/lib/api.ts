import type { BankFacets, ConfirmedSolution, ConfirmedStep, EditLog, GradeResult, LocateResult, Meta, Question, RecognizeResult, RedoContext, SubjectGraph, TaskState } from './types'
import { identitySignal, identityVersion, invalidateIdentity, lessonUrl, requestPlatformLogin, subscribeIdentity } from './identity'
import { withInstanceRetry } from './transient'

export { withInstanceRetry }

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public hint?: string) { super(message) }
}
export interface PublicUser { user_id: string; email?: string; username?: string; display_name: string }
/** V0.9.5：账号下的学习档案（默认档案 owner_id === account_id） */
export interface Profile {
  profile_id: string
  account_id: string
  owner_id: string
  name: string
  is_default: boolean
  created_at: string
  updated_at: string
  archived_at: string | null
}
export interface ProfilesView {
  items: Profile[]
  default_profile_id: string
  active_limit: number
}
export interface AccountCheck {
  account: string
  status: 'available' | 'exists'
  exists: boolean
  occupied: boolean
  first_login: boolean
  display_name?: string
  hint: string
}
export interface AuthSession { access_token: string; user: PublicUser }
export type ApiScope = 'chat' | 'ocr' | 'asr' | 'usage:read'
export interface ApiKeySummary {
  key_id: string; name: string; prefix: string; scopes: ApiScope[]; models: string[] | null
  rpm: number; tpm: number; daily_tokens: number
  expires_at: string | null; revoked_at: string | null; created_at: string; last_used_at: string | null
}
export interface ApiKeyCreated { key: ApiKeySummary; secret: string }

const AUTH_TOKEN_KEY = 'cuoti_auth_token'
const PROFILE_KEY = 'cuoti.profile'
/** 当前学习档案 id：由 App 在档案列表确定后设置；request / 上传 XHR / PDF 下载统一附带 X-Profile-Id */
let activeProfileId = (() => { try { return localStorage.getItem(PROFILE_KEY) ?? '' } catch { return '' } })()
export function getActiveProfileId(): string { return activeProfileId }
export function setActiveProfile(id: string | null | undefined): void {
  activeProfileId = String(id ?? '').trim()
  try {
    if (activeProfileId) localStorage.setItem(PROFILE_KEY, activeProfileId)
    else localStorage.removeItem(PROFILE_KEY)
  } catch { /* 隐私模式忽略 */ }
}
function profileHeader(): Record<string, string> {
  return activeProfileId ? { 'x-profile-id': activeProfileId } : {}
}
export function getAuthToken(): string {
  try { return localStorage.getItem(AUTH_TOKEN_KEY) ?? '' } catch { return '' }
}
export function setAuthToken(token: string): void {
  try { localStorage.setItem(AUTH_TOKEN_KEY, token) } catch { /* 隐私模式等场景忽略 */ }
}
export function clearAuthToken(): void {
  try { localStorage.removeItem(AUTH_TOKEN_KEY) } catch { /* ignore */ }
}
function authHeader(): Record<string, string> {
  const token = getAuthToken()
  return token ? { authorization: `Bearer ${token}` } : {}
}
const terminalTasks = new Map<string, TaskState>()
subscribeIdentity(() => terminalTasks.clear())
async function parseError(response: Response): Promise<ApiError> {
  let code = 'HTTP_ERROR', message = `请求失败（${response.status}）`, hint: string | undefined
  try {
    const data = await response.json()
    code = data?.error?.code ?? code; message = data?.error?.message ?? message; hint = data?.error?.hint ?? undefined
  } catch { /* 非 JSON 响应 */ }
  return new ApiError(response.status, code, message, hint)
}
export async function restoreSession(): Promise<PublicUser | null> {
  const epoch = identityVersion()
  try {
    const response = await fetch(lessonUrl('api/auth/me'), {
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { ...authHeader(), ...profileHeader() },
      signal: identitySignal(),
    })
    if (!response.ok) return null
    const data = await response.json()
    const user = epoch === identityVersion() ? data.user ?? null : null
    if (!user) clearAuthToken()
    return user
  } catch { return null }
}
export async function logout(): Promise<void> {
  const token = getAuthToken()
  if (token) {
    try {
      await fetch(lessonUrl('api/auth/logout'), { method: 'POST', credentials: 'same-origin', headers: { ...authHeader(), ...profileHeader() } })
    } catch { /* 网络失败也清理本地令牌 */ }
    clearAuthToken()
    setActiveProfile(null)
    invalidateIdentity()
    return
  }
  // 宿主身份由平台切换与退出
  setActiveProfile(null)
  invalidateIdentity()
  requestPlatformLogin()
}
export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const epoch = identityVersion()
  const signal = identitySignal()
  const headers = new Headers(init.headers)
  for (const [name, value] of Object.entries({ ...authHeader(), ...profileHeader() })) if (!headers.has(name)) headers.set(name, value)
  if (init.body && !(init.body instanceof FormData)) headers.set('content-type', 'application/json')
  const response = await fetch(lessonUrl(`api${path}`), { ...init, headers, credentials: 'same-origin', cache: 'no-store', signal })
  signal.throwIfAborted()
  if (epoch !== identityVersion()) throw new ApiError(409, 'IDENTITY_CHANGED', '身份已变化，请重新操作')
  if (!response.ok) throw await parseError(response)
  if (response.status === 204) return undefined as T
  const data = await response.json()
  signal.throwIfAborted()
  if (epoch !== identityVersion()) throw new ApiError(409, 'IDENTITY_CHANGED', '身份已变化，请重新操作')
  return data as T
}
async function completeTask(path: string, body: unknown): Promise<{ task_id: string }> {
  const result = await request<{ task_id: string; task?: TaskState }>(path, { method: 'POST', body: JSON.stringify(body) })
  if (result.task) terminalTasks.set(result.task_id, result.task)
  return { task_id: result.task_id }
}
export const api = {
  meta: () => request<Meta>('/meta'),
  checkAccount: (account: string) => request<AccountCheck>('/auth/account/check', { method: 'POST', body: JSON.stringify({ account }) }),
  firstLogin: (payload: { account: string; password: string; display_name?: string }) =>
    request<AuthSession>('/auth/first-login', { method: 'POST', body: JSON.stringify(payload) }),
  login: (payload: { account: string; password: string }) =>
    request<AuthSession>('/auth/login', { method: 'POST', body: JSON.stringify(payload) }),
  listApiKeys: () => request<{ keys: ApiKeySummary[] }>('/keys'),
  createApiKey: (payload: { name: string; scopes?: ApiScope[]; models?: string[] | null; expires_in_days?: number; rpm?: number; tpm?: number; daily_tokens?: number }) =>
    request<ApiKeyCreated>('/keys', { method: 'POST', body: JSON.stringify(payload) }),
  revokeApiKey: (keyId: string) =>
    request<{ ok: boolean }>(`/keys/${encodeURIComponent(keyId)}`, { method: 'DELETE' }),
  upload(file: Blob, filename: string, opts: { sampleId?: string | null; phash: string; isExam: boolean; cropped?: boolean }, onProgress?: (pct: number) => void): Promise<any> {
    const epoch = identityVersion(), signal = identitySignal()
    return new Promise((resolve, reject) => {
      const form = new FormData()
      if (opts.sampleId) form.append('sample_id', opts.sampleId)
      form.append('phash', opts.phash)
      form.append('is_exam_question', String(opts.isExam))
      // 客户端已框选/旋转：服务端据此留痕（不做二次裁切）
      if (opts.cropped) form.append('cropped', 'true')
      form.append('file', file, filename)
      const xhr = new XMLHttpRequest()
      xhr.open('POST', lessonUrl('api/uploads' + (opts.sampleId ? `?sample_id=${encodeURIComponent(opts.sampleId)}` : '')))
      const token = getAuthToken()
      if (token) xhr.setRequestHeader('authorization', `Bearer ${token}`)
      if (activeProfileId) xhr.setRequestHeader('x-profile-id', activeProfileId)
      const abort = () => xhr.abort()
      const cleanup = () => signal.removeEventListener('abort', abort)
      xhr.upload.onprogress = event => {
        if (epoch === identityVersion() && event.lengthComputable) onProgress?.(Math.round(event.loaded / event.total * 100))
      }
      xhr.onload = () => {
        cleanup()
        if (epoch !== identityVersion()) { reject(new ApiError(409, 'IDENTITY_CHANGED', '身份已变化')); return }
        let data: any
        try { data = JSON.parse(xhr.responseText) }
        catch { reject(new ApiError(500, 'BAD_JSON', '上传响应解析失败')); return }
        if (xhr.status >= 200 && xhr.status < 300) resolve(data)
        else reject(new ApiError(xhr.status, data?.error?.code ?? 'UPLOAD_FAILED', data?.error?.message ?? '上传失败'))
      }
      xhr.onerror = () => { cleanup(); reject(new ApiError(0, 'NETWORK', '网络异常，上传中断')) }
      xhr.onabort = () => { cleanup(); reject(new ApiError(409, 'IDENTITY_CHANGED', '上传已取消')) }
      signal.addEventListener('abort', abort, { once: true })
      if (signal.aborted) { cleanup(); reject(new ApiError(409, 'IDENTITY_CHANGED', '身份已变化')); return }
      xhr.send(form)
    })
  },
  /** V0.9.8：region 为题目范围确认的归一化框选区域（0–1）；不传 = 整图识别 */
  recognize: (image_id: string, is_exam_question: boolean, region?: { x: number; y: number; w: number; h: number }) =>
    completeTask('/recognize', region ? { image_id, is_exam_question, region } : { image_id, is_exam_question }),
  task: (task_id: string) => request<TaskState>(`/tasks/${encodeURIComponent(task_id)}`),
  recognition: (task_id: string) => request<RecognizeResult>(`/recognitions/${encodeURIComponent(task_id)}`),
  /** 识别期预取状态：官方题源查到没、模型解答好没好 */
  prefetch: (task_id: string) =>
    request<{ task_id: string; prefetch: import('./types').PrefetchSnapshot | null }>(
      `/answers/${encodeURIComponent(task_id)}/prefetch`,
    ),
  /** T1：识别期知识标签状态（后台打标） */
  knowledgeTags: (task_id: string) =>
    request<import('./types').KnowledgeTagResult & { task_id: string }>(`/recognitions/${encodeURIComponent(task_id)}/knowledge-tags`),
  /** T3/T4：类似题推荐（bank-only 或含联网补充） */
  similar: (task_id: string, limit?: number) =>
    request<import('./types').SimilarResult>(`/gradings/${encodeURIComponent(task_id)}/similar${limit ? `?limit=${limit}` : ''}`),
  refreshSimilar: (task_id: string) =>
    request<import('./types').SimilarResult>(`/gradings/${encodeURIComponent(task_id)}/similar/refresh`, { method: 'POST', body: JSON.stringify({}) }),
  confirm: (payload: {
    task_id: string
    steps: ConfirmedStep[]
    student_note: string
    edits: EditLog[]
    resolved_conflicts: number[]
    /** B2：确认页修正后的题干 */
    stem?: string
    /** A1：复做时指向的原批改 task_id */
    redo_of?: string
    /** 多题子题 id */
    sub_id?: string
    /** T1：确认时定稿的知识标签 */
    knowledge_points?: string[]
  }) => request<ConfirmedSolution>('/solutions/confirm', { method: 'POST', body: JSON.stringify(payload) }),
  locate: (confirm_id: string) => request<LocateResult>('/locate', { method: 'POST', body: JSON.stringify({ confirm_id }) }),
  /** 双路检索未达成一致时，学生从候选中确认原题 */
  locateChoice: (confirm_id: string, source: string, question_id: string) =>
    request<LocateResult>('/locate/choice', {
      method: 'POST',
      body: JSON.stringify({ confirm_id, source, question_id }),
    }),

  /** 学习档案 */
  profilesList: (includeArchived = false) =>
    request<ProfilesView>(`/profiles${includeArchived ? '?include_archived=1' : ''}`),
  createProfile: (name: string) =>
    request<{ profile: Profile }>('/profiles', { method: 'POST', body: JSON.stringify({ name }) }),
  updateProfile: (profile_id: string, patch: { name?: string; archived?: boolean }) =>
    request<{ profile: Profile }>(`/profiles/${encodeURIComponent(profile_id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  archiveProfile: (profile_id: string) =>
    request<{ ok: boolean; profile: Profile }>(`/profiles/${encodeURIComponent(profile_id)}`, {
      method: 'DELETE',
    }),
  restoreProfile: (profile_id: string) =>
    request<{ profile: Profile }>(`/profiles/${encodeURIComponent(profile_id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ archived: false }),
    }),

  grade: (confirm_id: string) => completeTask('/grade', { confirm_id }),
  grading: (task_id: string) => request<GradeResult>(`/gradings/${encodeURIComponent(task_id)}`),
  /** 选择题/填空题：直接答案 + 解析（不返回步骤/骨架/推导） */
  directAnswer: (task_id: string, sub_id: string, force = false) =>
    request<import('./types').DirectAnswerResult>('/direct-answers', {
      method: 'POST',
      body: JSON.stringify({ task_id, sub_id, force }),
    }),
  derivation: (task_id: string) => request<{ derivation: { text: string; latex: string | null }[]; note: string }>(`/gradings/${encodeURIComponent(task_id)}/derivation`),
  saveNote: (task_id: string, note: string) => request<{ ok: boolean }>(`/gradings/${encodeURIComponent(task_id)}/note`, { method: 'PATCH', body: JSON.stringify({ note }) }),
  /** 错误步骤标记（AI 步骤 1…N）：只改展示状态，不影响判分 */
  setWrongSteps: (task_id: string, wrong_steps: number[]) =>
    request<{ ok: boolean; task_id: string; wrong_steps: number[]; total_steps: number }>(
      `/gradings/${encodeURIComponent(task_id)}/wrong-steps`,
      { method: 'PATCH', body: JSON.stringify({ wrong_steps }) },
    ),
  graph: (subject: 'math' | 'physics') => request<SubjectGraph>(`/bank/graph?subject=${subject}`),
  questions: (
    params: {
      topic?: string
      grade?: string
      book?: string
      difficulty?: number[]
      kp?: string[]
      limit?: number
      offset?: number
    } = {},
  ) => {
    const qs = new URLSearchParams()
    if (params.topic) qs.set('topic', params.topic)
    if (params.grade) qs.set('grade', params.grade)
    if (params.book) qs.set('book', params.book)
    if (params.difficulty?.length) qs.set('difficulty', params.difficulty.join(','))
    for (const k of params.kp ?? []) qs.append('kp', k)
    if (params.limit) qs.set('limit', String(params.limit))
    if (params.offset) qs.set('offset', String(params.offset))
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    return request<{
      total: number
      offset: number
      limit: number
      items: Question[]
      topics?: Record<string, number>
      facets?: BankFacets
      bank?: { ok: boolean; count: number; loaded_at: string | null }
    }>(`/bank/questions${suffix}`)
  },
  records: (params: { labels?: string[]; overall?: string } = {}) => {
    const query = new URLSearchParams()
    if (params.labels?.length) query.set('labels', params.labels.join(','))
    if (params.overall) query.set('overall', params.overall)
    return request<RecordsResponse>(`/records?${query}`)
  },
  record: (task_id: string) => request<GradeResult & { created_at: string }>(`/records/${encodeURIComponent(task_id)}`),
  /** V0.9.9 复做引导上下文：原题照片/题干/知识点/上次错步（只读，不含标准解） */
  redoContext: (gradeTaskId: string) =>
    request<RedoContext>(`/gradings/${encodeURIComponent(gradeTaskId)}/redo-context`),
  modelsHealth: () => request<ModelsHealth>('/models/health'),
  ledger: (params: { labels?: string[]; state?: string; days?: number; limit?: number; offset?: number } = {}) => {
    const query = new URLSearchParams()
    if (params.labels?.length) query.set('labels', params.labels.join(','))
    if (params.state) query.set('state', params.state)
    if (params.days) query.set('days', String(params.days))
    if (params.limit) query.set('limit', String(params.limit))
    if (params.offset) query.set('offset', String(params.offset))
    return request<any>(`/ledger?${query}`)
  },
  ledgerDetail: (id: string) => request<any>(`/ledger/${encodeURIComponent(id)}`),
  reviewToday: () => request<any>('/review/today'),
  reviewDetail: (id: string) => request<any>(`/review/${encodeURIComponent(id)}`),
  reviewSubmit: (id: string, confirm_id: string) => request<any>(`/review/${encodeURIComponent(id)}/submit`, { method: 'POST', body: JSON.stringify({ confirm_id }) }),
  feynmanStart: (grade_task_id: string) => request<any>('/feynman/start', { method: 'POST', body: JSON.stringify({ grade_task_id }) }),
  feynmanGet: (id: string) => request<any>(`/feynman/${encodeURIComponent(id)}`),
  feynmanByGrade: (id: string) => request<any>(`/feynman/by-grade/${encodeURIComponent(id)}`),
  feynmanAnswer: (id: string, answer: string, input_mode: 'text' | 'voice' = 'text', image_id: string | null = null) =>
    request<any>(`/feynman/${encodeURIComponent(id)}/answer`, { method: 'POST', body: JSON.stringify({ answer, input_mode, image_id }) }),
  asr: async (file: Blob, filename = 'answer.webm') => {
    const form = new FormData()
    form.append('file', file, filename)
    return request<{ text: string; meta: any; utterance_id?: string }>('/asr', { method: 'POST', body: form })
  },
  signImage: async (id: string) => {
    const result = await request<{ url: string; expires_in: number }>(`/images/${encodeURIComponent(id)}/sign`)
    return { ...result, url: lessonUrl(result.url) }
  },
  /** 复制错题：题干与标准解由服务端带出，只需补新步骤 */
  copyRecord: (taskId: string) =>
    request<{
      copy_id: string
      grade_task_id: string
      stem: string
      knowledge_points: string[]
      source: any
      method: string
      node_count: number
      notice: string
    }>(`/records/${encodeURIComponent(taskId)}/copy`, { method: 'POST' }),
  copySubmit: (copyId: string, steps: { text: string; latex: string | null }[], student_note = '') =>
    request<{ copy_id: string; grade_task_id: string; task_id: string; grading: any; copy_count: number }>(
      `/copies/${encodeURIComponent(copyId)}/submit`,
      { method: 'POST', body: JSON.stringify({ steps, student_note }) },
    ),
  exportData: () => request<any>('/export'),
  exportAll: () => request<any>('/export?all=1'),

  /* ------------------------------- PDF 归档 ------------------------------- */

  pdfCapability: () => request<{ format: 'pdf' | 'html' }>('/pdf-capability'),
  pdfSingle: (gradeTaskId: string) =>
    request<PdfRecordView>('/pdf/single', { method: 'POST', body: JSON.stringify({ grade_task_id: gradeTaskId }) }),

  pdfBundle: (payload: { grade_task_ids?: string[]; labels?: string[]; days?: number; limit?: number }) =>
    request<PdfRecordView>('/pdf/bundle', { method: 'POST', body: JSON.stringify(payload) }),

  pdfMeta: (pdfId: string) => request<PdfRecordView>(`/pdf/${encodeURIComponent(pdfId)}/meta`),

  pdfRetry: (pdfId: string) =>
    request<PdfRecordView>(`/pdf/${encodeURIComponent(pdfId)}/retry`, { method: 'POST', body: '{}' }),

  /**
   * 取回归档文件原始内容（PDF 或可打印 HTML 的 blob）。
   * 本仓库的身份由宿主以同源 Cookie / 请求上下文提供，`<a href>` 直接跳转不会带上必要的同源凭证，
   * 且无法复用身份变化（切账号）的中断逻辑，所以统一走 fetch + blob。
   */
  async pdfBlob(pdfId: string): Promise<Blob> {
    const epoch = identityVersion()
    const signal = identitySignal()
    const response = await fetch(lessonUrl(`api/pdf/${encodeURIComponent(pdfId)}`), {
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { ...authHeader(), ...profileHeader() },
      signal,
    })
    signal.throwIfAborted()
    if (epoch !== identityVersion()) throw new ApiError(409, 'IDENTITY_CHANGED', '身份已变化，请重新操作')
    if (!response.ok) throw await parseError(response)
    return response.blob()
  },

  /** 下载归档文件到本地文件 */
  async pdfDownload(pdfId: string, filename: string): Promise<void> {
    const blob = await api.pdfBlob(pdfId)
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    anchor.click()
    setTimeout(() => URL.revokeObjectURL(url), 4000)
  },
}

export interface PdfRecordView {
  pdf_id: string
  status: 'ok' | 'html_only' | 'rendering' | 'failed' | 'deleted'
  kind: 'single' | 'bundle'
  scope_count: number
  pages: number | null
  bytes: number | null
  generated_at: string
  degraded: boolean
  error: string | null
  url?: string
}
export interface RecordItem {
  task_id: string; created_at: string; overall: 'correct' | 'partial' | 'wrong' | 'unjudged'; primary_label: string | null
  first_error_step: number | null; question_id: string | null; method: string; stem_snippet: string; source_type: string
}
export interface RecordsResponse {
  items: RecordItem[]; total: number; label_stats: { label: string; count: number }[]
  overall_stats: { overall: string; count: number }[]; filters: { labels: string[]; overall: string | null; limit: number }
}
export interface ModelsHealth {
  mode: 'mock' | 'live'; live_ready: boolean; checked_at: string
  providers: { role: string; label: string; model: string; configured: boolean; status: 'ok' | 'unconfigured' | 'failed' | 'mock' | 'unverified' | 'unauthenticated'; latency_ms?: number; error?: string }[]
}
/** 新任务在提交请求返回前已完成；保留旧调用方使用的接口，并兼容读取历史任务。 */
export async function pollTask(task_id: string, onTick: (task: TaskState) => void, intervalMs = 550): Promise<TaskState> {
  const epoch = identityVersion(), started = Date.now()
  for (;;) {
    identitySignal().throwIfAborted()
    if (epoch !== identityVersion()) throw new ApiError(409, 'IDENTITY_CHANGED', '身份已变化')
    // V0.9.8：多实例错位时偶发 404，短暂重试（同扣子库 V0.9.6）
    const task = terminalTasks.get(task_id) ?? await withInstanceRetry(() => api.task(task_id), { tries: 8, gapMs: 600 })
    onTick(task)
    if (task.status === 'succeeded' || task.status === 'failed') { terminalTasks.delete(task_id); return task }
    if (Date.now() - started > 180000) throw new ApiError(504, 'POLL_TIMEOUT', '历史任务未完成，请重新发起处理')
    await new Promise(resolve => setTimeout(resolve, intervalMs))
  }
}
export const assetUrl = (u: string) => lessonUrl(u.replace(/^\/+/, ''))
