import type { FastifyInstance } from 'fastify'
import { requireUser } from '../auth'
import { healthCheck } from '../gateway'

export default async function modelRoutes(app: FastifyInstance) {
  /** 模型连接自检（V0.9.8 起网页识别单通道：题目识别 / 解题与核验 / 费曼评分 + 可选语音转写等）：只发简短探活，不送题目内容 */
  app.get('/api/models/health', async (req) => {
    requireUser(req)
    return healthCheck()
  })
}
