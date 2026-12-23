const express = require('express');
const fs = require('fs');
const path = require('path');
const db = require('./src/db');
const { generateReport, periodInfo, todayStr, addDays, weekStart, checkinStreak } = require('./src/report');

const app = express();
app.use(express.json({ limit: '2mb' }));

const api = express.Router();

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
      (SELECT COUNT(*) FROM milestones m WHERE m.project_id = p.id) AS milestone_total,
      (SELECT COUNT(*) FROM milestones m WHERE m.project_id = p.id AND m.done = 1) AS milestone_done,
      (SELECT COUNT(*) FROM todos t WHERE t.project_id = p.id AND t.done = 0) AS open_todos
    FROM projects p ORDER BY p.sort, p.id
  `).all();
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
  db.prepare('DELETE FROM projects WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ---------- 项目工作台（抽屉聚合） ----------
api.get('/projects/:id/workspace', (req, res) => {
  const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!p) return res.status(404).json({ error: '项目不存在' });
  const logs = db.prepare('SELECT * FROM project_logs WHERE project_id = ? ORDER BY log_date DESC, id DESC').all(p.id);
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
  res.json({ project, logs, todos, notes, milestones, links, reports });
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
  const { project_id, start, end, limit = 500 } = req.query;
  let sql = `SELECT pl.*, p.name AS project_name FROM project_logs pl JOIN projects p ON p.id = pl.project_id WHERE 1=1`;
  const args = [];
  if (project_id) { sql += ' AND pl.project_id = ?'; args.push(project_id); }
  if (start) { sql += ' AND pl.log_date >= ?'; args.push(start); }
  if (end) { sql += ' AND pl.log_date <= ?'; args.push(end); }
  sql += ' ORDER BY pl.log_date DESC, pl.id DESC LIMIT ?';
  args.push(Number(limit) || 500);
  res.json(db.prepare(sql).all(...args));
});

api.post('/logs', (req, res) => {
  const { project_id, log_date, type = '功能建设', title, content = '' } = req.body || {};
  if (!project_id) return res.status(400).json({ error: '缺少项目' });
  if (!title || !title.trim()) return res.status(400).json({ error: '记录标题不能为空' });
  const date = log_date || todayStr();
  const r = db.prepare('INSERT INTO project_logs (project_id, log_date, type, title, content) VALUES (?, ?, ?, ?, ?)')
    .run(project_id, date, type, title.trim(), content);
  res.json(db.prepare('SELECT * FROM project_logs WHERE id = ?').get(r.lastInsertRowid));
});

// 批量写入改动记录，支持 project_name 自动注册（agent 接入专用）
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
      const r = db.prepare('INSERT INTO project_logs (project_id, log_date, type, title, content) VALUES (?, ?, ?, ?, ?)')
        .run(pid, l.log_date || todayStr(), l.type || '功能建设', String(l.title).trim(), l.content || '');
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
  db.prepare('UPDATE project_logs SET log_date = ?, type = ?, title = ?, content = ? WHERE id = ?')
    .run(b.log_date ?? row.log_date, b.type ?? row.type, b.title ?? row.title, b.content ?? row.content, row.id);
  res.json(db.prepare('SELECT * FROM project_logs WHERE id = ?').get(row.id));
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

// ---------- AI 活动雷达 ----------
api.get('/ai/platforms', (req, res) => {
  const today = todayStr();
  const platforms = db.prepare('SELECT * FROM ai_platforms ORDER BY sort, id').all();
  const stmt = db.prepare(`SELECT checkin_date FROM ai_checkins WHERE platform = ? ORDER BY checkin_date DESC`);
  res.json(platforms.map(p => {
    const dates = stmt.all(p.name).map(r => r.checkin_date);
    // 连续签到：若今天未签，从昨天往前数
    const set = new Set(dates);
    const d = new Date();
    if (!set.has(today)) { d.setDate(d.getDate() - 1); }
    let streak = 0;
    for (;;) {
      const key = todayStr(d);
      if (!set.has(key)) break;
      streak++;
      d.setDate(d.getDate() - 1);
    }
    return { ...p, total: dates.length, todayChecked: set.has(today), streak, recent: dates };
  }));
});

api.post('/ai/platforms', (req, res) => {
  const { name, url = '', checkin_url = '', color = 'blue' } = req.body || {};
  if (!name || !name.trim()) return res.status(400).json({ error: '平台名称不能为空' });
  const r = db.prepare('INSERT INTO ai_platforms (name, url, checkin_url, color) VALUES (?, ?, ?, ?)')
    .run(name.trim(), url, checkin_url, color);
  res.json(db.prepare('SELECT * FROM ai_platforms WHERE id = ?').get(r.lastInsertRowid));
});

api.put('/ai/platforms/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM ai_platforms WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: '平台不存在' });
  const b = req.body || {};
  db.prepare('UPDATE ai_platforms SET name = ?, url = ?, checkin_url = ?, color = ? WHERE id = ?')
    .run(b.name ?? row.name, b.url ?? row.url, b.checkin_url ?? row.checkin_url, b.color ?? row.color, row.id);
  res.json(db.prepare('SELECT * FROM ai_platforms WHERE id = ?').get(row.id));
});

api.delete('/ai/platforms/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM ai_platforms WHERE id = ?').get(req.params.id);
  if (row) db.prepare('DELETE FROM ai_checkins WHERE platform = ?').run(row.name);
  db.prepare('DELETE FROM ai_platforms WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

api.post('/ai/checkin', (req, res) => {
  const p = db.prepare('SELECT * FROM ai_platforms WHERE id = ?').get((req.body || {}).id);
  if (!p) return res.status(404).json({ error: '平台不存在' });
  const inserted = db.prepare('INSERT OR IGNORE INTO ai_checkins (platform, checkin_date) VALUES (?, ?)')
    .run(p.name, todayStr());
  const dates = db.prepare('SELECT checkin_date FROM ai_checkins WHERE platform = ? ORDER BY checkin_date DESC').all(p.name).map(r => r.checkin_date);
  const set = new Set(dates);
  const d = new Date();
  let streak = 0;
  for (;;) {
    const key = todayStr(d);
    if (!set.has(key)) break;
    streak++;
    d.setDate(d.getDate() - 1);
  }
  res.json({ firstTime: inserted.changes > 0, todayChecked: true, streak, total: dates.length });
});

api.get('/ai/activities', (req, res) => {
  res.json(db.prepare('SELECT * FROM ai_activities ORDER BY (end_date IS NULL), end_date, id DESC').all());
});

api.post('/ai/activities', (req, res) => {
  const { platform, title, url = '', reward = '', start_date = null, end_date = null } = req.body || {};
  if (!title || !String(title).trim()) return res.status(400).json({ error: '活动标题不能为空' });
  const r = db.prepare('INSERT INTO ai_activities (platform, title, url, reward, start_date, end_date) VALUES (?, ?, ?, ?, ?, ?)')
    .run(String(platform || '').trim(), String(title).trim(), url, reward, start_date, end_date);
  res.json(db.prepare('SELECT * FROM ai_activities WHERE id = ?').get(r.lastInsertRowid));
});

api.put('/ai/activities/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM ai_activities WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: '活动不存在' });
  const b = req.body || {};
  db.prepare('UPDATE ai_activities SET platform = ?, title = ?, url = ?, reward = ?, start_date = ?, end_date = ? WHERE id = ?')
    .run(b.platform ?? row.platform, b.title ?? row.title, b.url ?? row.url, b.reward ?? row.reward, b.start_date ?? row.start_date, b.end_date ?? row.end_date, row.id);
  res.json(db.prepare('SELECT * FROM ai_activities WHERE id = ?').get(row.id));
});

api.delete('/ai/activities/:id', (req, res) => {
  db.prepare('DELETE FROM ai_activities WHERE id = ?').run(req.params.id);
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
  const checkedSet = new Set(db.prepare('SELECT DISTINCT platform FROM ai_checkins WHERE checkin_date = ?').all(today).map(r => r.platform));
  const unchecked = db.prepare('SELECT name FROM ai_platforms ORDER BY sort, id').all().map(p => p.name).filter(n => !checkedSet.has(n));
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
    unchecked,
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
  const cond = `log_date >= date('now','localtime', '-${days - 1} days')`;
  const daily = db.prepare(`SELECT log_date AS date, COUNT(*) AS count FROM project_logs WHERE ${cond} GROUP BY log_date ORDER BY log_date`).all();
  const byProject = db.prepare(`SELECT p.name, COUNT(*) AS count FROM project_logs pl JOIN projects p ON p.id = pl.project_id WHERE ${cond} GROUP BY p.id ORDER BY count DESC`).all();
  const byType = db.prepare(`SELECT type, COUNT(*) AS count FROM project_logs WHERE ${cond} GROUP BY type ORDER BY count DESC`).all();
  const todosDone = db.prepare(`SELECT COUNT(*) AS c FROM todos WHERE done = 1 AND done_date >= date('now','localtime', '-${days - 1} days')`).get().c;
  res.json({
    days,
    daily,
    byProject,
    byType,
    todosDone,
    checkin: { streak: checkinStreak(), total: db.prepare('SELECT COUNT(*) AS c FROM checkins').get().c }
  });
});

// ---------- 全局搜索 ----------
api.get('/search', (req, res) => {
  const q = String(req.query.q || '').trim();
  const empty = { projects: [], todos: [], logs: [], notes: [], reports: [], activities: [], links: [] };
  if (!q) return res.json(empty);
  const like = `%${q}%`;
  res.json({
    projects: db.prepare('SELECT id, name, description, status FROM projects WHERE name LIKE ? OR description LIKE ? LIMIT 5').all(like, like),
    todos: db.prepare('SELECT id, content, due_date, priority FROM todos WHERE done = 0 AND (content LIKE ? OR tags LIKE ?) ORDER BY id DESC LIMIT 5').all(like, like),
    logs: db.prepare(`SELECT pl.id, pl.log_date, pl.type, pl.title, p.name AS project_name FROM project_logs pl JOIN projects p ON p.id = pl.project_id WHERE pl.title LIKE ? OR pl.content LIKE ? ORDER BY pl.log_date DESC LIMIT 8`).all(like, like),
    notes: db.prepare('SELECT id, content, updated_at FROM notes WHERE deleted_at IS NULL AND (content LIKE ? OR tags LIKE ?) ORDER BY updated_at DESC LIMIT 5').all(like, like),
    reports: db.prepare('SELECT id, report_type, period_key, title FROM reports WHERE title LIKE ? OR content LIKE ? ORDER BY period_key DESC LIMIT 5').all(like, like),
    activities: db.prepare('SELECT id, platform, title, url FROM ai_activities WHERE title LIKE ? ORDER BY id DESC LIMIT 5').all(like),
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
  const rows = db.prepare(`SELECT pl.log_date, p.name, pl.type, pl.title, pl.content FROM project_logs pl JOIN projects p ON p.id = pl.project_id ORDER BY pl.log_date, pl.id`).all();
  const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = '\ufeff日期,项目,类型,标题,内容\n' + rows.map(r => [r.log_date, r.name, r.type, r.title, r.content].map(esc).join(',')).join('\n');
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
  const local = fs.readdirSync(WALLPAPER_DIR).filter(f => /\.(jpe?g|png|webp|bmp)$/i.test(f));
  const images = await getBingImages();
  res.json({
    local,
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
  const types = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.bmp': 'image/bmp' };
  res.set('Content-Type', types[ext] || 'application/octet-stream');
  res.set('Cache-Control', 'max-age=3600');
  fs.createReadStream(file).pipe(res);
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

app.use('/api', api);

// ---------- 静态托管 ----------
const dist = path.join(__dirname, 'web', 'dist');
app.use(express.static(dist));
app.get(/^\/(?!api\/).*/, (req, res) => {
  res.sendFile(path.join(dist, 'index.html'));
});

const PORT = process.env.PORT || 5175;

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

app.listen(PORT, () => {
  console.log(`个人工作台已启动: http://localhost:${PORT}`);
  ensureLastWeekReport();
});
