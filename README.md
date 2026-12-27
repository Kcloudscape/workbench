# 个人工作台 · Personal Workbench

> 把项目进度、待办、资料、报告与资讯，收进一块跑在本机的玻璃面板里。

`Node.js 22+` · `Vue 3` · `SQLite` · `本地优先` · `智能体友好`

个人工作台是一个本地运行的单页 Web 应用：你在一个目录里开发的所有项目，都可以在这里看到状态、进度、改动记录与里程碑；随手记的待办、收集的资料、本地的 Markdown 文档、RSS 资讯也会归到同一处。

它同时**为 AI 智能体而设计**：仓库里的 [`AGENTS.md`](AGENTS.md) 约定了完整的 API 契约，智能体在开发过程中会自动登记项目、写入改动记录、勾选里程碑，并按周期生成日报 / 周报 / 月报 / 季报 / 年报。你不需要手动整理流水账，打开工作台就是一份持续更新的工作档案。

所有数据只存在本机 `data/workbench.db` 里，无需登录、无需联网即可使用（资讯抓取与必应壁纸除外）。

## 界面预览

> 截图按文件名放在 [`docs/screenshots/`](docs/screenshots/) 下即可显示，清单见 [docs/screenshots/README.md](docs/screenshots/README.md)。

**项目驾驶舱** — 英雄区、今日简报、活跃热力图、跨项目动态与快捷入口

![项目驾驶舱](docs/screenshots/01-dashboard.png)

**项目工作台抽屉** — 时间线 / 模块 / 待办 / 里程碑 / 便签 / 资料 / 报告 / 运行，一项目一抽屉

![项目工作台抽屉](docs/screenshots/02-project-drawer.png)

**项目运行** — 登记前端 / 后端 / 微服务目录与命令，一键启停、编译、看实时日志

![项目运行](docs/screenshots/03-service-run.png)

**待办任务** — 今日 / 收件箱 / 即将到来 / 已完成，支持优先级、标签、重复任务与批量操作

![待办任务](docs/screenshots/04-todos.png)

**收集箱** — 粘贴链接自动抓取标题与摘要，可归属项目、一键转待办或便签

![收集箱](docs/screenshots/05-inbox.png)

**资料库** — 只读浏览本机 Markdown 文件夹，卡片式资料夹 + 左侧目录阅读

![资料库](docs/screenshots/06-library.png)

**报告中心** — 日 / 周 / 月 / 季 / 年报告，可改模板、筛选到具体日期、导出 Markdown

![报告中心](docs/screenshots/07-reports.png)

**数据洞察** — 记录趋势与环比、项目投入、类型构成、模块投入、星期节奏，以及备份与导出

![数据洞察](docs/screenshots/08-insights.png)

**备忘便签** — 便签墙，支持置顶、配色、标签、归档与回收站

![备忘便签](docs/screenshots/09-notes.png)

**资讯快报** — 聚合 RSS / 活动行，分科技新闻 / 行业快报 / 活动资讯，可收藏与投稿

![资讯快报](docs/screenshots/10-news.png)

## 功能一览

| 模块 | 入口 | 能做什么 |
|---|---|---|
| 项目驾驶舱 | `/` | 项目卡片（状态四色 / 进度自动计算 / 模块摘要）、今日简报、一年活跃热力图（点击某天弹出当日改动记录）、最近动态、进行中待办、快捷入口、全局搜索；点开项目进入工作台抽屉 |
| 项目模块 | 项目抽屉 → 模块 | 把项目拆成模块（如「登录认证」「用户管理」）；改动记录可归属模块并填写涉及页面，模块页签汇总每个模块改过哪些页面、哪些功能、近 30 天改动次数；支持重命名与删除（删除只解除归属，不删记录） |
| 项目运行 | 项目抽屉 → 运行 | 登记多个服务（前端 / 后端 / 微服务 / 其他）的目录、端口、启动 / 编译 / 安装命令与环境变量；单个或全部启停、重启、先编译再启动、端口就绪探测、实时增量日志 |
| 待办任务 | `/todos` | 今日 / 收件箱 / 即将到来 / 已完成四个视图；优先级、截止日期、标签、重复任务（完成自动生成下一次）；定时完成、批量改期 / 删除、一键转为改动记录 |
| 收集箱 | `/inbox` | 粘贴链接自动抓标题摘要，或保存纯文字片段；归属到项目；一键转待办或便签 |
| 资料库 | `/library` | 挂载本机任意 Markdown / 文本文件夹，只读浏览、不复制文件；左侧目录支持「索引分节」（按 `index.md`）与「文件夹层级」两种视图切换，文件夹可折叠展开并显示文档数；侧栏逐篇切换阅读，支持全文搜索、面包屑定位与文档内相对跳转 |
| 报告中心 | `/reports` | 按日 / 周 / 月 / 季 / 年聚合改动记录；模板占位符可编辑；日期选择器精确筛选周期；分页；导出 Markdown；每周自动补跑上周周报 |
| 数据洞察 | `/insights` | 近 7 / 30 / 90 天的改动趋势（每日柱状图 + 环比、迷你折线）、活跃天数 / 场均记录 / 单日最高 / 完成待办 / 连续打卡五项横带统计、项目投入、记录类型构成、模块投入（含未归属提示）、星期节奏；下载 SQLite 备份、导出改动记录 CSV |
| 备忘便签 | `/notes` | 便签墙，置顶、配色、标签、关联项目、搜索、归档、回收站（软删除可恢复） |
| 资讯快报 | `/news` | 定时抓取 RSS / Atom 与活动行 AI 活动检索页（每 30 分钟），自动归入科技新闻 / 行业快报 / 活动资讯；收藏、搜索、按来源筛选；按时间段清理旧资讯（预设区间 + 自定义起止日期，可保留已收藏，清理前预览条数）；管理订阅源；手动投稿；活动按近期优先排序 |
| 全局能力 | 任意页面 | `Ctrl + K` 命令面板：跨模块搜索与快捷跳转、每日打卡、一句话快速记录；壁纸（内置底纹 / 必应每日 / 本地图片与 Wallpaper Engine 壁纸文件夹，视频壁纸静音循环）与模糊、遮罩调节；390px 起的移动端自适应 |

几个值得一提的细节：

- **里程碑自动回写进度**：把项目拆成里程碑，勾选完成时项目百分比按完成率自动同步，不需要手算。
- **改动记录按模块归档**：记录可以归属到项目下的某个模块并填写涉及页面，汇总时不仅知道「改了什么」，还能知道「动了哪些页面」；热力图上的任意一天也可以点开查看当日全部改动。
- **改动记录驱动报告**：报告不是手写的，而是由所有项目的改动记录按周期聚合而来；智能体也可以按模板组装后直接提交。
- **服务运行只在本机**：默认监听 `127.0.0.1`；服务管理接口即使设置了 `HOST=0.0.0.0` 也只接受本机调用，避免远程执行任意命令。

## 技术栈

- **后端**：Node.js（≥ 22.5，用到内置 `node:sqlite`）+ Express，单文件路由 [`server.js`](server.js)，唯一 npm 依赖是 `express`
- **数据库**：SQLite（WAL 模式），表结构与迁移在 [`src/db.js`](src/db.js)，无需额外安装数据库
- **前端**：Vue 3 `<script setup>` + vue-router + Vite；Markdown 渲染用 marked + DOMPurify
- **UI**：手写暗色工业玻璃风格，三层 CSS token（`web/src/style.css`），自定义 `SelectMenu` / `DatePicker` / `CommandPalette` 组件
- **其他**：[`src/report.js`](src/report.js) 负责报告周期与模板，[`src/news.js`](src/news.js) 负责 RSS / 活动解析，[`src/runner.js`](src/runner.js) 负责子进程管理

## 快速开始

### 环境要求

- Node.js **22.5 或更高**（需要内置 `node:sqlite` 模块）
- npm，以及一个现代浏览器（Chrome / Edge 等）

### 安装与启动

```bash
git clone https://gitee.com/wisdom-clouds/workbench.git
cd workbench

npm install            # 后端依赖（只有 express）
npm install --prefix web   # 前端依赖
npm run build:web      # 构建前端到 web/dist

npm start              # 启动服务
```

打开 <http://localhost:5175> 即可使用。

Windows 上日常启动可以直接双击 **`start-workbench.bat`**：脚本会逐个探测本机可用的 Node（支持 `WORKBENCH_NODE` 指定路径），只有通过 `require('node:sqlite')` 实测的 Node 22+ 才会被采用，启动后自动打开浏览器。

### 开发模式

前后端分离热更新，开两个终端：

```bash
npm run dev:server   # 后端：http://localhost:5175
npm run dev:web      # 前端：http://localhost:5176，/api 自动代理到 5175
```

### 可选环境变量

| 变量 | 默认值 | 说明 |
|---|---|---|
| `PORT` | `5175` | 服务端口 |
| `HOST` | `127.0.0.1` | 监听地址；需要手机 / 同局域网访问时可设为 `0.0.0.0`（服务运行管理仍仅本机可用） |
| `WORKBENCH_NODE` | — | 仅 `start-workbench.bat` 使用：指定 Node 可执行文件的完整路径 |

## 与智能体协作

把要开发的项目放在 `projects/` 目录下，智能体进入该项目工作时会读取根目录的 [`AGENTS.md`](AGENTS.md)，按约定把开发过程同步到工作台。典型的联动只有三步：

```bash
# 1. 登记项目（已存在则直接返回）
curl -X POST http://localhost:5175/api/projects/ensure \
  -H "Content-Type: application/json" \
  -d '{"name":"示例项目","description":"一句话说明"}'

# 2. 完成一个功能点，写入改动记录
curl -X POST http://localhost:5175/api/logs \
  -H "Content-Type: application/json" \
  -d '{"project_id":1,"type":"功能建设","title":"订单导出功能开发","content":"支持按日期范围导出 CSV"}'

# 3. 需要日报时，取模板组装后提交（或让工作台自动生成）
curl -X POST http://localhost:5175/api/reports \
  -H "Content-Type: application/json" \
  -d '{"report_type":"daily","date":"2026-12-24","title":"工作日报 · 2026-12-24","content":"# 工作日报 · 2026-12-24\n\n..."}'
```

`AGENTS.md` 里还有项目、里程碑、待办、便签、收集箱、资料库、资讯快报、服务运行等全部接口说明与字段取值，可以直接发给任意编码智能体。约定只有一条硬规则：**智能体不直接读写数据库文件，一切通过 API**。

## 目录结构

```text
workbench/
├─ server.js              # Express 后端：全部 API 路由 + 静态资源 + 单页回退
├─ src/
│  ├─ db.js               # node:sqlite 建表、旧库迁移、预置订阅源与报告模板
│  ├─ report.js           # 日 / 周 / 月 / 季 / 年报周期计算与模板渲染
│  ├─ news.js             # RSS / Atom 解析、活动行检索、分类与定时刷新
│  └─ runner.js           # 项目服务进程管理：启停、编译、日志、端口探测
├─ web/                   # Vue 3 + Vite 前端
│  ├─ index.html
│  ├─ vite.config.js
│  └─ src/
│     ├─ views/           # 8 个页面：项目 / 待办 / 收集 / 资料 / 报告 / 洞察 / 备忘 / 资讯
│     ├─ components/      # SelectMenu / DatePicker / CommandPalette
│     ├─ router.js
│     ├─ api.js
│     └─ style.css        # 设计 token 与全部样式
├─ projects/              # 项目工作区（实际项目内容不进 Git）
│  ├─ AGENTS.md           # 指向上级接入说明
│  └─ README.md
├─ docs/screenshots/      # README 截图目录
├─ data/                  # 本地数据库 workbench.db（不进 Git）
├─ AGENTS.md              # 写给智能体的接入说明与完整 API 契约
├─ start-workbench.bat    # Windows 一键启动脚本
└─ package.json
```

## 数据与隐私

- 数据库、项目工作区内容、本地壁纸、编辑器工作区数据都已写入 `.gitignore`，**不会随仓库提交**。
- 服务默认只监听 `127.0.0.1`；命令执行相关的服务管理接口强制校验来源为本机回环地址。
- 「数据洞察 → 下载数据库备份」会导出一份完整的 SQLite 文件；「导出改动记录 CSV」适合拿去做二次分析。
- 公开分享截图前，请确认画面里没有私人项目名、路径或联系方式（见 [`docs/screenshots/README.md`](docs/screenshots/README.md)）。

## 常见问题

**为什么必须 Node 22.5+？**
存储层用的是 Node 内置的 `node:sqlite`，不依赖任何原生编译模块；Node 22.5 起该模块才可用（启动时可能打印一条 ExperimentalWarning，属正常现象）。`start-workbench.bat` 会自动跳过系统里其它软件自带的旧版 Node。

**前端打开是空白 / 404？**
先执行一次 `npm run build:web` 生成 `web/dist`，再 `npm start`。

**资讯里某个订阅源一直失败？**
部分站点会限制抓取或偶尔返回 5xx。在资讯页右侧订阅源列表点「停」即可暂停该源，也可以删除后换成别的 RSS / Atom 地址重新添加，不影响其它来源。旧版预置的雷峰网源因长期 502 已自动替换为虎嗅。

**项目的服务运行有什么限制？**
命令依赖系统 PATH 中的 `node` / `java` / `go` 等环境；运行日志与状态保存在内存里，工作台重启后会清空并停止所有子进程。适合本地开发时一键拉起几个前端 / 后端服务，不做容器编排与健康检查。

**本地壁纸怎么放？能用视频壁纸吗？**
把图片直接放进工作台根目录的 `wallpapers/` 即可；也可以把 Wallpaper Engine 创意工坊的壁纸文件夹（如 `431960/<壁纸ID>/`，里面通常有 `project.json`、视频文件和 `preview.jpg`）整个复制到 `wallpapers/` 下，刷新后在「外观 → 本地壁纸」里选择。视频类壁纸（`"type": "video"`）会自动静音循环播放，封面用 `preview.jpg`；场景类（scene / pkg）浏览器无法渲染，会退化成静态预览图。`wallpapers/` 整个目录已在 `.gitignore` 中，不会随仓库提交。

**端口 5175 被占用？**
设置环境变量后重启即可：`set PORT=5180 && npm start`（PowerShell 用 `$env:PORT=5180; npm start`）。

## 参与与反馈

- 接入方式、接口契约有调整时，请同步更新 [`AGENTS.md`](AGENTS.md)。
- 欢迎提 Issue 或 Pull Request：<https://gitee.com/wisdom-clouds/workbench>
