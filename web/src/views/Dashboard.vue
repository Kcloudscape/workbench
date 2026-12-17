<template>
  <div>
    <div class="row-between page-head">
      <div>
        <h1 class="page-title">项目驾驶舱</h1>
        <p class="page-sub">你负责的项目与当前进度，改动记录按日期沉淀</p>
      </div>
      <button class="btn primary" @click="openProjectModal()">+ 新建项目</button>
    </div>

    <!-- 英雄区：首屏唯一重心 -->
    <section class="hero">
      <div>
        <div class="hero-day">{{ dayNum }}</div>
        <div class="hero-what">{{ weekLabel }} · {{ greeting }}</div>
      </div>
      <div class="hero-side">
        <div class="small muted" v-if="checkin.checkedToday">已打卡 · 连续 {{ checkin.streak }} 天</div>
        <div class="small muted" v-else>打卡自动生成昨日日报</div>
        <button class="btn primary" :disabled="checkin.checkedToday || checkinLoading" @click="doCheckin">
          {{ checkin.checkedToday ? '今日已打卡' : '打卡' }}
        </button>
      </div>
    </section>

    <!-- 统计横带 -->
    <section class="statstrip" aria-label="数据概览">
      <div v-for="s in statItems" :key="s.label" class="stat">
        <div class="stat-num">{{ s.value }}</div>
        <div class="stat-label">{{ s.label }}</div>
      </div>
    </section>

    <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(300px,1fr));">
      <div v-for="p in projects" :key="p.id" class="card project-card"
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
    <div v-if="showProjectModal" class="modal-mask" @click.self="showProjectModal = false">
      <div class="modal">
        <h3>{{ editingProject ? '编辑项目' : '新建项目' }}</h3>
        <div class="field"><label>项目名称</label><input v-model="projectForm.name" placeholder="如：xx1项目" /></div>
        <div class="field" style="display:flex;gap:12px;">
          <div style="flex:1;"><label>状态</label>
            <select v-model="projectForm.status">
              <option v-for="s in STATUSES" :key="s" :value="s">{{ s }}</option>
            </select>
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

    <!-- 项目详情：改动时间线 -->
    <div v-if="detailProject" class="slide-mask" @click="closeDetail"></div>
    <div v-if="detailProject" class="slide-panel">
      <div class="row-between" style="margin-bottom:6px;">
        <h3 style="font-size:17px;font-weight:600;">{{ detailProject.name }}</h3>
        <button class="btn small" @click="closeDetail">关闭</button>
      </div>
      <div class="small muted" style="margin-bottom:14px;">
        <span class="tag" :class="statusClass(detailProject.status)">{{ detailProject.status }}</span>
        进度 {{ detailProject.progress }}%
        <button class="btn small" style="margin-left:10px;" @click="openProjectModal(detailProject)">编辑项目</button>
        <button class="btn small danger" style="margin-left:6px;" @click="removeProject(detailProject)">删除</button>
      </div>

      <div class="card" style="background:var(--surface-subtle);">
        <div style="font-weight:500;margin-bottom:10px;">新增改动记录</div>
        <div class="field" style="display:flex;gap:10px;">
          <input type="date" v-model="logForm.log_date" style="width:150px;" />
          <select v-model="logForm.type" style="width:130px;">
            <option v-for="t in LOG_TYPES" :key="t" :value="t">{{ t }}</option>
          </select>
        </div>
        <div class="field"><input v-model="logForm.title" placeholder="做了什么，如：xx功能建设" /></div>
        <div class="field"><textarea v-model="logForm.content" rows="2" placeholder="补充细节（可选）"></textarea></div>
        <button class="btn primary small" @click="saveLog">添加记录</button>
      </div>

      <div v-for="g in detailTimeline" :key="g.date" style="margin-bottom:14px;">
        <div class="small muted" style="margin:6px 0;font-variant-numeric:tabular-nums;">{{ g.date }}</div>
        <div class="card" style="padding:6px 14px;">
          <div v-for="item in g.items" :key="item.id" class="timeline-item">
            <span class="tag" :class="typeClass(item.type)" style="flex-shrink:0;height:fit-content;">{{ item.type }}</span>
            <div style="flex:1;">
              <div>{{ item.title }}</div>
              <div class="small muted" v-if="item.content">{{ item.content }}</div>
            </div>
            <button class="btn small danger" @click="removeLog(item)">删</button>
          </div>
        </div>
      </div>
      <div v-if="!detailTimeline.length" class="empty">该项目还没有改动记录</div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue';
import { api, STATUSES, LOG_TYPES, todayStr } from '../api';

const projects = ref([]);
const stats = ref({});
const checkin = reactive({ checkedToday: false, streak: 0 });
const checkinLoading = ref(false);
const showProjectModal = ref(false);
const editingProject = ref(null);
const projectForm = reactive({ name: '', status: '建设中', progress: 0, description: '' });
const detailProject = ref(null);
const detailLogs = ref([]);
const logForm = reactive({ log_date: todayStr(), type: '功能建设', title: '', content: '' });

const statItems = computed(() => [
  { label: '在管项目', value: stats.value.projectCount ?? 0 },
  { label: '建设中', value: stats.value.buildingCount ?? 0 },
  { label: '本月记录', value: stats.value.monthLogs ?? 0 },
  { label: '累计记录', value: stats.value.logCount ?? 0 },
  { label: '已生成报告', value: stats.value.reportCount ?? 0 }
]);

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
  return [...map.entries()].map(([date, items]) => ({ date, items }));
});

function statusClass(s) {
  return { '建设中': 's-building', '修改中': 's-modifying', '已完成': 's-done', '暂停': 's-paused' }[s] || 's-paused';
}
function typeClass(t) {
  return { '功能建设': 't1', '功能修改': 't2', '缺陷修复': 't3', '优化重构': 't4', '其他': 't5' }[t] || 't5';
}

async function loadAll() {
  [projects.value, stats.value] = await Promise.all([
    api.get('/api/projects'),
    api.get('/api/stats/overview')
  ]);
  Object.assign(checkin, await api.get('/api/checkins'));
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
