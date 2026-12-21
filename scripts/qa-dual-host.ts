/**
 * rdfz 宿主模式 · 双路检索互校验收（不依赖真实密钥、不发任何出网请求）
 *
 * 覆盖：托管默认关闭向量通道、/api/meta 的 dual_status、定位/人工裁定接口不 500、
 * 判定矩阵纯函数、档案接口可用。
 * 运行：pnpm run test:dual
 */
process.env.RDFZ_APPLICATION_TOKEN = process.env.RDFZ_APPLICATION_TOKEN || 'qa-dual-host-token'

const { embeddingConfigState } = await import('../apps/server/src/gateway/embed')
const { warmDualIndex, getDualStatus } = await import('../apps/server/src/locate/dual-index')
const { decideDual, fingerprintPass, vectorPass } = await import('../apps/server/src/locate/dual')
const { asStudent } = await import('./lib/host-context')

let pass = 0
let fail = 0
function ok(name: string, cond: boolean, detail = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`) }
  else { fail++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`) }
}

const cfg = embeddingConfigState()
ok('托管环境嵌入配置不可用', cfg.configured === false, String(cfg.reason))
ok('降级原因写明托管未启用向量通道', String(cfg.reason ?? '').includes('托管环境'))

warmDualIndex()
const status = getDualStatus()
ok('向量索引状态为 disabled', status.vector_state === 'disabled', JSON.stringify(status))
ok('托管默认不发嵌入请求（索引条数为 0）', (status.index_count ?? 0) === 0)

ok('F_PASS 高相似命中', fingerprintPass(0.86, 0.8))
ok('F_PASS 边际不足不命中', fingerprintPass(0.7, 0.66) === false)
ok('V_PASS 单候选边际记 1', vectorPass(0.8, null) === true)
ok('V_PASS 边际不足不命中', vectorPass(0.9, 0.89) === false)

const f = [
  { source: 'self_built_bank' as const, question_id: 'B', score: 0.9 },
  { source: 'self_built_bank' as const, question_id: 'A', score: 0.8 },
]
const v = [
  { source: 'self_built_bank' as const, question_id: 'B', score: 0.92 },
  { source: 'self_built_bank' as const, question_id: 'A', score: 0.7 },
]
const confirmed = decideDual({ fingerprint: f, vector: v, vectorAvailable: true, vectorModel: 'BAAI/bge-m3' })
ok('两路一致 → dual_confirmed', confirmed.decision === 'dual_confirmed' && confirmed.hit === true)
ok('两路一致写两路分数', confirmed.channels.vector.top1 === 0.92 && confirmed.channels.fingerprint.top1 === 0.9)
const review = decideDual({ fingerprint: f, vector: [{ source: 'self_built_bank', question_id: 'Z', score: 0.95 }], vectorAvailable: true })
ok('首选不一致 → needs_review 且候选 ≤3', review.decision === 'needs_review' && review.candidates.length <= 3)
const degraded = decideDual({ fingerprint: f, vector: [], vectorAvailable: false, vectorUnavailableReason: '托管环境未启用向量通道' })
ok('向量不可用 → degraded_single', degraded.decision === 'degraded_single' && degraded.channels.vector.top1 === null)
ok('降级仍保持 F 路命中', degraded.hit === true && degraded.matched_by === 'fingerprint')
ok('降级候选 vector_score 全为 null', degraded.candidates.every((c) => c.vector_score === null))
const miss = decideDual({ fingerprint: [], vector: [], vectorAvailable: true })
ok('双路都不命中 → miss', miss.decision === 'miss')

await asStudent({ studentId: 'qa-dual', schoolId: 'qa' }, async (inject) => {
  const meta = await inject<any>('GET', '/api/meta')
  ok('GET /api/meta 200', meta.status === 200)
  ok('features.dual_retrieval 为布尔', typeof meta.data?.features?.dual_retrieval === 'boolean')
  ok('托管下 dual_status.vector_state=disabled', meta.data?.dual_status?.vector_state === 'disabled')
  ok('dual_status 不含敏感字段', !('key' in (meta.data?.dual_status ?? {})) && !('vectors' in (meta.data?.dual_status ?? {})))

  const locate = await inject('POST', '/api/locate', { confirm_id: 'qa-not-exist' })
  ok('定位缓存不存在 → 404（不 500）', locate.status === 404)
  const choice = await inject('POST', '/api/locate/choice', { confirm_id: 'qa-not-exist', source: 'self_built_bank', question_id: 'x' })
  ok('人工裁定缺确认记录 → 404（不 500）', choice.status === 404)
})

console.log(`\n${pass}/${pass + fail} 通过`)
process.exit(fail ? 1 : 0)
