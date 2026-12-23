# AGENTS.md — 个人工作台接入说明（写给智能体）

你是被用户用来开发项目的智能体。用户有一套本地运行的个人工作台（Node + Vue + SQLite），用于集中管理所有项目的状态、进度、改动记录，并生成日报/月报/季报/年报。**你在本工作区开发任何项目时，请按本文档与工作台联动**，把工作过程同步进工作台。

## 一、工作台服务

- 地址：`http://localhost:5175`
- 启动方式：在本目录（工作台根目录）执行 `npm start`
- 健康检查：`GET http://localhost:5175/api/stats/overview`，返回 JSON 即为在线
- 若未在线：先启动服务（`npm start`，在后台运行即可），再进行联动；如果无法启动，跳过联动并在回复中说明

## 二、你要做的事（工作流）

1. **开始工作前**：确保当前项目已在工作台登记（不存在则自动创建），拿到 `project_id`。
2. **工作过程中**：每完成一个功能点 / 修改 / 修复 / 优化，立即写入一条改动记录（带日期、类型、标题）。宁可多条小记录，不要攒成一条大记录。
3. **工作结束时**：更新项目状态与进度百分比。
4. **用户要日报时**：先读取报告中心的模板，按模板要求的格式组装内容，提交为日报。无改动记录的日子照常生成，正文写明"当日无改动记录"。

## 三、API 约定（均为 JSON，前缀 `http://localhost:5175/api`）

### 项目

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/projects` | 全部项目（含最新动态、记录数） |
| POST | `/projects/ensure` | 按名称注册，**不存在则创建**。body: `{ "name": "xx1项目", "description": "可选", "status": "建设中", "progress": 0 }` → 返回项目对象（含 id） |
| PUT | `/projects/:id` | 更新。body 可含 `status`（建设中/修改中/已完成/暂停）、`progress`(0-100)、`description` |

### 改动记录

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/logs` | 单条。body: `{ "project_id": 1, "log_date": "2026-12-17", "type": "功能建设", "title": "xx功能开发", "content": "细节（可选）" }` |
| POST | `/logs/bulk` | 批量。body: `{ "logs": [ { "project_name": "xx1项目", "log_date": "...", "type": "...", "title": "...", "content": "..." }, ... ] }`，`project_name` 不存在会自动注册 |
| GET | `/logs?project_id=1&start=2026-12-01&end=2026-12-17` | 查询记录 |

`type` 取值：`功能建设` / `功能修改` / `缺陷修复` / `优化重构` / `其他`

### 报告

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/templates?type=daily` | 取模板（type: daily/monthly/quarterly/yearly），看 `content` 字段里的占位符与格式要求 |
| POST | `/reports` | **提交 agent 组装好的报告**。body: `{ "report_type": "daily", "date": "2026-12-16", "title": "工作日报 · 2026-12-16", "content": "完整 Markdown 正文" }`，同类型同周期重复提交会覆盖 |
| GET | `/reports?type=daily` | 报告列表 |
| POST | `/reports/generate` | 让工作台服务端按模板自动聚合生成（不想自己组装时用）。body: `{ "type": "daily", "date": "2026-12-16" }` |

### 待办任务

用户让你安排事项、记录 TODO 时，写入工作台的待办模块：

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/todos` | 新增待办。body: `{ "content": "修复登录超时", "due_date": "2026-12-25", "project_id": 1, "priority": 2 }`，`priority`: 0 低 / 1 中 / 2 高，`due_date` 可选 |
| GET | `/todos` | 待办列表（含关联项目名） |
| PUT | `/todos/:id` | 更新（可改内容/日期/优先级，`done: true` 标记完成） |

### AI 活动雷达（活动聚合）

当用户让你关注/整理 AI 平台活动（免费积分、token 额度、限时活动等）时，提交到工作台的 AI 活动雷达页：

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/ai/activities` | 提交活动。body: `{ "platform": "豆包", "title": "12月签到送积分", "url": "活动链接", "reward": "奖励描述", "end_date": "2026-12-31" }` |
| GET | `/ai/activities` | 活动列表 |
| PUT | `/ai/activities/:id` | 更新活动信息 |
| DELETE | `/ai/activities/:id` | 删除已过期/失效的活动 |

`platform` 需与平台卡片的名称一致（可用 `GET /ai/platforms` 查看已有平台）。

### 模板占位符（服务端自动生成时使用）

`{{date}}` 日期、`{{period}}` 周期、`{{count}}` 记录条数、`{{projectCount}}` 项目数、`{{sections}}` 按项目分组的记录、`{{projectsOverview}}` 全部项目状态一览。

## 四、注意事项

- 不要直接读写工作台数据库文件（`data/workbench.db`），一切通过 API。
- 所有日期使用本地日期，格式 `YYYY-MM-DD`。
- 日报对应"前一天"（今天打卡生成昨天的日报），月报按自然月、季报按自然季、年报按自然年。
- 项目名称保持与用户称呼一致，作为唯一标识。

## 五、示例：一次完整联动

```bash
# 1. 注册项目（存在则直接返回）
curl -X POST http://localhost:5175/api/projects/ensure \
  -H "Content-Type: application/json" \
  -d '{"name":"xx1项目","description":"电商后台"}'

# 2. 完成开发后写入记录
curl -X POST http://localhost:5175/api/logs \
  -H "Content-Type: application/json" \
  -d '{"project_id":1,"type":"功能建设","title":"订单导出功能开发","content":"支持按日期范围导出 CSV"}'

# 3. 更新进度
curl -X PUT http://localhost:5175/api/projects/1 \
  -H "Content-Type: application/json" \
  -d '{"progress":60,"status":"建设中"}'

# 4. 用户要日报时：取模板 → 组装 → 提交
curl -X POST http://localhost:5175/api/reports \
  -H "Content-Type: application/json" \
  -d '{"report_type":"daily","date":"2026-12-16","title":"工作日报 · 2026-12-16","content":"# 工作日报 · 2026-12-16\n\n## 今日概况\n\n- 改动记录 1 条\n\n### xx1项目\n\n- **[功能建设]** 订单导出功能开发\n"}'
```
