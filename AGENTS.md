<!-- RDFZ lesson integration -->
# 本仓库的实际接入方式

输入模式为 standalone；仓库当前版本已经是依赖宿主身份和平台模型的错题本服务，不包含可恢复的独立邮箱登录服务入口。本候选保留已有实现，使用 service 配方并声明 bridge=true、schoolData=true，以提供现有个人记录、附件和模型业务所需的身份及数据作用域。不引入新的账号系统、教师界面或外部供应商依赖。

## 构建与冷启动

实际教学入口为 apps/web/index.html，其中加载 apps/web/src/main.tsx，必须编译。仓库没有已提交的可直接浏览静态成品，不能采用免构建发布。

根 package.json 的 build 先清理旧发布目录，再调用前端 Vite 构建和服务端 TypeScript 构建，最后通过 scripts/build-release.mjs 组装发布目录。Vite 已优先使用 NEXT_PUBLIC_BASE_PATH。前端产物为 apps/web/dist，发布脚本还将公开样本复制进该目录。服务入口为 build/server/dist/index.js，其目录包含其余编译模块、声明 ESM 的 package.json、生产依赖、原生依赖、题库 assets/bank/questions.json 和官方 rdfz-runtime/server.cjs。发布脚本只复制已安装依赖，不修改依赖声明和锁文件，也不通过字符串替换改写业务代码。

平台将前端目录复制到 public，将服务入口所在目录复制到 server。host.ts 优先加载入口目录内的 SDK。服务启动使用 startLessonApplication；无需另行监听。健康路径为 /api/health，在身份校验及数据初始化前返回，不读写学生数据、不获取存储锁、不调用模型。启动时只装配路由，不创建业务目录。

## 学生登录和匿名教学

apps/web/src/lib/identity.ts 的 requestPlatformLogin() 是现有主动登录入口。例如在用户点击处理函数中调用 requestPlatformLogin()，由当前 frameElement 派发 rdfz:lesson-identity。页面启动、刷新、读取会话、取消登录以及接收身份快照均不得调用它。LoginView 提供明确的「学生登录」按钮，并先确认已有服务端身份；没有身份时才打开一次宿主选择框。

App 保留会话读取、flow.bootstrap、hash 导航及原有页面事件的启动顺序。匿名登录区域立即可操作，不再被整个页面的会话等待屏幕阻塞。知识脉络和题库可以匿名展开浏览，关闭登录框或会话失败后仍可浏览；个人台账、上传、批改、复习、费曼提交及附件访问仍须服务端确认学生身份。

重新确认身份使用 apps/web/src/lib/api.ts 的 restoreSession()，读取课件服务端 api/auth/me。前端业务请求授权不能根据宿主消息里的 student 自行推定。identity.ts 在 React 启动及异步会话读取前安装 message 监听器，同时检查 event.source === window.parent、event.origin === location.origin。按身份字段值去重；首次快照、切换学生、班级或分组以及退出时中止旧请求、清理旧组件状态、重读服务端会话，重复快照不重置页面，不刷新 iframe。LoginView 也在异步会话返回后检查身份版本，防止旧响应重新打开登录框。

本机匿名草稿与服务端登录记录分开保存，不自动认领；本候选不新增本地草稿存储，也不声称本地内容已同步。平台身份按 kind、schoolId、studentId 映射所有者，访客与正式学生分开。旧账号和旧数据保留，不按姓名、邮箱或学号自动认领。未来增加身份提交业务，必须在服务端逐请求校验 context.student 及资源所有权。

## 挂载路径和页面导航

identity.ts 的 lessonUrl() 从实际文档 URL 计算目录：无尾斜杠的挂载根按目录解析，index.html 使用其所在目录，保留教师和班级挂载前缀。API、样本及私有附件沿现有调用链使用该函数。页面间导航继续使用原 hash 路由，首页、台账、详情、复习、费曼和返回操作不改变文档目录。前端构建资源由 Vite 挂载基址处理。

## 教师入口与权限

普通课件页 /lesson/<id>（含作者预览）只提供学生或匿名视图，不会注入 context.teacher。教师查看全班结果与判分必须从平台的「查看作答/结果」入口 /lesson/<id>/results 打开；选班后挂载 /_teacher/<classId>/，共享模式挂载 /_teacher/_shared/。请求和导航必须保留该前缀。class 模式要求学校已建班，并设置本课件使用班级。

当前仓库没有教师结果界面，本候选不创建后台或结果页面。已有题库管理令牌路由不作为平台教师入口，平台服务也不转发客户端 Authorization 来启用它们。今后需要启用教师业务时，必须显式接入当前请求 context.teacher，并把读写目录迁入该请求 dataScope，不能直接开放现有运维导入工具。严禁增加学号或手机号白名单、环境变量提权和学生端身份调试按钮。

## 存储与并发

每个受保护请求由 index.ts 先确认学生，再把当前 context.dataScope.dataRoot 传入 withRepository。上传和私有附件的现有目录获取函数仍在请求内解析 dataRoot。列表、详情、任务、结果、复习、费曼及附件访问继续检查记录所有者；前端用户 ID、旧 JWT 或旧图片签名不能替代平台身份。

store/db.ts 为每个请求创建独立快照，不复用跨请求可变 Repo，不缓存初始化请求的学生或教师。目录初始化是业务请求中的幂等本地操作，没有常驻任务或初始化身份缓存。模型和 PDF 等耗时步骤处理快照，不持有目录写锁。

原同步业务方法继续更新请求快照，既有 settle() 调用及请求返回前的收尾负责提交。提交阶段使用 runtime.withStoreWriteLock，只在锁内重读最新本地文件、比较本次差量、合并未冲突记录并原子落盘。同一记录在快照之后已被其他请求修改时返回 409 STORAGE_CONFLICT，不覆盖新记录；确认版本、普通批改、复习提交和费曼轮次的新增项另检查业务唯一键。不同学生、不同记录的变更保留。提交失败不在收尾中重复提交。请求取消后不提交迟到结果。独立数据工具只有显式配置 DATA_DIR 且没有宿主上下文时才使用原工具目录。

目录写锁仅保护短暂本地文件操作。严禁在 withStoreWriteLock 回调内执行 runtimeServices.chatCompletion、chatCompletionStream、lookupStudent、浏览器渲染或其他耗时网络调用。需要先读快照，在锁外调用模型，取得结果后再短暂加锁，按最新记录合并写回。

## 平台模型与任务

已有调用入口为 apps/server/src/host.ts 的 platformCompletion(messages, maxTokens, timeoutMs)。它从当前业务请求取得 runtimeServices，调用 runtimeServices.chatCompletion({ messages, maxTokens, timeoutMs, signal })，读取结果 content。图像格式为 { type: 'image', image: { data, mimeType } }。例如当前有效业务请求内调用 platformCompletion([{ role: 'user', content: '解释这一步推导' }])，返回文本内容。未来需要流式显示时，应在该请求中传入消息并消费 runtimeServices.chatCompletionStream，不能借用已经结束请求的服务对象。

平台模型无需配置 API Key，不指定供应商模型名或 temperature；匿名请求没有模型权限。OCR、视觉识别、独立解题、复习核验和费曼提示词及输出解析沿用现有 gateway/live 实现，无供应商直连回退。任务仍在创建它的有效请求内处理并写回，原前端终态任务消费和历史任务鉴权读取不变，不把 runtimeServices 保存给后台使用。

宿主没有语音转写接口，原接入已停用录音和 ASR 供应商调用，保留文字作答与追问；不恢复 Key 表单。PDF 沿用原渲染与 HTML 降级行为。平台入口不注册离线 Service Worker，以免缓存个人会话或业务响应。

## 本轮修复与验证范围

上一候选构建在 store/db.ts 的唯一键检查处报告 TS2345：Set.has 收到了 string | null。本轮用显式类型谓词构造 Set<string>，并在查询集合前将键保存为局部变量、排除 null；保留复制补做及无确认记录不参与相应唯一键检查的业务语义，不使用类型断言。其他候选文件完整保留，适用于原始提交。

本次只读核对了构建脚本、Vite 配置、服务入口与发布布局、存储实现、宿主接口及前端登录和身份同步入口。没有安装依赖、执行仓库脚本、运行构建、启动服务或运行测试；源码核对不代表已通过运行验证。完整候选的离线构建、发布产物冷启动及健康检查由平台验证。
