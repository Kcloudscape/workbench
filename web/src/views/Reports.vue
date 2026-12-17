<template>
  <div>
    <h1 class="page-title">报告中心</h1>
    <p class="page-sub">打卡自动生成昨日日报；月报/季报/年报按周期聚合改动记录，模板可在下方调整</p>

    <div class="card row-between">
      <div>
        <div style="font-weight:500;">每日打卡</div>
        <div class="small muted">
          {{ checkin.checkedToday ? `今日已打卡 · 连续 ${checkin.streak} 天` : '今日未打卡，打卡将生成/刷新昨日日报' }}
        </div>
      </div>
      <button class="btn" :class="{ primary: !checkin.checkedToday }" :disabled="checkin.checkedToday" @click="doCheckin">
        {{ checkin.checkedToday ? '今日已打卡' : '打卡生成昨日日报' }}
      </button>
    </div>

    <div class="card">
      <div style="display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap;">
        <button v-for="t in typeTabs" :key="t.key" class="btn small" :class="{ primary: curType === t.key }" @click="curType = t.key">
          {{ t.label }}
        </button>
        <div style="flex:1;"></div>
        <input type="date" v-model="genDate" style="width:150px;" />
        <button class="btn small primary" @click="generate">生成该日期所在{{ curLabel }}</button>
      </div>

      <table v-if="reports.length" style="width:100%;border-collapse:collapse;">
        <thead>
          <tr class="small muted" style="text-align:left;">
            <th style="padding:8px 6px;border-bottom:1px solid var(--border);">报告</th>
            <th style="padding:8px 6px;border-bottom:1px solid var(--border);width:80px;">记录数</th>
            <th style="padding:8px 6px;border-bottom:1px solid var(--border);width:150px;">生成时间</th>
            <th style="padding:8px 6px;border-bottom:1px solid var(--border);width:180px;">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in reports" :key="r.id">
            <td style="padding:9px 6px;border-bottom:1px solid var(--border);cursor:pointer;color:var(--primary);" @click="viewReport(r.id)">{{ r.title }}</td>
            <td class="small muted" style="padding:9px 6px;border-bottom:1px solid var(--border);">{{ r.source_count }}</td>
            <td class="small muted" style="padding:9px 6px;border-bottom:1px solid var(--border);">{{ r.generated_at }}</td>
            <td style="padding:9px 6px;border-bottom:1px solid var(--border);">
              <button class="btn small" @click="viewReport(r.id)">查看</button>
              <button class="btn small" style="margin-left:6px;" @click="regenerate(r)">重新生成</button>
              <button class="btn small danger" style="margin-left:6px;" @click="removeReport(r)">删除</button>
            </td>
          </tr>
        </tbody>
      </table>
      <div v-else class="empty">该类型还没有报告，选择日期后点"生成"</div>
    </div>

    <!-- 报告详情 -->
    <div v-if="detail" class="modal-mask" @click.self="detail = null">
      <div class="modal" style="width:720px;">
        <div class="row-between" style="margin-bottom:12px;">
          <h3>{{ detail.title }}</h3>
          <div>
            <button v-if="!editing" class="btn small" @click="editing = true; editContent = detail.content;">编辑</button>
            <button v-else class="btn small primary" @click="saveEdit">保存</button>
            <button class="btn small" style="margin-left:6px;" @click="download">导出 md</button>
            <button class="btn small" style="margin-left:6px;" @click="closeDetail">关闭</button>
          </div>
        </div>
        <textarea v-if="editing" v-model="editContent" rows="20" style="font-family:Consolas,monospace;font-size:13px;"></textarea>
        <div v-else class="report-md" v-html="rendered"></div>
        <div class="small muted" style="margin-top:10px;" v-if="detail.manual">此报告经过手动编辑</div>
      </div>
    </div>

    <!-- 模板 -->
    <div class="card">
      <div class="row-between" style="margin-bottom:10px;">
        <div style="font-weight:500;">报告模板（占位符：&#123;&#123;date&#125;&#125; &#123;&#123;period&#125;&#125; &#123;&#123;count&#125;&#125; &#123;&#123;projectCount&#125;&#125; &#123;&#123;sections&#125;&#125; &#123;&#123;projectsOverview&#125;&#125;）</div>
        <button v-if="tplChanged" class="btn small primary" @click="saveTpl">保存模板</button>
      </div>
      <SelectMenu v-model="tplId" :options="tplOptions" style="margin-bottom:10px;" @change="onTplChange" />
      <textarea v-model="tplContent" rows="10" style="font-family:Consolas,monospace;font-size:13px;"></textarea>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { api, todayStr } from '../api';
import SelectMenu from '../components/SelectMenu.vue';

const typeTabs = [
  { key: 'daily', label: '日报' },
  { key: 'monthly', label: '月报' },
  { key: 'quarterly', label: '季报' },
  { key: 'yearly', label: '年度汇总' }
];
const curType = ref('daily');
const reports = ref([]);
const checkin = ref({ checkedToday: false, streak: 0 });
const genDate = ref(todayStr(-1));
const detail = ref(null);
const editing = ref(false);
const editContent = ref('');
const templates = ref([]);
const tplId = ref(null);
const tplContent = ref('');
const tplChanged = ref(false);

const curLabel = computed(() => typeTabs.find(t => t.key === curType.value)?.label || '');
const rendered = computed(() => DOMPurify.sanitize(marked.parse(detail.value?.content || '')));
const tplOptions = computed(() => templates.value.map(t => ({ value: t.id, label: `${t.name}（${typeLabel(t.report_type)}）` })));

async function loadReports() {
  reports.value = await api.get(`/api/reports?type=${curType.value}`);
}
async function loadCheckin() {
  checkin.value = await api.get('/api/checkins');
}
async function loadTemplates() {
  templates.value = await api.get('/api/templates');
  if (!tplId.value && templates.value.length) {
    tplId.value = templates.value[0].id;
    tplContent.value = templates.value[0].content;
  }
}

watch(curType, loadReports);

function typeLabel(t) {
  return { daily: '日报', monthly: '月报', quarterly: '季报', yearly: '年度' }[t] || t;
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
}

function download() {
  const blob = new Blob([detail.value.content], { type: 'text/markdown;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${detail.value.title}.md`;
  a.click();
  URL.revokeObjectURL(a.href);
}

async function doCheckin() {
  const r = await api.post('/api/checkin');
  checkin.value = { checkedToday: true, streak: r.streak };
  alert(`打卡成功，连续 ${r.streak} 天，昨日日报已生成`);
}

onMounted(() => { loadReports(); loadCheckin(); loadTemplates(); });
</script>
