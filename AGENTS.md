<!-- RDFZ lesson integration -->
# 本仓库的宿主接入

本次输入为 standalone。仓库当前版本已经是依赖宿主身份和模型的服务应用，没有可恢复的独立学生密码登录入口；本候选保留这一既有实现，配方明确启用 bridge、schoolData 和运行时，不新增账号系统或教师页面，也不声称提供脱离宿主的独立运行能力。教学入口为 apps/web/index.html 引用的 React/TSX，不能直接作为免构建 HTML 发布。

## 构建及冷启动布局

使用根 package.json 的 build。它先执行 scripts/clean-build.mjs，再执行 web 和 server 的 build，最后由 scripts/build-release.mjs 组装发布目录。依赖声明及锁文件保持原样。前端目录为 apps/web/dist，服务入口为 build/server/dist/index.js。入口目录包含编译模块、package.json、生产依赖、题库 assets/bank/questions.json 和平台提供的 rdfz-runtime/server.cjs；公开样本复制到前端 samples 目录。不要改写 SDK。

平台分别将前端目录复制为 public，将服务入口所在目录复制为 server。SDK 从工作目录 public 提供页面；入口及其依赖在 server 内解析。健康检查为 /api/health，在鉴权和任何业务目录初始化之前返回，只读且不访问模型。Vite 已读取 NEXT_PUBLIC_BASE_PATH；API 与资源通过 apps/web/src/lib/identity.ts 的 lessonUrl 按当前文档解析，兼容无尾斜杠课件根、index.html 和教师挂载前缀。hash 路由不改变该文档前缀。

## 教师后台如何进入

普通课件页 /lesson/<id>，包括作者打开和预览，只提供学生或匿名视图，不会注入 context.teacher。教师查看全班结果、判分必须经平台的「查看作答/结果」入口 /lesson/<id>/results 打开；按班级选定后挂载到 /_teacher/<classId>/，共享模式为 /_teacher/_shared/。class 模式要求学校已建班并设置本课件使用班级。

本仓库没有教师结果界面，本次不虚构后台或结果按钮。既有题库维护 API 不是全班结果后台，不能用它代替教师授权入口。未来开发教师功能必须逐请求验证 context.teacher、保留教师挂载前缀，并使用当前 dataScope；严禁添加学号、手机号白名单或学生端身份调试按钮。环境变量和前端字段不能授予教师权限。

## 学生登录和数据边界

apps/web/src/lib/identity.ts 导出 requestPlatformLogin()。仅在用户点击或需要身份的主动提交操作中调用，例如按钮处理器内 requestPlatformLogin()；它在当前 frameElement 派发 rdfz:lesson-identity。启动、刷新、读取会话、取消登录和接收身份快照均不得触发该事件。现有 LoginView 保留显式「学生登录」按钮；当前应用原有上传、个人错题、批改和复习流程需要身份，继续在登录后进入。

通过 apps/web/src/lib/api.ts 的 restoreSession() 从 api/auth/me 读取或重新确认身份；授权依据为服务端当次 context.student。消息监听先于异步会话读取安装，检查 event.source 与同源 origin，按完整身份字段值去重。首次快照同步服务端会话；重复快照不重置页面。学生、班级、分组变化或退出时取消旧请求、清除旧组件数据并重读会话，不刷新 iframe。关闭登录框后页面保持稳定。

本机匿名草稿与服务端登录记录隔离，不自动认领或声称同步。请先登录再上传和提交。旧账号数据保留，平台学生按 kind、schoolId、studentId 映射稳定所有者，不按姓名、邮箱自动关联旧记录。列表、详情、图片、附件、结果及写操作仍须检查所有者；未来新增提交业务也必须由服务端校验权限。

业务请求通过 currentDataRoot() 取得当前 context.dataScope.dataRoot；没有学生和作用域时不得读写个人数据。原独立数据工具仅在无宿主请求且显式提供 DATA_DIR 时使用工具目录，宿主服务不回退到全局目录。

## 平台模型、任务与并发锁

apps/server/src/host.ts 的 platformCompletion(messages, maxTokens, timeoutMs) 从当前有效业务请求取得 runtimeServices，调用 runtimeServices.chatCompletion({messages,maxTokens,timeoutMs,signal}) 并读取结果 content。调用示例为 await platformCompletion([{role:'user',content:'请解释这一步'}])；只能在有效业务请求内执行。图片使用 {type:'image',image:{data,mimeType}}。无需 API Key，不指定供应商模型名和 temperature；匿名请求没有模型权限。流式业务应使用同一请求的 runtimeServices.chatCompletionStream，不得复用已结束请求的服务对象。

识别、批改和费曼任务在创建请求内完成模型步骤，保留所有者与作用域，结果接口重新鉴权。原提示词、图片、输出解析及错误处理继续保留。宿主契约没有语音转写能力，仓库已有录音入口和供应商转写调用停用状态继续保留，文字作答正常使用。

严禁在 withStoreWriteLock 回调中执行模型、lookupStudent 或其他网络请求。本次移除了 index.ts 包裹完整业务请求的写锁。store/db.ts 为每个请求创建独立快照：短锁读取快照，锁外执行路由及模型，settle 时短锁读取最新文件并按记录、修改字段合并，再原子写回。其他学生及无关字段的新写入会保留；同一字段发生竞争时返回 STORAGE_CONFLICT，用户需重新打开记录后重试。每个请求结束前再次 settle，提交失败不返回业务成功。存储实例不缓存身份，不持有后台任务或常驻锁；健康检查不创建实例。

原独立工具仍同步保存，平台请求使用延迟提交的独立快照。服务接口及前端响应结构未改变，前端既有 API 错误处理接收冲突错误。不要把模型等待重新包进数据锁，也不要在构建脚本中用字符串替换业务源码。

## 核对范围与验证状态

已阅读实际入口、前端登录和消息监听、构建及发布脚本、服务鉴权、作用域目录、存储实现、任务、模型网关和相关业务调用点。按源码核对无尾斜杠根、HTML 入口及教师前缀的路径计算；未运行浏览器交互验证。

本轮遵守只读分析限制，没有修改工作区、安装依赖、执行仓库脚本、构建、启动服务或运行测试。候选完整文件由平台应用并进行隔离构建、发布产物冷启动及健康检查验证。
