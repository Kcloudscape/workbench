const express = require('express');
const fs = require('fs');
const path = require('path');
const db = require('./src/db');
const { generateReport, periodInfo, todayStr, addDays, weekStart, checkinStreak } = require('./src/report');
const news = require('./src/news');
const runner = require('./src/runner');

const app = express();
app.use(express.json({ limit: '2mb' }));

const api = express.Router();

// 命令执行相关接口只允许本机访问（即使通过 HOST=0.0.0.0 暴露给局域网，也无法远程执行命令）
function isLoopback(req) {
  const ip = req.ip || req.socket?.remoteAddress || '';
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}
api.use((req, res, next) => {
  const p = req.originalUrl || req.url || '';
  if ((p.startsWith('/api/services') || /^\/api\/projects\/\d+\/services/.test(p)) && !isLoopback(req)) {
    return res.status(403).json({ error: '服务运行管理仅允许本机访问' });
  }
  next();
});

const REPORT_TYPES = ['daily', 'weekly', 'monthly', 'quarterly', 'yearly'];
const TODO_REPEATS = ['', 'daily', 'weekly', 'monthly'];

// 标签统一为逗号分隔字符串
function cleanTags(tags) {
  if (!tags) return '';
  if (Array.isArray(tags)) tags = tags.join(',');
  return String(tags).split(/[,，]/).map(s => s.trim()).filter(Boolean).slice(0, 8).join(',');
}

function cleanRepeat(v) {
  const s = String(v || '').trim();
  return TODO_REPEATS.includes(s) ? s : '';
}

// 涉及页面：逗号/顿号分隔、去重、限长
function cleanPages(v) {
  if (!v) return '';
  if (Array.isArray(v)) v = v.join(',');
  const seen = new Set();
  const out = [];
  for (const s of String(v).split(/[,，、]/).map(x => x.trim()).filter(Boolean)) {
    if (seen.has(s)) continue;
    seen.add(s);
    out.push(s.slice(0, 40));
    if (out.length >= 12) break;
  }
  return out.join(',');
}

// 解析记录所属模块：module_id 优先；只知道 module_name 时按项目内名称查找，找不到则创建
function resolveModule(projectId, moduleId, moduleName) {
  const pid = Number(projectId);
  if (!pid) return { id: null };
  if (moduleId !== undefined && moduleId !== null && moduleId !== '') {
    const m = db.prepare('SELECT id FROM project_modules WHERE id = ? AND project_id = ?').get(Number(moduleId), pid);
    if (!m) return { error: '所选模块不在这个项目里' };
    return { id: m.id };
  }
  const name = String(moduleName || '').trim().slice(0, 40);
  if (!name) return { id: null };
  let m = db.prepare('SELECT id FROM project_modules WHERE project_id = ? AND name = ?').get(pid, name);
  if (!m) {
    const max = db.prepare('SELECT MAX(sort) AS s FROM project_modules WHERE project_id = ?').get(pid).s;
    const r = db.prepare('INSERT INTO project_modules (project_id, name, sort) VALUES (?, ?, ?)')
      .run(pid, name, (max === null || max === undefined ? -1 : max) + 1);
    m = { id: Number(r.lastInsertRowid) };
  }
  return { id: m.id };
}

// 链接规范化：补全协议并校验
function normalizeUrl(input) {
  let s = String(input || '').trim();
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  try {
    const u = new URL(s);
    if (!u.hostname.includes('.')) return '';
    return u.href;
  } catch { return ''; }
}

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

function decodeEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}

// 从 HTML 里提取标题与描述（不引第三方依赖）
function extractMeta(html) {
  const title = decodeEntities((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '').replace(/\s+/g, ' ').trim();
  let desc = '';
  const metas = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of metas) {
    const name = (tag.match(/\b(?:name|property)\s*=\s*["']([^"']+)["']/i) || [])[1] || '';
    if (/^(description|og:description|twitter:description)$/i.test(name.trim())) {
      desc = decodeEntities((tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i) || [])[1] || '').replace(/\s+/g, ' ').trim();
      if (desc) break;
    }
  }
  return { title: title.slice(0, 120), summary: desc.slice(0, 240) };
}

async function fetchLinkMeta(url) {
  try {
    const r = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(6000),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; PersonalWorkbench/1.0)' }
    });
    if (!r.ok) return null;
    const ct = r.headers.get('content-type') || '';
    if (!ct.includes('html')) return null;
    const html = (await r.text()).slice(0, 200000);
    return extractMeta(html);
  } catch { return null; }
}

function syncProgressFromMilestones(projectId) {
  const total = db.prepare('SELECT COUNT(*) AS c FROM milestones WHERE project_id = ?').get(projectId).c;
  if (!total) return;
  const done = db.prepare('SELECT COUNT(*) AS c FROM milestones WHERE project_id = ? AND done = 1').get(projectId).c;
  db.prepare("UPDATE projects SET progress = ?, updated_at = datetime('now','localtime') WHERE id = ?")
    .run(Math.round((done / total) * 100), projectId);
}

function nextRepeatDate(baseDate, repeat) {
  const d = new Date((baseDate || todayStr()) + 'T00:00:00');
  if (repeat === 'daily') d.setDate(d.getDate() + 1);
  else if (repeat === 'weekly') d.setDate(d.getDate() + 7);
  else if (repeat === 'monthly') {
    const day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + 1);
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, last));
  }
  return todayStr(d);
}

// ---------- 项目 ----------
api.get('/projects', (req, res) => {
  const projects = db.prepare(`
    SELECT p.*,
      (SELECT title FROM project_logs pl WHERE pl.project_id = p.id ORDER BY pl.log_date DESC, pl.id DESC LIMIT 1) AS latest_log_title,
      (SELECT log_date FROM project_logs pl WHERE pl.project_id = p.id ORDER BY pl.log_date DESC, pl.id DESC LIMIT 1) AS latest_log_date,
      (SELECT COUNT(*) FROM project_logs pl WHERE pl.project_id = p.id) AS log_count,
      (SELECT COUNT(*) FROM project_modules m WHERE m.project_id = p.id) AS module_count,
      (SELECT COUNT(*) FROM milestones m WHERE m.project_id = p.id) AS milestone_total,
      (SELECT COUNT(*) FROM milestones m WHERE m.project_id = p.id AND m.done = 1) AS milestone_done,
      (SELECT COUNT(*) FROM todos t WHERE t.project_id = p.id AND t.done = 0) AS open_todos
    FROM projects p ORDER BY p.sort, p.id
  `).all();
  const mods = db.prepare(`
    SELECT m.id, m.project_id, m.name,
      (SELECT COUNT(*) FROM project_logs pl WHERE pl.module_id = m.id) AS log_count
    FROM project_modules m ORDER BY m.sort, m.id
  `).all();
  const byProject = new Map();
  for (const m of mods) {
    if (!byProject.has(m.project_id)) byProject.set(m.project_id, []);
    byProject.get(m.project_id).push({ id: m.id, name: m.name, log_count: m.log_count });
  }
  for (const p of projects) {
    p.modules = (byProject.get(p.id) || []).sort((a, b) => b.log_count - a.log_count || a.id - b.id);
  }
  res.json(projects);
});

api.post('/projects', (req, res) => {
  const { name, description = '', status = '建设中', progress = 0 } = req.body || {};
  if (!name || !name.trim()) return res.status(400).json({ error: '项目名称不能为空' });
  const r = db.prepare('INSERT INTO projects (name, description, status, progress) VALUES (?, ?, ?, ?)')
    .run(name.trim(), description, status, Math.max(0, Math.min(100, Number(progress) || 0)));
  res.json(db.prepare('SELECT * FROM projects WHERE id = ?').get(r.lastInsertRowid));
});

function ensureProject(name, description = '', status = '建设中', progress = 0) {
  let p = db.prepare('SELECT * FROM projects WHERE name = ?').get(name.trim());
  if (!p) {
    const r = db.prepare('INSERT INTO projects (name, description, status, progress) VALUES (?, ?, ?, ?)')
      .run(name.trim(), description, status, Math.max(0, Math.min(100, Number(progress) || 0)));
    p = db.prepare('SELECT * FROM projects WHERE id = ?').get(r.lastInsertRowid);
  }
  return p;
}

// 按名称注册项目：不存在则创建（agent 接入专用）
api.post('/projects/ensure', (req, res) => {
  const { name, description = '', status = '建设中', progress = 0 } = req.body || {};
  if (!name || !name.trim()) return res.status(400).json({ error: '项目名称不能为空' });
  res.json(ensureProject(name, description, status, progress));
});

api.put('/projects/:id', (req, res) => {
  const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!p) return res.status(404).json({ error: '项目不存在' });
  const b = req.body || {};
  const next = {
    name: b.name !== undefined ? b.name : p.name,
    description: b.description !== undefined ? b.description : p.description,
    status: b.status !== undefined ? b.status : p.status,
    progress: b.progress !== undefined ? Math.max(0, Math.min(100, Number(b.progress) || 0)) : p.progress,
    sort: b.sort !== undefined ? b.sort : p.sort
  };
  db.prepare(`UPDATE projects SET name = ?, description = ?, status = ?, progress = ?, sort = ?, updated_at = datetime('now','localtime') WHERE id = ?`)
    .run(next.name, next.description, next.status, next.progress, next.sort, p.id);
  res.json(db.prepare('SELECT * FROM projects WHERE id = ?').get(p.id));
});

api.delete('/projects/:id', (req, res) => {
  // 先停掉该项目下所有运行中的服务，再删除项目（级联删除服务配置）
  const svcRows = db.prepare('SELECT id FROM project_services WHERE project_id = ?').all(req.params.id);
  for (const s of svcRows) runner.stopService(s.id);
  db.prepare('DELETE FROM projects WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ---------- 项目模块 ----------
api.post('/projects/:id/modules', (req, res) => {
  const p = db.prepare('SELECT id FROM projects WHERE id = ?').get(req.params.id);
  if (!p) return res.status(404).json({ error: '项目不存在' });
  const name = String((req.body || {}).name || '').trim().slice(0, 40);
  if (!name) return res.status(400).json({ error: '请填写模块名称' });
  const dup = db.prepare('SELECT id FROM project_modules WHERE project_id = ? AND name = ?').get(p.id, name);
  if (dup) return res.status(409).json({ error: '这个项目里已经有同名模块了' });
  const max = db.prepare('SELECT MAX(sort) AS s FROM project_modules WHERE project_id = ?').get(p.id).s;
  const r = db.prepare('INSERT INTO project_modules (project_id, name, sort) VALUES (?, ?, ?)')
    .run(p.id, name, (max === null || max === undefined ? -1 : max) + 1);
  res.json({ ...db.prepare('SELECT * FROM project_modules WHERE id = ?').get(r.lastInsertRowid), log_count: 0 });
});

api.put('/modules/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM project_modules WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: '模块不存在' });
  const name = String((req.body || {}).name ?? row.name).trim().slice(0, 40);
  if (!name) return res.status(400).json({ error: '模块名称不能为空' });
  const dup = db.prepare('SELECT id FROM project_modules WHERE project_id = ? AND name = ? AND id != ?').get(row.project_id, name, row.id);
  if (dup) return res.status(409).json({ error: '这个项目里已经有同名模块了' });
  db.prepare('UPDATE project_modules SET name = ? WHERE id = ?').run(name, row.id);
  res.json(db.prepare('SELECT * FROM project_modules WHERE id = ?').get(row.id));
});

api.delete('/modules/:id', (req, res) => {
  const row = db.prepare('SELECT id FROM project_modules WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: '模块不存在' });
  const detached = db.prepare('UPDATE project_logs SET module_id = NULL WHERE module_id = ?').run(row.id).changes;
  db.prepare('DELETE FROM project_modules WHERE id = ?').run(row.id);
  res.json({ ok: true, detached: Number(detached) || 0 });
});

// ---------- 项目工作台（抽屉聚合） ----------
api.get('/projects/:id/workspace', (req, res) => {
  const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!p) return res.status(404).json({ error: '项目不存在' });
  const modules = db.prepare('SELECT * FROM project_modules WHERE project_id = ? ORDER BY sort, id').all(p.id);
  const logs = db.prepare(`
    SELECT pl.*, m.name AS module_name FROM project_logs pl
    LEFT JOIN project_modules m ON m.id = pl.module_id
    WHERE pl.project_id = ? ORDER BY pl.log_date DESC, pl.id DESC
  `).all(p.id);
  const todos = db.prepare(`
    SELECT t.*, p.name AS project_name FROM todos t LEFT JOIN projects p ON p.id = t.project_id
    WHERE t.project_id = ? ORDER BY t.done, t.due_date IS NULL, t.due_date, t.priority DESC, t.id DESC
  `).all(p.id);
  const notes = db.prepare(`
    SELECT n.*, p.name AS project_name FROM notes n LEFT JOIN projects p ON p.id = n.project_id
    WHERE n.project_id = ? AND n.deleted_at IS NULL ORDER BY n.pinned DESC, n.updated_at DESC
  `).all(p.id);
  const milestones = db.prepare('SELECT * FROM milestones WHERE project_id = ? ORDER BY sort, id').all(p.id);
  const links = db.prepare(`
    SELECT l.*, p.name AS project_name FROM links l LEFT JOIN projects p ON p.id = l.project_id
    WHERE l.project_id = ? ORDER BY l.kind, l.created_at DESC, l.id DESC
  `).all(p.id);
  // 相关报告：改动记录日期落在报告周期内的
  const dates = logs.map(l => l.log_date).sort();
  const allReports = db.prepare('SELECT id, report_type, period_key, title, generated_at FROM reports ORDER BY period_key DESC').all();
  const reports = dates.length ? allReports.filter(r => {
    const [start, end] = reportRange(r.report_type, r.period_key);
    return dates.some(d => d >= start && d <= end);
  }) : [];
  const project = db.prepare(`
    SELECT p.*,
      (SELECT COUNT(*) FROM project_logs pl WHERE pl.project_id = p.id) AS log_count,
      (SELECT COUNT(DISTINCT log_date) FROM project_logs pl WHERE pl.project_id = p.id) AS active_days,
      (SELECT MAX(log_date) FROM project_logs pl WHERE pl.project_id = p.id) AS latest_log_date,
      (SELECT COUNT(*) FROM todos t WHERE t.project_id = p.id AND t.done = 0) AS open_todos
    FROM projects p WHERE p.id = ?
  `).get(p.id);
  const services = db.prepare('SELECT * FROM project_services WHERE project_id = ? ORDER BY sort, id').all(p.id);
  res.json({ project, logs, modules, todos, notes, milestones, links, reports, services });
});

// ---------- 项目服务运行管理（前端 / 后端 / 微服务） ----------
const SERVICE_KINDS = ['frontend', 'backend', 'worker', 'other'];

function cleanServiceBody(b, existing = null) {
  const pick = (k, d) => (b[k] !== undefined ? b[k] : (existing ? existing[k] : d));
  const name = String(pick('name', '')).trim().slice(0, 60);
  if (!name) return { error: '请填写服务名称' };
  let kind = String(pick('kind', 'frontend')).trim();
  if (!SERVICE_KINDS.includes(kind)) kind = 'frontend';
  const rawDir = String(pick('dir', '')).trim();
  if (!rawDir) return { error: '请填写服务所在文件夹' };
  const dir = path.resolve(rawDir);
  if (!runner.dirOk(dir)) return { error: `文件夹不存在或不是目录：${dir}` };
  const start_cmd = String(pick('start_cmd', '')).trim().slice(0, 500);
  if (!start_cmd) return { error: '请填写启动命令，例如 npm run dev' };
  const build_cmd = String(pick('build_cmd', '')).trim().slice(0, 500);
  const install_cmd = String(pick('install_cmd', '')).trim().slice(0, 500);
  const portRaw = pick('port', '');
  let port = null;
  if (portRaw !== '' && portRaw !== null && portRaw !== undefined) {
    const n = Number(portRaw);
    if (!Number.isInteger(n) || n < 1 || n > 65535) return { error: '端口号需为 1-65535 的整数' };
    port = n;
  }
  const env = String(pick('env', '')).trim().slice(0, 3000);
  const auto_build = pick('auto_build', 0) ? 1 : 0;
  const sort = Number.isFinite(Number(pick('sort', 0))) ? Number(pick('sort', 0)) : 0;
  return { data: { name, kind, dir, install_cmd, build_cmd, start_cmd, port, env, auto_build, sort } };
}

async function serviceRuntimeRow(row) {
  const rt = runner.getRuntime(row.id);
  const portReady = row.port ? await runner.checkPort(row.port) : false;
  return { ...row, runtime: { ...rt, portReady } };
}

api.get('/projects/:id/services', async (req, res) => {
  const p = db.prepare('SELECT id FROM projects WHERE id = ?').get(req.params.id);
  if (!p) return res.status(404).json({ error: '项目不存在' });
  const rows = db.prepare('SELECT * FROM project_services WHERE project_id = ? ORDER BY sort, id').all(p.id);
  res.json(await Promise.all(rows.map(serviceRuntimeRow)));
});

api.post('/projects/:id/services', (req, res) => {
  const p = db.prepare('SELECT id FROM projects WHERE id = ?').get(req.params.id);
  if (!p) return res.status(404).json({ error: '项目不存在' });
  const parsed = cleanServiceBody(req.body || {});
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const d = parsed.data;
  const maxSort = db.prepare('SELECT COALESCE(MAX(sort), -1) AS m FROM project_services WHERE project_id = ?').get(p.id).m;
  if (!d.sort) d.sort = maxSort + 1;
  const r = db.prepare(`INSERT INTO project_services (project_id, name, kind, dir, install_cmd, build_cmd, start_cmd, port, env, auto_build, sort)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(p.id, d.name, d.kind, d.dir, d.install_cmd, d.build_cmd, d.start_cmd, d.port, d.env, d.auto_build, d.sort);
  const row = db.prepare('SELECT * FROM project_services WHERE id = ?').get(r.lastInsertRowid);
  res.json({ ...row, runtime: { ...runner.getRuntime(row.id), portReady: false } });
});

api.put('/services/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM project_services WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: '服务不存在' });
  const parsed = cleanServiceBody(req.body || {}, row);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const d = parsed.data;
  db.prepare(`UPDATE project_services SET name = ?, kind = ?, dir = ?, install_cmd = ?, build_cmd = ?, start_cmd = ?,
    port = ?, env = ?, auto_build = ?, sort = ?, updated_at = datetime('now','localtime') WHERE id = ?`)
    .run(d.name, d.kind, d.dir, d.install_cmd, d.build_cmd, d.start_cmd, d.port, d.env, d.auto_build, d.sort, row.id);
  res.json(db.prepare('SELECT * FROM project_services WHERE id = ?').get(row.id));
});

api.delete('/services/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM project_services WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: '服务不存在' });
  runner.stopService(row.id);
  db.prepare('DELETE FROM project_services WHERE id = ?').run(row.id);
  res.json({ ok: true });
});

api.post('/services/:id/start', (req, res) => {
  const row = db.prepare('SELECT * FROM project_services WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: '服务不存在' });
  const b = req.body || {};
  const opts = {};
  if (b.build !== undefined) opts.build = !!b.build;
  const r = runner.startService(row, opts);
  if (!r.ok) return res.status(400).json({ error: r.error || '启动失败' });
  res.json({ ok: true, runtime: runner.getRuntime(row.id) });
});

api.post('/services/:id/stop', (req, res) => {
  const row = db.prepare('SELECT * FROM project_services WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: '服务不存在' });
  runner.stopService(row.id);
  res.json({ ok: true, runtime: runner.getRuntime(row.id) });
});

api.post('/services/:id/restart', async (req, res) => {
  const row = db.prepare('SELECT * FROM project_services WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: '服务不存在' });
  runner.stopService(row.id);
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const st = runner.getState(row.id);
    if (!st.proc && !st.taskProc) break;
    await new Promise(r => setTimeout(r, 120));
  }
  const b = req.body || {};
  const opts = {};
  if (b.build !== undefined) opts.build = !!b.build;
  const r = runner.startService(row, opts);
  if (!r.ok) return res.status(400).json({ error: r.error || '启动失败' });
  res.json({ ok: true, runtime: runner.getRuntime(row.id) });
});

api.post('/services/:id/build', (req, res) => {
  const row = db.prepare('SELECT * FROM project_services WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: '服务不存在' });
  const r = runner.buildService(row);
  if (!r.ok) return res.status(400).json({ error: r.error || '编译失败' });
  res.json({ ok: true, runtime: runner.getRuntime(row.id) });
});

api.post('/services/:id/install', (req, res) => {
  const row = db.prepare('SELECT * FROM project_services WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: '服务不存在' });
  const r = runner.installService(row);
  if (!r.ok) return res.status(400).json({ error: r.error || '安装失败' });
  res.json({ ok: true, runtime: runner.getRuntime(row.id) });
});

api.get('/services/:id/logs', async (req, res) => {
  const row = db.prepare('SELECT * FROM project_services WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: '服务不存在' });
  const after = Number(req.query.after) || 0;
  const rt = runner.getRuntime(row.id);
  let portReady = false;
  if (row.port) portReady = await runner.checkPort(row.port);
  res.json({ runtime: { ...rt, portReady }, logs: runner.getLogs(row.id, after) });
});

api.post('/services/:id/clear-logs', (req, res) => {
  runner.clearLogs(req.params.id);
  res.json({ ok: true });
});

api.post('/projects/:id/services/start-all', (req, res) => {
  const p = db.prepare('SELECT id FROM projects WHERE id = ?').get(req.params.id);
  if (!p) return res.status(404).json({ error: '项目不存在' });
  const rows = db.prepare('SELECT * FROM project_services WHERE project_id = ? ORDER BY sort, id').all(p.id);
  if (!rows.length) return res.status(400).json({ error: '还没有配置服务' });
  const b = req.body || {};
  const results = [];
  for (const row of rows) {
    const opts = {};
    if (b.build !== undefined) opts.build = !!b.build;
    const r = runner.startService(row, opts);
    results.push({ id: row.id, name: row.name, ok: r.ok, error: r.error || '' });
  }
  res.json({ ok: true, results });
});

api.post('/projects/:id/services/stop-all', (req, res) => {
  const p = db.prepare('SELECT id FROM projects WHERE id = ?').get(req.params.id);
  if (!p) return res.status(404).json({ error: '项目不存在' });
  const rows = db.prepare('SELECT * FROM project_services WHERE project_id = ? ORDER BY sort, id').all(p.id);
  for (const row of rows) runner.stopService(row.id);
  res.json({ ok: true, stopped: rows.length });
});

// ---------- 里程碑 ----------
api.post('/milestones', (req, res) => {
  const { project_id, title } = req.body || {};
  if (!project_id) return res.status(400).json({ error: '缺少项目' });
  if (!title || !String(title).trim()) return res.status(400).json({ error: '里程碑不能为空' });
  const r = db.prepare('INSERT INTO milestones (project_id, title) VALUES (?, ?)').run(project_id, String(title).trim());
  syncProgressFromMilestones(project_id);
  res.json(db.prepare('SELECT * FROM milestones WHERE id = ?').get(r.lastInsertRowid));
});

api.put('/milestones/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM milestones WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: '里程碑不存在' });
  const b = req.body || {};
  const done = b.done === undefined ? row.done : (b.done ? 1 : 0);
  db.prepare(`UPDATE milestones SET title = ?, done = ?,
    done_date = CASE WHEN ? = 1 THEN COALESCE(done_date, date('now','localtime')) ELSE NULL END WHERE id = ?`)
    .run(b.title !== undefined ? String(b.title).trim() : row.title, done, done, row.id);
  syncProgressFromMilestones(row.project_id);
  res.json(db.prepare('SELECT * FROM milestones WHERE id = ?').get(row.id));
});

api.delete('/milestones/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM milestones WHERE id = ?').get(req.params.id);
  if (row) {
    db.prepare('DELETE FROM milestones WHERE id = ?').run(row.id);
    syncProgressFromMilestones(row.project_id);
  }
  res.json({ ok: true });
});

// ---------- 改动记录 ----------
api.get('/logs', (req, res) => {
  const { project_id, module_id, start, end, limit = 500 } = req.query;
  let sql = `SELECT pl.*, p.name AS project_name, m.name AS module_name
    FROM project_logs pl JOIN projects p ON p.id = pl.project_id
    LEFT JOIN project_modules m ON m.id = pl.module_id WHERE 1=1`;
  const args = [];
  if (project_id) { sql += ' AND pl.project_id = ?'; args.push(project_id); }
  if (module_id) { sql += ' AND pl.module_id = ?'; args.push(module_id); }
  if (start) { sql += ' AND pl.log_date >= ?'; args.push(start); }
  if (end) { sql += ' AND pl.log_date <= ?'; args.push(end); }
  sql += ' ORDER BY pl.log_date DESC, pl.id DESC LIMIT ?';
  args.push(Number(limit) || 500);
  res.json(db.prepare(sql).all(...args));
});

api.post('/logs', (req, res) => {
  const { project_id, log_date, type = '功能建设', title, content = '', module_id, module_name, pages = '' } = req.body || {};
  if (!project_id) return res.status(400).json({ error: '缺少项目' });
  if (!title || !title.trim()) return res.status(400).json({ error: '记录标题不能为空' });
  const mod = resolveModule(project_id, module_id, module_name);
  if (mod.error) return res.status(400).json({ error: mod.error });
  const date = log_date || todayStr();
  const r = db.prepare('INSERT INTO project_logs (project_id, log_date, type, title, content, module_id, pages) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(project_id, date, type, title.trim(), content, mod.id, cleanPages(pages));
  res.json(db.prepare(`SELECT pl.*, m.name AS module_name FROM project_logs pl
    LEFT JOIN project_modules m ON m.id = pl.module_id WHERE pl.id = ?`).get(r.lastInsertRowid));
});

// 批量写入改动记录，支持 project_name / module_name 自动注册（agent 接入专用）
api.post('/logs/bulk', (req, res) => {
  const logs = (req.body || {}).logs;
  if (!Array.isArray(logs) || logs.length === 0) return res.status(400).json({ error: 'logs 数组不能为空' });
  const results = [];
  let inserted = 0;
  for (const l of logs) {
    try {
      let pid = l.project_id;
      if (!pid && l.project_name) pid = ensureProject(l.project_name).id;
      if (!pid || !l.title || !String(l.title).trim()) { results.push({ ok: false, error: '缺少项目或标题', input: l }); continue; }
      const mod = resolveModule(pid, l.module_id, l.module_name);
      if (mod.error) { results.push({ ok: false, error: mod.error, input: l }); continue; }
      const r = db.prepare('INSERT INTO project_logs (project_id, log_date, type, title, content, module_id, pages) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(pid, l.log_date || todayStr(), l.type || '功能建设', String(l.title).trim(), l.content || '', mod.id, cleanPages(l.pages));
      results.push({ ok: true, id: r.lastInsertRowid });
      inserted++;
    } catch (e) {
      results.push({ ok: false, error: e.message, input: l });
    }
  }
  res.json({ inserted, results });
});

api.put('/logs/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM project_logs WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: '记录不存在' });
  const b = req.body || {};
  let moduleId = row.module_id ?? null;
  if (b.module_id !== undefined || b.module_name !== undefined) {
    const mod = resolveModule(row.project_id, b.module_id, b.module_name);
    if (mod.error) return res.status(400).json({ error: mod.error });
    moduleId = mod.id;
  }
  const pages = b.pages !== undefined ? cleanPages(b.pages) : (row.pages || '');
  db.prepare('UPDATE project_logs SET log_date = ?, type = ?, title = ?, content = ?, module_id = ?, pages = ? WHERE id = ?')
    .run(b.log_date ?? row.log_date, b.type ?? row.type, b.title ?? row.title, b.content ?? row.content, moduleId, pages, row.id);
  res.json(db.prepare(`SELECT pl.*, m.name AS module_name FROM project_logs pl
    LEFT JOIN project_modules m ON m.id = pl.module_id WHERE pl.id = ?`).get(row.id));
});

api.delete('/logs/:id', (req, res) => {
  db.prepare('DELETE FROM project_logs WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ---------- 报告 ----------
// 报告周期 → 改动记录日期范围
function reportRange(t, key) {
  if (t === 'daily') return [key, key];
  if (t === 'weekly') return [key, addDays(key, 6)];
  if (t === 'monthly') {
    const [y, m] = key.split('-').map(Number);
    const last = new Date(y, m, 0).getDate();
    return [`${key}-01`, `${key}-${String(last).padStart(2, '0')}`];
  }
  if (t === 'quarterly') {
    const [y, q] = key.split('-Q');
    const sm = (Number(q) - 1) * 3 + 1;
    const last = new Date(Number(y), sm + 2, 0).getDate();
    return [`${y}-${String(sm).padStart(2, '0')}-01`, `${y}-${String(sm + 2).padStart(2, '0')}-${String(last).padStart(2, '0')}`];
  }
  return [`${key}-01-01`, `${key}-12-31`];
}

api.get('/reports', (req, res) => {
  const { type, limit = 500 } = req.query;
  let sql = 'SELECT id, report_type, period_key, title, source_count, generated_at, manual FROM reports';
  const args = [];
  if (type) { sql += ' WHERE report_type = ?'; args.push(type); }
  sql += ' ORDER BY period_key DESC LIMIT ?';
  args.push(Number(limit) || 500);
  const rows = db.prepare(sql).all(...args);
  const projStmt = db.prepare(`
    SELECT DISTINCT p.name FROM project_logs pl JOIN projects p ON p.id = pl.project_id
    WHERE pl.log_date BETWEEN ? AND ? ORDER BY p.name
  `);
  res.json(rows.map(r => ({
    ...r,
    projects: projStmt.all(...reportRange(r.report_type, r.period_key)).map(x => x.name)
  })));
});

api.get('/reports/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM reports WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: '报告不存在' });
  res.json(row);
});

api.put('/reports/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM reports WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: '报告不存在' });
  db.prepare(`UPDATE reports SET content = ?, manual = 1 WHERE id = ?`).run((req.body || {}).content ?? row.content, row.id);
  res.json(db.prepare('SELECT * FROM reports WHERE id = ?').get(row.id));
});

api.delete('/reports/:id', (req, res) => {
  db.prepare('DELETE FROM reports WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// agent/用户直接提交报告内容（按类型+周期 upsert）
api.post('/reports', (req, res) => {
  const { report_type, date, period_key, title, content } = req.body || {};
  if (!REPORT_TYPES.includes(report_type)) {
    return res.status(400).json({ error: '报告类型不合法' });
  }
  if (!content || !String(content).trim()) return res.status(400).json({ error: '报告内容不能为空' });
  let refDate = date;
  if (!refDate && period_key) {
    if (report_type === 'daily' || report_type === 'weekly') refDate = period_key;
    else if (report_type === 'monthly') refDate = `${period_key}-15`;
    else if (report_type === 'quarterly') {
      const m = (Number(period_key.split('-Q')[1]) - 1) * 3 + 2;
      refDate = `${period_key.split('-Q')[0]}-${String(m).padStart(2, '0')}-15`;
    } else refDate = `${period_key}-06-15`;
  }
  if (!refDate) refDate = todayStr();
  const info = periodInfo(report_type, refDate);
  db.prepare(`
    INSERT INTO reports (report_type, period_key, title, content, source_count, manual)
    VALUES (?, ?, ?, ?, ?, 1)
    ON CONFLICT(report_type, period_key)
    DO UPDATE SET title = excluded.title, content = excluded.content, manual = 1,
                  generated_at = datetime('now','localtime')
  `).run(report_type, info.key, title || info.title, String(content).trim());
  res.json(db.prepare('SELECT * FROM reports WHERE report_type = ? AND period_key = ?').get(report_type, info.key));
});

api.post('/reports/generate', (req, res) => {
  const { type = 'daily', date } = req.body || {};
  if (!REPORT_TYPES.includes(type)) {
    return res.status(400).json({ error: '报告类型不合法' });
  }
  const refDate = date || todayStr();
  try {
    res.json(generateReport(type, refDate, 1));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

api.get('/templates', (req, res) => {
  let sql = 'SELECT id, name, report_type, content, is_default, updated_at FROM report_templates';
  const args = [];
  if (req.query.type) { sql += ' WHERE report_type = ?'; args.push(req.query.type); }
  sql += ' ORDER BY report_type, is_default DESC, id';
  res.json(db.prepare(sql).all(...args));
});

api.put('/templates/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM report_templates WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: '模板不存在' });
  const content = (req.body || {}).content;
  if (typeof content !== 'string' || !content.trim()) return res.status(400).json({ error: '模板内容不能为空' });
  db.prepare(`UPDATE report_templates SET content = ?, updated_at = datetime('now','localtime') WHERE id = ?`).run(content, row.id);
  res.json(db.prepare('SELECT * FROM report_templates WHERE id = ?').get(row.id));
});

// ---------- 打卡 ----------
api.get('/checkins', (req, res) => {
  const today = db.prepare('SELECT 1 AS x FROM checkins WHERE checkin_date = ?').get(todayStr());
  const recent = db.prepare('SELECT checkin_date FROM checkins ORDER BY checkin_date DESC LIMIT 30').all();
  res.json({ checkedToday: !!today, streak: checkinStreak(), recent: recent.map(r => r.checkin_date) });
});

api.post('/checkin', (req, res) => {
  const today = todayStr();
  const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
  const yester = todayStr(yesterday);
  const inserted = db.prepare('INSERT OR IGNORE INTO checkins (checkin_date) VALUES (?)').run(today);
  let report = db.prepare('SELECT * FROM reports WHERE report_type = ? AND period_key = ?').get('daily', yester);
  if (!report || !report.source_count && report.content) {
    // 打卡时生成/刷新前一天日报（若未手动编辑过则刷新）
    report = generateReport('daily', yester, 0);
  }
  res.json({
    checkedToday: true,
    firstTime: inserted.changes > 0,
    streak: checkinStreak(),
    yesterdayReport: report
  });
});

// ---------- 备忘便签 ----------
// 默认返回未删除的便签（含已归档，前端按 archived 分组）；?trash=1 返回回收站
api.get('/notes', (req, res) => {
  const trash = req.query.trash === '1';
  let sql = `SELECT n.*, p.name AS project_name FROM notes n LEFT JOIN projects p ON p.id = n.project_id`;
  sql += trash ? ' WHERE n.deleted_at IS NOT NULL' : ' WHERE n.deleted_at IS NULL';
  sql += ' ORDER BY n.pinned DESC, n.updated_at DESC';
  res.json(db.prepare(sql).all());
});

api.post('/notes', (req, res) => {
  const { content, color = '', tags = '', project_id = null } = req.body || {};
  if (!content || !String(content).trim()) return res.status(400).json({ error: '便签内容不能为空' });
  const r = db.prepare('INSERT INTO notes (content, color, tags, project_id) VALUES (?, ?, ?, ?)')
    .run(String(content).trim(), color, cleanTags(tags), project_id || null);
  res.json(db.prepare('SELECT n.*, p.name AS project_name FROM notes n LEFT JOIN projects p ON p.id = n.project_id WHERE n.id = ?').get(r.lastInsertRowid));
});

api.put('/notes/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM notes WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: '便签不存在' });
  const b = req.body || {};
  const next = {
    content: b.content !== undefined ? String(b.content).trim() : row.content,
    color: b.color !== undefined ? b.color : row.color,
    tags: b.tags !== undefined ? cleanTags(b.tags) : (row.tags || ''),
    pinned: b.pinned === undefined ? row.pinned : (b.pinned ? 1 : 0),
    archived: b.archived === undefined ? row.archived : (b.archived ? 1 : 0),
    project_id: b.project_id === undefined ? row.project_id : (b.project_id || null),
    deleted_at: b.restore ? null : row.deleted_at
  };
  db.prepare(`UPDATE notes SET content = ?, color = ?, tags = ?, pinned = ?, archived = ?, project_id = ?, deleted_at = ?,
    updated_at = datetime('now','localtime') WHERE id = ?`)
    .run(next.content, next.color, next.tags, next.pinned, next.archived, next.project_id, next.deleted_at, row.id);
  res.json(db.prepare('SELECT n.*, p.name AS project_name FROM notes n LEFT JOIN projects p ON p.id = n.project_id WHERE n.id = ?').get(row.id));
});

api.delete('/notes/:id', (req, res) => {
  if (req.query.force === '1') {
    db.prepare('DELETE FROM notes WHERE id = ?').run(req.params.id);
  } else {
    // 软删除进回收站
    db.prepare("UPDATE notes SET deleted_at = datetime('now','localtime') WHERE id = ? AND deleted_at IS NULL").run(req.params.id);
  }
  res.json({ ok: true });
});

// ---------- 快捷入口 & 收集箱（links 表：kind=quick 快捷入口 / kind=inbox 收集资料） ----------
api.get('/links', (req, res) => {
  const { project_id, kind, scope } = req.query;
  let sql = `SELECT l.*, p.name AS project_name FROM links l LEFT JOIN projects p ON p.id = l.project_id WHERE 1=1`;
  const args = [];
  if (scope === 'global') sql += ' AND l.project_id IS NULL';
  if (project_id) { sql += ' AND l.project_id = ?'; args.push(project_id); }
  if (kind) { sql += ' AND l.kind = ?'; args.push(kind); }
  sql += ' ORDER BY l.created_at DESC, l.id DESC';
  res.json(db.prepare(sql).all(...args));
});

api.post('/links', (req, res) => {
  const { title = '', url, project_id = null, kind = 'quick' } = req.body || {};
  const norm = normalizeUrl(url);
  if (!norm) return res.status(400).json({ error: '请输入正确的链接地址' });
  const t = String(title || '').trim() || hostOf(norm);
  const r = db.prepare('INSERT INTO links (project_id, kind, title, url) VALUES (?, ?, ?, ?)')
    .run(project_id || null, kind === 'inbox' ? 'inbox' : 'quick', t, norm);
  res.json(db.prepare('SELECT l.*, p.name AS project_name FROM links l LEFT JOIN projects p ON p.id = l.project_id WHERE l.id = ?').get(r.lastInsertRowid));
});

api.put('/links/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM links WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: '链接不存在' });
  const b = req.body || {};
  const url = b.url !== undefined ? normalizeUrl(b.url) : row.url;
  if (b.url !== undefined && !url) return res.status(400).json({ error: '链接格式不正确' });
  db.prepare('UPDATE links SET title = ?, url = ?, project_id = ?, summary = ? WHERE id = ?')
    .run(b.title !== undefined ? String(b.title).trim() || row.title : row.title, url || row.url,
      b.project_id === undefined ? row.project_id : (b.project_id || null),
      b.summary !== undefined ? String(b.summary) : row.summary, row.id);
  res.json(db.prepare('SELECT l.*, p.name AS project_name FROM links l LEFT JOIN projects p ON p.id = l.project_id WHERE l.id = ?').get(row.id));
});

api.delete('/links/:id', (req, res) => {
  db.prepare('DELETE FROM links WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

api.get('/inbox', (req, res) => {
  res.json(db.prepare(`
    SELECT l.*, p.name AS project_name FROM links l LEFT JOIN projects p ON p.id = l.project_id
    WHERE l.kind = 'inbox' ORDER BY l.created_at DESC, l.id DESC
  `).all());
});

// 收录：粘贴链接自动抓标题/摘要；纯文字作为片段保存
api.post('/inbox', async (req, res) => {
  let { url = '', text = '', project_id = null } = req.body || {};
  let normUrl = '';
  if (url && String(url).trim()) normUrl = normalizeUrl(url);
  else if (text && /^https?:\/\/\S+$/i.test(String(text).trim())) normUrl = normalizeUrl(text);
  if (url && String(url).trim() && !normUrl) return res.status(400).json({ error: '链接格式不正确' });
  if (!normUrl && (!text || !String(text).trim())) return res.status(400).json({ error: '请粘贴链接或输入一段资料' });

  let title = '', summary = '';
  if (normUrl) {
    const meta = await fetchLinkMeta(normUrl);
    title = (meta && meta.title) || hostOf(normUrl);
    summary = (meta && meta.summary) || '';
    if (text && String(text).trim()) {
      const extra = String(text).trim();
      if (!/^https?:\/\/\S+$/i.test(extra)) summary = [extra, summary].filter(Boolean).join(' · ').slice(0, 240);
    }
  } else {
    const t = String(text).trim();
    const lines = t.split('\n').map(s => s.trim()).filter(Boolean);
    title = (lines[0] || t).slice(0, 80);
    summary = (lines.length > 1 ? lines.slice(1).join(' ') : '').slice(0, 240);
  }
  const r = db.prepare("INSERT INTO links (project_id, kind, title, url, summary) VALUES (?, 'inbox', ?, ?, ?)")
    .run(project_id || null, title, normUrl, summary);
  res.json(db.prepare('SELECT l.*, p.name AS project_name FROM links l LEFT JOIN projects p ON p.id = l.project_id WHERE l.id = ?').get(r.lastInsertRowid));
});

api.put('/inbox/:id', (req, res) => {
  const row = db.prepare("SELECT * FROM links WHERE id = ? AND kind = 'inbox'").get(req.params.id);
  if (!row) return res.status(404).json({ error: '资料不存在' });
  const b = req.body || {};
  db.prepare('UPDATE links SET project_id = ? WHERE id = ?')
    .run(b.project_id === undefined ? row.project_id : (b.project_id || null), row.id);
  res.json(db.prepare('SELECT l.*, p.name AS project_name FROM links l LEFT JOIN projects p ON p.id = l.project_id WHERE l.id = ?').get(row.id));
});

// 资料转待办（保留原资料，便于随时回看链接）
api.post('/inbox/:id/to-todo', (req, res) => {
  const l = db.prepare("SELECT * FROM links WHERE id = ? AND kind = 'inbox'").get(req.params.id);
  if (!l) return res.status(404).json({ error: '资料不存在' });
  const content = l.url ? `${l.title} ${l.url}` : l.title;
  const r = db.prepare('INSERT INTO todos (content, project_id) VALUES (?, ?)').run(content, l.project_id || null);
  res.json(db.prepare('SELECT t.*, p.name AS project_name FROM todos t LEFT JOIN projects p ON p.id = t.project_id WHERE t.id = ?').get(r.lastInsertRowid));
});

// 资料转便签
api.post('/inbox/:id/to-note', (req, res) => {
  const l = db.prepare("SELECT * FROM links WHERE id = ? AND kind = 'inbox'").get(req.params.id);
  if (!l) return res.status(404).json({ error: '资料不存在' });
  const content = [l.title, l.summary, l.url].filter(Boolean).join('\n');
  const r = db.prepare('INSERT INTO notes (content, project_id) VALUES (?, ?)').run(content, l.project_id || null);
  res.json(db.prepare('SELECT n.*, p.name AS project_name FROM notes n LEFT JOIN projects p ON p.id = n.project_id WHERE n.id = ?').get(r.lastInsertRowid));
});

// ---------- 资讯快报 ----------
const NEWS_CATEGORIES = news.NEWS_CATEGORIES;
function newsCategory(v) { return NEWS_CATEGORIES.includes(v) ? v : 'news'; }

function newsSourceRow(id) {
  return db.prepare(`SELECT s.*, (SELECT COUNT(*) FROM news_items i WHERE i.source_id = s.id) AS item_count
    FROM news_sources s WHERE s.id = ?`).get(id);
}

api.get('/news', (req, res) => {
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30));
  const offset = Math.max(0, Number(req.query.offset) || 0);
  const where = [];
  const args = [];
  if (req.query.category && NEWS_CATEGORIES.includes(req.query.category)) {
    where.push('category = ?'); args.push(req.query.category);
  }
  if (req.query.source_id) { where.push('source_id = ?'); args.push(Number(req.query.source_id)); }
  if (req.query.starred === '1') where.push('starred = 1');
  const q = String(req.query.q || '').trim();
  if (q) {
    where.push('(title LIKE ? OR summary LIKE ? OR source LIKE ? OR tags LIKE ?)');
    const like = `%${q}%`;
    args.push(like, like, like, like);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) AS c FROM news_items ${whereSql}`).get(...args).c;
  const items = db.prepare(`SELECT * FROM news_items ${whereSql}
    ORDER BY CASE WHEN COALESCE(published_at, fetched_at) > datetime('now','localtime') THEN datetime('now','localtime')
                  ELSE COALESCE(published_at, fetched_at) END DESC,
             CASE WHEN COALESCE(published_at, fetched_at) > datetime('now','localtime') THEN COALESCE(published_at, fetched_at) END ASC,
             id DESC LIMIT ? OFFSET ?`)
    .all(...args, limit, offset);

  const counts = { all: 0, news: 0, industry: 0, event: 0, starred: 0 };
  for (const r of db.prepare('SELECT category, COUNT(*) AS c FROM news_items GROUP BY category').all()) {
    if (counts[r.category] !== undefined) counts[r.category] = r.c;
    counts.all += r.c;
  }
  counts.starred = db.prepare('SELECT COUNT(*) AS c FROM news_items WHERE starred = 1').get().c;

  const today = todayStr();
  const todayCounts = { all: 0, news: 0, industry: 0, event: 0 };
  for (const r of db.prepare("SELECT category, COUNT(*) AS c FROM news_items WHERE substr(fetched_at, 1, 10) = ? GROUP BY category").all(today)) {
    if (todayCounts[r.category] !== undefined) todayCounts[r.category] = r.c;
    todayCounts.all += r.c;
  }
  const meta = db.prepare("SELECT COUNT(*) AS enabled, MAX(last_fetch_at) AS last FROM news_sources WHERE enabled = 1").get();
  res.json({
    items, total, counts, today: todayCounts,
    sourcesEnabled: meta.enabled || 0,
    lastFetch: meta.last || ''
  });
});

api.get('/news/sources', (req, res) => {
  res.json(db.prepare(`SELECT s.*, (SELECT COUNT(*) FROM news_items i WHERE i.source_id = s.id) AS item_count
    FROM news_sources s ORDER BY s.sort, s.id`).all());
});

api.post('/news/sources', async (req, res) => {
  try {
    const b = req.body || {};
    const url = normalizeUrl(b.url);
    if (!url) return res.status(400).json({ error: '请填写有效的 RSS / Atom 或活动行搜索页链接' });
    const dup = db.prepare('SELECT id FROM news_sources WHERE url = ?').get(url);
    if (dup) return res.status(409).json({ error: '这个订阅源已经添加过了' });
    const rawName = String(b.name || '').trim();
    const name = (rawName || hostOf(url)).slice(0, 60);
    const r = db.prepare('INSERT INTO news_sources (name, url, category) VALUES (?, ?, ?)')
      .run(name, url, newsCategory(b.category));
    const id = Number(r.lastInsertRowid);
    const result = await news.refreshSources(id);
    const fr = (result.results || [])[0] || null;
    if (!rawName && fr && fr.feedTitle) {
      db.prepare('UPDATE news_sources SET name = ? WHERE id = ?').run(fr.feedTitle.slice(0, 60), id);
    }
    res.json({ source: newsSourceRow(id), result: fr });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

api.put('/news/sources/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM news_sources WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: '订阅源不存在' });
  const b = req.body || {};
  let url = row.url;
  if (b.url !== undefined) {
    url = normalizeUrl(b.url);
    if (!url) return res.status(400).json({ error: '请填写有效的 RSS / Atom 或活动行搜索页链接' });
    const dup = db.prepare('SELECT id FROM news_sources WHERE url = ? AND id != ?').get(url, row.id);
    if (dup) return res.status(409).json({ error: '这个订阅源已经添加过了' });
  }
  const name = b.name !== undefined ? (String(b.name).trim() || row.name) : row.name;
  const category = b.category !== undefined ? newsCategory(b.category) : row.category;
  const enabled = b.enabled !== undefined ? (b.enabled ? 1 : 0) : row.enabled;
  const changedUrl = url !== row.url;
  db.prepare(`UPDATE news_sources SET name = ?, url = ?, category = ?, enabled = ?,
    last_fetch_at = CASE WHEN ? = 1 THEN NULL ELSE last_fetch_at END,
    last_status = CASE WHEN ? = 1 THEN '' ELSE last_status END,
    last_error = CASE WHEN ? = 1 THEN '' ELSE last_error END,
    last_count = CASE WHEN ? = 1 THEN 0 ELSE last_count END
    WHERE id = ?`)
    .run(name, url, category, enabled, changedUrl ? 1 : 0, changedUrl ? 1 : 0, changedUrl ? 1 : 0, changedUrl ? 1 : 0, row.id);
  res.json(newsSourceRow(row.id));
});

api.delete('/news/sources/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM news_sources WHERE id = ?').get(req.params.id);
  if (row) {
    db.prepare('DELETE FROM news_items WHERE source_id = ?').run(row.id);
    db.prepare('DELETE FROM news_sources WHERE id = ?').run(row.id);
  }
  res.json({ ok: true });
});

api.post('/news/refresh', async (req, res) => {
  try {
    const sid = (req.body || {}).source_id;
    const r = await news.refreshSources(sid ? Number(sid) : null);
    res.json(r);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 按发布时间清理某个时间段的资讯（可保留已收藏；支持 dry_run 仅预览数量）
api.post('/news/clean', (req, res) => {
  const b = req.body || {};
  const dateRe = /^\d{4}-\d{2}-\d{2}$/;
  const start = dateRe.test(String(b.start || '')) ? b.start : '';
  const end = dateRe.test(String(b.end || '')) ? b.end : '';
  if (start && end && start > end) return res.status(400).json({ error: '开始日期不能晚于结束日期' });
  const keepStarred = !!b.keep_starred;
  const conds = [];
  const args = [];
  if (start) { conds.push('date(COALESCE(published_at, fetched_at)) >= ?'); args.push(start); }
  if (end) { conds.push('date(COALESCE(published_at, fetched_at)) <= ?'); args.push(end); }
  const rangeWhere = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
  const totalAll = db.prepare('SELECT COUNT(*) AS c FROM news_items').get().c;
  const rangeTotal = db.prepare(`SELECT COUNT(*) AS c FROM news_items ${rangeWhere}`).get(...args).c;
  const starredInRange = db.prepare(`SELECT COUNT(*) AS c FROM news_items ${conds.length ? rangeWhere + ' AND' : 'WHERE'} starred = 1`).get(...args).c;
  const matched = keepStarred ? rangeTotal - starredInRange : rangeTotal;
  if (b.dry_run) {
    return res.json({ preview: true, rangeTotal, matched, starredInRange, keepStarred, remaining: totalAll - matched });
  }
  let deleted = 0;
  if (matched > 0) {
    const delConds = conds.slice();
    if (keepStarred) delConds.push('starred = 0');
    const delWhere = delConds.length ? 'WHERE ' + delConds.join(' AND ') : '';
    deleted = Number(db.prepare(`DELETE FROM news_items ${delWhere}`).run(...args).changes) || 0;
  }
  const remaining = db.prepare('SELECT COUNT(*) AS c FROM news_items').get().c;
  res.json({ deleted, remaining, starredInRange, keptStarred: keepStarred ? starredInRange : 0 });
});

// 手动 / agent 投稿一条资讯（新闻、行业报告、活动均可）
api.post('/news/items', (req, res) => {
  const b = req.body || {};
  const title = String(b.title || '').trim().slice(0, 200);
  if (!title) return res.status(400).json({ error: '标题不能为空' });
  const url = normalizeUrl(b.url);
  if (!url) return res.status(400).json({ error: '请填写有效的原文链接' });
  const dup = db.prepare('SELECT id FROM news_items WHERE url = ?').get(url);
  if (dup) return res.status(409).json({ error: '这条链接已经在资讯列表里了' });
  const source = String(b.source || '').trim().slice(0, 60) || hostOf(url);
  const summary = String(b.summary || '').trim().slice(0, 500);
  const tags = cleanTags(b.tags);
  let published = '';
  if (b.published_at) {
    const d = new Date(b.published_at);
    if (!isNaN(d.getTime())) published = news.fmtLocal(d);
  }
  if (!published) published = db.prepare("SELECT datetime('now','localtime') AS d").get().d;
  const r = db.prepare('INSERT INTO news_items (source, category, title, url, summary, tags, published_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(source, newsCategory(b.category), title, url, summary, tags, published);
  res.json(db.prepare('SELECT * FROM news_items WHERE id = ?').get(r.lastInsertRowid));
});

api.put('/news/items/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM news_items WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: '资讯不存在' });
  const b = req.body || {};
  const starred = b.starred !== undefined ? (b.starred ? 1 : 0) : row.starred;
  const tags = b.tags !== undefined ? cleanTags(b.tags) : row.tags;
  db.prepare('UPDATE news_items SET starred = ?, tags = ? WHERE id = ?').run(starred, tags, row.id);
  res.json(db.prepare('SELECT * FROM news_items WHERE id = ?').get(row.id));
});

api.delete('/news/items/:id', (req, res) => {
  db.prepare('DELETE FROM news_items WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ---------- 待办任务 ----------
api.get('/todos', (req, res) => {
  let sql = `SELECT t.*, p.name AS project_name FROM todos t LEFT JOIN projects p ON p.id = t.project_id`;
  const args = [];
  if (req.query.done !== undefined) { sql += ' WHERE t.done = ?'; args.push(Number(req.query.done) ? 1 : 0); }
  sql += " ORDER BY t.done, t.due_date IS NULL, t.due_date, t.priority DESC, t.id DESC";
  res.json(db.prepare(sql).all(...args));
});

api.post('/todos', (req, res) => {
  const { content, project_id = null, due_date = null, priority = 1, tags = '', repeat = '' } = req.body || {};
  if (!content || !String(content).trim()) return res.status(400).json({ error: '待办内容不能为空' });
  const r = db.prepare('INSERT INTO todos (content, project_id, due_date, priority, tags, repeat) VALUES (?, ?, ?, ?, ?, ?)')
    .run(String(content).trim(), project_id || null, due_date || null,
      Math.max(0, Math.min(2, priority === undefined ? 1 : Number(priority) || 0)), cleanTags(tags), cleanRepeat(repeat));
  res.json(db.prepare('SELECT t.*, p.name AS project_name FROM todos t LEFT JOIN projects p ON p.id = t.project_id WHERE t.id = ?').get(r.lastInsertRowid));
});

api.put('/todos/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM todos WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: '待办不存在' });
  const b = req.body || {};
  const done = b.done === undefined ? row.done : (b.done ? 1 : 0);
  const next = {
    content: b.content !== undefined ? String(b.content).trim() : row.content,
    project_id: b.project_id === undefined ? row.project_id : (b.project_id || null),
    due_date: b.due_date === undefined ? row.due_date : (b.due_date || null),
    priority: b.priority === undefined ? row.priority : Math.max(0, Math.min(2, Number(b.priority) || 0)),
    tags: b.tags !== undefined ? cleanTags(b.tags) : (row.tags || ''),
    repeat: b.repeat !== undefined ? cleanRepeat(b.repeat) : (row.repeat || '')
  };
  if (!next.content) return res.status(400).json({ error: '待办内容不能为空' });
  db.prepare(`UPDATE todos SET content = ?, project_id = ?, due_date = ?, priority = ?, tags = ?, repeat = ?, done = ?,
    done_date = CASE WHEN ? = 1 AND done_date IS NULL THEN date('now','localtime') WHEN ? = 0 THEN NULL ELSE done_date END,
    updated_at = datetime('now','localtime') WHERE id = ?`)
    .run(next.content, next.project_id, next.due_date, next.priority, next.tags, next.repeat, done, done, done, row.id);
  // 重复任务：本次完成时自动生成下一次
  if (done === 1 && !row.done && next.repeat) {
    db.prepare('INSERT INTO todos (content, project_id, due_date, priority, tags, repeat) VALUES (?, ?, ?, ?, ?, ?)')
      .run(next.content, next.project_id, nextRepeatDate(next.due_date, next.repeat), next.priority, next.tags, next.repeat);
  }
  res.json(db.prepare('SELECT t.*, p.name AS project_name FROM todos t LEFT JOIN projects p ON p.id = t.project_id WHERE t.id = ?').get(row.id));
});

api.delete('/todos/:id', (req, res) => {
  db.prepare('DELETE FROM todos WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ---------- 晨间简报 ----------
api.get('/briefing', (req, res) => {
  const today = todayStr();
  const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
  const yester = todayStr(yesterday);
  const yesterdayReport = db.prepare("SELECT id, title, period_key, source_count FROM reports WHERE report_type = 'daily' AND period_key = ?").get(yester) || null;
  const todayTodos = db.prepare("SELECT COUNT(*) AS c FROM todos WHERE done = 0 AND due_date IS NOT NULL AND due_date <= ?").get(today).c;
  const dueSoon = db.prepare(`
    SELECT t.id, t.content, t.due_date, p.name AS project_name FROM todos t
    LEFT JOIN projects p ON p.id = t.project_id
    WHERE t.done = 0 AND t.due_date IS NOT NULL AND t.due_date <= date('now','localtime','+7 days')
    ORDER BY t.due_date LIMIT 5
  `).all();
  const newsToday = db.prepare("SELECT COUNT(*) AS c FROM news_items WHERE substr(fetched_at, 1, 10) = ?").get(today).c;
  const newsLatest = db.prepare(`SELECT id, title, source, category, url, published_at FROM news_items
    ORDER BY COALESCE(published_at, fetched_at) DESC, id DESC LIMIT 1`).get() || null;
  // 本周投入 & 上周周报
  const weekStartStr = weekStart(today);
  const weekLogs = db.prepare('SELECT COUNT(*) AS c FROM project_logs WHERE log_date >= ? AND log_date <= ?').get(weekStartStr, today).c;
  const weekTodosDone = db.prepare('SELECT COUNT(*) AS c FROM todos WHERE done = 1 AND done_date >= ?').get(weekStartStr).c;
  const lastWeekReport = db.prepare("SELECT id, title, period_key, source_count, generated_at FROM reports WHERE report_type = 'weekly' AND period_key = ?").get(addDays(weekStartStr, -7)) || null;
  res.json({
    date: today,
    yesterdayReport,
    yesterdayProjects: yesterdayReport
      ? db.prepare(`SELECT DISTINCT p.name FROM project_logs pl JOIN projects p ON p.id = pl.project_id WHERE pl.log_date = ?`).all(yester).map(x => x.name)
      : [],
    todayTodos,
    dueSoon,
    newsToday,
    newsLatest,
    streak: checkinStreak(),
    weekStart: weekStartStr,
    weekLogs,
    weekTodosDone,
    lastWeekReport
  });
});

// ---------- 数据洞察 ----------
api.get('/insights', (req, res) => {
  const days = Math.min(90, Math.max(7, Number(req.query.days) || 30));
  const range = db.prepare(`
    SELECT date('now','localtime', ?) AS start,
           date('now','localtime') AS end,
           date('now','localtime', ?) AS prevStart,
           date('now','localtime', ?) AS prevEnd
  `).get(`-${days - 1} days`, `-${2 * days - 1} days`, `-${days} days`);
  const cond = `log_date >= '${range.start}' AND log_date <= '${range.end}'`;
  const prevCond = `log_date >= '${range.prevStart}' AND log_date <= '${range.prevEnd}'`;

  const daily = db.prepare(`SELECT log_date AS date, COUNT(*) AS count FROM project_logs WHERE ${cond} GROUP BY log_date ORDER BY log_date`).all();
  const total = daily.reduce((s, d) => s + d.count, 0);
  const prevTotal = db.prepare(`SELECT COUNT(*) AS c FROM project_logs WHERE ${prevCond}`).get().c;
  const byProject = db.prepare(`SELECT p.name, COUNT(*) AS count FROM project_logs pl JOIN projects p ON p.id = pl.project_id WHERE ${cond} GROUP BY p.id ORDER BY count DESC, p.name`).all();

  const TYPE_ORDER = ['功能建设', '功能修改', '缺陷修复', '优化重构', '其他'];
  const typeRows = db.prepare(`SELECT type, COUNT(*) AS count FROM project_logs WHERE ${cond} GROUP BY type ORDER BY count DESC`).all();
  const typeMap = new Map(typeRows.map(r => [r.type, r.count]));
  const byType = TYPE_ORDER.filter(t => typeMap.get(t)).map(t => ({ type: t, count: typeMap.get(t) }));
  for (const r of typeRows) if (!TYPE_ORDER.includes(r.type)) byType.push({ type: r.type, count: r.count });

  const byModule = db.prepare(`
    SELECT m.name, COUNT(*) AS count FROM project_logs pl
    JOIN project_modules m ON m.id = pl.module_id
    WHERE ${cond} GROUP BY m.name ORDER BY count DESC, m.name LIMIT 8
  `).all();
  const unassigned = db.prepare(`SELECT COUNT(*) AS c FROM project_logs WHERE ${cond} AND module_id IS NULL`).get().c;

  const wdMap = new Map(db.prepare(`SELECT CAST(strftime('%w', log_date) AS INTEGER) AS w, COUNT(*) AS count FROM project_logs WHERE ${cond} GROUP BY w`).all().map(r => [r.w, r.count]));
  const weekday = ['一', '二', '三', '四', '五', '六', '日'].map((label, i) => ({ label: `周${label}`, count: wdMap.get((i + 1) % 7) || 0 }));

  const todosDone = db.prepare(`SELECT COUNT(*) AS c FROM todos WHERE done = 1 AND done_date >= ? AND done_date <= ?`).get(range.start, range.end).c;
  res.json({
    days,
    range,
    total,
    prevTotal,
    daily,
    byProject,
    byType,
    byModule,
    unassigned,
    weekday,
    todosDone,
    checkin: { streak: checkinStreak(), total: db.prepare('SELECT COUNT(*) AS c FROM checkins').get().c }
  });
});

// ---------- 全局搜索 ----------
api.get('/search', (req, res) => {
  const q = String(req.query.q || '').trim();
  const empty = { projects: [], todos: [], logs: [], notes: [], reports: [], news: [], links: [] };
  if (!q) return res.json(empty);
  const like = `%${q}%`;
  res.json({
    projects: db.prepare('SELECT id, name, description, status FROM projects WHERE name LIKE ? OR description LIKE ? LIMIT 5').all(like, like),
    todos: db.prepare('SELECT id, content, due_date, priority FROM todos WHERE done = 0 AND (content LIKE ? OR tags LIKE ?) ORDER BY id DESC LIMIT 5').all(like, like),
    logs: db.prepare(`SELECT pl.id, pl.log_date, pl.type, pl.title, p.name AS project_name FROM project_logs pl JOIN projects p ON p.id = pl.project_id WHERE pl.title LIKE ? OR pl.content LIKE ? ORDER BY pl.log_date DESC LIMIT 8`).all(like, like),
    notes: db.prepare('SELECT id, content, updated_at FROM notes WHERE deleted_at IS NULL AND (content LIKE ? OR tags LIKE ?) ORDER BY updated_at DESC LIMIT 5').all(like, like),
    reports: db.prepare('SELECT id, report_type, period_key, title FROM reports WHERE title LIKE ? OR content LIKE ? ORDER BY period_key DESC LIMIT 5').all(like, like),
    news: db.prepare('SELECT id, title, url, source, category, published_at FROM news_items WHERE title LIKE ? OR summary LIKE ? OR tags LIKE ? ORDER BY COALESCE(published_at, fetched_at) DESC, id DESC LIMIT 5').all(like, like, like),
    links: db.prepare('SELECT id, title, url, summary FROM links WHERE title LIKE ? OR summary LIKE ? OR url LIKE ? ORDER BY created_at DESC LIMIT 5').all(like, like, like)
  });
});

// ---------- 备份与导出 ----------
api.get('/backup', (req, res) => {
  const snapshot = path.join(__dirname, 'data', `backup-${Date.now()}.db`);
  try {
    db.exec(`VACUUM INTO '${snapshot.replace(/\\/g, '/')}'`);
    res.download(snapshot, 'workbench-backup.db', () => { try { fs.unlinkSync(snapshot); } catch { /* 已清理 */ } });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

api.get('/export/logs.csv', (req, res) => {
  const rows = db.prepare(`SELECT pl.log_date, p.name, m.name AS module_name, pl.type, pl.title, pl.content, pl.pages
    FROM project_logs pl JOIN projects p ON p.id = pl.project_id
    LEFT JOIN project_modules m ON m.id = pl.module_id
    ORDER BY pl.log_date, pl.id`).all();
  const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = '\ufeff日期,项目,模块,类型,标题,内容,涉及页面\n' + rows.map(r => [r.log_date, r.name, r.module_name || '', r.type, r.title, r.content, r.pages || ''].map(esc).join(',')).join('\n');
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', 'attachment; filename="project-logs.csv"');
  res.send(csv);
});

// ---------- 热力图（每天改动记录数，默认近一年） ----------
api.get('/heatmap', (req, res) => {
  const days = Math.min(366, Math.max(30, Number(req.query.days) || 365));
  const rows = db.prepare(`
    SELECT log_date AS d, COUNT(*) AS c FROM project_logs
    WHERE log_date >= date('now','localtime', ?)
    GROUP BY log_date ORDER BY d
  `).all(`-${days - 1} days`);
  res.json({ days: rows.map(r => ({ date: r.d, count: r.c })) });
});

// ---------- 概览统计 ----------
api.get('/stats/overview', (req, res) => {
  const projectCount = db.prepare('SELECT COUNT(*) AS c FROM projects').get().c;
  const buildingCount = db.prepare(`SELECT COUNT(*) AS c FROM projects WHERE status = '建设中'`).get().c;
  const logCount = db.prepare('SELECT COUNT(*) AS c FROM project_logs').get().c;
  const monthLogs = db.prepare(`SELECT COUNT(*) AS c FROM project_logs WHERE log_date >= date('now','localtime','start of month')`).get().c;
  const reportCount = db.prepare('SELECT COUNT(*) AS c FROM reports').get().c;
  const week = db.prepare(`
    SELECT log_date AS d, COUNT(*) AS c FROM project_logs
    WHERE log_date >= date('now','localtime','-6 days') GROUP BY log_date ORDER BY d
  `).all();
  res.json({ projectCount, buildingCount, logCount, monthLogs, reportCount, week });
});

// ---------- 壁纸 ----------
const WALLPAPER_DIR = path.join(__dirname, 'wallpapers');
if (!fs.existsSync(WALLPAPER_DIR)) fs.mkdirSync(WALLPAPER_DIR, { recursive: true });
const WP_IMG_RE = /\.(jpe?g|png|webp|bmp)$/i;
const WP_VID_RE = /\.(mp4|webm|m4v|mov)$/i;
const WP_MIME = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.bmp': 'image/bmp',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.m4v': 'video/x-m4v', '.mov': 'video/quicktime'
};

// 解析 wallpapers/ 下的一个壁纸文件夹：支持 Wallpaper Engine 导出的文件夹（project.json + 视频/预览图）与普通图片文件夹
function wpReadPack(dir, folder) {
  let meta = {};
  try {
    meta = JSON.parse(fs.readFileSync(path.join(dir, 'project.json'), 'utf8')) || {};
  } catch { /* 没有 project.json 就按普通文件夹处理 */ }
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true }).filter(d => d.isFile()).map(d => d.name);
  } catch { return null; }
  const imgs = entries.filter(f => WP_IMG_RE.test(f));
  const vids = entries.filter(f => WP_VID_RE.test(f));
  const sizeOf = f => { try { return fs.statSync(path.join(dir, f)).size; } catch { return 0; } };
  const biggest = list => list.slice().sort((a, b) => sizeOf(b) - sizeOf(a));
  // project.json 里指定的文件名优先，否则取体积最大的（视频取最大的 mp4/webm，封面优先 preview.*）
  const video = vids.length ? (vids.includes(meta.file) ? meta.file : biggest(vids)[0]) : '';
  let cover = '';
  if (imgs.length) {
    if (imgs.includes(meta.preview)) cover = meta.preview;
    else cover = imgs.find(f => /^preview\./i.test(f)) || biggest(imgs)[0];
  }
  if (!video && !cover) return null;
  const title = String(meta.title || folder).trim() || folder;
  return {
    id: folder,
    title,
    kind: video ? 'video' : 'image',
    video,
    cover,
    engine: String(meta.type || ''),
    desc: String(meta.description || '').replace(/\s+/g, ' ').trim().slice(0, 120)
  };
}

function wpListPacks() {
  const packs = [];
  let dirs = [];
  try {
    dirs = fs.readdirSync(WALLPAPER_DIR, { withFileTypes: true }).filter(d => d.isDirectory() && !d.name.startsWith('.'));
  } catch { return packs; }
  for (const d of dirs) {
    const pack = wpReadPack(path.join(WALLPAPER_DIR, d.name), d.name);
    if (pack) packs.push(pack);
  }
  return packs.sort((a, b) => a.title.localeCompare(b.title, 'zh-Hans-CN'));
}

let bingCache = { fetchedAt: 0, images: [] };
async function getBingImages() {
  if (Date.now() - bingCache.fetchedAt < 30 * 60 * 1000 && bingCache.images.length) return bingCache.images;
  try {
    const r = await fetch('https://cn.bing.com/HPImageArchive.aspx?format=js&idx=0&n=8');
    const j = await r.json();
    bingCache = { fetchedAt: Date.now(), images: j.images || [] };
  } catch (e) {
    if (!bingCache.images.length) bingCache.images = [];
  }
  return bingCache.images;
}

api.get('/wallpapers', async (req, res) => {
  const local = fs.readdirSync(WALLPAPER_DIR).filter(f => WP_IMG_RE.test(f));
  const packs = wpListPacks();
  const images = await getBingImages();
  res.json({
    local,
    packs,
    bing: images.map((img, i) => ({
      idx: String(i),
      title: img.copyright || img.startdate || `必应壁纸 ${i + 1}`,
      url: `/api/wallpapers/bing/${i}`
    }))
  });
});

api.get('/wallpapers/local/:name', (req, res) => {
  const name = path.basename(req.params.name);
  const file = path.join(WALLPAPER_DIR, name);
  if (!fs.existsSync(file)) return res.status(404).end();
  const ext = path.extname(name).toLowerCase();
  res.set('Content-Type', WP_MIME[ext] || 'application/octet-stream');
  res.set('Cache-Control', 'max-age=3600');
  fs.createReadStream(file).pipe(res);
});

// 壁纸包内的文件（封面图 / 视频）：支持 Range 请求，浏览器可直接循环播放与拖动
api.get('/wallpapers/pack/:pack/:file', (req, res) => {
  const pack = path.basename(String(req.params.pack || ''));
  const root = path.join(WALLPAPER_DIR, pack);
  if (!pack || !fs.existsSync(root) || !fs.statSync(root).isDirectory()) return res.status(404).end();
  const file = path.basename(String(req.params.file || ''));
  const full = path.join(root, file);
  if (!file || !fs.existsSync(full) || !fs.statSync(full).isFile()) return res.status(404).end();
  const ext = path.extname(file).toLowerCase();
  if (!WP_IMG_RE.test(file) && !WP_VID_RE.test(file)) return res.status(403).end();
  res.type(WP_MIME[ext] || 'application/octet-stream');
  res.set('Cache-Control', 'max-age=3600');
  res.sendFile(full);
});

api.get('/wallpapers/bing/:idx', async (req, res) => {
  const images = await getBingImages();
  const img = images[Number(req.params.idx)];
  if (!img || !img.url) return res.status(404).end();
  try {
    const r = await fetch(img.url.startsWith('http') ? img.url : 'https://cn.bing.com' + img.url);
    if (!r.ok) return res.status(502).end();
    res.set('Content-Type', r.headers.get('content-type') || 'image/jpeg');
    res.set('Cache-Control', 'max-age=86400');
    const buf = Buffer.from(await r.arrayBuffer());
    res.send(buf);
  } catch (e) {
    res.status(502).end();
  }
});

// ============================================================
// 资料库：接入本机 Markdown 文件夹，卡片式浏览 + 左侧目录切换阅读
// （只读取文件，不修改/删除；文件夹路径仅保存在本地数据库）
// ============================================================
const LIB_TEXT_EXT = new Set(['.md', '.markdown', '.txt']);
// 文档里引用的图片资源（本地相对路径），通过 /libraries/:id/media 代理给前端展示
const LIB_MEDIA_EXT = new Map([
  ['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'], ['.gif', 'image/gif'],
  ['.webp', 'image/webp'], ['.bmp', 'image/bmp'], ['.svg', 'image/svg+xml'], ['.ico', 'image/x-icon'],
  ['.avif', 'image/avif']
]);
const LIB_MAX_MEDIA_SIZE = 20 * 1024 * 1024;
const LIB_SKIP_DIR = new Set(['node_modules', '.git', '.svn', '.hg', '.obsidian', '.trash', '.idea', '.vscode']);
const LIB_INDEX_NAMES = ['index.md', 'README.md', 'readme.md', '目录.md', '首页.md'];
const LIB_MAX_DOCS = 3000;
const LIB_MAX_DEPTH = 8;
const LIB_MAX_DOC_SIZE = 3 * 1024 * 1024;
const libCache = new Map();

function libKey(p) {
  const s = path.resolve(String(p || '')).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? s.toLowerCase() : s;
}

// 相对路径解析到 root 内，越界返回 null
function libSafeJoin(root, rel) {
  const r = path.resolve(root);
  const target = path.resolve(r, String(rel || ''));
  const a = process.platform === 'win32' ? r.toLowerCase() : r;
  const b = process.platform === 'win32' ? target.toLowerCase() : target;
  if (b !== a && !b.startsWith(a + path.sep)) return null;
  return target;
}

// 把任意相对路径规范成 a/b/c 形式；越出根目录（.. 过多）返回 null
function libNormRel(p) {
  const parts = [];
  for (const seg of String(p || '').replace(/\\/g, '/').split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(seg);
  }
  return parts.join('/');
}

function libHeading(text, fallback) {
  const m = String(text || '').match(/^\s{0,3}#\s+(.+?)\s*#*\s*$/m);
  if (m) {
    const t = m[1].replace(/[`*_~]/g, '').trim();
    if (t) return t;
  }
  return fallback;
}

function libNameOf(rel) {
  return path.basename(rel, path.extname(rel));
}

function libWordCount(text) {
  return String(text || '').replace(/\s+/g, '').length;
}

// 扫描资料夹下的 Markdown / 文本文件
function libScan(root) {
  const docs = [];
  let truncated = false;
  const walk = (dir, rel, depth) => {
    if (truncated) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const ent of entries) {
      if (ent.name.startsWith('.') || LIB_SKIP_DIR.has(ent.name)) continue;
      const abs = path.join(dir, ent.name);
      const relPath = rel ? rel + '/' + ent.name : ent.name;
      if (ent.isDirectory()) {
        if (depth + 1 > LIB_MAX_DEPTH) continue;
        walk(abs, relPath, depth + 1);
      } else if (ent.isFile() && LIB_TEXT_EXT.has(path.extname(ent.name).toLowerCase())) {
        let st;
        try { st = fs.statSync(abs); } catch { continue; }
        docs.push({ path: relPath, abs, size: st.size, mtime: st.mtimeMs });
        if (docs.length >= LIB_MAX_DOCS) { truncated = true; return; }
      }
    }
  };
  walk(root, '', 0);
  return { docs, truncated };
}

function libReadText(abs, size) {
  if (size > LIB_MAX_DOC_SIZE) return '';
  try { return fs.readFileSync(abs, 'utf8').replace(/^\uFEFF/, ''); } catch { return ''; }
}

function libDocInfo(d) {
  const text = libReadText(d.abs, d.size);
  return {
    path: d.path,
    name: path.basename(d.path),
    title: libHeading(text, libNameOf(d.path)),
    words: libWordCount(text),
    size: d.size,
    mtime: d.mtime
  };
}

// 解析 index 里的分节与文档链接（保留目录顺序）
function libParseIndex(text, indexRel, docSet) {
  const baseDir = indexRel.includes('/') ? indexRel.slice(0, indexRel.lastIndexOf('/')) : '';
  const groups = [];
  const seen = new Set();
  const order = [];
  let cur = null;
  let inFence = false;
  for (const line of String(text || '').split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; continue; }
    if (inFence) continue;
    const h = line.match(/^\s{0,2}(#{2,4})\s+(.+?)\s*#*\s*$/);
    if (h) {
      cur = { title: h[2].replace(/[`*_~]/g, '').trim(), items: [] };
      groups.push(cur);
      continue;
    }
    const re = /\[([^\]]+)\]\(([^)\s]+)\)/g;
    let m;
    while ((m = re.exec(line))) {
      let href = m[2].trim();
      if (/^(https?:|mailto:|#)/i.test(href)) continue;
      href = href.split('#')[0];
      if (!LIB_TEXT_EXT.has(path.extname(href).toLowerCase())) continue;
      let dec = href;
      try { dec = decodeURIComponent(href); } catch { /* 保留原值 */ }
      const rel = libNormRel(baseDir ? baseDir + '/' + dec : dec);
      if (!rel || !docSet.has(rel) || seen.has(rel) || rel === indexRel) continue;
      seen.add(rel);
      if (!cur) { cur = { title: '', items: [] }; groups.push(cur); }
      cur.items.push({ path: rel, linkText: m[1].replace(/[`*_~]/g, '').trim() });
      order.push(rel);
    }
  }
  return { groups: groups.filter(g => g.items.length), order };
}

// index 第一段普通文字作为资料夹简介
function libSummaryFromIndex(text) {
  for (const line of String(text || '').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || /^[#>|]/.test(t)) continue;
    if (/^([-*+])\s/.test(t) || /^[-*_]{3,}$/.test(t)) continue;
    const plain = t.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[`*_>|]/g, '').replace(/\s+/g, ' ').trim();
    if (plain.length >= 8) return plain.slice(0, 110) + (plain.length > 110 ? '…' : '');
  }
  return '';
}

function libBuildTree(lib) {
  const root = path.resolve(String(lib.path || ''));
  let exists = false;
  let isDir = false;
  try {
    const st = fs.statSync(root);
    exists = true;
    isDir = st.isDirectory();
  } catch { /* 路径不存在 */ }
  const base = {
    id: lib.id, name: lib.name, path: lib.path, desc: lib.desc || '',
    exists: exists && isDir, docCount: 0, words: 0, totalSize: 0,
    mtime: 0, mtimeText: '', summary: lib.desc || '',
    indexPath: '', indexLabel: '', groups: [], tree: { dirs: [], docs: [], count: 0 }, ordered: [], truncated: false
  };
  if (!exists || !isDir) return base;

  const { docs, truncated } = libScan(root);
  const infos = docs.map(libDocInfo);
  const map = new Map(infos.map(i => [i.path, i]));
  const idxDoc = LIB_INDEX_NAMES.map(n => docs.find(d => d.path === n)).find(Boolean) || null;
  const idxText = idxDoc ? libReadText(idxDoc.abs, idxDoc.size) : '';

  const docSet = new Set(infos.map(i => i.path));
  let groups = [];
  if (idxDoc && idxText) {
    const parsed = libParseIndex(idxText, idxDoc.path, docSet);
    groups = parsed.groups.map(g => ({
      title: g.title || '目录',
      items: g.items.map(it => {
        const info = map.get(it.path);
        return {
          path: it.path,
          label: it.linkText || (info && info.title) || (info && info.name) || it.path,
          title: (info && info.title) || libNameOf(it.path),
          words: info ? info.words : 0,
          mtime: info ? info.mtime : 0
        };
      })
    }));
  }
  const listed = new Set(groups.flatMap(g => g.items.map(i => i.path)));
  const rest = infos
    .filter(i => !listed.has(i.path) && (!idxDoc || i.path !== idxDoc.path))
    .sort((a, b) => a.path.localeCompare(b.path, 'zh-Hans-CN'))
    .map(i => ({ path: i.path, label: i.title || i.name, title: i.title || i.name, words: i.words, mtime: i.mtime }));
  if (rest.length) groups.push({ title: groups.length ? '其它文档' : '全部文档', items: rest });

  // 按真实文件夹层级组织目录树（索引文档单独作为「首页」，不重复进树）
  const labelOf = new Map();
  for (const g of groups) for (const it of g.items) if (it.label && !labelOf.has(it.path)) labelOf.set(it.path, it.label);
  const treeRoot = { name: '', path: '', count: 0, words: 0, dirs: [], docs: [] };
  const dirMap = new Map();
  for (const info of infos) {
    if (idxDoc && info.path === idxDoc.path) continue;
    const parts = info.path.split('/');
    const fileName = parts[parts.length - 1];
    let node = treeRoot;
    let acc = '';
    for (const dirName of parts.slice(0, -1)) {
      acc = acc ? acc + '/' + dirName : dirName;
      let child = dirMap.get(acc);
      if (!child) {
        child = { name: dirName, path: acc, count: 0, words: 0, dirs: [], docs: [] };
        dirMap.set(acc, child);
        node.dirs.push(child);
      }
      node = child;
    }
    node.docs.push({
      path: info.path,
      name: fileName,
      label: labelOf.get(info.path) || info.title || info.name || fileName,
      title: info.title || info.name || fileName,
      words: info.words,
      mtime: info.mtime
    });
  }
  const collator = new Intl.Collator('zh-Hans-CN', { numeric: true, sensitivity: 'base' });
  const docRank = name => (/^(readme|index|目录|首页)\.(md|markdown|txt)$/i.test(name) ? 0 : 1);
  const sortTree = node => {
    node.dirs.sort((a, b) => collator.compare(a.name, b.name));
    node.docs.sort((a, b) => (docRank(a.name) - docRank(b.name)) || collator.compare(a.name, b.name));
    let count = node.docs.length;
    let words = node.docs.reduce((s, d) => s + (d.words || 0), 0);
    for (const d of node.dirs) {
      sortTree(d);
      count += d.count;
      words += d.words;
    }
    node.count = count;
    node.words = words;
  };
  sortTree(treeRoot);
  const tree = { dirs: treeRoot.dirs, docs: treeRoot.docs, count: treeRoot.count };

  const ordered = groups.flatMap(g => g.items.map(i => ({ path: i.path, label: i.label, title: i.title, words: i.words, mtime: i.mtime })));
  const mtimes = infos.map(i => i.mtime).filter(Boolean);
  const latest = mtimes.length ? Math.max(...mtimes) : 0;
  return {
    ...base,
    docCount: infos.length,
    words: infos.reduce((s, i) => s + i.words, 0),
    totalSize: infos.reduce((s, i) => s + i.size, 0),
    mtime: latest,
    mtimeText: latest ? new Date(latest).toISOString().slice(0, 10) : '',
    summary: libSummaryFromIndex(idxText) || lib.desc || '',
    indexPath: idxDoc ? idxDoc.path : '',
    indexLabel: idxDoc ? libHeading(idxText, '目录索引') : '',
    groups,
    tree,
    ordered,
    truncated
  };
}

function libTree(lib, fresh) {
  const key = libKey(lib.path) + '|' + lib.name + '|' + (lib.desc || '');
  const hit = libCache.get(lib.id);
  if (!fresh && hit && hit.key === key && Date.now() - hit.ts < 20000) return hit.data;
  const data = libBuildTree(lib);
  libCache.set(lib.id, { key, ts: Date.now(), data });
  return data;
}

function libById(id) {
  return db.prepare('SELECT * FROM libraries WHERE id = ?').get(Number(id));
}

// 清理用户粘贴路径时带上的引号/空白
function libCleanPath(v) {
  return String(v || '').trim().replace(/^["'\u201c\u201d]+|["'\u201c\u201d]+$/g, '').trim();
}

api.get('/libraries', (req, res) => {
  const rows = db.prepare('SELECT * FROM libraries ORDER BY sort, id').all();
  res.json(rows.map(l => libTree(l, req.query.fresh === '1')));
});

api.post('/libraries', (req, res) => {
  const raw = libCleanPath(req.body.path);
  if (!raw) return res.status(400).json({ error: '请填写文件夹路径' });
  const abs = path.resolve(raw);
  let st;
  try { st = fs.statSync(abs); } catch { return res.status(400).json({ error: '路径不存在：' + abs }); }
  if (!st.isDirectory()) return res.status(400).json({ error: '这个路径不是文件夹，请填写文件夹路径' });
  const dup = db.prepare('SELECT * FROM libraries').all().find(l => libKey(l.path) === libKey(abs));
  if (dup) return res.status(409).json({ error: '这个文件夹已经添加过了（' + dup.name + '）' });
  const name = String(req.body.name || '').trim().slice(0, 60) || path.basename(abs) || abs;
  const desc = String(req.body.desc || '').trim().slice(0, 200);
  const r = db.prepare('INSERT INTO libraries (name, path, desc) VALUES (?, ?, ?)').run(name, abs, desc);
  res.json(libTree(libById(r.lastInsertRowid), true));
});

api.put('/libraries/:id', (req, res) => {
  const lib = libById(req.params.id);
  if (!lib) return res.status(404).json({ error: '资料夹不存在' });
  const name = req.body.name !== undefined ? (String(req.body.name).trim().slice(0, 60) || lib.name) : lib.name;
  const desc = req.body.desc !== undefined ? String(req.body.desc).trim().slice(0, 200) : lib.desc;
  let newPath = lib.path;
  if (req.body.path !== undefined) {
    const raw = libCleanPath(req.body.path);
    if (!raw) return res.status(400).json({ error: '请填写文件夹路径' });
    const abs = path.resolve(raw);
    let st;
    try { st = fs.statSync(abs); } catch { return res.status(400).json({ error: '路径不存在：' + abs }); }
    if (!st.isDirectory()) return res.status(400).json({ error: '这个路径不是文件夹' });
    const dup = db.prepare('SELECT * FROM libraries WHERE id <> ?').all(lib.id).find(l => libKey(l.path) === libKey(abs));
    if (dup) return res.status(409).json({ error: '这个文件夹已经添加过了（' + dup.name + '）' });
    newPath = abs;
  }
  db.prepare('UPDATE libraries SET name = ?, path = ?, desc = ? WHERE id = ?').run(name, newPath, desc, lib.id);
  libCache.delete(lib.id);
  res.json(libTree(libById(lib.id), true));
});

api.delete('/libraries/:id', (req, res) => {
  const lib = libById(req.params.id);
  if (!lib) return res.status(404).json({ error: '资料夹不存在' });
  db.prepare('DELETE FROM libraries WHERE id = ?').run(lib.id);
  libCache.delete(lib.id);
  res.json({ ok: true });
});

api.get('/libraries/:id/doc', (req, res) => {
  const lib = libById(req.params.id);
  if (!lib) return res.status(404).json({ error: '资料夹不存在' });
  const root = path.resolve(lib.path);
  const rawRel = String(req.query.path || '');
  if (!rawRel.trim()) return res.status(400).json({ error: '缺少文档路径' });
  const rel = libNormRel(rawRel);
  if (!rel) return res.status(403).json({ error: '路径超出当前资料夹范围' });
  const abs = libSafeJoin(root, rel);
  if (!abs) return res.status(403).json({ error: '路径超出当前资料夹范围' });
  if (!LIB_TEXT_EXT.has(path.extname(abs).toLowerCase())) return res.status(400).json({ error: '只支持 Markdown / 文本文件' });
  let st;
  try { st = fs.statSync(abs); } catch { return res.status(404).json({ error: '文档不存在，可能已被移动或删除' }); }
  if (!st.isFile()) return res.status(404).json({ error: '文档不存在' });
  if (st.size > LIB_MAX_DOC_SIZE) return res.status(413).json({ error: '文档过大（超过 3MB），无法在工作台内打开' });
  let content;
  try { content = fs.readFileSync(abs, 'utf8').replace(/^\uFEFF/, ''); } catch (e) { return res.status(500).json({ error: '读取失败：' + e.message }); }
  res.json({
    path: rel,
    name: path.basename(rel),
    title: libHeading(content, libNameOf(rel)),
    content,
    size: st.size,
    mtime: st.mtimeMs
  });
});

// 资料夹内的图片资源：Markdown 里的相对路径图片由前端改写后走这里读取
api.get('/libraries/:id/media', (req, res) => {
  const lib = libById(req.params.id);
  if (!lib) return res.status(404).json({ error: '资料夹不存在' });
  const root = path.resolve(lib.path);
  const rawRel = String(req.query.path || '');
  if (!rawRel.trim()) return res.status(400).json({ error: '缺少资源路径' });
  const rel = libNormRel(rawRel);
  if (!rel) return res.status(403).json({ error: '路径超出当前资料夹范围' });
  const abs = libSafeJoin(root, rel);
  if (!abs) return res.status(403).json({ error: '路径超出当前资料夹范围' });
  const mime = LIB_MEDIA_EXT.get(path.extname(abs).toLowerCase());
  if (!mime) return res.status(400).json({ error: '只支持图片资源（PNG / JPG / GIF / WEBP / BMP / SVG / ICO / AVIF）' });
  let st;
  try { st = fs.statSync(abs); } catch { return res.status(404).json({ error: '图片不存在，可能已被移动或删除' }); }
  if (!st.isFile()) return res.status(404).json({ error: '图片不存在' });
  if (st.size > LIB_MAX_MEDIA_SIZE) return res.status(413).json({ error: '图片过大（超过 20MB），无法在工作台内显示' });
  res.setHeader('Content-Type', mime);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.sendFile(abs, err => { if (err && !res.headersSent) res.status(500).end(); });
});

// 资料夹内全文搜索（返回命中文档与上下文片段）
api.get('/libraries/:id/search', (req, res) => {
  const lib = libById(req.params.id);
  if (!lib) return res.status(404).json({ error: '资料夹不存在' });
  const q = String(req.query.q || '').trim();
  if (!q) return res.json({ results: [] });
  const root = path.resolve(lib.path);
  const { docs } = libScan(root);
  const lq = q.toLowerCase();
  const out = [];
  for (const d of docs) {
    if (d.size > LIB_MAX_DOC_SIZE) continue;
    const text = libReadText(d.abs, d.size);
    const lower = text.toLowerCase();
    let idx = lower.indexOf(lq);
    let hits = 0;
    let snippet = '';
    while (idx !== -1 && hits < 50) {
      hits++;
      if (!snippet) {
        const start = Math.max(0, idx - 32);
        const end = Math.min(text.length, idx + lq.length + 46);
        snippet = (start > 0 ? '…' : '') + text.slice(start, end).replace(/\s+/g, ' ').replace(/[#>*`|]/g, '').trim() + (end < text.length ? '…' : '');
      }
      idx = lower.indexOf(lq, idx + lq.length);
    }
    const title = libHeading(text, libNameOf(d.path));
    const titleHit = path.basename(d.path).toLowerCase().includes(lq) || title.toLowerCase().includes(lq);
    if (hits || titleHit) out.push({ path: d.path, title, hits, snippet });
  }
  out.sort((a, b) => b.hits - a.hits || a.path.localeCompare(b.path, 'zh-Hans-CN'));
  res.json({ results: out.slice(0, 30) });
});

app.use('/api', api);

// ---------- 静态托管 ----------
const dist = path.join(__dirname, 'web', 'dist');
app.use(express.static(dist));
app.get(/^\/(?!api\/).*/, (req, res) => {
  res.sendFile(path.join(dist, 'index.html'));
});

const PORT = process.env.PORT || 5175;
// 默认仅本机可访问（服务运行管理可执行本机命令，避免局域网未授权访问）；需要局域网访问可设 HOST=0.0.0.0
const HOST = process.env.HOST || '127.0.0.1';

// 启动补跑：若上周有改动记录且还没有周报，自动生成上周周报
function ensureLastWeekReport() {
  try {
    const lastWeekStart = addDays(weekStart(todayStr()), -7);
    const lastWeekEnd = addDays(lastWeekStart, 6);
    const hasLogs = db.prepare('SELECT COUNT(*) AS c FROM project_logs WHERE log_date BETWEEN ? AND ?').get(lastWeekStart, lastWeekEnd).c > 0;
    if (!hasLogs) return;
    const exists = db.prepare("SELECT 1 AS x FROM reports WHERE report_type = 'weekly' AND period_key = ?").get(lastWeekStart);
    if (!exists) {
      generateReport('weekly', lastWeekStart, 0);
      console.log(`已自动生成上周周报（${lastWeekStart} ~ ${lastWeekEnd}）`);
    }
  } catch (e) {
    console.error('自动生成上周周报失败:', e.message);
  }
}

// 退出时清理由工作台启动的子服务，避免遗留后台进程
let cleaned = false;
function cleanupServices() {
  if (cleaned) return;
  cleaned = true;
  try { runner.stopAll(); } catch { /* 忽略 */ }
}
process.on('exit', cleanupServices);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
  try {
    process.on(sig, () => {
      cleanupServices();
      setTimeout(() => process.exit(0), 300).unref?.();
    });
  } catch { /* 平台不支持该信号时忽略 */ }
}

app.listen(PORT, HOST, () => {
  console.log(`个人工作台已启动: http://localhost:${PORT}${HOST === '127.0.0.1' ? '（仅本机访问）' : ''}`);
  ensureLastWeekReport();
  news.startNewsScheduler();
});
