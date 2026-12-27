const path = require('path');
const fs = require('fs');

// node:sqlite 需要 Node.js 22.5+：版本过低时给出明确提示，而不是直接抛出模块找不到的堆栈
let DatabaseSync;
try {
  ({ DatabaseSync } = require('node:sqlite'));
} catch {
  console.error(`[ERROR] 当前 Node.js 版本为 ${process.versions.node}，内置 node:sqlite 不可用。`);
  console.error('        个人工作台需要 Node.js 22.5 或更高版本，请升级后重试（https://nodejs.org/）。');
  process.exit(1);
}

// 数据库统一放在项目根目录 data/ 下（复制走就是备份）
const DATA_DIR = path.join(__dirname, '..', 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

// 历史版本曾把库建在 src/data，自动迁移到根目录 data/
const OLD_DATA_DIR = path.join(__dirname, 'data');
try {
  if (fs.existsSync(path.join(OLD_DATA_DIR, 'workbench.db'))) {
    for (const f of fs.readdirSync(OLD_DATA_DIR)) {
      fs.renameSync(path.join(OLD_DATA_DIR, f), path.join(DATA_DIR, f));
    }
    fs.rmdirSync(OLD_DATA_DIR);
  }
} catch { /* 旧库被占用时下次启动再迁 */ }

const db = new DatabaseSync(path.join(DATA_DIR, 'workbench.db'));
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  status TEXT DEFAULT '建设中',
  progress INTEGER DEFAULT 0,
  sort INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  updated_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS project_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  log_date TEXT NOT NULL,
  type TEXT DEFAULT '功能建设',
  title TEXT NOT NULL,
  content TEXT DEFAULT '',
  module_id INTEGER,
  pages TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

-- 项目模块：按模块归类改动记录（如 用户管理 / 订单中心 / 支付）
CREATE TABLE IF NOT EXISTS project_modules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sort INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS report_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  report_type TEXT NOT NULL,
  content TEXT NOT NULL,
  is_default INTEGER DEFAULT 0,
  updated_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  report_type TEXT NOT NULL,
  period_key TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  source_count INTEGER DEFAULT 0,
  manual INTEGER DEFAULT 0,
  generated_at TEXT DEFAULT (datetime('now','localtime')),
  UNIQUE(report_type, period_key)
);

CREATE TABLE IF NOT EXISTS checkins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  checkin_date TEXT NOT NULL UNIQUE,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  content TEXT NOT NULL,
  pinned INTEGER DEFAULT 0,
  color TEXT DEFAULT '',
  tags TEXT DEFAULT '',
  project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  archived INTEGER DEFAULT 0,
  deleted_at TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  updated_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS todos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  content TEXT NOT NULL,
  project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  due_date TEXT,
  priority INTEGER DEFAULT 1,
  done INTEGER DEFAULT 0,
  done_date TEXT,
  tags TEXT DEFAULT '',
  repeat TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now','localtime')),
  updated_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS milestones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  done INTEGER DEFAULT 0,
  done_date TEXT,
  sort INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  kind TEXT DEFAULT 'quick',
  title TEXT NOT NULL,
  url TEXT DEFAULT '',
  summary TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS novels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  author TEXT DEFAULT '',
  file_path TEXT NOT NULL,
  progress_chapter INTEGER DEFAULT 0,
  progress_offset REAL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS music_tracks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  artist TEXT DEFAULT '',
  album TEXT DEFAULT '',
  file_path TEXT NOT NULL,
  duration REAL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

-- 项目服务：配置本机前端/后端/微服务的目录与安装、编译、启动命令
CREATE TABLE IF NOT EXISTS project_services (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT DEFAULT 'frontend',
  dir TEXT NOT NULL,
  install_cmd TEXT DEFAULT '',
  build_cmd TEXT DEFAULT '',
  start_cmd TEXT NOT NULL,
  port INTEGER,
  env TEXT DEFAULT '',
  auto_build INTEGER DEFAULT 0,
  sort INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  updated_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE INDEX IF NOT EXISTS idx_services_project ON project_services(project_id);

-- 资讯快报：订阅源（RSS/Atom）与抓取到的条目
CREATE TABLE IF NOT EXISTS news_sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  url TEXT NOT NULL UNIQUE,
  category TEXT DEFAULT 'news',
  enabled INTEGER DEFAULT 1,
  sort INTEGER DEFAULT 0,
  last_fetch_at TEXT,
  last_status TEXT DEFAULT '',
  last_error TEXT DEFAULT '',
  last_count INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS news_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_id INTEGER REFERENCES news_sources(id) ON DELETE SET NULL,
  source TEXT DEFAULT '',
  category TEXT DEFAULT 'news',
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  summary TEXT DEFAULT '',
  tags TEXT DEFAULT '',
  starred INTEGER DEFAULT 0,
  published_at TEXT,
  fetched_at TEXT DEFAULT (datetime('now','localtime'))
);

-- 资料库：接入本机 Markdown 文件夹（只记录路径，不复制文件）
CREATE TABLE IF NOT EXISTS libraries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  path TEXT NOT NULL,
  desc TEXT DEFAULT '',
  sort INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE INDEX IF NOT EXISTS idx_logs_date ON project_logs(log_date);
CREATE INDEX IF NOT EXISTS idx_logs_project ON project_logs(project_id);
CREATE INDEX IF NOT EXISTS idx_reports_period ON reports(report_type, period_key);
CREATE INDEX IF NOT EXISTS idx_news_published ON news_items(published_at);
CREATE INDEX IF NOT EXISTS idx_news_category ON news_items(category);
CREATE INDEX IF NOT EXISTS idx_todos_done ON todos(done, due_date);
CREATE INDEX IF NOT EXISTS idx_links_kind ON links(kind, project_id);
CREATE INDEX IF NOT EXISTS idx_milestones_project ON milestones(project_id);
CREATE INDEX IF NOT EXISTS idx_modules_project ON project_modules(project_id);
`);

// 旧库迁移：notes 补列；todos 补列；资讯补列；清理已下线模块的表
for (const sql of [
  "ALTER TABLE notes ADD COLUMN color TEXT DEFAULT ''",
  "ALTER TABLE notes ADD COLUMN tags TEXT DEFAULT ''",
  "ALTER TABLE notes ADD COLUMN project_id INTEGER",
  "ALTER TABLE notes ADD COLUMN archived INTEGER DEFAULT 0",
  "ALTER TABLE notes ADD COLUMN deleted_at TEXT",
  "ALTER TABLE todos ADD COLUMN tags TEXT DEFAULT ''",
  "ALTER TABLE todos ADD COLUMN repeat TEXT DEFAULT ''",
  "ALTER TABLE news_items ADD COLUMN source_id INTEGER",
  "ALTER TABLE news_items ADD COLUMN tags TEXT DEFAULT ''",
  "ALTER TABLE news_items ADD COLUMN starred INTEGER DEFAULT 0",
  "ALTER TABLE project_logs ADD COLUMN module_id INTEGER",
  "ALTER TABLE project_logs ADD COLUMN pages TEXT DEFAULT ''"
]) {
  try { db.exec(sql); } catch (e) { /* 列已存在 */ }
}
try { db.exec('CREATE INDEX IF NOT EXISTS idx_logs_module ON project_logs(module_id)'); } catch (e) { /* 忽略 */ }
try { db.exec("UPDATE news_items SET category = 'news' WHERE category IS NULL OR category NOT IN ('news','industry','event')"); } catch (e) { /* 忽略 */ }
try { db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_news_url ON news_items(url)'); } catch (e) { /* 旧数据有重复链接时跳过 */ }
try { db.exec('CREATE INDEX IF NOT EXISTS idx_news_source ON news_items(source_id)'); } catch (e) { /* 忽略 */ }
for (const t of ['analyses', 'ai_platforms', 'ai_checkins', 'ai_activities']) {
  try { db.exec(`DROP TABLE IF EXISTS ${t}`); } catch (e) { /* 忽略 */ }
}

const defaultTemplates = [
  {
    name: '默认日报模板', report_type: 'daily', is_default: 1,
    content: `# 工作日报 · {{date}}

## 今日概况

- 改动记录：{{count}} 条
- 涉及项目：{{projectCount}} 个

{{sections}}

## 项目当前状态

{{projectsOverview}}

---
> 本日报由工作台根据改动记录自动生成。`
  },
  {
    name: '默认周报模板', report_type: 'weekly', is_default: 1,
    content: `# 工作周报 · {{period}}

## 本周概况

- 改动记录：{{count}} 条
- 涉及项目：{{projectCount}} 个

{{sections}}

## 项目当前状态

{{projectsOverview}}

---
> 本周报由工作台根据改动记录自动生成。`
  },
  {
    name: '默认月报模板', report_type: 'monthly', is_default: 1,
    content: `# 工作月报 · {{period}}

## 本月概况

- 改动记录：{{count}} 条
- 涉及项目：{{projectCount}} 个

{{sections}}

---
> 本月报由工作台根据改动记录自动生成。`
  },
  {
    name: '默认季报模板', report_type: 'quarterly', is_default: 1,
    content: `# 工作季报 · {{period}}

## 本季概况

- 改动记录：{{count}} 条
- 涉及项目：{{projectCount}} 个

{{sections}}

---
> 本季报由工作台根据改动记录自动生成。`
  },
  {
    name: '默认年度汇总模板', report_type: 'yearly', is_default: 1,
    content: `# 年度工作汇总 · {{period}}

## 本年概况

- 改动记录：{{count}} 条
- 涉及项目：{{projectCount}} 个

{{sections}}

---
> 本汇总由工作台根据改动记录自动生成。`
  }
];

const tplCount = db.prepare('SELECT COUNT(*) AS c FROM report_templates').get();
if (tplCount.c === 0) {
  const ins = db.prepare('INSERT INTO report_templates (name, report_type, content, is_default) VALUES (?, ?, ?, ?)');
  for (const t of defaultTemplates) ins.run(t.name, t.report_type, t.content, t.is_default);
}
// 旧库补周报模板
const weeklyTplCount = db.prepare("SELECT COUNT(*) AS c FROM report_templates WHERE report_type = 'weekly'").get().c;
if (weeklyTplCount === 0) {
  db.prepare('INSERT INTO report_templates (name, report_type, content, is_default) VALUES (?, ?, ?, 1)')
    .run('默认周报模板', 'weekly', defaultTemplates.find(t => t.report_type === 'weekly').content);
}

// 预置资讯订阅源（可在页面里增删、停用）
const newsSrcCount = db.prepare('SELECT COUNT(*) AS c FROM news_sources').get().c;
if (newsSrcCount === 0) {
  const ins = db.prepare('INSERT OR IGNORE INTO news_sources (name, url, category, sort) VALUES (?, ?, ?, ?)');
  [
    ['量子位', 'https://www.qbitai.com/feed', 'news'],
    ['虎嗅', 'https://www.huxiu.com/rss/0.xml', 'news'],
    ['IT之家', 'https://www.ithome.com/rss/', 'news'],
    ['爱范儿', 'https://www.ifanr.com/feed', 'news'],
    ['少数派', 'https://sspai.com/feed', 'news'],
    ['InfoQ 中文', 'https://www.infoq.cn/feed', 'news'],
    ['开源中国', 'https://www.oschina.net/news/rss', 'news'],
    ['199IT', 'https://www.199it.com/feed', 'industry'],
    ['钛媒体', 'https://www.tmtpost.com/rss.xml', 'industry']
  ].forEach((s, i) => ins.run(s[0], s[1], s[2], i));
}

// 预置 AI 活动来源（活动行检索页：AI / 大模型 / 人工智能 / AI 大会）；用 app_meta 保证只补一次
db.exec(`CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT)`);
const hdxSeeded = db.prepare("SELECT value FROM app_meta WHERE key = 'hdx_event_sources_v1'").get();
if (!hdxSeeded) {
  const eventSeeds = [
    ['AI 活动 · 活动行', 'https://www.huodongxing.com/search?qs=AI'],
    ['AI 大会 · 活动行', 'https://www.huodongxing.com/search?qs=' + encodeURIComponent('AI 大会')],
    ['大模型活动 · 活动行', 'https://www.huodongxing.com/search?qs=' + encodeURIComponent('大模型')],
    ['人工智能大会 · 活动行', 'https://www.huodongxing.com/search?qs=' + encodeURIComponent('人工智能')]
  ];
  const ins = db.prepare('INSERT OR IGNORE INTO news_sources (name, url, category, sort) VALUES (?, ?, ?, ?)');
  eventSeeds.forEach((s, i) => ins.run(s[0], s[1], 'event', 20 + i));
  try { db.prepare("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('hdx_event_sources_v1', '1')").run(); } catch (e) { /* 忽略 */ }
}

// 旧版预置的「雷峰网」RSS 长期返回 502，自动替换为可用的虎嗅（用户自行改过的不动）
const deadLeiphone = db.prepare("SELECT id FROM news_sources WHERE name = '雷峰网' AND url = 'https://www.leiphone.com/feed'").get();
const leiphoneSwapped = db.prepare("SELECT value FROM app_meta WHERE key = 'replace_leiphone_v1'").get();
if (deadLeiphone && !leiphoneSwapped) {
  const dup = db.prepare("SELECT id FROM news_sources WHERE url = 'https://www.huxiu.com/rss/0.xml'").get();
  if (dup) {
    db.prepare('DELETE FROM news_sources WHERE id = ?').run(deadLeiphone.id);
  } else {
    db.prepare("UPDATE news_sources SET name = ?, url = ?, last_status = '', last_error = '', last_fetch_at = NULL, last_count = 0 WHERE id = ?")
      .run('虎嗅', 'https://www.huxiu.com/rss/0.xml', deadLeiphone.id);
  }
  try { db.prepare("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('replace_leiphone_v1', '1')").run(); } catch (e) { /* 忽略 */ }
}

module.exports = db;
