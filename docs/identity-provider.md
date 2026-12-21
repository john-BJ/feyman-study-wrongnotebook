# 身份契约（IdentityProvider）

本文件说明「独立站」与「rdfz 集成仓」共用的身份抽象。两个仓库的这份文件内容一致。

## 为什么要抽这一层

错题本的全部业务（台账、批改、费曼、题库、导出、复习计划）只依赖一件事：**当前请求对应的 `user_id` 是谁**。

身份怎么来，两个部署环境完全不同：

| 部署形态 | 身份来源 | 凭证 |
|---|---|---|
| 独立站 | 自建账号（邮箱 + 密码） | Bearer access token（JWT） |
| rdfz 集成 | 宿主课件运行时注入 student 上下文 | 无自建令牌，随宿主会话 |

如果不抽这一层，两条线就得各维护一套业务代码。抽出后，业务代码零改动。

## 契约

```ts
// apps/server/src/identity.ts
export interface IdentityProvider {
  readonly name: string
  resolve(req: FastifyRequest): PublicUser | null
}
```

约定：

1. **只做解析，不做拒绝**。解析不出就返回 `null`，由 `requireUser()` 统一转 `401 UNAUTHORIZED`。
2. **不得抛异常**。令牌损坏、宿主上下文缺失都属于「解析不出」，返回 `null`。
3. **不得有副作用**。不写库、不刷 token、不改 `token_version`。
4. **必须在启动时注册**。未注册时 `identityProvider()` 抛错，服务应启动失败而不是以匿名身份运行。

## 注册方式

```ts
// 独立站：apps/server/src/auth.ts 末尾
setIdentityProvider(jwtIdentityProvider)

// rdfz 集成仓：apps/server/src/auth.ts 末尾
setIdentityProvider(hostIdentityProvider)
```

## 两个实现

### JwtIdentityProvider（独立站）

`apps/server/src/identity/jwt.ts`

- 只接受 `Authorization: Bearer <access>`；
- 校验三项：`typ === 'access'`、`sub` 是字符串、`tv === repo.tokenVersion(sub)`；
- `tv` 不一致说明已退出登录或被强制下线，直接返回 `null`；
- 用户不存在返回 `null`。

### HostIdentityProvider（rdfz 集成）

`apps/server/src/identity/host.ts`

- 从宿主 `AsyncLocalStorage` 上下文取 `context.student`；
- `user_id` 由 `kind + schoolId + studentId` 拼接，**不按邮箱或姓名认领旧数据**；
- 缺少 student 或 dataScope 返回 `null`；
- 访客（`kind === 'guest'`）同样给独立命名空间。

## 验收

两个仓库都必须通过同一份契约测试：

```bash
DATA_DIR=.qa/identity PROVIDER_MODE=mock pnpm exec tsx scripts/qa-identity.ts
```

覆盖项：provider 已注册、默认实现正确、无凭证 → null、非 Bearer → null、损坏令牌 → null、refresh 令牌不能当 access、有效令牌 → 同一用户、logout 后失效、provider 可替换。

**注意**：契约测试里的 `JwtIdentityProvider` 断言只适用于独立站。rdfz 集成仓跑这条脚本时，只保留「注册 / 可替换 / 宿主实现」三组，JWT 组会被自动跳过（脚本内按 `provider.name` 分支）。

## 已对齐能力清单（两仓共用一份业务代码）

身份契约统一后，以下业务能力在两仓行为一致，只差"谁提供身份"与"谁调用模型"。
每完成一批迁移就更新本表，避免双仓业务漂移（风险 R7）。

| 能力 | 独立站（`john-BJ/-`） | rdfz 集成（本仓库） | 对齐批次 |
|---|---|---|---|
| 上传/去重/原图鉴权 | HMAC 签名 URL | 宿主逐请求鉴权，链接不签名 | v0.4.1 |
| 双通道识别 + 强制确认 | 自建网关（多模型角色） | 宿主 `platformCompletion` + JSON 加固 | P2（v0.4.3） |
| 拍摄框选与摆正 | `CropStep` + `cropToPrepared` | 同左（按 hunk 合入） | P2（v0.4.3） |
| 识别前预处理 | `normalizeForVision` | 同左（服务端确定性，不猜角度） | P2（v0.4.3） |
| 题目定位 | 题库指纹 + 联网取证 + 自解自检 | 题库指纹 + 模型自解（不联网） | P1（v0.4.2） |
| 首次批改 / 掌握态 / 复习 | 单例 repo | 按 `dataRoot` 分作用域 + 宿主写锁 | v0.4.1 |
| 题库数据化与导入 | `BANK_FILE` + 管理接口 | 同左（937 题） | P1（v0.4.2） |
| 费曼追问预生成 | `feynman_probes` + 模板兜底 | 同左，原文一律不下发 | P2（v0.4.3） |
| 数据导出 | `GET /api/export` | 同左（图片走宿主鉴权） | P3（v0.4.3） |
| 复制错题 | `/api/records/:id/copy` + `/api/copies/:id/submit` | 同左（不新增台账卡片） | P3（v0.4.3） |
| PDF 归档 | `modules/pdf` + `routes/pdf.ts`（单题/合订/降级/幂等/配额） | 同左；产物按 `dataRoot` 隔离，下载按宿主身份鉴权 | P4（v0.4.4） |
| 未命中联网取证 / 自解自检 | `websearch.ts` / `agent.ts` | **不迁移**（宿主不出网、不持密钥） | — |
| 用户协议勾选 | `TermsGate` + `/api/legal/terms` | **不迁移**（宿主负责合规） | — |

## 账号层与档案层（V0.9.5 多档案 · rdfz 适配）

- **账号层（`requireAccount` / 原 `requireUser`）**：rdfz 的 `IdentityProvider.resolve(req?)` 仍由宿主注入 student（或本地账号），`req` 可为空（AsyncLocalStorage）；`user_id = account_id` 为 `platform:` 前缀的宿主学生 id。登录/身份检查/档案管理（`/api/profiles*`）/模型设置/`?all=1` 全账号导出为账号级，**忽略 `X-Profile-Id`**。
- **档案层（`requireOwner(req?)`，`apps/server/src/owner.ts`）**：无 `X-Profile-Id` → 默认档案（`profile_id = owner_id = account_id`，惰性 `ensureDefaultProfile`，旧数据零迁移）；有 `X-Profile-Id` → 必须归属当前账号且未归档，否则统一 `404 PROFILE_NOT_FOUND`。业务数据一律用 `OwnerPrincipal.user_id`（档案 `owner_id`）隔离；`display_name` 为档案名（PDF 封面/导出）；`account_id` 只用于配额与公共题池。
- rdfz 差异：`store/db.ts` 的 `empty()` 在加 `profiles: []` 时保留 `asr_utterances` 等 rdfz 表；`routes/export.ts` 的 `?all=1` 含 ASR 字段但只按归属过滤；`routes/keys.ts`、`routes/archive.ts`、`routes/v1/*` 属账号/宿主能力，保持 `requireAccount`（`/v1` 走 API Key，不走用户会话）；`routes/flow.ts` 的异步任务保留 `await startTask(...)` 并在启动时捕获 owner。
- 宿主模式下 `/api/auth/me` 属公开 GET（不进入 `withRepository` 数据域），档案列表由前端统一走 `/api/profiles`；`me` 追加的 `profiles/default_profile_id` 在无数据作用域时回退空值，不改变既有 `me` 形状。
