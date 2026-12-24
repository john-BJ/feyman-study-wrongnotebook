import type { FastifyInstance } from 'fastify'
import { ApiError } from '../lib/errors'
import { env } from '../env'
import { SAMPLES } from '../bank/samples'
import { allQuestions, bankInfo } from '../bank/questions'
import { bankQuestionsFresh, bankTopicCounts } from '../bank/loader'
import { GRAPHS } from '../bank/graph'
import { parseBankQuery, queryBank } from '../bank/query'
import { gatewayMode } from '../gateway'
import { asrConfigured } from '../model-providers'
import { ERROR_LABELS } from '../types'
import { getDualStatus } from '../locate/dual-index'

export default async function metaRoutes(app: FastifyInstance) {
  app.get('/api/meta', async () => {
    const topicCounts = bankTopicCounts()
    return {
      mode: gatewayMode(),
      auth_mode: env.authMode,
      is_mock: false,
      error_labels: ERROR_LABELS,
      samples: SAMPLES.map(s => ({ sample_id: s.sample_id, title: s.title, tag: s.tag, image_url: `/samples/${s.image_file}`, question_id: s.question_id })),
      bank: {
        math_questions: bankInfo().count,
        demo_questions: allQuestions().length - bankInfo().count,
        exponential: topicCounts.exponential ?? 0,
        logarithm: topicCounts.logarithm ?? 0,
        // 题库数据文件状态（导入后从这里看是否生效）
        source: { file: bankInfo().file, ok: bankInfo().ok, count: bankInfo().count, loaded_at: bankInfo().loaded_at },
      },
      features: {
        review_scheduling: true,
        feynman_followup: true,
        pdf_archive: true,
        similar_questions: true,
        asr: asrConfigured(),
        local_auth: env.authMode !== 'platform',
        api_keys: env.apiKeysEnabled,
        archive: env.archiveMode,
        /** 主库 V0.7+ 新增：权威题源/联网补充在 rdfz.ai 托管容器默认关闭（需显式 env 开启） */
        official: env.official.enabled,
        similar_online: env.similar.online.enabled,
        /** V0.9.5：双路检索互校（携带向量能力；托管环境 vector_state 恒为 disabled） */
        dual_retrieval: true,
      },
      /** 双路检索状态（非敏感：不含题干/密钥/向量） */
      dual_status: getDualStatus(),
    }
  })
  app.get('/api/bank/graph', async req => {
    const subject = ((req.query as any)?.subject ?? 'math') as 'math' | 'physics'
    const graph = GRAPHS[subject]
    if (!graph) throw new ApiError(400, 'UNKNOWN_SUBJECT', '不支持的学科', '可选值：math / physics')
    return graph
  })
  /**
   * 题库列表（只含导入题库，不含站内演示题）。
   *
   * 兼容旧参数：topic + 可选分页（limit/offset，不传 limit 返回全量）。
   * V0.9.9 新增组合筛选（同一维度多选为 OR，不同维度为 AND）：
   *   grade=高一 / book=必修一 / difficulty=1,2 / kp=知识点A,知识点B（也接受重复 query 参数）
   * 返回体新增 facets（各维度计数 + 按章节分组的知识点层级），原有 total/items/topics/bank 字段不变。
   */
  app.get('/api/bank/questions', async req => {
    const q = (req.query as any) ?? {}
    const all = bankQuestionsFresh()
    const parsed = parseBankQuery(q)
    const { filtered, topics, facets } = queryBank(all, parsed)
    const total = filtered.length
    const rawLimit = Number(q.limit)
    const rawOffset = Number(q.offset)
    const hasPaging = Number.isFinite(rawLimit) && rawLimit > 0
    const limit = hasPaging ? Math.min(Math.floor(rawLimit), 200) : total
    const offset = Number.isFinite(rawOffset) && rawOffset > 0 ? Math.floor(rawOffset) : 0
    const items = hasPaging ? filtered.slice(offset, offset + limit) : filtered
    return {
      total,
      offset,
      limit: hasPaging ? limit : total,
      items,
      // 专题分布（已应用除专题外的其他筛选条件），前端筛选器直接用，避免二次请求
      topics,
      facets,
      bank: { ok: bankInfo().ok, count: bankInfo().count, loaded_at: bankInfo().loaded_at },
    }
  })

  app.get('/api/bank/status', async () => bankInfo())
}
