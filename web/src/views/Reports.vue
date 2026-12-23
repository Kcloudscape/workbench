<template>
  <div>
    <div class="row-between page-head">
      <div>
        <h1 class="page-title">报告中心</h1>
        <p class="page-sub">按日 / 周 / 月 / 季 / 年聚合改动记录；也可让 agent 按模板生成后直接提交</p>
      </div>
    </div>

    <div class="card">
      <div class="rpt-bar">
        <div class="seg" style="margin-bottom:0;flex:0 0 auto;">
          <button v-for="t in typeTabs" :key="t.key" class="seg-btn" :class="{ on: curType === t.key }"
            style="padding:6px 16px;" @click="curType = t.key">{{ t.label }}</button>
        </div>
        <DatePicker v-model="genDate" :marked="markedDates" :max="todayStr()" style="width:176px;" @change="onDatePick" />
        <button v-if="filterKey" class="chip-clear" @click="filterKey = null">已筛选 {{ filterKey }} ✕</button>
        <div class="spacer"></div>
        <button class="btn primary" @click="generate">生成该日期所在{{ curLabel }}</button>
      </div>

      <div v-if="filteredReports.length" class="table-wrap">
        <table class="rpt-table">
          <thead>
            <tr>
              <th>报告</th>
              <th style="width:18%;">涉及项目</th>
              <th style="width:76px;">记录数</th>
              <th style="width:156px;">生成时间</th>
              <th style="width:156px;">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in pagedReports" :key="r.id" @click="viewReport(r.id)">
              <td>
                <span class="rpt-title">{{ r.title }}</span>
                <span v-if="r.manual" class="small muted" style="margin-left:6px;">已编辑</span>
              </td>
              <td>
                <div class="rpt-tags">
                  <span v-for="p in r.projects" :key="p" class="mini-tag">{{ p }}</span>
                  <span v-if="!r.projects.length" class="small muted">—</span>
                </div>
              </td>
              <td class="small muted">{{ r.source_count }}</td>
              <td class="small muted">{{ r.generated_at }}</td>
              <td>
                <button class="btn tiny" @click.stop="regenerate(r)">重新生成</button>
                <button class="btn tiny danger" style="margin-left:6px;" @click.stop="removeReport(r)">删除</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-else class="empty">{{ filterKey ? '所选周期还没有报告，点右侧"生成"创建' : '该类型还没有报告，选择日期后点"生成"' }}</div>

      <div v-if="pageCount > 1" class="pager">
        <button class="btn tiny" :disabled="page === 1" @click="page--">‹ 上一页</button>
        <span class="small muted">{{ page }} / {{ pageCount }}</span>
        <button class="btn tiny" :disabled="page >= pageCount" @click="page++">下一页 ›</button>
      </div>
    </div>

    <!-- 报告详情 -->
    <Transition name="fade">
      <div v-if="detail" class="modal-mask" @click.self="detail = null">
        <div class="modal pop" style="width:720px;">
          <div class="row-between" style="margin-bottom:12px;">
            <h3>{{ detail.title }}</h3>
            <div>
              <button v-if="!editing" class="btn small" @click="editing = true; editContent = detail.content;">编辑</button>
              <button v-else class="btn small primary" @click="saveEdit">保存</button>
              <button class="btn small" style="margin-left:6px;" @click="download">导出 md</button>
              <button class="btn small" style="margin-left:6px;" @click="closeDetail">关闭</button>
            </div>
          </div>
          <textarea v-if="editing" v-model="editContent" rows="20" class="hide-sb" style="font-family:Consolas,monospace;font-size:13px;"></textarea>
          <div v-else class="report-md hide-sb" style="max-height:60vh;overflow-y:auto;" v-html="rendered"></div>
          <div class="small muted" style="margin-top:10px;" v-if="detail.manual">此报告经过手动编辑</div>
        </div>
      </div>
    </Transition>

    <!-- 模板 -->
    <div class="card">
      <div class="row-between tpl-head" style="margin-bottom:10px;">
        <div style="font-weight:500;min-width:0;">
          报告模板
          <span class="small muted" style="font-weight:400;">占位符：&#123;&#123;date&#125;&#125; &#123;&#123;period&#125;&#125; &#123;&#123;count&#125;&#125; &#123;&#123;projectCount&#125;&#125; &#123;&#123;sections&#125;&#125; &#123;&#123;projectsOverview&#125;&#125;</span>
        </div>
        <button v-if="tplChanged" class="btn small primary" @click="saveTpl">保存模板</button>
      </div>
      <SelectMenu v-model="tplId" :options="tplOptions" @change="onTplChange" style="width:100%;margin-bottom:10px;" />
      <textarea v-model="tplContent" rows="10" class="hide-sb" style="font-family:Consolas,monospace;font-size:13px;"></textarea>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { api, todayStr } from '../api';
import SelectMenu from '../components/SelectMenu.vue';
import DatePicker from '../components/DatePicker.vue';

const typeTabs = [
  { key: 'daily', label: '日报' },
  { key: 'weekly', label: '周报' },
  { key: 'monthly', label: '月报' },
  { key: 'quarterly', label: '季报' },
  { key: 'yearly', label: '年总' }
];
const curType = ref('daily');
const reports = ref([]);
const genDate = ref(todayStr(-1));
const detail = ref(null);
const editing = ref(false);
const editContent = ref('');
const templates = ref([]);
const tplId = ref(null);
const tplContent = ref('');
const tplChanged = ref(false);
const filterKey = ref(null);
const page = ref(1);
const PAGE_SIZE = 12;

const curLabel = computed(() => typeTabs.find(t => t.key === curType.value)?.label || '');
const rendered = computed(() => DOMPurify.sanitize(marked.parse(detail.value?.content || '')));
const tplOptions = computed(() => templates.value.map(t => ({ value: t.id, label: `${t.name}（${typeLabel(t.report_type)}）` })));

// 日期打点：日报类型下，标出所有已有日报的日期
const markedDates = computed(() =>
  curType.value === 'daily' ? reports.value.map(r => r.period_key) : []
);

// 选日期 → 精确筛选到对应周期：日报到日、月报到月、季报/年报到对应周期
function onDatePick(v) {
  filterKey.value = v ? periodKeyFor(v, curType.value) : null;
  page.value = 1;
}

function periodKeyFor(date, type) {
  const [y, m] = date.split('-').map(Number);
  if (type === 'daily') return date;
  if (type === 'weekly') {
    const d = new Date(date + 'T00:00:00');
    const off = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - off);
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }
  if (type === 'monthly') return `${y}-${String(m).padStart(2, '0')}`;
  if (type === 'quarterly') return `${y}-Q${Math.floor((m - 1) / 3) + 1}`;
  return `${y}`;
}

const filteredReports = computed(() => {
  if (!filterKey.value) return reports.value;
  return reports.value.filter(r => r.period_key === filterKey.value);
});

const pageCount = computed(() => Math.max(1, Math.ceil(filteredReports.value.length / PAGE_SIZE)));
const pagedReports = computed(() => {
  const s = (page.value - 1) * PAGE_SIZE;
  return filteredReports.value.slice(s, s + PAGE_SIZE);
});

async function loadReports() {
  reports.value = await api.get(`/api/reports?type=${curType.value}&limit=500`);
  filterKey.value = null;
  page.value = 1;
}
async function loadTemplates() {
  templates.value = await api.get('/api/templates');
  if (!tplId.value && templates.value.length) {
    tplId.value = templates.value[0].id;
    tplContent.value = templates.value[0].content;
  }
}

watch(curType, loadReports);
watch(filterKey, () => { page.value = 1; });

function typeLabel(t) {
  return { daily: '日报', weekly: '周报', monthly: '月报', quarterly: '季报', yearly: '年度' }[t] || t;
}

function onTplChange() {
  const t = templates.value.find(t => t.id === tplId.value);
  if (t) { tplContent.value = t.content; tplChanged.value = false; }
}

async function saveTpl() {
  await api.put(`/api/templates/${tplId.value}`, { content: tplContent.value });
  tplChanged.value = false;
  await loadTemplates();
  alert('模板已保存，之后生成的报告将套用新模板');
}

watch(tplContent, () => {
  const t = templates.value.find(t => t.id === tplId.value);
  tplChanged.value = !!t && t.content !== tplContent.value;
});

async function generate() {
  if (!genDate.value) return alert('请选择日期');
  const r = await api.post('/api/reports/generate', { type: curType.value, date: genDate.value });
  await loadReports();
  viewReport(r.id);
}

async function regenerate(r) {
  const d = r.period_key.length > 7 ? r.period_key : r.period_key + '-01';
  await api.post('/api/reports/generate', { type: r.report_type, date: d });
  await loadReports();
}

async function removeReport(r) {
  if (!confirm(`删除「${r.title}」？`)) return;
  await api.del(`/api/reports/${r.id}`);
  await loadReports();
}

async function viewReport(id) {
  detail.value = await api.get(`/api/reports/${id}`);
  editing.value = false;
}

function closeDetail() {
  detail.value = null;
  editing.value = false;
}

async function saveEdit() {
  detail.value = await api.put(`/api/reports/${detail.value.id}`, { content: editContent.value });
  editing.value = false;
  await loadReports();
}

function download() {
  const blob = new Blob([detail.value.content], { type: 'text/markdown;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${detail.value.title}.md`;
  a.click();
  URL.revokeObjectURL(a.href);
}

onMounted(() => { loadReports(); loadTemplates(); });
</script>
