<template>
  <div class="wallpaper-bg">
    <img v-if="bgUrl" :src="bgUrl" alt="" :style="imgStyle" />
    <div class="wallpaper-scrim" :style="{ background: `rgba(8, 11, 16, ${settings.dim})` }"></div>
  </div>

  <div class="app">
    <aside class="rail" aria-label="主导航">
      <div class="rail-brand" title="个人工作台">折</div>
      <router-link v-for="m in modules" :key="m.path" :to="m.path" class="rail-item"
        :class="{ active: $route.path === m.path }">
        <span class="rail-icon">{{ m.icon }}</span>
        <span class="rail-label">{{ m.label }}</span>
      </router-link>
      <div class="rail-foot">
        <button class="rail-item" @click="openPicker" aria-label="壁纸与外观设置">
          <span class="rail-icon">壁</span>
          <span class="rail-label">外观</span>
        </button>
      </div>
    </aside>
    <main class="main">
      <router-view />
    </main>
  </div>

  <!-- 全局命令面板 Ctrl+K -->
  <CommandPalette v-model:open="paletteOpen" />

  <!-- 壁纸与外观 -->
  <div v-if="pickerOpen" class="modal-mask" @click.self="pickerOpen = false">
    <div class="modal" style="width:560px;">
      <div class="row-between" style="margin-bottom:12px;">
        <h3 style="margin-bottom:0;">壁纸与外观</h3>
        <button class="btn small" @click="pickerOpen = false">关闭</button>
      </div>
      <div class="seg">
        <button v-for="t in tabs" :key="t.k" class="seg-btn" :class="{ on: tab === t.k }" @click="tab = t.k">{{ t.label }}</button>
      </div>

      <div v-if="tab === 'default'" class="wp-grid">
        <div class="wp-thumb default-thumb" :class="{ sel: settings.source === 'default' }" @click="apply('default')"
          role="button" tabindex="0" @keydown.enter="apply('default')"><span>内置底纹</span></div>
      </div>
      <div v-else-if="tab === 'bing'" class="wp-grid">
        <div v-for="b in wpList.bing" :key="b.idx" class="wp-thumb"
          :class="{ sel: settings.source === 'bing' && settings.value === b.idx }" @click="apply('bing', b.idx)"
          role="button" tabindex="0" @keydown.enter="apply('bing', b.idx)">
          <img :src="b.url" :alt="b.title" loading="lazy" />
          <span class="wp-title">{{ b.title }}</span>
        </div>
        <div v-if="!wpList.bing.length" class="empty small" style="grid-column:1/-1;">必应壁纸获取失败（网络原因），稍后重试或先用本地壁纸</div>
      </div>
      <div v-else class="wp-grid">
        <div v-for="f in wpList.local" :key="f" class="wp-thumb"
          :class="{ sel: settings.source === 'local' && settings.value === f }" @click="apply('local', f)"
          role="button" tabindex="0" @keydown.enter="apply('local', f)">
          <img :src="`/api/wallpapers/local/${encodeURIComponent(f)}`" :alt="f" loading="lazy" />
        </div>
        <div v-if="!wpList.local.length" class="empty small" style="grid-column:1/-1;">把图片放进工作台根目录的 wallpapers/ 文件夹，刷新后出现在这里</div>
      </div>

      <div class="field" style="margin-top:14px;">
        <label>背景模糊 {{ settings.blur }}px</label>
        <input type="range" min="0" max="30" step="1" v-model.number="settings.blur" />
      </div>
      <div class="field">
        <label>遮罩浓度 {{ Math.round(settings.dim * 100) }}%（越高文字越清晰）</label>
        <input type="range" min="0" max="80" step="1" v-model.number="dimPct" />
      </div>
      <div class="small muted">设置保存在本浏览器；本地壁纸放在服务端 wallpapers/ 文件夹</div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import CommandPalette from './components/CommandPalette.vue';

const modules = [
  { path: '/', title: '项目空间', label: '项目', icon: '项' },
  { path: '/todos', title: '待办任务', label: '待办', icon: '办' },
  { path: '/inbox', title: '收集箱', label: '收集', icon: '集' },
  { path: '/library', title: '资料库', label: '资料', icon: '料' },
  { path: '/reports', title: '报告中心', label: '报告', icon: '报' },
  { path: '/insights', title: '数据洞察', label: '洞察', icon: '析' },
  { path: '/notes', title: '备忘便签', label: '备忘', icon: '备' },
  { path: '/ai-radar', title: 'AI 活动雷达', label: '雷达', icon: 'AI' }
];

const paletteOpen = ref(false);

function onGlobalKey(e) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    paletteOpen.value = true;
  }
}

const STORE_KEY = 'wb-ui-settings';
const settings = reactive({ source: 'default', value: '', blur: 0, dim: 0.5 });
const pickerOpen = ref(false);
const tab = ref('default');
const wpList = ref({ local: [], bing: [] });

const tabs = [
  { k: 'default', label: '内置底纹' },
  { k: 'bing', label: '必应每日' },
  { k: 'local', label: '本地壁纸' }
];

const dimPct = computed({
  get: () => Math.round(settings.dim * 100),
  set: v => { settings.dim = v / 100; }
});

const bgUrl = computed(() => {
  if (settings.source === 'local' && settings.value) return `/api/wallpapers/local/${encodeURIComponent(settings.value)}`;
  if (settings.source === 'bing' && settings.value !== '') return `/api/wallpapers/bing/${settings.value}`;
  return '';
});

const imgStyle = computed(() => settings.blur > 0
  ? { filter: `blur(${settings.blur}px)`, transform: 'scale(1.08)' }
  : {});

function persist() {
  localStorage.setItem(STORE_KEY, JSON.stringify({ ...settings }));
}

function restore() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
    Object.assign(settings, s);
  } catch { /* 首次使用无设置 */ }
}

async function apply(source, value = '') {
  settings.source = source;
  settings.value = value;
  persist();
}

async function openPicker() {
  pickerOpen.value = true;
  try {
    const res = await fetch('/api/wallpapers');
    wpList.value = await res.json();
    if (wpList.value.bing.length) tab.value = 'bing';
  } catch { /* 服务未启动时保持当前列表 */ }
}

watch(() => ({ blur: settings.blur, dim: settings.dim }), persist, { deep: true });

onMounted(() => {
  restore();
  window.addEventListener('keydown', onGlobalKey);
});

onBeforeUnmount(() => window.removeEventListener('keydown', onGlobalKey));
</script>
