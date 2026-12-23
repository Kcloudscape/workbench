<template>
  <div>
    <div class="row-between page-head anim-rise">
      <div>
        <h1 class="page-title">项目空间</h1>
      </div>
      <button class="btn primary" @click="openProjectModal()">+ 新建项目</button>
    </div>

    <!-- 英雄区：首屏唯一重心 -->
    <section class="hero anim-rise" style="--d:1;">
      <div>
        <div class="hero-day">{{ dayNum }}</div>
        <div class="hero-what">{{ weekLabel }} · {{ greeting }}</div>
      </div>
      <div class="hero-side">
        <div class="small muted" v-if="checkin.checkedToday">已打卡 · 连续 {{ checkin.streak }} 天</div>
        <div class="small muted" v-else>打卡自动生成昨日日报</div>
        <button class="btn primary" :class="{ 'btn-done': checkin.checkedToday }" :disabled="checkin.checkedToday || checkinLoading" @click="doCheckin">
          {{ checkin.checkedToday ? '✓ 今日已打卡' : '打卡' }}
        </button>
      </div>
    </section>

    <!-- 晨间简报 -->
    <section v-if="hasBrief" class="card brief anim-rise" style="--d:2;" aria-label="今日简报">
      <div class="brief-head">
        <span style="font-weight:500;font-size:14px;">今日简报</span>
        <span class="small muted">{{ briefing.date }} · 连续打卡 {{ briefing.streak }} 天</span>
      </div>
      <div class="brief-body">
        <div v-if="briefing.yesterdayReport" class="brief-item clickable" @click="$router.push('/reports')">
          <span class="brief-badge">日报</span>
          <div>
            <div class="brief-main">{{ briefing.yesterdayReport.title }}</div>
            <div class="small muted">
              {{ briefing.yesterdayReport.source_count }} 条改动<template v-if="briefing.yesterdayProjects.length"> · {{ briefing.yesterdayProjects.join(' / ') }}</template>
            </div>
          </div>
        </div>
        <div class="brief-item clickable" @click="$router.push('/todos')">
          <span class="brief-badge warn">待办</span>
          <div>
            <div class="brief-main">今日到期 / 逾期 {{ briefing.todayTodos }} 项</div>
            <div v-if="briefing.dueSoon.length" class="small muted">
              {{ briefing.dueSoon.slice(0, 2).map(d => `${d.content}（${d.due_date}）`).join('；') }}
            </div>
          </div>
        </div>
        <div v-if="briefing.unchecked.length" class="brief-item clickable" @click="$router.push('/ai-radar')">
          <span class="brief-badge info">签到</span>
          <div>
            <div class="brief-main">{{ briefing.unchecked.join(' / ') }} 今日未签</div>
            <div class="small muted">去 AI 活动雷达打卡记录</div>
          </div>
        </div>
      </div>
    </section>

    <!-- 活跃热力图 -->
    <section class="card heat-card anim-rise" style="--d:3;" aria-label="活跃热力图">
      <div class="row-between" style="margin-bottom:12px;">
        <div style="font-weight:500;font-size:14px;">活跃热力 <span class="small muted" style="margin-left:6px;">近一年 {{ heatTotal }} 条改动 · 活跃 {{ heatActiveDays }} 天</span></div>
        <div class="hm-legend small muted">少
          <span v-for="i in 5" :key="i" class="hm-cell" :class="'lv' + (i - 1)" style="width:11px;height:11px;border-radius:3px;display:inline-block;"></span>
        多</div>
      </div>
      <div class="hm-wrap">
        <div class="hm-inner">
          <div class="hm-months">
            <span v-for="m in heatMonths" :key="m.col" class="hm-month" :style="{ gridColumn: m.col }">{{ m.label }}</span>
          </div>
          <div class="hm-grid">
            <span v-for="c in heatCells" :key="c.key" class="hm-cell" :class="[c.future ? 'hf' : 'lv' + heatLevel(c.count)]" :title="c.label"></span>
          </div>
        </div>
      </div>
    </section>

    <!-- 统计横带 -->
    <section class="statstrip anim-rise" style="--d:4;" aria-label="数据概览">
      <div v-for="s in statItems" :key="s.label" class="stat">
        <div class="stat-num">{{ s.value }}</div>
        <div class="stat-label">{{ s.label }}</div>
      </div>
    </section>

    <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(300px,1fr));">
      <div v-for="(p, i) in projects" :key="p.id" class="card project-card anim-rise" :style="{ '--d': i + 5 }"
        style="cursor:pointer;margin-bottom:0;" @click="openDetail(p)">
        <div class="row-between" style="margin-bottom:8px;">
          <div style="font-weight:500;font-size:15px;">{{ p.name }}</div>
          <span class="tag" :class="statusClass(p.status)">{{ p.status }}</span>
        </div>
        <div class="small muted" style="margin-bottom:10px;">{{ p.description || '暂无描述' }}</div>
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;">
          <div class="progress-track" style="flex:1;"><div class="progress-fill" :style="{ width: p.progress + '%' }"></div></div>
          <span class="small muted" style="font-variant-numeric:tabular-nums;">{{ p.progress }}%</span>
        </div>
        <div class="small muted">
          {{ p.latest_log_date ? `${p.latest_log_date} · ${p.latest_log_title}` : '暂无改动记录' }}
          <span style="float:right;">{{ p.log_count }} 条记录</span>
        </div>
      </div>
    </div>
    <div v-if="!projects.length" class="card empty">还没有项目，点右上角"新建项目"开始</div>

    <!-- 新建/编辑项目 -->
    <Transition name="fade">
      <div v-if="showProjectModal" class="modal-mask" @click.self="showProjectModal = false">
        <div class="modal pop">
          <h3>{{ editingProject ? '编辑项目' : '新建项目' }}</h3>
          <div class="field"><label>项目名称</label><input v-model="projectForm.name" placeholder="如：xx1项目" /></div>
          <div class="field" style="display:flex;gap:12px;">
            <div style="flex:1;"><label>状态</label>
              <SelectMenu v-model="projectForm.status" :options="statusOptions" style="width:100%;" />
            </div>
            <div style="width:120px;"><label>进度 %</label><input type="number" min="0" max="100" v-model.number="projectForm.progress" /></div>
          </div>
          <div class="field"><label>描述</label><textarea v-model="projectForm.description" rows="2" placeholder="一句话说明项目定位"></textarea></div>
          <div style="display:flex;justify-content:flex-end;gap:10px;">
            <button class="btn" @click="showProjectModal = false">取消</button>
            <button class="btn primary" @click="saveProject">保存</button>
          </div>
        </div>
      </div>
    </Transition>

    <!-- 项目详情抽屉 -->
    <Transition name="fade">
      <div v-if="detailProject" class="slide-mask" @click="closeDetail"></div>
    </Transition>
    <Transition name="drawer">
      <div v-if="detailProject" class="slide-panel">
        <!-- 头部：名称 + 状态 + 关闭 -->
        <header class="dw-head">
          <div style="min-width:0;">
            <div class="dw-title-row">
              <h3 class="dw-title">{{ detailProject.name }}</h3>
              <span class="tag" :class="statusClass(detailProject.status)">{{ detailProject.status }}</span>
            </div>
            <p class="dw-desc">{{ detailProject.description || '暂无描述' }}</p>
          </div>
          <button class="icon-btn" @click="closeDetail" aria-label="关闭">✕</button>
        </header>

        <!-- 进度 + 速览 -->
        <section class="dw-meta">
          <div class="dw-progress">
            <div class="row-between small" style="margin-bottom:6px;">
              <span class="muted">项目进度</span>
              <span class="dw-pct">{{ detailProject.progress }}%</span>
            </div>
            <div class="progress-track" style="height:6px;"><div class="progress-fill" :style="{ width: detailProject.progress + '%' }"></div></div>
          </div>
          <div class="dw-stats">
            <div class="dw-stat"><div class="dw-stat-num">{{ detailProject.log_count }}</div><div class="dw-stat-label">改动记录</div></div>
            <div class="dw-stat"><div class="dw-stat-num">{{ detailTimeline.length }}</div><div class="dw-stat-label">活跃天数</div></div>
            <div class="dw-stat"><div class="dw-stat-num dw-stat-sm">{{ detailProject.latest_log_date || '—' }}</div><div class="dw-stat-label">最近动态</div></div>
          </div>
        </section>

        <!-- 新增记录（可折叠） -->
        <section class="dw-form-sec">
          <button class="dw-form-toggle" @click="formOpen = !formOpen">
            <span>{{ formOpen ? '收起录入' : '＋ 新增改动记录' }}</span>
            <span class="dw-toggle-arrow" :class="{ open: formOpen }">▾</span>
          </button>
          <div v-show="formOpen" class="dw-form-body">
            <div style="display:flex;gap:10px;margin-bottom:10px;">
              <input type="date" v-model="logForm.log_date" style="width:150px;" />
              <div class="seg" style="flex:1;margin-bottom:0;">
                <button v-for="t in LOG_TYPES" :key="t" class="seg-btn" :class="{ on: logForm.type === t }"
                  style="font-size:12px;padding:5px 0;" @click="logForm.type = t">{{ t }}</button>
              </div>
            </div>
            <div class="field" style="margin-bottom:8px;"><input v-model="logForm.title" placeholder="做了什么，如：xx功能建设" @keyup.enter="saveLog" /></div>
            <textarea v-model="logForm.content" rows="2" placeholder="补充细节（可选）" style="margin-bottom:10px;"></textarea>
            <div style="display:flex;justify-content:flex-end;">
              <button class="btn primary small" @click="saveLog">添加记录</button>
            </div>
          </div>
        </section>

        <!-- 时间线 -->
        <section class="dw-timeline">
          <div class="dw-sec-title">改动时间线 <span class="small muted">按日期倒序</span></div>
          <div v-for="g in detailTimeline" :key="g.date" class="tl-group">
            <div class="tl-date"><span class="tl-date-text">{{ g.date }}</span><span class="tl-date-count">{{ g.items.length }} 条</span></div>
            <div class="tl-list">
              <div v-for="item in g.items" :key="item.id" class="tl-item">
                <span class="tl-dot" :class="typeClass(item.type)"></span>
                <div class="tl-body">
                  <div class="tl-item-head">
                    <span class="tl-title">{{ item.title }}</span>
                    <span class="tl-type" :class="typeClass(item.type)">{{ item.type }}</span>
                  </div>
                  <div class="small muted" v-if="item.content">{{ item.content }}</div>
                </div>
                <button class="tl-del" @click="removeLog(item)">删除</button>
              </div>
            </div>
          </div>
          <div v-if="!detailTimeline.length" class="empty" style="padding:20px 0;">该项目还没有改动记录</div>
        </section>

        <!-- 底栏：操作按钮右下角 -->
        <footer class="dw-foot">
          <button class="btn small" @click="openProjectModal(detailProject)">编辑项目</button>
          <button class="btn small danger" @click="removeProject(detailProject)">删除</button>
        </footer>
      </div>
    </Transition>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue';
import { api, STATUSES, LOG_TYPES, todayStr } from '../api';
import SelectMenu from '../components/SelectMenu.vue';

const projects = ref([]);
const stats = ref({});
const checkin = reactive({ checkedToday: false, streak: 0 });
const checkinLoading = ref(false);
const showProjectModal = ref(false);
const editingProject = ref(null);
const projectForm = reactive({ name: '', status: '建设中', progress: 0, description: '' });
const detailProject = ref(null);
const detailLogs = ref([]);
const formOpen = ref(false);
const logForm = reactive({ log_date: todayStr(), type: '功能建设', title: '', content: '' });
const heatmap = ref([]);
const briefing = ref(null);

const hasBrief = computed(() => {
  const b = briefing.value;
  if (!b) return false;
  return !!(b.yesterdayReport || b.todayTodos > 0 || b.dueSoon?.length || b.unchecked?.length);
});

const statItems = computed(() => [
  { label: '所有项目', value: stats.value.projectCount ?? 0 },
  { label: '建设中', value: stats.value.buildingCount ?? 0 },
  { label: '本月记录', value: stats.value.monthLogs ?? 0 },
  { label: '累计记录', value: stats.value.logCount ?? 0 },
  { label: '已生成报告', value: stats.value.reportCount ?? 0 }
]);

const statusOptions = STATUSES.map(s => ({ value: s, label: s }));

const now = new Date();
const dayNum = computed(() => `${now.getMonth() + 1}月${now.getDate()}日`);
const weekLabel = computed(() => '周' + '日一二三四五六'[now.getDay()]);
const greeting = computed(() => {
  const h = now.getHours();
  if (h < 6) return '夜深了，注意休息';
  if (h < 12) return '上午好，今天也要顺利';
  if (h < 14) return '午间愉快';
  if (h < 18) return '下午好，稳步推进';
  return '晚上好，收尾明天见';
});

const detailTimeline = computed(() => {
  const map = new Map();
  for (const it of detailLogs.value) {
    if (!map.has(it.log_date)) map.set(it.log_date, []);
    map.get(it.log_date).push(it);
  }
  return [...map.entries()].sort((a, b) => b[0] < a[0] ? -1 : 1).map(([date, items]) => ({ date, items }));
});

// ---------- 热力图（近一年，按周对齐到周日） ----------
const heatMap = computed(() => new Map(heatmap.value.map(d => [d.date, d.count])));
const heatTotal = computed(() => heatmap.value.reduce((s, d) => s + d.count, 0));
const heatActiveDays = computed(() => heatmap.value.filter(d => d.count > 0).length);

function fmtDate(d) {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

const heatData = computed(() => {
  const today = new Date();
  today.setHours(23, 59, 59, 0);
  const start = new Date(today);
  start.setDate(start.getDate() - 364);
  start.setDate(start.getDate() - start.getDay()); // 对齐到周日
  const cells = [];
  const months = [];
  const cur = new Date(start);
  let lastMonth = -1;
  let col = 0;
  while (cur <= today) {
    for (let i = 0; i < 7; i++) {
      const d = new Date(cur);
      const key = fmtDate(d);
      const future = d > today;
      cells.push({
        key,
        count: future ? null : (heatMap.value.get(key) || 0),
        future,
        label: future ? '' : `${key}${heatMap.value.get(key) ? ` · ${heatMap.value.get(key)} 条改动` : ' · 无改动'}`
      });
      cur.setDate(cur.getDate() + 1);
    }
    const colStart = new Date(cur);
    colStart.setDate(colStart.getDate() - 7);
    const m = colStart.getMonth();
    if (m !== lastMonth) months.push({ label: `${m + 1}月`, col: col + 1 });
    lastMonth = m;
    col++;
  }
  return { cells, months };
});

const heatCells = computed(() => heatData.value.cells);
const heatMonths = computed(() => heatData.value.months);

function heatLevel(c) {
  if (!c) return 0;
  if (c <= 1) return 1;
  if (c <= 3) return 2;
  if (c <= 5) return 3;
  return 4;
}

function statusClass(s) {
  return { '建设中': 's-building', '修改中': 's-modifying', '已完成': 's-done', '暂停': 's-paused' }[s] || 's-paused';
}
function typeClass(t) {
  return { '功能建设': 't1', '功能修改': 't2', '缺陷修复': 't3', '优化重构': 't4', '其他': 't5' }[t] || 't5';
}

async function loadAll() {
  const [projectsRes, statsRes, heatRes] = await Promise.all([
    api.get('/api/projects'),
    api.get('/api/stats/overview'),
    api.get('/api/heatmap')
  ]);
  projects.value = Array.isArray(projectsRes) ? projectsRes : [];
  stats.value = statsRes || {};
  heatmap.value = Array.isArray(heatRes?.days) ? heatRes.days : [];
  Object.assign(checkin, await api.get('/api/checkins'));
  try { briefing.value = await api.get('/api/briefing'); } catch { /* 简报不可用时隐藏卡片 */ }
}

function openProjectModal(p = null) {
  editingProject.value = p;
  Object.assign(projectForm, p
    ? { name: p.name, status: p.status, progress: p.progress, description: p.description }
    : { name: '', status: '建设中', progress: 0, description: '' });
  showProjectModal.value = true;
}

async function saveProject() {
  if (!projectForm.name.trim()) return alert('请填写项目名称');
  if (editingProject.value) {
    await api.put(`/api/projects/${editingProject.value.id}`, { ...projectForm });
    if (detailProject.value && detailProject.value.id === editingProject.value.id) {
      detailProject.value = { ...detailProject.value, ...projectForm };
    }
  } else {
    await api.post('/api/projects', { ...projectForm });
  }
  showProjectModal.value = false;
  await loadAll();
}

async function removeProject(p) {
  if (!confirm(`确定删除项目「${p.name}」？其全部改动记录会一并删除。`)) return;
  await api.del(`/api/projects/${p.id}`);
  closeDetail();
  await loadAll();
}

async function openDetail(p) {
  detailProject.value = p;
  detailLogs.value = await api.get(`/api/logs?project_id=${p.id}`);
}

function closeDetail() {
  detailProject.value = null;
  detailLogs.value = [];
}

async function saveLog() {
  if (!logForm.title.trim()) return alert('请填写记录内容');
  await api.post('/api/logs', { project_id: detailProject.value.id, ...logForm });
  logForm.title = '';
  logForm.content = '';
  detailLogs.value = await api.get(`/api/logs?project_id=${detailProject.value.id}`);
  await loadAll();
}

async function removeLog(item) {
  if (!confirm('删除这条记录？')) return;
  await api.del(`/api/logs/${item.id}`);
  detailLogs.value = await api.get(`/api/logs?project_id=${detailProject.value.id}`);
  await loadAll();
}

async function doCheckin() {
  checkinLoading.value = true;
  try {
    const r = await api.post('/api/checkin');
    checkin.checkedToday = true;
    checkin.streak = r.streak;
    alert(`打卡成功，连续 ${r.streak} 天。昨日日报已${r.yesterdayReport ? '生成/更新' : '就绪'}，可到报告中心查看。`);
  } finally {
    checkinLoading.value = false;
  }
}

onMounted(loadAll);
</script>
