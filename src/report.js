const db = require('./db');

function pad(n) { return String(n).padStart(2, '0'); }

function todayStr(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return todayStr(d);
}

// 返回 dateStr 所在周的周一（周报以周一日期作为 period_key）
function weekStart(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  const off = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - off);
  return todayStr(d);
}

function periodInfo(type, refDate) {
  const d = new Date(refDate + 'T00:00:00');
  const y = d.getFullYear();
  const m = d.getMonth() + 1;
  if (type === 'daily') {
    return { key: refDate, start: refDate, end: refDate, label: refDate, title: `工作日报 · ${refDate}` };
  }
  if (type === 'weekly') {
    const start = weekStart(refDate);
    const end = addDays(start, 6);
    return { key: start, start, end, label: `${start} ~ ${end}`, title: `工作周报 · ${start} ~ ${end}` };
  }
  if (type === 'monthly') {
    const key = `${y}-${pad(m)}`;
    const last = new Date(y, m, 0).getDate();
    const start = `${key}-01`, end = `${key}-${pad(last)}`;
    return { key, start, end, label: key, title: `工作月报 · ${key}` };
  }
  if (type === 'quarterly') {
    const q = Math.floor((m - 1) / 3) + 1;
    const key = `${y}-Q${q}`;
    const startM = (q - 1) * 3 + 1;
    const endM = q * 3;
    const last = new Date(y, endM, 0).getDate();
    const start = `${y}-${pad(startM)}-01`, end = `${y}-${pad(endM)}-${pad(last)}`;
    return { key, start, end, label: key, title: `工作季报 · ${key}` };
  }
  if (type === 'yearly') {
    const key = `${y}`;
    return { key, start: `${key}-01-01`, end: `${key}-12-31`, label: key, title: `年度工作汇总 · ${key}` };
  }
  throw new Error('未知报告类型: ' + type);
}

const TYPE_ORDER = ['功能建设', '功能修改', '缺陷修复', '优化重构', '其他'];

function fetchLogs(start, end) {
  return db.prepare(`
    SELECT pl.*, p.name AS project_name, p.status AS project_status
    FROM project_logs pl
    JOIN projects p ON p.id = pl.project_id
    WHERE pl.log_date BETWEEN ? AND ?
    ORDER BY pl.log_date ASC, p.name ASC, pl.id ASC
  `).all(start, end);
}

function renderSections(logs, emptyText) {
  if (logs.length === 0) return emptyText || '> 本周期内无改动记录。';
  const byProject = new Map();
  for (const log of logs) {
    if (!byProject.has(log.project_name)) byProject.set(log.project_name, []);
    byProject.get(log.project_name).push(log);
  }
  const parts = [];
  for (const [project, items] of byProject) {
    parts.push(`### ${project}\n`);
    for (const it of items) {
      const dateTag = it.log_date ? `\`${it.log_date}\` ` : '';
      parts.push(`- ${dateTag}**[${it.type}]** ${it.title}${it.content ? `\n  ${it.content}` : ''}`);
    }
    parts.push('');
  }
  return parts.join('\n');
}

function renderProjectsOverview() {
  const projects = db.prepare('SELECT name, status, progress, description FROM projects ORDER BY sort, id').all();
  if (projects.length === 0) return '> 暂无在管项目。';
  return projects.map(p => `- **${p.name}**：${p.status}，进度 ${p.progress}%`).join('\n');
}

function renderTemplate(tpl, vars) {
  return tpl.replace(/\{\{(\w+)\}\}/g, (_, k) => (vars[k] !== undefined ? vars[k] : `{{${k}}}`));
}

function generateReport(type, refDate, manual = 0) {
  const info = periodInfo(type, refDate);
  const logs = fetchLogs(info.start, info.end);
  const projectCount = new Set(logs.map(l => l.project_name)).size;
  const tplRow = db.prepare(
    'SELECT content FROM report_templates WHERE report_type = ? ORDER BY is_default DESC, id ASC LIMIT 1'
  ).get(type);
  const tpl = tplRow ? tplRow.content : '# {{period}}\n\n{{sections}}';

  const vars = {
    date: info.label,
    period: info.label,
    count: String(logs.length),
    projectCount: String(projectCount),
    sections: renderSections(logs, type === 'daily' ? '> 今日无改动记录，休息也是一种推进。' : '> 本周期内无改动记录。'),
    projectsOverview: renderProjectsOverview()
  };
  const content = renderTemplate(tpl, vars);

  db.prepare(`
    INSERT INTO reports (report_type, period_key, title, content, source_count, manual)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(report_type, period_key)
    DO UPDATE SET title = excluded.title, content = excluded.content,
                  source_count = excluded.source_count, generated_at = datetime('now','localtime')
  `).run(type, info.key, info.title, content, logs.length, manual);

  const row = db.prepare('SELECT * FROM reports WHERE report_type = ? AND period_key = ?').get(type, info.key);
  return row;
}

function checkinStreak() {
  const rows = db.prepare('SELECT checkin_date FROM checkins ORDER BY checkin_date DESC').all();
  if (rows.length === 0) return 0;
  let streak = 0;
  const cursor = new Date();
  // 今天打了卡从今天算，否则从昨天算（连续性不断）
  if (rows[0].checkin_date !== todayStr(cursor)) cursor.setDate(cursor.getDate() - 1);
  const set = new Set(rows.map(r => r.checkin_date));
  while (set.has(todayStr(cursor))) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

module.exports = { generateReport, periodInfo, todayStr, addDays, weekStart, checkinStreak };
