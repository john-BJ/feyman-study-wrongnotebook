import { useEffect, useState } from 'react'
import { api, type ApiKeySummary, type ApiScope, type ModelsHealth, type Profile, type PublicUser } from '../lib/api'
import { Modal } from './Modal'
import { Badge, Banner, Spinner } from './ui'

const STATUS_TEXT: Record<string, { tone: 'ok' | 'warn' | 'err' | 'neutral' | 'info'; text: string }> = {
  ok: { tone: 'ok', text: '连通' },
  unconfigured: { tone: 'neutral', text: '未配置' },
  failed: { tone: 'err', text: '连接失败' },
  mock: { tone: 'warn', text: '已配置但处于演示模式' },
  unverified: { tone: 'info', text: '已配置（未发音频）' },
  unauthenticated: { tone: 'warn', text: '未登录' },
}

export function SettingsPanel({
  open,
  onClose,
  user,
  activeProfile,
  onLogout,
  apiKeysEnabled = false,
}: {
  open: boolean
  onClose: () => void
  user: PublicUser
  /** V0.9.5：当前学习档案（设置面板区分账号层与档案层） */
  activeProfile?: Profile | null
  onLogout: () => void
  /** rdfz：外部 API 密钥管理开关（features.api_keys；托管环境关闭） */
  apiKeysEnabled?: boolean
}) {
  const [health, setHealth] = useState<ModelsHealth | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)
  const [keys, setKeys] = useState<ApiKeySummary[] | null>(null)
  const [keysError, setKeysError] = useState<string | null>(null)
  const [keysBusy, setKeysBusy] = useState(false)
  const [keyName, setKeyName] = useState('')
  const [keyScopes, setKeyScopes] = useState<ApiScope[]>(['chat'])
  const [keyExpires, setKeyExpires] = useState('90')
  const [createdSecret, setCreatedSecret] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!open || !apiKeysEnabled) return
    let cancelled = false
    api.listApiKeys()
      .then((data) => { if (!cancelled) { setKeys(data.keys); setKeysError(null) } })
      .catch((e) => { if (!cancelled) setKeysError(e instanceof Error ? e.message : '密钥列表加载失败') })
    return () => { cancelled = true }
  }, [open, apiKeysEnabled])

  function toggleScope(scope: ApiScope) {
    setKeyScopes((prev) => (prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]))
  }

  async function createKey() {
    const name = keyName.trim()
    if (!name) { setKeysError('请输入密钥名称'); return }
    if (!keyScopes.length) { setKeysError('至少选择一个权限'); return }
    setKeysBusy(true)
    setKeysError(null)
    try {
      const res = await api.createApiKey({ name, scopes: keyScopes, expires_in_days: Number(keyExpires) || 90 })
      setCreatedSecret(res.secret)
      setCopied(false)
      setKeyName('')
      setKeys((prev) => [res.key, ...(prev ?? [])])
    } catch (e) {
      setKeysError(e instanceof Error ? e.message : '创建密钥失败')
    } finally {
      setKeysBusy(false)
    }
  }

  async function revokeKey(keyId: string) {
    if (!window.confirm('吊销后使用该密钥的请求会立即失败，确认吊销？')) return
    setKeysError(null)
    try {
      await api.revokeApiKey(keyId)
      setKeys((prev) => (prev ?? []).map((k) => (k.key_id === keyId ? { ...k, revoked_at: new Date().toISOString() } : k)))
    } catch (e) {
      setKeysError(e instanceof Error ? e.message : '吊销密钥失败')
    }
  }

  function copySecret() {
    if (!createdSecret) return
    navigator.clipboard?.writeText(createdSecret)
      .then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000) })
      .catch(() => { /* 剪贴板不可用时用户可手动复制 */ })
  }

  async function exportData(all: boolean) {
    setExporting(true)
    setExportError(null)
    try {
      const data = all ? await api.exportAll() : await api.exportData()
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `cuoti-export-${all ? 'all-profiles' : 'profile'}-${new Date().toISOString().slice(0, 10)}.json`
      a.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      setExportError(e instanceof Error ? e.message : '导出失败')
    } finally {
      setExporting(false)
    }
  }

  async function test() {
    setBusy(true)
    setError(null)
    try {
      setHealth(await api.modelsHealth())
    } catch (e) {
      setError(e instanceof Error ? e.message : '测试失败')
    } finally {
      setBusy(false)
    }
  }

  const displayId = user.email ?? user.username ?? ''

  return (
    <Modal open={open} onClose={onClose} title="设置" subtitle="账号、模型连接与本轮范围">
      <div className="stack" style={{ gap: 18 }}>
        <section>
          <div className="field-label">当前账号</div>
          <div className="account-card">
            <div className="avatar">{user.display_name.slice(0, 1)}</div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 600 }}>{user.display_name}</div>
              <div className="hint mono" style={{ overflowWrap: 'anywhere' }}>
                {displayId}
              </div>
            </div>
            <Badge tone="neutral">账号</Badge>
          </div>
        </section>

        <section>
          <div className="field-label">当前学习档案</div>
          <div className="account-card">
            <div className="avatar">{(activeProfile?.name ?? '档').slice(0, 1)}</div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 600 }}>{activeProfile?.name ?? '默认学习档案'}</div>
              <div className="hint mono" style={{ overflowWrap: 'anywhere' }}>
                {activeProfile?.profile_id ?? '—'}
              </div>
            </div>
            {activeProfile?.is_default ? <Badge tone="neutral">默认档案</Badge> : <Badge tone="info">独立档案</Badge>}
          </div>
          <div className="hint" style={{ marginTop: 6 }}>
            学习档案相互隔离：错题、复习、费曼、PDF 与配额按档案区分；公共题池去标识化后全站共享。
          </div>
        </section>

        <section>
          <div className="spread" style={{ marginBottom: 8 }}>
            <div className="field-label" style={{ margin: 0 }}>
              模型连接
            </div>
            <button className="btn btn-sm" onClick={() => void test()} disabled={busy}>
              {busy ? <Spinner /> : null}
              {busy ? '测试中…' : '测试连接'}
            </button>
          </div>

          {error && <Banner tone="err">{error}</Banner>}

          {!health && !error && (
            <div className="hint">
              未配置直连密钥时由宿主平台模型服务统一提供。点击「测试连接」会发一次最多 64 token
              的简短探活消息，不传输任何题目内容。
            </div>
          )}

          {health && (
            <>
              <Banner tone={health.live_ready ? 'ok' : 'warn'}>
                {health.live_ready ? '模型服务已连接' : '模型连接未就绪，请检查登录状态或模型配置'}
              </Banner>
              <div className="provider-list">
                {health.providers.map((p) => {
                  const s = STATUS_TEXT[p.status] ?? STATUS_TEXT.failed
                  return (
                    <div key={p.role} className="provider-row">
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13 }}>{p.label}</div>
                        <div className="hint mono" style={{ overflowWrap: 'anywhere' }}>
                          {p.model}
                        </div>
                        {p.error && <div className="hint" style={{ color: 'var(--err)' }}>{p.error}</div>}
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <Badge tone={s.tone}>{s.text}</Badge>
                        {p.latency_ms != null && (
                          <div className="hint mono" style={{ marginTop: 2 }}>
                            {p.latency_ms}ms
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </section>

        {apiKeysEnabled && (
          <section>
            <div className="spread" style={{ marginBottom: 8 }}>
              <div className="field-label">API 密钥</div>
            </div>
            <div className="hint" style={{ marginBottom: 8 }}>
              外部程序可用密钥调用已配置的模型（/v1）。密钥明文只在创建时显示一次，服务端只保存哈希。
            </div>
            {keysError && <Banner tone="err">{keysError}</Banner>}
            {createdSecret && (
              <div style={{ marginBottom: 10 }}>
                <Banner tone="warn">请立即保存以下密钥，关闭后将无法再次查看；如遗失请吊销后重新创建。</Banner>
                <div className="mono" style={{ wordBreak: 'break-all', padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 8, margin: '8px 0' }}>{createdSecret}</div>
                <div className="row" style={{ gap: 8 }}>
                  <button className="btn btn-sm" onClick={copySecret}>{copied ? '已复制' : '复制密钥'}</button>
                  <button className="btn btn-sm" onClick={() => { setCreatedSecret(null); setCopied(false) }}>我已保存</button>
                </div>
              </div>
            )}
            <div className="stack" style={{ gap: 8, marginBottom: 10 }}>
              <input className="field" placeholder="密钥名称（如：我的脚本）" value={keyName} maxLength={40} onChange={(e) => setKeyName(e.target.value)} />
              <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
                {([['chat', '对话'], ['ocr', 'OCR'], ['asr', '语音'], ['usage:read', '用量查询']] as [ApiScope, string][]).map(([scope, label]) => (
                  <label key={scope} className="row" style={{ gap: 4 }}>
                    <input type="checkbox" checked={keyScopes.includes(scope)} onChange={() => toggleScope(scope)} />
                    {label}
                  </label>
                ))}
              </div>
              <div className="row" style={{ gap: 8 }}>
                <input className="field" style={{ width: 150 }} placeholder="有效期（天）" value={keyExpires} maxLength={3} onChange={(e) => setKeyExpires(e.target.value)} />
                <button className="btn btn-sm" onClick={() => void createKey()} disabled={keysBusy || !keyName.trim()}>{keysBusy ? '创建中…' : '创建密钥'}</button>
              </div>
            </div>
            {keys === null && !keysError && <div className="hint">加载密钥列表…</div>}
            {keys !== null && keys.length === 0 && <div className="hint">还没有创建 API 密钥。</div>}
            {keys !== null && keys.length > 0 && (
              <div className="provider-list">{keys.map((k) => (
                <div key={k.key_id} className="provider-row">
                  <div>
                    <div>{k.name} <span className="hint mono">ck_live_{k.prefix}…</span></div>
                    <div className="hint">
                      权限：{k.scopes.join(' / ')}{k.models ? ` · 模型：${k.models.join(', ')}` : ''} · 最近使用：{k.last_used_at ? new Date(k.last_used_at).toLocaleString() : '未使用'}
                    </div>
                  </div>
                  {k.revoked_at
                    ? <Badge tone="neutral">已吊销</Badge>
                    : <button className="btn btn-sm" onClick={() => void revokeKey(k.key_id)}>吊销</button>}
                </div>
              ))}</div>
            )}
          </section>
        )}

        <section>
          <div className="field-label">数据</div>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span className="hint">导出错题、复习与讲解记录（JSON），不含追问原文与密钥。可只导出当前学习档案，或导出账号下全部档案。</span>
            <span className="row" style={{ gap: 8, flexShrink: 0 }}>
              <button className="btn btn-sm btn-primary" onClick={() => void exportData(false)} disabled={exporting}>
                {exporting ? <Spinner /> : null}
                {exporting ? '打包中…' : '导出当前档案'}
              </button>
              <button className="btn btn-sm" onClick={() => void exportData(true)} disabled={exporting}>
                导出全部档案
              </button>
            </span>
          </div>
          {exportError && <Banner tone="err">{exportError}</Banner>}
        </section>

        <section>
          <div className="field-label">本轮范围</div>
          <div className="hint" style={{ lineHeight: 1.8 }}>
            已实现：① 拍照上传 → ①b 题目范围确认（框选范围后再识别）→ ② 大模型单通道识别（无 OCR 模型）→ ②b 回显确认（题干可修正，待核对步骤须确认）→ ③ 双路检索互校与定位（未一致时可人工确认原题）→
            ④ 首次批改 → ⑤ 艾宾浩斯复习 → ⑥ 讲解检验 → 补做（复制错题）→ ⑦ PDF 归档 → 同类题推荐；支持家长/学生多学习档案。
            <br />
            联网检索（权威题源 / 类似题联网补充）在托管环境下默认关闭，由部署方按需开启。
          </div>
        </section>

        <section className="row" style={{ justifyContent: 'space-between' }}>
          <span className="hint">
            {user.user_id.startsWith('local:')
              ? '退出后需重新输入账号密码；已保存记录保留在服务端。'
              : '由宿主选择身份或退出，已保存记录保留在服务端。'}
          </span>
          <button className="btn" onClick={onLogout}>
            {user.user_id.startsWith('local:') ? '退出登录' : '切换身份或退出'}
          </button>
        </section>
      </div>
    </Modal>
  )
}
