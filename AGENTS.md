<!-- RDFZ lesson integration -->
# 本仓库实际接入方式

教学入口 apps/web/index.html 引用 React/TSX，没有提交可免构建发布的静态成品。根 package.json 的 build 编译前后端并运行 scripts/build-release.mjs。前端产物 apps/web/dist；服务入口 build/server/dist/index.js；健康路径 /api/health。依赖声明和锁文件保持原样。

输入模式为 standalone，但原始源码已使用宿主身份、数据作用域与模型桥接，没有独立学生会话入口。本候选保留原有宿主服务方式，声明 bridge=true、schoolData=true、useRuntime=true，不恢复邮箱或 JWT 登录，不新增教师后台。

## 发布与原生依赖

发布脚本不运行 pnpm deploy 或安装命令，只递归复制当前已经安装的生产依赖、可解析的可选依赖与 peer 依赖，按真实源目录区分版本并处理循环依赖。服务入口目录包含所有编译模块、type=module 的 package.json、生产依赖、平台提供的 rdfz-runtime/server.cjs 和 assets/bank/questions.json。原公开样本复制到前端 samples。平台分别复制前端到 public、服务入口目录到 server 后，业务模块、SDK、题库和依赖均在发布包内。

验证诊断显示上一候选编译及组装后，冷启动加载 sharp 时找不到 libvips-cpp.so.8.18.8。上一候选把包实体直接放在 packages/p数字 下，改变了原生扩展依赖的相邻包布局。本次每包保留 packages/p数字/node_modules/真实包名 的物理目录，并把其依赖链接放在同槽位 node_modules 中。锁文件确认 @img/sharp-linux-x64 的可选依赖包含对应版本 @img/sharp-libvips-linux-x64，因此两者可保持 @img 下相邻可寻址的布局；原生扩展通过相对 RPATH 查找动态库时不再指向被打平的错误位置。复制保留包内全部原生文件，所有新增依赖链接都是产物内部相对链接，不依赖构建机的绝对路径。此脚本仅组装发布包，不改写业务源码。

健康检查在鉴权、业务初始化和获取存储锁前返回；启动不写业务目录、不调用模型。本轮只查阅源码、锁文件及平台诊断，没有执行仓库脚本、安装、构建、启动或测试；修复效果待平台完整候选验证。

## 学生登录和数据边界

页面启动不自动弹登录框。apps/web/src/lib/identity.ts 的 requestPlatformLogin() 供主动操作调用，例如按钮处理函数中调用 requestPlatformLogin()，在当前 frameElement 派发 rdfz:lesson-identity。登录页保留清晰的「学生登录」按钮。匿名首次加载或关闭选择框仍可浏览公开知识脉络；上传、批改和个人数据操作需要先登录。本机匿名草稿与服务端登录记录隔离，不自动认领，不宣称本机数据已经同步。

apps/web/src/lib/api.ts 的 restoreSession() 从课件自己的 api/auth/me 读取或重新确认身份。业务授权只来自当前请求 context.student；不信任客户端 ID、邮箱、JWT 或宿主消息作为授权凭证。旧账号数据保留，不按姓名或邮箱映射，新平台身份从空记录开始，学生和访客保持独立类型。

身份消息监听先于异步会话读取，核验 event.source === window.parent 和 event.origin === location.origin。首次快照同步会话，按身份字段值去重；重复快照不重置页面。切换学生、班级、分组或退出时中止旧请求、清理旧页面数据并重新读取会话，不刷新 iframe，不因消息再次打开登录框。

附件、上传、缓存和业务存储在每次业务请求内通过 currentDataRoot()/getUploadDir() 取得 context.dataScope.dataRoot。列表、详情、下载和写入沿用所有者校验；共享目录也不能跨所有者读取。匿名请求不得读取或写入受保护记录。API、附件和样本通过 lessonUrl() 按真实文档路径解析，保留班级和教师挂载前缀，无尾斜杠挂载根按目录处理。原 hash 路由和返回操作保留。未来新增按身份提交业务，服务端必须重新校验权限与所有者。

## 教师后台如何进入

当前仓库没有查看全班结果或判分的教师界面，不新增结果按钮、假后台或学生端身份诊断按钮。普通课件页 /lesson/<id>，包括作者打开和预览，只提供学生/匿名视图，不会注入 context.teacher。教师查看全班结果与判分必须从平台的「查看作答/结果」入口 /lesson/<id>/results 打开，按班选定后挂载 /_teacher/<classId>/，共享模式挂载 /_teacher/_shared/。前端请求必须保留此前缀，服务端每次独立校验 context.teacher；严禁添加学号/手机号白名单、环境变量提权或学生端调试按钮。class 模式要求学校已建班并设置本课件使用班级。

旧题库管理代码不是平台教师结果界面，旧环境令牌不能替代 context.teacher；宿主业务分发移除客户端 Authorization，不借旧令牌授予学生管理权限。未来教师业务必须从平台教师入口开发并在服务端校验角色与作用域。

## 平台模型与并发锁

现有 gateway.call 经 apps/server/src/host.ts 的 platformCompletion(messages, maxTokens, timeoutMs) 从当前有效请求取得 runtimeServices，调用 runtimeServices.chatCompletion({messages,maxTokens,timeoutMs,signal})，读取返回值 content。无需配置 API Key，不指定供应商模型名或 temperature；匿名请求无模型权限。图像使用 {type:'image',image:{data,mimeType}}。未来业务可在有效请求中调用 platformCompletion(messages)，或直接 await runtimeServices.chatCompletion({messages}) 后读取 content；流式业务使用当前请求的 runtimeServices.chatCompletionStream，不能缓存或借用已结束请求的服务对象。

识别、解题、批改、复习和费曼文字作答保持原提示词与解析。模型任务在创建它的有效请求内完成，沿用创建时的作用域与所有者，结果读取重新鉴权。宿主契约没有语音转写，继续停用语音入口，保留文字作答，不添加供应商直连或 Key 回退。

严禁在 withStoreWriteLock 写锁回调内执行模型、lookupStudent 或其他网络调用。store/db.ts 每个请求构造独立快照；初始读取短暂加锁，模型在锁外执行，settle 或请求结束时再取得短锁读取最新文件、逐记录冲突检查、合并本请求变更并原子写回。保留其他记录的并发新增；同一记录不兼容修改返回 STORAGE_CONFLICT，由用户重新打开后重试，不覆盖新数据或自动重复模型调用。实例不持有跨请求身份，无后台任务或常驻锁。独立数据工具只在显式 DATA_DIR 且无宿主请求或进程标记时使用原工具目录。
