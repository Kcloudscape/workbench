<template>
  <div>
    <div class="row-between page-head anim-rise">
      <div>
        <h1 class="page-title">资讯快报</h1>
        <p class="page-sub">聚合科技新闻、行业快报与 AI 活动 · 自动抓取 RSS 与活动行，每 30 分钟更新</p>
      </div>
      <div class="news-head-acts">
        <button class="btn small" @click="openSourceAdd">+ 订阅源</button>
        <button class="btn small" @click="openSubmit">+ 投稿</button>
        <button class="btn small" @click="openClean">清理</button>
        <button class="btn primary small" :disabled="refreshing" @click="refreshNow">
          {{ refreshing ? '抓取中…' : '立即刷新' }}
        </button>
      </div>
    </div>

    <Transition name="fade">
      <div v-if="flash" class="flash news-flash">{{ flash }}</div>
    </Transition>

    <!-- 今日速览 -->
    <section class="news-hero anim-rise" style="--d:1;">
      <div class="nh-main">
        <div class="nh-eyebrow">今日速览 · {{ todayLabel }}</div>
        <div class="nh-big">{{ overview.today.all }}<span class="nh-unit">条新增</span></div>
        <div class="nh-sub">
          共收录 {{ overview.counts.all }} 条 · {{ overview.sourcesEnabled }} 个订阅源启用
          <template v-if="overview.lastFetch"> · 上次更新 {{ fmtTime(overview.lastFetch) }}</template>
        </div>
      </div>
      <div class="nh-stats">
        <button v-for="c in CATS" :key="c.key" class="nh-stat" :class="{ on: activeCategory === c.key }" @click="setCategory(c.key)">
          <span class="nh-stat-num">{{ overview.counts[c.key] || 0 }}</span>
          <span class="nh-stat-label">
            {{ c.label }}
            <i v-if="overview.today[c.key]" class="nh-today">+{{ overview.today[c.key] }}</i>
          </span>
        </button>
      </div>
    </section>

    <div class="news-layout">
      <div class="news-main">
        <!-- 筛选工具条 -->
        <section class="card news-toolbar anim-rise" style="--d:2;">
          <div class="seg news-seg">
            <button v-for="t in categoryTabs" :key="t.key" class="seg-btn" :class="{ on: activeCategory === t.key }"
              @click="setCategory(t.key)">
              {{ t.label }}<span class="seg-count">{{ t.key === 'all' ? overview.counts.all : overview.counts[t.key] }}</span>
            </button>
          </div>
          <div class="news-tools">
            <SelectMenu v-model="sourceFilter" :options="sourceOptions" style="width:138px;" />
            <button class="news-star-toggle" :class="{ on: starredOnly }" @click="starredOnly = !starredOnly">
              ★ 收藏{{ overview.counts.starred ? ' ' + overview.counts.starred : '' }}
            </button>
            <input v-model="search" class="news-search" placeholder="搜索标题 / 摘要 / 来源…" />
          </div>
        </section>

        <!-- 列表 -->
        <section v-if="items.length" class="news-list">
          <article v-for="(it, i) in items" :key="it.id" class="card news-item" :style="{ '--d': Math.min(i, 8) * 0.03 + 's' }">
            <div class="ni-head">
              <span class="ni-cat" :class="'cat-' + it.category">{{ catLabel(it.category) }}</span>
              <span class="ni-src">{{ it.source || hostOf(it.url) }}</span>
              <span class="ni-time">{{ relTime(it.published_at || it.fetched_at) }}</span>
              <span v-if="splitTags(it.tags).length" class="ni-tags">
                <span v-for="t in splitTags(it.tags)" :key="t" class="tag-chip">{{ t }}</span>
              </span>
              <div class="ni-acts">
                <button class="ni-act" :class="{ on: it.starred }" :title="it.starred ? '取消收藏' : '收藏'"
                  @click="toggleStar(it)">{{ it.starred ? '★' : '☆' }}</button>
                <button class="ni-act danger" title="移除这条" @click="removeItem(it)">×</button>
              </div>
            </div>
            <a class="ni-title" :href="it.url" target="_blank" rel="noopener noreferrer">{{ it.title }}</a>
            <p v-if="it.summary" class="ni-summary">{{ it.summary }}</p>
            <div class="ni-foot">
              <span class="ni-domain">{{ hostOf(it.url) }}</span>
              <a class="ni-go" :href="it.url" target="_blank" rel="noopener noreferrer">阅读原文 ↗</a>
            </div>
          </article>
        </section>

        <section v-else class="card news-empty">
          <div v-if="loading" class="empty">加载中…</div>
          <div v-else class="empty news-empty-tip">
            <template v-if="activeCategory === 'event' && !starredOnly && !search.trim() && !sourceFilter">
              还没有活动资讯。右上角「投稿」可登记峰会 / 大赛 / 报名活动；新闻标题或摘要中出现「报名、大会、大赛」等线索时也会自动归到这里。
            </template>
            <template v-else-if="!overview.counts.all">还没有资讯，点右上角「立即刷新」抓取订阅源。</template>
            <template v-else>没有符合条件的资讯，换个筛选条件试试。</template>
          </div>
        </section>

        <div v-if="items.length && items.length < total" class="news-more">
          <button class="btn small" :disabled="loadingMore" @click="loadMore">
            {{ loadingMore ? '加载中…' : `加载更多（还有 ${total - items.length} 条）` }}
          </button>
        </div>
        <div v-else-if="items.length" class="news-end small muted">已显示全部 {{ total }} 条</div>
      </div>

      <!-- 右侧：订阅源 -->
      <aside class="news-side">
        <section class="card news-sources anim-rise" style="--d:3;">
          <div class="row-between ns-head">
            <div class="sec-head">订阅源 <span class="small muted">{{ enabledCount }}/{{ sources.length }}</span></div>
            <button class="linklike" @click="openSourceAdd">+ 添加</button>
          </div>
          <div v-if="sources.length" class="news-src-list">
            <div v-for="s in sources" :key="s.id" class="news-src" :class="{ off: !s.enabled, active: sourceFilter === String(s.id) }">
              <button class="ns-main" :title="s.last_status === 'error' ? s.last_error : '点击按来源筛选'" @click="pickSource(s)">
                <span class="ns-dot" :class="s.last_status"></span>
                <span class="ns-name">{{ s.name }}</span>
                <span class="ns-count">{{ s.item_count }}</span>
              </button>
              <button class="ns-power" :title="s.enabled ? '暂停抓取' : '恢复抓取'" @click="toggleSource(s)">{{ s.enabled ? '停' : '启' }}</button>
              <button class="ns-edit" title="编辑订阅源" @click="openSourceEdit(s)">✎</button>
            </div>
          </div>
          <div v-else class="small muted" style="padding:6px 0;">还没有订阅源</div>
          <div v-if="failedNames.length" class="ns-err small">抓取失败：{{ failedNames.join('、') }}（可编辑或稍后刷新重试）</div>
          <button class="btn small news-add-src" @click="openSourceAdd">+ 添加订阅源</button>
        </section>

        <section class="card news-tips anim-rise" style="--d:4;">
          <div class="sec-head" style="margin-bottom:8px;">使用提示</div>
          <ul class="news-tip-list">
            <li>每 30 分钟自动抓取启用的订阅源，也可随时点「立即刷新」。</li>
            <li>如内置 AI 活动源被删，可在右下「添加订阅源」填入活动行检索页（如 www.huodongxing.com/search?qs=AI）重新接入。</li>
            <li>标题含「融资 / 报告 / 市场」等归入行业快报；含「大会 / 报名 / 征文」等归入活动资讯。</li>
            <li>活动、报告等可点「投稿」手动登记，agent 也能通过接口提交。</li>
            <li>收藏的条目可用顶部「收藏」筛选，适合沉淀到待办或资料库。</li>
          </ul>
        </section>
      </aside>
    </div>

    <!-- 订阅源编辑弹窗 -->
    <Transition name="fade">
      <div v-if="sourceModal" class="modal-mask" @click.self="sourceModal = false">
        <div class="modal pop">
          <h3>{{ editingSource ? '编辑订阅源' : '添加订阅源' }}</h3>
          <div class="field">
            <label>订阅源链接（RSS / Atom 或活动行检索页）</label>
            <input v-model="sourceForm.url" placeholder="https://example.com/feed" @keyup.enter="saveSource" />
          </div>
          <div class="form-row" style="margin-bottom:12px;">
            <div class="field" style="flex:1 1 190px;margin-bottom:0;">
              <label>名称（留空自动识别）</label>
              <input v-model="sourceForm.name" placeholder="如：某某科技媒体" />
            </div>
            <div class="field" style="flex:0 1 140px;margin-bottom:0;">
              <label>默认分类</label>
              <SelectMenu v-model="sourceForm.category" :options="catOptions" style="width:100%;" />
            </div>
          </div>
          <div v-if="editingSource" class="src-meta small muted">
            上次抓取：{{ editingSource.last_fetch_at || '尚未抓取' }} · 收录 {{ editingSource.item_count }} 条
            <template v-if="editingSource.last_status === 'error'"> · <span style="color:var(--danger)">{{ editingSource.last_error }}</span></template>
          </div>
          <div class="small muted" style="margin-bottom:14px;">支持公开的 RSS / Atom，以及活动行搜索页链接（自动解析活动标题、时间、城市与主办方）；不涉及账号登录，添加后会立即抓取一次。</div>
          <div class="modal-foot">
            <button v-if="editingSource" class="btn small danger" style="margin-right:auto;" @click="removeSource(editingSource)">删除</button>
            <button class="btn" @click="sourceModal = false">取消</button>
            <button class="btn primary" :disabled="sourceSaving" @click="saveSource">
              {{ sourceSaving ? '处理中…' : (editingSource ? '保存' : '添加并抓取') }}
            </button>
          </div>
        </div>
      </div>
    </Transition>

    <!-- 投稿弹窗 -->
    <Transition name="fade">
      <div v-if="submitModal" class="modal-mask" @click.self="submitModal = false">
        <div class="modal pop" style="width:540px;">
          <h3>投稿资讯</h3>
          <div class="form-row" style="margin-bottom:12px;">
            <div class="field" style="flex:1 1 240px;margin-bottom:0;">
              <label>标题</label>
              <input v-model="submitForm.title" placeholder="一句话标题" />
            </div>
            <div class="field" style="flex:0 1 140px;margin-bottom:0;">
              <label>分类</label>
              <SelectMenu v-model="submitForm.category" :options="catOptions" style="width:100%;" />
            </div>
          </div>
          <div class="field">
            <label>原文链接</label>
            <input v-model="submitForm.url" placeholder="https://..." />
          </div>
          <div class="form-row" style="margin-bottom:12px;">
            <div class="field" style="flex:1 1 180px;margin-bottom:0;">
              <label>来源（可选）</label>
              <input v-model="submitForm.source" placeholder="留空按链接域名" />
            </div>
            <div class="field" style="flex:1 1 180px;margin-bottom:0;">
              <label>标签（可选）</label>
              <input v-model="submitForm.tags" placeholder="逗号分隔，如：AI,活动" />
            </div>
          </div>
          <div class="field">
            <label>摘要（可选）</label>
            <textarea v-model="submitForm.summary" rows="3" placeholder="一两句话说明这条资讯讲了什么" style="resize:vertical;"></textarea>
          </div>
          <div class="modal-foot">
            <button class="btn" @click="submitModal = false">取消</button>
            <button class="btn primary" :disabled="submitSaving" @click="saveSubmit">{{ submitSaving ? '提交中…' : '提交' }}</button>
          </div>
        </div>
      </div>
    </Transition>

    <!-- 按时间段清理资讯 -->
    <Transition name="fade">
      <div v-if="cleanModal" class="modal-mask" @click.self="closeClean">
        <div class="modal pop news-clean-modal">
          <h3>清理资讯</h3>
          <p class="small muted" style="margin-bottom:12px;">按发布时间清理历史资讯，订阅源配置不受影响；清理后无法恢复。</p>
          <div class="seg clean-presets">
            <button v-for="p in cleanPresets" :key="p.key" type="button" class="seg-btn"
              :class="{ on: cleanPreset === p.key }" @click="applyCleanPreset(p)">{{ p.label }}</button>
          </div>
          <div class="form-row" style="margin-bottom:12px;">
            <div class="field" style="flex:1 1 140px;margin-bottom:0;">
              <label>起始日期（留空不限）</label>
              <DatePicker v-model="cleanForm.start" noMax placeholder="最早" />
            </div>
            <div class="field" style="flex:1 1 140px;margin-bottom:0;">
              <label>结束日期（留空不限）</label>
              <DatePicker v-model="cleanForm.end" noMax placeholder="最近" />
            </div>
          </div>
          <label class="svc-check" style="margin-bottom:12px;"><input type="checkbox" v-model="cleanForm.keepStarred" /> 保留已收藏的资讯（★）</label>
          <div class="clean-preview" :class="{ err: !!cleanPreview.error }">
            <template v-if="cleanPreview.error">{{ cleanPreview.error }}</template>
            <template v-else-if="cleanPreview.loading">正在统计范围内资讯…</template>
            <template v-else>
              该范围共 <b>{{ cleanPreview.rangeTotal }}</b> 条<template v-if="cleanPreview.starredInRange">，其中已收藏 {{ cleanPreview.starredInRange }} 条</template>；将清理 <b>{{ cleanPreview.matched }}</b> 条，清理后剩余 {{ cleanPreview.remaining }} 条
            </template>
          </div>
          <div class="modal-foot" style="margin-top:16px;">
            <button class="btn" :disabled="cleaning" @click="closeClean">取消</button>
            <button class="btn danger" :disabled="cleaning || cleanPreview.loading || !!cleanPreview.error || !cleanPreview.matched" @click="doClean">
              {{ cleaning ? '清理中…' : `清理 ${cleanPreview.matched || 0} 条` }}
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import { api, todayStr } from '../api';
import SelectMenu from '../components/SelectMenu.vue';
import DatePicker from '../components/DatePicker.vue';

const CATS = [
  { key: 'news', label: '科技新闻' },
  { key: 'industry', label: '行业快报' },
  { key: 'event', label: '活动资讯' }
];
const categoryTabs = [{ key: 'all', label: '全部' }, ...CATS];
const catOptions = CATS.map(c => ({ value: c.key, label: c.label }));
const CAT_MAP = { news: '科技新闻', industry: '行业快报', event: '活动资讯' };

const items = ref([]);
const total = ref(0);
const overview = reactive({
  counts: { all: 0, news: 0, industry: 0, event: 0, starred: 0 },
  today: { all: 0, news: 0, industry: 0, event: 0 },
  sourcesEnabled: 0,
  lastFetch: ''
});
const sources = ref([]);
const loading = ref(false);
const loadingMore = ref(false);
const refreshing = ref(false);
const activeCategory = ref('all');
const sourceFilter = ref('');
const starredOnly = ref(false);
const search = ref('');
const flash = ref('');

let flashTimer = null;
let searchTimer = null;
let seq = 0;
const PAGE = 20;

const todayLabel = computed(() => {
  const d = new Date();
  const week = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()];
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日 · 周${week}`;
});
const enabledCount = computed(() => sources.value.filter(s => s.enabled).length);
const failedNames = computed(() => sources.value.filter(s => s.enabled && s.last_status === 'error').map(s => s.name));
const sourceOptions = computed(() => [
  { value: '', label: `全部来源` },
  ...sources.value.map(s => ({ value: String(s.id), label: `${s.name}（${s.item_count}）` }))
]);

function catLabel(k) { return CAT_MAP[k] || k || '资讯'; }
function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}
function splitTags(tags) {
  return String(tags || '').split(/[,，]/).map(s => s.trim()).filter(Boolean);
}
function fmtTime(s) {
  if (!s) return '';
  const d = new Date(String(s).replace(' ', 'T'));
  if (isNaN(d.getTime())) return s;
  const p = n => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function relTime(s) {
  if (!s) return '';
  const d = new Date(String(s).replace(' ', 'T'));
  if (isNaN(d.getTime())) return s;
  let diff = Date.now() - d.getTime();
  if (diff < 0) diff = 0;
  const min = Math.floor(diff / 60000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} 小时前`;
  const day = Math.floor(hr / 24);
  if (day === 1) return '昨天';
  if (day < 7) return `${day} 天前`;
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function showFlash(msg) {
  flash.value = msg;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => { flash.value = ''; }, 4200);
}

function buildParams(offset) {
  const p = new URLSearchParams();
  p.set('limit', String(PAGE));
  p.set('offset', String(offset));
  if (activeCategory.value !== 'all') p.set('category', activeCategory.value);
  if (sourceFilter.value) p.set('source_id', sourceFilter.value);
  if (starredOnly.value) p.set('starred', '1');
  const q = search.value.trim();
  if (q) p.set('q', q);
  return p.toString();
}

async function load(reset = true) {
  const mySeq = ++seq;
  if (reset) loading.value = true; else loadingMore.value = true;
  try {
    const data = await api.get('/api/news?' + buildParams(reset ? 0 : items.value.length));
    if (mySeq !== seq) return;
    items.value = reset ? (data.items || []) : items.value.concat(data.items || []);
    total.value = data.total || 0;
    overview.counts = data.counts || overview.counts;
    overview.today = data.today || overview.today;
    overview.sourcesEnabled = data.sourcesEnabled ?? overview.sourcesEnabled;
    overview.lastFetch = data.lastFetch || '';
  } catch (e) {
    showFlash('加载失败：' + e.message);
  } finally {
    if (mySeq === seq) { loading.value = false; loadingMore.value = false; }
  }
}

function loadMore() { load(false); }

async function loadSources() {
  try { sources.value = await api.get('/api/news/sources'); } catch { /* 忽略 */ }
}

function setCategory(k) {
  if (activeCategory.value === k) return;
  activeCategory.value = k;
  load(true);
}

function pickSource(s) {
  sourceFilter.value = sourceFilter.value === String(s.id) ? '' : String(s.id);
}

watch([sourceFilter, starredOnly], () => load(true));
watch(search, () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => load(true), 260);
});

async function refreshNow() {
  if (refreshing.value) return;
  refreshing.value = true;
  try {
    const r = await api.post('/api/news/refresh', {});
    if (!r.total) showFlash('没有启用的订阅源，先添加一个吧');
    else if (r.failed) showFlash(`抓取完成：新增 ${r.added} 条，${r.failed} 个源失败`);
    else showFlash(`抓取完成：新增 ${r.added} 条，更新 ${r.updated} 条`);
    await Promise.all([loadSources(), load(true)]);
  } catch (e) {
    showFlash('刷新失败：' + e.message);
  } finally {
    refreshing.value = false;
  }
}

async function toggleStar(it) {
  try {
    const r = await api.put(`/api/news/items/${it.id}`, { starred: it.starred ? 0 : 1 });
    const on = !!r.starred;
    it.starred = on;
    overview.counts.starred = Math.max(0, (overview.counts.starred || 0) + (on ? 1 : -1));
    if (starredOnly.value && !on) {
      items.value = items.value.filter(x => x.id !== it.id);
      total.value = Math.max(0, total.value - 1);
    }
  } catch (e) { showFlash(e.message); }
}

async function removeItem(it) {
  if (!confirm(`移除这条资讯？\n${it.title}`)) return;
  try {
    await api.del(`/api/news/items/${it.id}`);
    showFlash('已移除');
    await Promise.all([load(true), loadSources()]);
  } catch (e) { showFlash(e.message); }
}

// ---- 订阅源 ----
const sourceModal = ref(false);
const editingSource = ref(null);
const sourceSaving = ref(false);
const sourceForm = reactive({ name: '', url: '', category: 'news' });

function openSourceAdd() {
  editingSource.value = null;
  Object.assign(sourceForm, { name: '', url: '', category: activeCategory.value !== 'all' ? activeCategory.value : 'news' });
  sourceModal.value = true;
}
function openSourceEdit(s) {
  editingSource.value = s;
  Object.assign(sourceForm, { name: s.name, url: s.url, category: s.category || 'news' });
  sourceModal.value = true;
}

async function saveSource() {
  if (!sourceForm.url.trim()) return showFlash('请填写 RSS / Atom 或活动行检索页链接');
  sourceSaving.value = true;
  try {
    if (editingSource.value) {
      await api.put(`/api/news/sources/${editingSource.value.id}`, {
        name: sourceForm.name, url: sourceForm.url, category: sourceForm.category
      });
      showFlash('订阅源已保存');
    } else {
      const r = await api.post('/api/news/sources', {
        name: sourceForm.name, url: sourceForm.url, category: sourceForm.category
      });
      if (r.result && r.result.status === 'error') showFlash('订阅源已添加，但抓取失败：' + r.result.error);
      else showFlash(`已添加并抓取 ${r.result?.added ?? 0} 条资讯`);
    }
    sourceModal.value = false;
    await Promise.all([loadSources(), load(true)]);
  } catch (e) {
    showFlash(e.message);
  } finally {
    sourceSaving.value = false;
  }
}

async function toggleSource(s) {
  const next = s.enabled ? 0 : 1;
  try {
    await api.put(`/api/news/sources/${s.id}`, { enabled: next });
    s.enabled = next;
    if (!next && sourceFilter.value === String(s.id)) sourceFilter.value = '';
    if (next) {
      showFlash(`正在抓取「${s.name}」…`);
      const r = await api.post('/api/news/refresh', { source_id: s.id });
      const fr = (r.results || [])[0];
      showFlash(fr && fr.status === 'error' ? `「${s.name}」抓取失败：${fr.error}` : `「${s.name}」已更新`);
    } else {
      showFlash(`已暂停「${s.name}」`);
    }
    await Promise.all([loadSources(), load(true)]);
  } catch (e) { showFlash(e.message); }
}

async function removeSource(s) {
  if (!confirm(`删除订阅源「${s.name}」？\n该源已抓取的资讯也会一并移除。`)) return;
  try {
    await api.del(`/api/news/sources/${s.id}`);
    if (sourceFilter.value === String(s.id)) sourceFilter.value = '';
    sourceModal.value = false;
    showFlash(`已删除「${s.name}」`);
    await Promise.all([loadSources(), load(true)]);
  } catch (e) { showFlash(e.message); }
}

// ---- 投稿 ----
const submitModal = ref(false);
const submitSaving = ref(false);
const submitForm = reactive({ title: '', url: '', source: '', category: 'news', summary: '', tags: '' });

function openSubmit() {
  Object.assign(submitForm, {
    title: '', url: '', source: '', summary: '', tags: '',
    category: activeCategory.value !== 'all' ? activeCategory.value : 'news'
  });
  submitModal.value = true;
}

async function saveSubmit() {
  if (!submitForm.title.trim()) return showFlash('请填写标题');
  if (!submitForm.url.trim()) return showFlash('请填写原文链接');
  submitSaving.value = true;
  try {
    await api.post('/api/news/items', { ...submitForm });
    submitModal.value = false;
    showFlash('投稿成功，已加入资讯列表');
    await Promise.all([load(true), loadSources()]);
  } catch (e) {
    showFlash(e.message);
  } finally {
    submitSaving.value = false;
  }
}

// ---- 按时间段清理 ----
const cleanModal = ref(false);
const cleaning = ref(false);
const cleanForm = reactive({ start: '', end: '', keepStarred: true });
const cleanPreview = reactive({ loading: false, error: '', matched: 0, starredInRange: 0, rangeTotal: 0, remaining: 0 });
let cleanPreviewTimer = null;
let cleanPreviewSeq = 0;

const cleanPresets = computed(() => {
  const t = todayStr();
  return [
    { key: '7', label: '近 7 天', start: todayStr(-6), end: t },
    { key: '30', label: '近 30 天', start: todayStr(-29), end: t },
    { key: '90', label: '近 90 天', start: todayStr(-89), end: t },
    { key: 'before', label: '今天之前', start: '', end: todayStr(-1) },
    { key: 'all', label: '全部', start: '', end: '' }
  ];
});
const cleanPreset = computed(() => {
  const hit = cleanPresets.value.find(p => p.start === cleanForm.start && p.end === cleanForm.end);
  return hit ? hit.key : '';
});

function applyCleanPreset(p) {
  cleanForm.start = p.start;
  cleanForm.end = p.end;
}

async function fetchCleanPreview() {
  const my = ++cleanPreviewSeq;
  cleanPreview.loading = true;
  cleanPreview.error = '';
  try {
    const r = await api.post('/api/news/clean', {
      start: cleanForm.start,
      end: cleanForm.end,
      keep_starred: cleanForm.keepStarred,
      dry_run: true
    });
    if (my !== cleanPreviewSeq) return;
    cleanPreview.matched = r.matched || 0;
    cleanPreview.starredInRange = r.starredInRange || 0;
    cleanPreview.rangeTotal = r.rangeTotal || 0;
    cleanPreview.remaining = r.remaining || 0;
    cleanPreview.loading = false;
  } catch (e) {
    if (my !== cleanPreviewSeq) return;
    cleanPreview.loading = false;
    cleanPreview.error = e.message;
    cleanPreview.matched = 0;
  }
}

function openClean() {
  cleanForm.start = '';
  cleanForm.end = todayStr(-1);
  cleanForm.keepStarred = true;
  Object.assign(cleanPreview, { loading: true, error: '', matched: 0, starredInRange: 0, rangeTotal: 0, remaining: 0 });
  cleanModal.value = true;
  fetchCleanPreview();
}

function closeClean() {
  if (cleaning.value) return;
  cleanModal.value = false;
}

async function doClean() {
  if (cleaning.value || !cleanPreview.matched) return;
  if (!confirm(`确定清理 ${cleanPreview.matched} 条资讯？此操作不可恢复。`)) return;
  cleaning.value = true;
  try {
    const r = await api.post('/api/news/clean', {
      start: cleanForm.start,
      end: cleanForm.end,
      keep_starred: cleanForm.keepStarred
    });
    cleanModal.value = false;
    showFlash(`已清理 ${r.deleted} 条资讯，剩余 ${r.remaining} 条`);
    await Promise.all([loadSources(), load(true)]);
  } catch (e) {
    cleanPreview.error = e.message;
  } finally {
    cleaning.value = false;
  }
}

watch(() => [cleanForm.start, cleanForm.end, cleanForm.keepStarred], () => {
  if (!cleanModal.value) return;
  clearTimeout(cleanPreviewTimer);
  cleanPreviewTimer = setTimeout(fetchCleanPreview, 180);
});

onMounted(async () => {
  await Promise.all([loadSources(), load(true)]);
  // 首次打开且库里还没有资讯时，自动抓取一次
  if (!overview.counts.all && sources.value.some(s => s.enabled)) refreshNow();
});

onBeforeUnmount(() => {
  clearTimeout(flashTimer);
  clearTimeout(searchTimer);
  clearTimeout(cleanPreviewTimer);
});
</script>
