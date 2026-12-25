import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import { currentDataRoot } from './host'

export const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
export const SERVER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
// 本地/自托管：从仓库根或当前工作目录加载 .env（真实环境变量优先，不覆盖）。
for (const file of [path.join(APP_ROOT, '.env'), path.join(process.cwd(), '.env')]) {
  if (fs.existsSync(file)) {
    dotenv.config({ path: file, override: false })
    break
  }
}
function envStr(name: string, fallback = ''): string {
  return (process.env[name] ?? fallback).trim()
}
function envSec(name: string, fallback: number): number {
  const value = Number(process.env[name])
  return Number.isFinite(value) && value > 0 ? value : fallback
}
export type ReasoningEffort = 'low' | 'high' | 'max'
/** 视觉思考档位解析（V0.9.9）：只认 low/high/max，其余回落默认 low */
export function visionEffort(raw: string | undefined, fallback: ReasoningEffort = 'low'): ReasoningEffort {
  const v = String(raw ?? '').trim().toLowerCase()
  return v === 'low' || v === 'high' || v === 'max' ? v : fallback
}
const isRdfzHosted = Boolean(envStr('RDFZ_APPLICATION_TOKEN'))
/** 兼容旧开关：MODEL_MODE 优先；DIRECT_MODELS=0/1 次之；rdfz.ai 托管环境默认 platform */
function resolveModelMode(): 'auto' | 'direct' | 'platform' {
  const raw = envStr('MODEL_MODE')
  if (raw === 'auto' || raw === 'direct' || raw === 'platform') return raw
  const legacy = envStr('DIRECT_MODELS')
  if (legacy === '0') return 'platform'
  if (legacy === '1') return 'auto'
  return isRdfzHosted ? 'platform' : 'auto'
}
/** 身份模式：显式 AUTH_MODE 优先；rdfz.ai 托管环境默认仅使用平台学生身份 */
function resolveAuthMode(): 'platform' | 'local+platform' {
  const raw = envStr('AUTH_MODE')
  if (raw === 'platform' || raw === 'local+platform') return raw
  return isRdfzHosted ? 'platform' : 'local+platform'
}
/** 归档默认开关：rdfz.ai 托管容器根文件系统与 /data 根目录只读，默认关闭避免 EROFS */
function resolveArchiveMode(): boolean {
  const raw = envStr('ARCHIVE_MODE')
  if (raw) return raw !== '0'
  return !isRdfzHosted
}
/** 归档默认目录：有学校数据根时放学校数据卷下，否则 data/archive */
function defaultArchiveRoot(): string {
  const schoolRoot = envStr('RDFZ_SCHOOL_DATA_ROOT')
  if (schoolRoot) {
    const lessonId = (envStr('RDFZ_LESSON_ID') || 'default').replace(/[^a-zA-Z0-9_-]/g, '_')
    return path.resolve(schoolRoot, 'lesson-archive', lessonId)
  }
  return path.join(APP_ROOT, 'data', 'archive')
}
const modelMode = resolveModelMode()
const authMode = resolveAuthMode()
const archiveMode = resolveArchiveMode()
export const PUBLIC_SAMPLE_DIR = path.resolve('public', 'samples')
// 题库位置：发布包内自带一份（build 时复制到入口目录），源码态用仓库根 assets/bank。
// 这样宿主只复制 build/server/dist 就能加载题库，不再依赖工作目录或外置文件。
const packagedBank = path.join(path.dirname(fileURLToPath(import.meta.url)), 'assets', 'bank', 'questions.json')
const repoBank = path.join(APP_ROOT, 'assets', 'bank', 'questions.json')
const defaultBank = fs.existsSync(packagedBank) ? packagedBank : repoBank
function boundedNumber(v: string | undefined, fallback: number, min: number, max: number, integer = false): number {
  const raw = String(v ?? '').trim()
  const n = Number(raw === '' ? fallback : raw)
  const safe = Number.isFinite(n) ? (integer ? Math.trunc(n) : n) : fallback
  return Math.min(max, Math.max(min, safe))
}
const resolvedDataDir = path.resolve(APP_ROOT, envStr('DATA_DIR', 'data'))
const rawDualIndexFile = envStr('DUAL_INDEX_FILE')
const resolvedDualIndexFile = rawDualIndexFile ? path.resolve(APP_ROOT, rawDualIndexFile) : path.join(resolvedDataDir, 'index', 'dual-retrieval.json')

export const env = {
  isRdfzHosted,
  /** 本地/自托管数据根（向量索引等派生缓存默认落在这里；宿主请求数据用 currentDataRoot()） */
  dataDir: resolvedDataDir,
  llmTimeoutSec: envSec('LLM_TIMEOUT_SEC', 120),
  // 仅 rdfz 专属 `/v1/ocr` 外部 API 使用（网页识别主流程 V0.9.8 起只用 vision 单通道，无 OCR 通道）
  ocrTimeoutSec: envSec('OCR_TIMEOUT_SEC', 150),
  /**
   * 视觉识别（V0.9.9 实拍加固）：
   * - 单次超时默认 60s：实拍整页 low 档实测 9–18s，150s × 嵌套重试会让前端轮询（180s）先超时、任务卡后台数分钟；
   * - 最多 2 次尝试（首次失败后仅由 liveVision 单层重试一次）；
   * - 总预算 120s 硬上限，确保小于前端 pollTask 的 180s，任何超时/空输出/畸形 JSON 都能在页面上表现为可重试失败。
   */
  visionTimeoutSec: envSec('VISION_TIMEOUT_SEC', 60),
  visionMaxAttempts: boundedNumber(envStr('VISION_MAX_ATTEMPTS'), 2, 1, 3, true),
  visionTotalTimeoutSec: envSec('VISION_TOTAL_TIMEOUT_SEC', 120),
  /**
   * 视觉思考档位（V0.9.9）：智谱 GLM-5.3-Flash 始终思考（不支持 disabled），不传 reasoning_effort 时默认 max——
   * 实拍整页图（整页印刷题干 + 多行手写）会把 8000 max_tokens 全耗在 reasoning 上（实测 112–128s、content 为空）。
   * 识别只做按 schema 的逐字转写，默认 low；可用 VISION_REASONING_EFFORT=low|high|max 覆盖。
   */
  visionReasoningEffort: visionEffort(envStr('VISION_REASONING_EFFORT'), 'low'),
  /** 直连模型总开关：等价于 modelMode !== 'platform'（保留给旧代码引用） */
  directModels: modelMode !== 'platform',
  /** 模型模式：auto（有直连走直连，否则/失败回退平台）| direct（只走直连）| platform（只走平台模型） */
  modelMode,
  /** 身份模式：local+platform（本地/自托管默认）| platform（rdfz.ai 托管默认，仅平台学生身份） */
  authMode,
  /** 外部 API Key 管理开关：rdfz.ai 托管模式默认关闭 */
  apiKeysEnabled: authMode !== 'platform' && !isRdfzHosted,
  /** 数据存档 */
  archiveMode,
  archiveRoot: path.resolve(APP_ROOT, envStr('ARCHIVE_ROOT') || defaultArchiveRoot()),
  asrArchive: envStr('ASR_ARCHIVE', '1') !== '0',
  asrKeepDays: Math.max(0, Number(envStr('ASR_ARCHIVE_KEEP_DAYS', '180')) || 0), // 0 = 永久
  /** 外部模型 API 独立入口 */
  apiHost: envStr('API_HOST', '127.0.0.1'),
  apiPort: envSec('API_PORT', 8788),
  /** API Key 哈希 pepper；留空时用 authSecretValue() 兜底 */
  apiKeyPepper: envStr('API_KEY_PEPPER'),
  /** 模型网关策略 */
  gatewayHealthCacheMs: envSec('GATEWAY_HEALTH_CACHE_MS', 60000),
  gatewayMaxRetries: Math.max(0, Number(envStr('GATEWAY_MAX_RETRIES', '1')) || 0),
  gatewayBreakerThreshold: envSec('GATEWAY_BREAKER_THRESHOLD', 5),
  gatewayBreakerCooldownMs: envSec('GATEWAY_BREAKER_COOLDOWN_MS', 30000),
  /** 本地账号令牌签名密钥；留空时使用 <LOCAL_DATA_ROOT>/auth-secret 落盘随机串 */
  authSecret: envStr('AUTH_SECRET') || envStr('JWT_SECRET'),
  siliconflow: {
    baseUrl: envStr('SILICONFLOW_BASE_URL', 'https://api.siliconflow.cn/v1'),
    keyAsr: envStr('SILICONFLOW_KEY_ASR'),
    /** 硅基流动仅可调用 XingChenAGI/XingChenASR-V3.2-Ultra 与 deepseek-ai/DeepSeek-V4.1-Flash；
     *  旧 OCR 变量（SILICONFLOW_KEY_OCR / MODEL_OCR / MODEL_OCR_FALLBACK）已移除：
     *  rdfz 专属 /v1/ocr 外部 API 改走 DeepSeek-V4.1-Flash（兜底智谱 GLM），不再调用 PaddleOCR-VL */
    keyDeepseek: envStr('SILICONFLOW_KEY_DEEPSEEK'),
    modelDeepseek: envStr('MODEL_DEEPSEEK', 'deepseek-ai/DeepSeek-V4.1-Flash'),
    modelFeynman: envStr('MODEL_FEYNMAN', envStr('MODEL_DEEPSEEK', 'deepseek-ai/DeepSeek-V4.1-Flash')),
    modelAsr: envStr('MODEL_ASR', 'XingChenAGI/XingChenASR-V3.2-Ultra'),
  },
  zhipu: {
    baseUrl: envStr('ZHIPU_BASE_URL', 'https://open.bigmodel.cn/api/paas/v4'),
    keyGlm: envStr('ZHIPU_KEY_GLM'),
    modelGlm: envStr('MODEL_GLM', 'glm-5.3-flash'),
  },
  /** 题目识别视觉通道（网页识别唯一通道）：zhipu（GLM，默认）| siliconflow（DeepSeek 多模态） */
  visionProvider: (envStr('VISION_PROVIDER', 'zhipu') === 'siliconflow' ? 'siliconflow' : 'zhipu') as 'zhipu' | 'siliconflow',
  feynmanTemplateVersion: process.env.FEYNMAN_TEMPLATE_VERSION?.trim() || 'feynman-tpl-2.0.0',
  pdfTemplateVersion: 'tpl-1.0.0',
  pdfRenderVersion: 'pdf-render-1.0.0',
  /**
   * PDF 归档渲染配置（与独立站同名同义）。
   * chrome=用本机 Chrome/Edge 出真 PDF；html=只产可打印 HTML（降级）。
   */
  pdfRenderer: (process.env.PDF_RENDERER?.trim() === 'html' ? 'html' : 'chrome') as 'html' | 'chrome',
  /** 显式指定浏览器可执行文件；空则按 Edge/Chrome 常见路径探测 */
  pdfChromePath: process.env.PDF_CHROME_PATH?.trim() || '',
  pdfFontFamily: process.env.PDF_FONT_FAMILY?.trim() || '"Microsoft YaHei","PingFang SC","Noto Sans CJK SC",sans-serif',
  pdfTimeoutSec: Number(process.env.PDF_TIMEOUT_SEC ?? 30) || 30,
  pdfMaxItems: Number(process.env.PDF_MAX_ITEMS ?? 50) || 50,
  pdfQuotaPerHour: Number(process.env.PDF_QUOTA_PER_HOUR ?? 10) || 10,
  pdfIncludeImages: (process.env.PDF_INCLUDE_IMAGES?.trim() ?? '1') !== '0',
  /**
   * 题库数据文件（公共资产，不按学生分作用域）。
   * 默认落在仓库内 `assets/bank/`，随代码一起分发，换机器不再退回 8 道演示题；
   * 部署时可用 BANK_FILE 指向任意绝对路径（备份/导入/作业日志仍写 data/bank/）。
   */
  bankFile: path.resolve(APP_ROOT, process.env.BANK_FILE?.trim() || defaultBank),
  /** 题库后台管理令牌；未配置时 /api/admin/bank/* 返回 503 */
  adminToken: process.env.ADMIN_TOKEN?.trim() || '',
  /** 应用挂载基址：题图 URL 前缀。宿主默认挂在 /v4，可用 BASE_PATH 覆盖 */
  basePath: process.env.BASE_PATH?.trim() || '/v4',
  /** 题库后台接口前缀 */
  adminApiPrefix: process.env.ADMIN_API_PREFIX?.trim() || '/api/admin',
  bankBackupDir: path.resolve(APP_ROOT, process.env.BANK_BACKUP_DIR?.trim() || path.join('data', 'bank', 'backups')),
  bankImportDir: path.resolve(APP_ROOT, process.env.BANK_IMPORT_DIR?.trim() || path.join('data', 'bank', 'inbox')),
  bankJobDir: path.resolve(APP_ROOT, process.env.BANK_JOB_DIR?.trim() || path.join('data', 'bank')),
  bankMaxImportMb: Number(process.env.MAX_IMPORT_MB ?? 50) || 50,
  bankMaxImportCount: Number(process.env.MAX_IMPORT_COUNT ?? 5000) || 5000,
  bankBackupKeep: Number(process.env.BACKUP_KEEP ?? 10) || 10,

  /* ---------------- 题库定位阈值（同步自主库 V0.7+） ---------------- */
  /** 相似度命中的候选间距下限：top1-top2 小于该值视为"疑似命中"，不自动复用标准解 */
  locateMargin: Number(envStr('LOCATE_MARGIN', '0.08')) || 0.08,
  /** 高于该相似度视为强命中（同模板换数字的误命中主要出现在中段区间） */
  locateHighScore: Number(envStr('LOCATE_HIGH_SCORE', '0.85')) || 0.85,

  /* ---------------- 双路检索互校（题库指纹 + 向量召回；托管默认关闭） ---------------- */
  dual: {
    mode: (envStr('DUAL_RETRIEVAL', 'auto') || 'auto') as 'auto' | 'off',
    /**
     * rdfz 托管/平台模型模式：默认不发起任何出网嵌入请求，vector_state='disabled'。
     * V0.9.11：可用 DUAL_HOSTED_ENABLED=1 显式打开（需平台已注入 EMBEDDING_KEY 且容器可出网；默认仍关闭）。
     */
    hostedDisabled: (isRdfzHosted || modelMode === 'platform') && envStr('DUAL_HOSTED_ENABLED') !== '1',
    embedding: {
      provider: (envStr('EMBEDDING_PROVIDER', 'none') || 'none') as 'siliconflow' | 'none',
      baseUrl: envStr('EMBEDDING_BASE_URL') || envStr('SILICONFLOW_BASE_URL', 'https://api.siliconflow.cn/v1'),
      key: envStr('EMBEDDING_KEY') || envStr('SILICONFLOW_KEY_DEEPSEEK'),
      model: envStr('MODEL_EMBEDDING', 'BAAI/bge-m3') || 'BAAI/bge-m3',
      timeoutSec: boundedNumber(envStr('EMBEDDING_TIMEOUT_SEC'), 15, 1, 120),
      batchSize: boundedNumber(envStr('EMBEDDING_BATCH_SIZE'), 32, 1, 64, true),
      vectorTopK: boundedNumber(envStr('VECTOR_TOP_K'), 5, 3, 20, true),
      hitThreshold: boundedNumber(envStr('VECTOR_HIT_THRESHOLD'), 0.8, 0, 1),
      margin: boundedNumber(envStr('VECTOR_MARGIN'), 0.03, 0, 1),
      indexFile: resolvedDualIndexFile,
    },
  },
  /** 解题自检（第二遍验算修订）：默认开启，可用 REASON_SELF_CHECK=0 关闭 */
  reasonSelfCheck: envStr('REASON_SELF_CHECK', '1') !== '0',

  /* ---------------- 联网检索（未配置时显式降级，不伪造来源） ---------------- */
  search: {
    /** none=未接入；searxng=自建 SearXNG JSON 接口；bing=Bing Web Search v7 */
    provider: (envStr('SEARCH_PROVIDER', 'none') || 'none') as 'none' | 'searxng' | 'bing',
    baseUrl: envStr('SEARCH_BASE_URL', 'https://api.bing.microsoft.com/v7.0/search'),
    key: envStr('SEARCH_KEY'),
    timeoutSec: Number(envStr('SEARCH_TIMEOUT_SEC', '8')) || 8,
    maxResults: Number(envStr('SEARCH_MAX_RESULTS', '5')) || 5,
  },

  /* ---------------- 权威题源（按优先级检索 + AI 扒取） ---------------- */
  official: {
    /**
     * 总开关：显式 OFFICIAL_SOLUTION 优先；rdfz.ai 托管容器默认禁外网直连，未显式开启时关闭
     * （不发起任何外网请求，功能自动降级为「未检索到」）。
     */
    enabled: (() => {
      const raw = envStr('OFFICIAL_SOLUTION')
      if (raw) return raw !== '0'
      return !isRdfzHosted
    })(),
    /** 检索方式：html=抓 Bing 结果页；searxng=自建 SearXNG；bing=Bing Web Search v7；none=不联网 */
    provider: ((): 'html' | 'searxng' | 'bing' | 'none' => {
      const explicit = envStr('OFFICIAL_PROVIDER')
      const searchProvider = envStr('SEARCH_PROVIDER', 'none') || 'none'
      if (explicit) return explicit as 'html' | 'searxng' | 'bing' | 'none'
      if (searchProvider === 'bing' || searchProvider === 'searxng') return searchProvider
      return 'html'
    })(),
    searchBase: envStr(
      'OFFICIAL_SEARCH_BASE',
      (envStr('SEARCH_PROVIDER', 'none') || 'none') === 'searxng'
        ? envStr('SEARCH_BASE_URL', '')
        : envStr('SEARCH_BASE_URL', 'https://cn.bing.com/search'),
    ),
    sites: envStr(
      'OFFICIAL_SITES',
      'zxxk.com,jyeoo.com,zujuan.com,21cnjy.com,ks5u.com,zhongkao.com,ixueyi.com,jd100.com,zgkao.com,gaokzx.com,qingshibang.com',
    )
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
    maxPages: Number(envStr('OFFICIAL_MAX_PAGES', '10')) || 10,
    maxPagesPerSite: Number(envStr('OFFICIAL_MAX_PAGES_PER_SITE', '1')) || 1,
    totalBudgetMs: Number(envStr('OFFICIAL_TOTAL_BUDGET_MS', '12000')) || 12000,
    timeoutSec: Number(envStr('OFFICIAL_TIMEOUT_SEC', '8')) || 8,
    maxChars: Number(envStr('OFFICIAL_MAX_CHARS', '7000')) || 7000,
    cacheTtlSec: Number(envStr('OFFICIAL_CACHE_TTL_SEC', '21600')) || 21600,
    prefetchWaitMs: Number(envStr('OFFICIAL_PREFETCH_WAIT_MS', '1500')) || 1500,
    /** V0.9.14：定位阶段等待识别期在飞的模型解答上限，避免重复发起一次解题 AI 请求 */
    prefetchModelWaitMs: Number(envStr('PREFETCH_MODEL_WAIT_MS', '20000')) || 20000,
    userAgent: envStr(
      'OFFICIAL_UA',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    ),
  },

  /* ---------------- 学生步骤：逻辑分步与逐步判分 ---------------- */
  steps: {
    segmentAi: envStr('STEP_SEGMENT_AI', '0') === '1',
    auditAi: envStr('STEP_AUDIT_AI', '1') !== '0',
    auditMaxSteps: Number(envStr('STEP_AUDIT_MAX', '12')) || 12,
    maxLinesPerStep: Number(envStr('STEP_MAX_LINES', '6')) || 6,
  },

  /* ---------------- 类似题推荐与联网补充 ---------------- */
  similar: {
    minResults: Number(envStr('SIMILAR_MIN_RESULTS', '3')) || 3,
    highScore: Number(envStr('SIMILAR_HIGH_SCORE', '0.62')) || 0.62,
    margin: Number(envStr('SIMILAR_MARGIN', '0.08')) || 0.08,
    limit: Number(envStr('SIMILAR_LIMIT', '5')) || 5,
    cacheTtlSec: Number(envStr('SIMILAR_CACHE_TTL_SEC', '86400')) || 86400,
    llmReason: envStr('SIMILAR_LLM_REASON', '0') === '1',
    refreshQuotaPerHour: Number(envStr('SIMILAR_REFRESH_QUOTA_PER_HOUR', '10')) || 10,
    online: {
      /** 总开关：显式 SIMILAR_ONLINE 优先；rdfz.ai 托管容器默认关闭联网补充 */
      enabled: (() => {
        const raw = envStr('SIMILAR_ONLINE')
        if (raw) return raw !== '0'
        return !isRdfzHosted
      })(),
      maxExtra: Number(envStr('SIMILAR_ONLINE_MAX', '3')) || 3,
      timeoutMs: Number(envStr('SIMILAR_ONLINE_TIMEOUT_MS', '20000')) || 20000,
      quotaPerHour: Number(envStr('SIMILAR_ONLINE_QUOTA_PER_HOUR', '10')) || 10,
      model: envStr('SIMILAR_ONLINE_MODEL', ''),
      websearch: (envStr('SIMILAR_ONLINE_WEBSEARCH', 'auto') || 'auto') as 'auto' | 'api' | 'html' | 'off',
      failCacheSec: Number(envStr('SIMILAR_ONLINE_FAIL_CACHE_SEC', '300')) || 300,
      siteLimit: Math.max(1, Math.min(10, Number(envStr('SIMILAR_ONLINE_SITE_LIMIT', '3')) || 3)),
      requireAnswer: envStr('SIMILAR_ONLINE_REQUIRE_ANSWER', '1') === '1',
    },
  },
}

/** rdfz 网关始终走 live（宿主平台模型或显式直连），保留常量以兼容主库模块的演示模式分支 */
export const effectiveMode: 'mock' | 'live' = 'live'
export function ensureDirs(directory: string) {
  for (const name of ['', 'uploads', 'tasks', 'samples', 'pdf', 'audio', 'batches']) {
    fs.mkdirSync(path.join(directory, name), { recursive: true })
  }
}
export function getUploadDir(): string {
  return path.join(currentDataRoot(), 'uploads')
}
/**
 * PDF 产物目录：按学生数据作用域隔离（<dataRoot>/pdf），
 * 文件名 <pdf_id>.pdf（真渲染）或 <pdf_id>.html（降级）。
 */
export function getPdfDir(): string {
  const dir = path.join(currentDataRoot(), 'pdf')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}
/** 语音原文件目录：按数据作用域隔离（<dataRoot>/audio），转写记录里保存相对文件名 */
export function getAudioDir(): string {
  const dir = path.join(currentDataRoot(), 'audio')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}
