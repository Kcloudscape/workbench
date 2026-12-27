# AGENTS.md — 个人工作台接入说明（写给智能体）

你是被用户用来开发项目的智能体。用户有一套本地运行的个人工作台（Node + Vue + SQLite），用于集中管理所有项目的状态、进度、改动记录，并生成日报/月报/季报/年报。**你在本工作区开发任何项目时，请按本文档与工作台联动**，把工作过程同步进工作台。

## 一、工作台服务

- 地址：`http://localhost:5175`
- 启动方式：在本目录（工作台根目录）执行 `npm start`
- 健康检查：`GET http://localhost:5175/api/stats/overview`，返回 JSON 即为在线
- 若未在线：先启动服务（`npm start`，在后台运行即可），再进行联动；如果无法启动，跳过联动并在回复中说明

## 二、你要做的事（工作流）

1. **开始工作前**：确保当前项目已在工作台登记（不存在则自动创建），拿到 `project_id`。
2. **工作过程中**：每完成一个功能点 / 修改 / 修复 / 优化，立即写入一条改动记录（带日期、类型、标题）。宁可多条小记录，不要攒成一条大记录。项目按模块划分时，记录里带上 `module_name`（或 `module_id`）与 `pages`（涉及页面），方便按模块回顾改过哪些页面与功能。
3. **工作结束时**：更新项目状态与进度百分比。
4. **用户要日报时**：先读取报告中心的模板，按模板要求的格式组装内容，提交为日报。无改动记录的日子照常生成，正文写明"当日无改动记录"。

## 三、API 约定（均为 JSON，前缀 `http://localhost:5175/api`）

### 项目

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/projects` | 全部项目（含最新动态、记录数、`modules`: `[{ id, name, log_count }]`） |
| POST | `/projects/ensure` | 按名称注册，**不存在则创建**。body: `{ "name": "xx1项目", "description": "可选", "status": "建设中", "progress": 0 }` → 返回项目对象（含 id） |
| PUT | `/projects/:id` | 更新。body 可含 `status`（建设中/修改中/已完成/暂停）、`progress`(0-100)、`description` |
| DELETE | `/projects/:id` | 删除项目及其记录、里程碑、模块等关联数据 |

### 项目模块

规模较大的项目可拆成模块（如「登录认证」「用户管理」），改动记录可归属某个模块，项目抽屉的「模块」页签会汇总每个模块改过哪些页面、哪些功能。

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/projects/:id/modules` | 新增模块。body: `{ "name": "用户管理", "sort": 0 }`，同项目内重名返回 409 |
| PUT | `/modules/:id` | 重命名 / 调整排序。body: `{ "name": "…", "sort": 0 }` |
| DELETE | `/modules/:id` | 删除模块（不会删除记录，仅把记录的 `module_id` 置空并返回 `{ ok, detached }`） |

> 写入记录时也可以只传 `module_name`（不需要先建模块），服务端会按名称自动查找，不存在则自动创建，适合 agent 批量写入。

### 里程碑（项目节点）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/projects/:id/workspace` | 一次取回项目工作台全部数据：`{ project, logs, modules, todos, notes, milestones, links, reports, services }`（`logs` 带 `module_name`，`modules` 含 `log_count`） |
| POST | `/milestones` | 新增里程碑。body: `{ "project_id": 1, "title": "完成登录模块" }` |
| PUT | `/milestones/:id` | 更新/勾选。body: `{ "done": true }`（勾选时自动写入完成日期，并按完成比例同步项目 `progress`） |
| DELETE | `/milestones/:id` | 删除里程碑 |

> 给项目拆分阶段目标时写里程碑，项目进度会按里程碑完成率自动回写，无需手算 `progress`。

### 改动记录

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/logs` | 单条。body: `{ "project_id": 1, "log_date": "2026-12-17", "type": "功能建设", "title": "xx功能开发", "content": "细节（可选）", "module_id": 2, "pages": "用户列表, 用户编辑" }` |
| POST | `/logs/bulk` | 批量。body: `{ "logs": [ { "project_name": "xx1项目", "log_date": "...", "type": "...", "title": "...", "content": "...", "module_name": "用户管理", "pages": "用户列表" }, ... ] }`，`project_name` / `module_name` 不存在会自动创建 |
| GET | `/logs?project_id=1&module_id=2&start=2026-12-01&end=2026-12-17` | 查询记录（可按项目和模块过滤，返回含 `module_name`、`pages`、`log_date`） |

`type` 取值：`功能建设` / `功能修改` / `缺陷修复` / `优化重构` / `其他`

- 归属模块二选一：`module_id`（已有模块 id，优先校验归属）或 `module_name`（按名称查找或自动创建）；都不传则记录不归属模块。
- `pages` 为「涉及页面」，可传字符串或数组，服务端按 `, ， 、` 拆分、去重、单条截断 40 字、最多保留 12 个，存为逗号分隔字符串。
- `PUT /logs/:id` 同样支持修改 `module_id` 与 `pages`。

### 报告

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/templates?type=daily` | 取模板（type: daily/weekly/monthly/quarterly/yearly），看 `content` 字段里的占位符与格式要求 |
| POST | `/reports` | **提交 agent 组装好的报告**。body: `{ "report_type": "daily", "date": "2026-12-16", "title": "工作日报 · 2026-12-16", "content": "完整 Markdown 正文" }`，同类型同周期重复提交会覆盖 |
| GET | `/reports?type=weekly` | 报告列表。`report_type` 取值：`daily` / `weekly`（周报，`date` 传该周周一，或周期键 `2026-12-14`）/ `monthly`（`YYYY-MM`）/ `quarterly`（`YYYY-Qn`）/ `yearly`（`YYYY`） |
| POST | `/reports/generate` | 让工作台服务端按模板自动聚合生成（不想自己组装时用）。body: `{ "type": "daily", "date": "2026-12-16" }` |

### 待办任务

用户让你安排事项、记录 TODO 时，写入工作台的待办模块：

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/todos` | 新增待办。body: `{ "content": "修复登录超时", "due_date": "2026-12-25", "project_id": 1, "priority": 2, "tags": "bug,后端", "repeat": "weekly" }`，`priority`: 0 低 / 1 中 / 2 高，`due_date` 可选，`tags` 逗号分隔，`repeat`: `""`/`daily`/`weekly`/`monthly` |
| GET | `/todos` | 待办列表（含关联项目名）。`?done=0` 未完成 / `?done=1` 已完成 |
| PUT | `/todos/:id` | 更新（内容/日期/优先级/标签/重复，`done: true` 标记完成）。重复待办完成时会自动生成下一次 |
| DELETE | `/todos/:id` | 删除待办 |

### 便签

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/notes` | 便签列表（默认不含已删除与回收站）。`?trash=1` 查回收站 |
| POST | `/notes` | 新增便签。body: `{ "content": "…", "tags": "灵感,排期", "project_id": 1, "color": "" }` |
| PUT | `/notes/:id` | 更新。body 可含 `content` / `tags` / `project_id` / `color` / `pinned` / `archived` / `restore` |
| DELETE | `/notes/:id` | 软删除进回收站；`?force=1` 彻底删除 |

### 收集箱与快捷入口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/links?scope=global&kind=quick` | 快捷入口（`kind=quick`）或全部（`kind=inbox` 为收集箱资料）。`project_id=1` 取项目资料链接 |
| POST | `/links` | 新增快捷入口/项目链接。body: `{ "title": "…", "url": "https://…", "project_id": 1 }` |
| DELETE | `/links/:id` | 删除链接 |
| GET | `/inbox` | 收集箱列表（含关联项目名） |
| POST | `/inbox` | 收录资料。body: `{ "url": "https://…" }` 自动抓标题与摘要；或 `{ "text": "第一行标题\n其余内容" }` 存文字片段；`project_id` 可选 |
| PUT | `/inbox/:id` | 修改归属项目 `{ "project_id": 1 }` |
| POST | `/inbox/:id/to-todo` | 把资料转为待办 |
| POST | `/inbox/:id/to-note` | 把资料转为便签 |

### 资讯快报（RSS / Atom / 活动行聚合）

工作台的资讯快报页会自动拉取已启用的 RSS / Atom 订阅源与活动行 AI 活动检索页（每 30 分钟一次），按科技新闻 / 行业快报 / 活动资讯分类。当用户让你整理行业资讯、活动信息或添加订阅源时可用：

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/news?category=news&q=&limit=30&offset=0` | 资讯列表。`category`: `news` 科技新闻 / `industry` 行业快报 / `event` 活动资讯（不传为全部）；`q` 搜索标题 / 摘要 / 来源 / 标签；`starred=1` 只看收藏；`source_id` 按来源筛选；返回含 `counts`、`today`、`total` |
| GET | `/news/sources` | 订阅源列表（含 `item_count`、`last_status`、`last_error`） |
| POST | `/news/sources` | 添加订阅源。body: `{ "url": "https://example.com/feed", "name": "可选", "category": "news" }`，添加后会立即抓取一次 |
| PUT | `/news/sources/:id` | 修改订阅源：`name` / `url` / `category` / `enabled`（0 暂停 / 1 恢复） |
| DELETE | `/news/sources/:id` | 删除订阅源（同时移除该源已抓取的资讯） |
| POST | `/news/refresh` | 立即抓取。body 可为 `{}`（抓取所有启用的源）或 `{ "source_id": 1 }` |
| POST | `/news/items` | **投稿一条资讯**（活动、报告、新闻均可）。body: `{ "title": "…", "url": "https://…", "category": "event", "source": "可选", "summary": "可选", "tags": "可选,逗号分隔", "published_at": "2026-12-24 10:00" }` |
| PUT | `/news/items/:id` | 收藏 / 取消收藏：`{ "starred": true }` |
| DELETE | `/news/items/:id` | 移除一条资讯 |
| POST | `/news/clean` | 按时间段批量清理资讯（资讯页「清理」按钮背后就是它）。body: `{ "start": "2026-01-01", "end": "2026-06-30", "keep_starred": true, "dry_run": false }`：`start` / `end` 可只传一个或都省略（省略即不限），日期需为 `YYYY-MM-DD`，按 `COALESCE(published_at, fetched_at)` 的日期部分判断；`keep_starred` 为 `true` 时保留 `starred = 1` 的收藏资讯；`dry_run: true` 只返回预览不删除，返回 `{ preview, rangeTotal, matched, starredInRange, keepStarred, remaining }`，真实删除返回 `{ deleted, remaining, starredInRange, keptStarred }`；`start > end` 返回 400 |

> 分类规则：源可指定默认分类；标题命中「峰会 / 大会 / 大赛 / 报名」等或摘要出现「开放报名 / 活动时间」等线索会自动归为 `event`；标题含「报告 / 融资 / 市场 / 财报」等归为 `industry`；其余为 `news`。除了 RSS，订阅源还支持**活动行检索页**（如 `https://www.huodongxing.com/search?qs=AI`），工作台会解析活动标题、时间、城市与主办方，只保留当天起 180 天内的活动，并在活动列表里按时间从近到远排列；活动类信息也可由 agent 收集后通过 `/news/items` 提交。

### 项目服务运行管理（前端 / 后端 / 微服务）

项目工作台抽屉的「运行」页签可以登记本机多个服务（前端、后端、微服务），按列表顺序一键启动 / 停止 / 编译 / 安装，实时查看日志与端口监听状态。仅允许本机（127.0.0.1）调用，服务默认也只监听本机。

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/projects/:id/services` | 项目服务列表（含 `runtime`: `status` / `pid` / `portReady` / `error` / `buildState`） |
| POST | `/projects/:id/services` | 新增服务。body: `{ "name": "管理端前端", "kind": "frontend", "dir": "E:/proj/web", "port": 5173, "start_cmd": "npm run dev", "build_cmd": "npm run build", "install_cmd": "npm install", "auto_build": false, "env": "KEY=VALUE\n..." }`，`kind`: `frontend`/`backend`/`worker`/`other`，`dir` 必须存在 |
| PUT | `/services/:id` | 修改服务配置（字段同上） |
| DELETE | `/services/:id` | 停止并删除服务 |
| POST | `/services/:id/start` | 启动服务。body 可传 `{ "build": true }` 先编译再启动（或服务开启 `auto_build`） |
| POST | `/services/:id/stop` | 停止服务（Windows 下结束整个进程树） |
| POST | `/services/:id/restart` | 重启服务 |
| POST | `/services/:id/build` | 仅执行编译命令（服务需处于停止状态） |
| POST | `/services/:id/install` | 仅执行安装命令（服务需处于停止状态） |
| GET | `/services/:id/logs?after=0` | 获取增量日志（`logs: [{ seq, t, level, text }]`）与运行时状态（含 `portReady`） |
| POST | `/services/:id/clear-logs` | 清空内存日志 |
| POST | `/projects/:id/services/start-all` | 按列表顺序启动项目下全部服务（可传 `{ "build": true }`）；`stop-all` 全部停止 |

> 服务配置保存在 `project_services` 表；日志与运行状态只保存在内存中，工作台重启后会清空并停止所有子进程。

### 资料库（本地 Markdown 文件夹）

工作台可以只读浏览本机任意文件夹里的 Markdown / 文本资料（卡片式资料夹 → 左侧目录切换阅读，支持全文搜索）。要帮用户挂载资料文件夹或查阅资料时可调用：

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/libraries` | 已挂载资料夹列表（含文档数、字数、索引分节 `groups`、文件夹层级树 `tree`、扁平阅读顺序 `ordered`、索引文件） |
| POST | `/libraries` | 添加资料夹。body: `{ "path": "D:/notes/wiki", "name": "可选显示名", "desc": "可选简介" }`，路径不存在或重复会报错 |
| PUT | `/libraries/:id` | 修改名称 / 简介 / 路径 |
| DELETE | `/libraries/:id` | 只移除登记，不删除磁盘文件 |
| GET | `/libraries/:id/doc?path=相对路径.md` | 读取单篇文档正文（仅 .md/.markdown/.txt，且必须在资料夹内） |
| GET | `/libraries/:id/search?q=关键词` | 资料夹内全文搜索，返回命中次数与上下文片段 |

> 结构约定：根目录放 `index.md`（或 `README.md` / `目录.md`）时，会按其中 `##/###` 分节与链接生成左侧目录和资料夹简介；未列入索引的文档归入「其它文档」。文档之间用相对链接（如 `[系统概述](系统概述.md)`）即可在阅读器内直接跳转。

### 数据洞察与导出

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/insights?days=30` | 数据洞察统计（`days` 取 7~90，默认 30，实际按 7/30/90 三档使用）。返回 `{ days, range, total, prevTotal, daily, byProject, byType, byModule, unassigned, weekday, todosDone, checkin }`：`range` 为 `{ start, end, prevStart, prevEnd }`，`total` / `prevTotal` 为本期与上期记录数（环比），`daily` 按日期升序，`byType` 按固定顺序（功能建设 / 功能修改 / 缺陷修复 / 优化重构 / 其他），`byModule` 为 Top 8 模块，`unassigned` 为未归属模块的记录数，`weekday` 按周一→周日排列，`checkin.streak` 为连续打卡天数 |
| GET | `/heatmap?days=365` | 热力图每日改动记录数 `{ days: [{ date, count }] }`（`days` 取 30~366） |
| GET | `/export/logs.csv` | 导出全部改动记录 CSV（表头：日期, 项目, 模块, 类型, 标题, 内容, 涉及页面） |

### 模板占位符（服务端自动生成时使用）

`{{date}}` 日期、`{{period}}` 周期、`{{count}}` 记录条数、`{{projectCount}}` 项目数、`{{sections}}` 按项目分组的记录、`{{projectsOverview}}` 全部项目状态一览。

## 四、注意事项

- 不要直接读写工作台数据库文件（`data/workbench.db`），一切通过 API。
- 所有日期使用本地日期，格式 `YYYY-MM-DD`。
- 日报对应"前一天"（今天打卡生成昨天的日报），周报对应上一个自然周（周一为起止首日，启动时自动补跑上周周报），月报按自然月、季报按自然季、年报按自然年。
- 项目名称保持与用户称呼一致，作为唯一标识。

## 五、示例：一次完整联动

```bash
# 1. 注册项目（存在则直接返回）
curl -X POST http://localhost:5175/api/projects/ensure \
  -H "Content-Type: application/json" \
  -d '{"name":"xx1项目","description":"电商后台"}'

# 2. 完成开发后写入记录（可按模块归属，并标注涉及页面）
curl -X POST http://localhost:5175/api/logs \
  -H "Content-Type: application/json" \
  -d '{"project_id":1,"type":"功能建设","title":"订单导出功能开发","content":"支持按日期范围导出 CSV","module_name":"订单管理","pages":"订单列表, 订单详情"}'

# 3. 更新进度
curl -X PUT http://localhost:5175/api/projects/1 \
  -H "Content-Type: application/json" \
  -d '{"progress":60,"status":"建设中"}'

# 4. 用户要日报时：取模板 → 组装 → 提交
curl -X POST http://localhost:5175/api/reports \
  -H "Content-Type: application/json" \
  -d '{"report_type":"daily","date":"2026-12-16","title":"工作日报 · 2026-12-16","content":"# 工作日报 · 2026-12-16\n\n## 今日概况\n\n- 改动记录 1 条\n\n### xx1项目\n\n- **[功能建设]** 订单导出功能开发\n"}'
```
