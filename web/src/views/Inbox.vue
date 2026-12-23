<template>
  <div>
    <div class="row-between page-head">
      <div>
        <h1 class="page-title">收集箱</h1>
        <p class="page-sub">随手收链接和资料：粘贴链接自动抓标题与摘要，可归属项目、一键转待办或便签</p>
      </div>
      <div class="small muted">{{ items.length }} 条资料</div>
    </div>

    <Transition name="fade">
      <div v-if="flash" class="flash anim-rise">{{ flash }}</div>
    </Transition>

    <!-- 收录 -->
    <section class="card inbox-cap anim-rise">
      <textarea v-model="captureText" rows="2" placeholder="粘贴链接（自动抓标题与摘要），或输入一段资料…（Ctrl+Enter 收录）" @keydown.ctrl.enter="capture"></textarea>
      <div class="inbox-cap-row">
        <SelectMenu v-model="captureProject" :options="projectOptions" placeholder="归属项目（可选）" style="width:180px;" />
        <span class="small muted">{{ isUrl ? '将按链接抓取页面标题和摘要' : '纯文字将作为资料片段保存' }}</span>
        <div style="flex:1;"></div>
        <button class="btn primary small" :disabled="capturing" @click="capture">{{ capturing ? '抓取中…' : '收录' }}</button>
      </div>
    </section>

    <!-- 资料列表 -->
    <section class="card anim-rise" style="--d:1;">
      <div class="row-between" style="margin-bottom:12px;">
        <div style="font-weight:500;font-size:14px;">已收集 <span class="small muted">{{ filtered.length }} / {{ items.length }}</span></div>
        <input v-model="search" placeholder="搜索标题 / 摘要 / 链接…" style="width:210px;" />
      </div>
      <div v-if="filtered.length" class="res-list">
        <div v-for="it in filtered" :key="it.id" class="res-item">
          <div class="res-main">
            <a v-if="it.url" class="res-title res-link" :href="it.url" target="_blank" rel="noopener noreferrer">{{ it.title }}</a>
            <span v-else class="res-title">{{ it.title }}</span>
            <div v-if="it.summary" class="small muted res-sum">{{ it.summary }}</div>
            <div class="res-meta">
              <span v-if="it.project_name" class="mini-tag">{{ it.project_name }}</span>
              <span v-else class="small muted">未归属项目</span>
              <span v-if="it.url" class="small muted">{{ hostOf(it.url) }}</span>
              <span class="small muted">收录于 {{ fmtTime(it.created_at) }}</span>
            </div>
          </div>
          <div class="res-side">
            <SelectMenu :model-value="it.project_id" :options="projectOptions" placeholder="归属项目" style="width:140px;"
              @change="v => assignProject(it, v)" />
            <div class="res-acts">
              <button class="linklike" @click="toTodo(it)">转待办</button>
              <button class="linklike" @click="toNote(it)">转便签</button>
              <button class="linklike danger" @click="removeItem(it)">删除</button>
            </div>
          </div>
        </div>
      </div>
      <div v-else class="empty">{{ items.length ? '没有匹配的资料' : '收集箱是空的，把链接或想法贴到上面收录' }}</div>
    </section>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import { api } from '../api';
import SelectMenu from '../components/SelectMenu.vue';

const items = ref([]);
const projects = ref([]);
const search = ref('');
const captureText = ref('');
const captureProject = ref(null);
const capturing = ref(false);
const flash = ref('');
let flashTimer = null;

const projectOptions = computed(() => [
  { value: null, label: '不归属项目' },
  ...projects.value.map(p => ({ value: p.id, label: p.name }))
]);

const isUrl = computed(() => {
  const t = captureText.value.trim();
  return /^https?:\/\/\S+$/i.test(t) || /^www\.[^\s]+$/i.test(t);
});

const filtered = computed(() => {
  const kw = search.value.trim().toLowerCase();
  if (!kw) return items.value;
  return items.value.filter(it =>
    (it.title || '').toLowerCase().includes(kw)
    || (it.summary || '').toLowerCase().includes(kw)
    || (it.url || '').toLowerCase().includes(kw)
    || (it.project_name || '').toLowerCase().includes(kw)
  );
});

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url || ''; }
}
function fmtTime(s) { return (s || '').replace('T', ' ').slice(0, 16); }

function showFlash(msg) {
  flash.value = msg;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => { flash.value = ''; }, 2600);
}

async function loadAll() {
  [items.value, projects.value] = await Promise.all([
    api.get('/api/inbox'),
    api.get('/api/projects')
  ]);
}

async function capture() {
  const text = captureText.value.trim();
  if (!text) return alert('请粘贴链接或输入资料内容');
  capturing.value = true;
  try {
    const body = isUrl.value
      ? { url: text, project_id: captureProject.value || null }
      : { text, project_id: captureProject.value || null };
    const r = await api.post('/api/inbox', body);
    captureText.value = '';
    showFlash(`已收录：${r.title}`);
    await loadAll();
  } catch (e) {
    alert(e.message);
  } finally {
    capturing.value = false;
  }
}

async function assignProject(it, pid) {
  await api.put(`/api/inbox/${it.id}`, { project_id: pid || null });
  await loadAll();
}

async function toTodo(it) {
  await api.post(`/api/inbox/${it.id}/to-todo`);
  showFlash('已转为待办，可在「待办任务」查看');
}

async function toNote(it) {
  await api.post(`/api/inbox/${it.id}/to-note`);
  showFlash('已转为便签，可在「备忘便签」查看');
}

async function removeItem(it) {
  if (!confirm(`删除资料「${it.title}」？`)) return;
  await api.del(`/api/links/${it.id}`);
  await loadAll();
}

onMounted(loadAll);
onBeforeUnmount(() => clearTimeout(flashTimer));
</script>
