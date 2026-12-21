/**
 * rdfz 宿主模式 · 多学习档案验收（宿主身份 + 数据作用域，无令牌、无出网）
 *
 * 覆盖：默认档案零迁移、CRUD/校验/上限、归档恢复、越权 404、账号级接口忽略档案头、
 * 导出单档/全部档、业务路由按档案隔离。
 * 运行：pnpm run test:profiles
 */
process.env.RDFZ_APPLICATION_TOKEN = process.env.RDFZ_APPLICATION_TOKEN || 'qa-profiles-host-token'

const fs = await import('node:fs')
const { asStudent, dataRootOf } = await import('./lib/host-context')
// 每次从干净数据域开始，避免上次运行的档案残留影响「首次访问只有一个默认档案」断言
fs.rmSync(dataRootOf({ studentId: 'qa-profiles', schoolId: 'qa' }), { recursive: true, force: true })

let pass = 0
let fail = 0
function ok(name: string, cond: boolean, detail = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}`) }
  else { fail++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`) }
}
const codeOf = (r: { data: any }) => r.data?.error?.code ?? ''

await asStudent({ studentId: 'qa-profiles', schoolId: 'qa' }, async (inject) => {
  const first = await inject<any>('GET', '/api/profiles')
  ok('GET /api/profiles 200', first.status === 200)
  const def = first.data?.items?.[0]
  ok('首次访问自动生成唯一默认档案', first.data?.items?.length === 1 && def?.is_default === true)
  ok('默认档案 owner_id === account_id', def?.owner_id === def?.account_id)
  ok('默认档案 id 与 default_profile_id 一致', def?.profile_id === first.data?.default_profile_id)
  ok('active_limit 为 5', first.data?.active_limit === 5)

  const again = await inject<any>('GET', '/api/profiles')
  ok('重复请求不重复建档案', again.data?.items?.length === 1)

  const blank = await inject<any>('POST', '/api/profiles', { name: '   ' })
  ok('空白名称 → 400 PROFILE_NAME_INVALID', blank.status === 400 && codeOf(blank) === 'PROFILE_NAME_INVALID')
  const long = await inject<any>('POST', '/api/profiles', { name: 'x'.repeat(21) })
  ok('超过 20 字 → 400', long.status === 400)

  const p1 = await inject<any>('POST', '/api/profiles', { name: '档案二' })
  ok('新建档案成功', p1.status === 200 && p1.data?.profile?.is_default === false, JSON.stringify(p1.data))
  const p1id = p1.data?.profile?.profile_id as string
  ok('新档案 owner_id === profile_id', p1.data?.profile?.owner_id === p1id)

  const dup = await inject<any>('POST', '/api/profiles', { name: '档案二' })
  ok('同账号未归档重名 → 409 PROFILE_NAME_TAKEN', dup.status === 409 && codeOf(dup) === 'PROFILE_NAME_TAKEN')

  for (let i = 3; i <= 5; i++) await inject('POST', '/api/profiles', { name: `档案${i}` })
  const limit = await inject<any>('POST', '/api/profiles', { name: '档案六' })
  ok('超过 5 个未归档 → 409 PROFILE_LIMIT_REACHED', limit.status === 409 && codeOf(limit) === 'PROFILE_LIMIT_REACHED')

  const accountLevel = await inject<any>('GET', '/api/profiles', undefined, { headers: { 'x-profile-id': 'random-not-exist' } })
  ok('账号级接口忽略 X-Profile-Id', accountLevel.status === 200 && accountLevel.data?.items?.length === 5)

  const badHeader = await inject<any>('GET', '/api/ledger', undefined, { headers: { 'x-profile-id': 'random-not-exist' } })
  ok('随机档案头业务请求 → 统一 404 PROFILE_NOT_FOUND', badHeader.status === 404 && codeOf(badHeader) === 'PROFILE_NOT_FOUND')

  const ownerLedger = await inject<any>('GET', '/api/ledger', undefined, { headers: { 'x-profile-id': p1id } })
  ok('合法档案头业务请求正常（不串数据）', ownerLedger.status === 200)

  const exportOne = await inject<any>('GET', '/api/export')
  ok('默认导出只含当前档案且带 profile', exportOne.status === 200 && typeof exportOne.data?.profile?.profile_id === 'string')
  const exportAll = await inject<any>('GET', '/api/export?all=1')
  ok('?all=1 返回 profiles 数组', exportAll.status === 200 && Array.isArray(exportAll.data?.profiles))
  ok('全档导出顶层 user 仍为账号', typeof exportAll.data?.user?.user_id === 'string' && !('gradings' in exportAll.data))
  ok('全档导出档案数与列表一致', exportAll.data?.profiles?.length === 5)

  const delDefault = await inject<any>('DELETE', `/api/profiles/${encodeURIComponent(def.profile_id)}`)
  ok('默认档案不可归档 → 409 PROFILE_NOT_DELETABLE', delDefault.status === 409 && codeOf(delDefault) === 'PROFILE_NOT_DELETABLE')

  const archived = await inject<any>('DELETE', `/api/profiles/${encodeURIComponent(p1id)}`)
  ok('归档非默认档案成功', archived.status === 200 && Boolean(archived.data?.profile?.archived_at))
  const active = await inject<any>('GET', '/api/profiles')
  ok('归档后未归档列表减少到 4', active.data?.items?.length === 4)
  const withArchived = await inject<any>('GET', '/api/profiles?include_archived=1')
  ok('include_archived 可查到已归档档案', withArchived.data?.items?.length === 5)
  const archivedHeader = await inject<any>('GET', '/api/ledger', undefined, { headers: { 'x-profile-id': p1id } })
  ok('已归档档案头 → 统一 404', archivedHeader.status === 404 && codeOf(archivedHeader) === 'PROFILE_NOT_FOUND')

  const restored = await inject<any>('PATCH', `/api/profiles/${encodeURIComponent(p1id)}`, { archived: false })
  ok('恢复档案成功', restored.status === 200 && restored.data?.profile?.archived_at === null)
  const restoredHeader = await inject<any>('GET', '/api/ledger', undefined, { headers: { 'x-profile-id': p1id } })
  ok('恢复后业务请求可用', restoredHeader.status === 200)
})

console.log(`\n${pass}/${pass + fail} 通过`)
process.exit(fail ? 1 : 0)
