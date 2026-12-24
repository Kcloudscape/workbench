<template>
  <Teleport to="body">
    <Transition name="fade">
      <div v-if="open" class="cp-mask" @click.self="close">
        <div class="cp-panel pop">
          <div class="cp-input-row">
            <span class="cp-mode" :class="mode">{{ mode === 'search' ? '搜' : '记' }}</span>
            <input ref="inputEl" v-model="q" class="cp-input" autofocus
              :placeholder="mode === 'search' ? '搜索项目 / 待办 / 资料 / 记录 / 便签 / 报告…' : '一句话记录，如：明天 修改登录超时；粘贴链接可存为资料'"
              @keydown="onKey" />
            <button class="cp-switch" :title="'Tab 切换模式'" @click="toggleMode">
              {{ mode === 'search' ? '切到记录' : '切到搜索' }}
            </button>
          </div>

          <!-- 搜索模式 -->
          <div v-if="mode === 'search'" class="cp-body">
            <template v-if="!q">
              <div class="cp-group-label">快捷操作</div>
              <div v-for="(a, i) in actions" :key="a.label" class="cp-item" :class="{ sel: sel === i }"
                @mouseenter="sel = i" @click="runAction(a)">
                <span class="cp-badge" :class="'b-' + a.kind">{{ a.kind }}</span>
                <span class="cp-main">{{ a.label }}</span>
                <span class="cp-sub">{{ a.hint }}</span>
              </div>
            </template>
            <template v-else>
              <template v-for="(group, key) in searchGroups" :key="key">
                <div class="cp-group-label">{{ group.label }} · {{ group.items.length }}</div>
                <div v-for="item in group.items" :key="key + item.id" class="cp-item"
                  :class="{ sel: sel === flatIndex(key, item.id) }" @mouseenter="sel = flatIndex(key, item.id)"
                  @click="go(group.route)">
                  <span class="cp-badge" :class="'b-' + key">{{ group.label }}</span>
                  <span class="cp-main">{{ item.display }}</span>
                  <span class="cp-sub">{{ item.sub }}</span>
                </div>
              </template>
              <div v-if="searchEmpty" class="cp-empty">没有匹配结果；按 Tab 切到"记录"可快速记一条</div>
            </template>
          </div>

          <!-- 记录模式 -->
          <div v-else class="cp-body">
            <div class="cp-group-label">解析预览</div>
            <div class="cp-parse">
              <span v-if="captureIsUrl" class="cp-chip on">链接</span>
              <span v-if="parsed.due" class="cp-chip">日期 {{ parsed.due }}</span>
              <span v-if="parsed.project" class="cp-chip on">项目 {{ parsed.project.name }}</span>
              <span class="cp-chip ghost">内容：{{ parsed.content || '（空）' }}</span>
            </div>
            <div class="cp-capture-btns">
              <button v-if="captureIsUrl" class="btn primary small" :disabled="capturing" @click="saveResource">{{ capturing ? '收录中…' : '存为资料' }}</button>
              <button class="btn small" :class="{ primary: !captureIsUrl }" :disabled="!parsed.content" @click="saveTodo">保存为待办</button>
              <button class="btn small" :disabled="!parsed.content" @click="saveNote">保存为便签</button>
            </div>
            <div class="cp-hint">支持"今天/明天/后天"或 12-25 格式日期；内容中包含项目名会自动关联；粘贴链接可存到收集箱</div>
          </div>

          <footer class="cp-foot">
            <span><kbd>↑↓</kbd> 选择</span><span><kbd>Enter</kbd> 执行</span>
            <span><kbd>Tab</kbd> 切换模式</span><span><kbd>Esc</kbd> 关闭</span>
          </footer>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup>
import { ref, computed, watch, nextTick } from 'vue';
import { useRouter } from 'vue-router';
import { api, todayStr } from '../api';

const emit = defineEmits(['close']);
const router = useRouter();
const open = defineModel('open', { type: Boolean, default: false });

const mode = ref('search');
const q = ref('');
const sel = ref(0);
const inputEl = ref(null);
const results = ref({ projects: [], todos: [], logs: [], notes: [], reports: [], news: [], links: [] });
const projects = ref([]);
const capturing = ref(false);
let debounceTimer = null;
let searchSeq = 0;

const actions = [
  { kind: 'op', label: '每日打卡', hint: '生成昨日日报', run: 'checkin' },
  { kind: '项', label: '打开项目空间', hint: '/', route: '/' },
  { kind: '办', label: '打开待办任务', hint: '/todos', route: '/todos' },
  { kind: '集', label: '打开收集箱', hint: '/inbox', route: '/inbox' },
  { kind: '料', label: '打开资料库', hint: '/library', route: '/library' },
  { kind: '报', label: '打开报告中心', hint: '/reports', route: '/reports' },
  { kind: '析', label: '打开数据洞察', hint: '/insights', route: '/insights' },
  { kind: '备', label: '打开备忘便签', hint: '/notes', route: '/notes' },
  { kind: '讯', label: '打开资讯快报', hint: '/news', route: '/news' }
];

const groupMeta = {
  projects: { label: '项目', route: '/' },
  todos: { label: '待办', route: '/todos' },
  logs: { label: '记录', route: '/' },
  links: { label: '收藏', route: '/inbox' },
  notes: { label: '便签', route: '/notes' },
  reports: { label: '报告', route: '/reports' },
  news: { label: '资讯', route: '/news' }
};

const searchGroups = computed(() => {
  const out = {};
  for (const [key, meta] of Object.entries(groupMeta)) {
    const items = (results.value[key] || []).map(it => ({
      id: it.id,
      display: it.display ?? it.title ?? it.name ?? it.content,
      sub: it.sub ?? ''
    }));
    if (items.length) out[key] = { ...meta, items };
  }
  return out;
});

const searchEmpty = computed(() => !Object.keys(searchGroups.value).length);

// 展示字段映射
function shapeResults(raw) {
  const r = { ...raw };
  r.projects = (raw.projects || []).map(p => ({ ...p, display: p.name, sub: p.description || p.status }));
  r.todos = (raw.todos || []).map(t => ({ ...t, display: t.content, sub: t.due_date ? '截止 ' + t.due_date : '无日期' }));
  r.logs = (raw.logs || []).map(l => ({ ...l, display: l.title, sub: `${l.project_name} · ${l.log_date} · ${l.type}` }));
  r.notes = (raw.notes || []).map(n => ({ ...n, display: n.content.slice(0, 60), sub: n.updated_at }));
  r.reports = (raw.reports || []).map(rp => ({ ...rp, display: rp.title, sub: rp.period_key }));
  r.news = (raw.news || []).map(n => ({ ...n, display: n.title, sub: [n.source, n.category === 'event' ? '活动资讯' : n.category === 'industry' ? '行业快报' : '科技新闻'].filter(Boolean).join(' · ') }));
  r.links = (raw.links || []).map(l => ({ ...l, display: l.title, sub: l.url || l.summary }));
  return r;
}

// 记录模式下识别纯链接
const captureIsUrl = computed(() => {
  const t = q.value.trim();
  return /^https?:\/\/\S+$/i.test(t) || /^www\.[^\s]+$/i.test(t);
});

// 一句话解析：日期关键词 + 项目名匹配
const parsed = computed(() => {
  const text = q.value.trim();
  let rest = text;
  let due = null;
  const map = { '今天': 0, '明天': 1, '后天': 2, '大后天': 3 };
  for (const [kw, off] of Object.entries(map)) {
    if (rest.startsWith(kw)) { due = todayStr(off); rest = rest.slice(kw.length).trim(); break; }
  }
  if (!due) {
    const m = rest.match(/^(\d{4}-\d{2}-\d{2})\s*/);
    const m2 = !m && rest.match(/^(\d{1,2}-\d{1,2})\s*/);
    if (m) { due = m[1]; rest = rest.slice(m[0].length).trim(); }
    else if (m2) {
      const [mo, d] = m2[1].split('-').map(Number);
      due = `${new Date().getFullYear()}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      rest = rest.slice(m2[0].length).trim();
    }
  }
  const project = projects.value.find(p => rest.includes(p.name)) || null;
  return { due, project, content: rest };
});

function flatIndex(key, id) {
  let n = 0;
  for (const [k, g] of Object.entries(searchGroups.value)) {
    if (k === key) return n + g.items.findIndex(it => it.id === id);
    n += g.items.length;
  }
  return 0;
}

const flatCount = computed(() => {
  if (mode.value === 'capture') return 0;
  if (!q.value) return actions.length;
  let n = 0;
  for (const g of Object.values(searchGroups.value)) n += g.items.length;
  return n;
});

async function runSearch() {
  const seq = ++searchSeq;
  try {
    const raw = await api.get(`/api/search?q=${encodeURIComponent(q.value)}`);
    if (seq === searchSeq) results.value = shapeResults(raw);
  } catch { /* 服务异常时保持旧结果 */ }
}

async function openPalette() {
  open.value = true;
  sel.value = 0;
  await nextTick();
  inputEl.value?.focus();
  try { projects.value = await api.get('/api/projects'); } catch { /* 离线时项目匹配不可用 */ }
}

function close() {
  open.value = false;
  q.value = '';
  mode.value = 'search';
  results.value = { projects: [], todos: [], logs: [], notes: [], reports: [], news: [], links: [] };
  emit('close');
}

function toggleMode() {
  mode.value = mode.value === 'search' ? 'capture' : 'search';
  q.value = '';
  sel.value = 0;
  nextTick(() => inputEl.value?.focus());
}

async function runAction(a) {
  close();
  if (a.run === 'checkin') {
    try {
      const r = await api.post('/api/checkin');
      alert(`打卡成功，连续 ${r.streak} 天`);
    } catch { /* 打卡失败静默 */ }
    return;
  }
  if (a.route) router.push(a.route);
}

function go(route) {
  close();
  router.push(route);
}

async function saveTodo() {
  if (!parsed.value.content) return;
  await api.post('/api/todos', { content: parsed.value.content, due_date: parsed.value.due, project_id: parsed.value.project?.id || null });
  close();
}

async function saveNote() {
  if (!parsed.value.content) return;
  await api.post('/api/notes', { content: parsed.value.content });
  close();
}

async function saveResource() {
  if (!captureIsUrl.value || capturing.value) return;
  capturing.value = true;
  try {
    await api.post('/api/inbox', { url: q.value.trim() });
    close();
  } catch (e) {
    alert(e.message);
  } finally {
    capturing.value = false;
  }
}

function onKey(e) {
  if (e.key === 'Tab') { e.preventDefault(); toggleMode(); return; }
  if (e.key === 'Escape') { close(); return; }
  if (mode.value === 'capture') {
    if (e.key === 'Enter') { e.preventDefault(); if (captureIsUrl.value) saveResource(); else saveTodo(); }
    return;
  }
  if (e.key === 'ArrowDown') { e.preventDefault(); sel.value = Math.min(sel.value + 1, flatCount.value - 1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); sel.value = Math.max(sel.value - 1, 0); }
  else if (e.key === 'Enter') {
    e.preventDefault();
    if (!q.value) { if (actions[sel.value]) runAction(actions[sel.value]); return; }
    let n = 0;
    for (const [key, g] of Object.entries(searchGroups.value)) {
      if (sel.value < n + g.items.length) { go(g.route); return; }
      n += g.items.length;
    }
  }
}

watch(q, v => {
  sel.value = 0;
  if (mode.value !== 'search') return;
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(runSearch, 200);
});

watch(open, v => { if (v) openPalette(); });
</script>
